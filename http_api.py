"""Loopback HTTP server, public asset allowlist and API handlers."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import socket
import sqlite3
import row_store
import recovery
import threading

from categories import with_categories
from cib_import import read_report
from config import ROOT, MAX_BYTES
from database import Conflict, read_state, save_state, import_legacy, savings_history
from db_backup import backup
from market_prices import fetch_quotes, fetch_eur_huf
from splitwise_import import read_splitwise
from validation import encode_state


class RequestRejected(Exception):
    pass


STATIC_ASSETS = {
    "/styles.css": "text/css; charset=utf-8",
    **{f"/{filename}": "text/javascript; charset=utf-8" for filename in (
        "budget-calculations.js", "app-state.js", "dashboard-ui.js", "app-ui.js",
        "session-ui.js", "category-ui.js", "bank-ui.js", "splitwise-ui.js",
        "receipt-ui.js", "monthly-report.js", "investment-ui.js",
        "savings-history.js", "boot.js",
    )},
}


class Handler(BaseHTTPRequestHandler):
    timeout = 10

    def respond(self, status, body, content_type="application/json; charset=utf-8"):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        if content_type.startswith("text/html"):
            self.send_header("Content-Security-Policy",
                             "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                             "connect-src 'self'; img-src 'self' data:; object-src 'none'; "
                             "base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, status, data):
        self.respond(status, json.dumps(data).encode("utf-8"))

    def reject_before_body(self, status, message):
        # On Windows, closing a socket with an unread small request body can
        # reset the connection before the client receives our error response.
        # Drain only a bounded small body, never parse or process it.
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if 0 < length <= 65536:
                self.rfile.read(length)
        except (ValueError, OSError):
            pass
        self.close_connection = True
        self.send_json(status, {"error": message})

    def allowed(self):
        host = f"127.0.0.1:{self.server.server_port}"
        cross_origin_api = (self.path.startswith("/api/") and
                            self.headers.get("Sec-Fetch-Site") in ("cross-site", "same-site"))
        if (self.headers.get("Host") != host or
                self.headers.get("Origin") not in (None, f"http://{host}") or cross_origin_api):
            self.reject_before_body(403, "Tiltott eredet.")
            return False
        return True

    def read_budget(self, path):
        return row_store.read(path) if getattr(self.server, "rows", False) else read_state(path)

    def do_GET(self):
        if not self.allowed():
            return
        try:
            if self.path.partition("?")[0] == "/":
                self.respond(200, (ROOT / "index.html").read_bytes(), "text/html; charset=utf-8")
            elif self.path in STATIC_ASSETS:
                self.respond(200, (ROOT / self.path[1:]).read_bytes(), STATIC_ASSETS[self.path])
            elif self.path == "/api/catalog-state":
                result = self.read_budget(self.server.database)
                if getattr(self.server,"rows",False):
                    result["rowStorage"] = True
                result["state"] = with_categories(result["state"])
                self.send_json(200, result)
            elif self.path == "/api/eur-huf":
                self.send_json(200, fetch_eur_huf())
            elif self.path == "/api/state":
                self.send_json(200, self.read_budget(self.server.database))
            else:
                self.send_json(404, {"error": "Ismeretlen útvonal."})
        except (OSError, sqlite3.Error, ValueError):
            self.send_json(500, {"error": "A helyi adatok nem olvashatók."})

    def read_body(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if not 0 < length <= MAX_BYTES:
            self.send_json(413, {"error": "Érvénytelen kérésméret."})
            raise RequestRejected()
        body = self.rfile.read(length)
        if len(body) != length:
            self.send_json(400, {"error": "Hiányos kérés."})
            raise RequestRejected()
        return body

    def do_PUT(self):
        self.write_state("/api/state")

    def do_POST(self):
        if self.path == "/api/recovery":
            if not self.allowed():
                return
            if self.headers.get_content_type() != "application/json":
                self.reject_before_body(415, "JSON szükséges.")
                return
            try:
                request = json.loads(self.read_body())
                with self.server.write_lock:
                    if self.server.stopping:
                        raise Conflict()
                    result = recovery.recover(self.server, request)
            except RequestRejected:
                return
            except Conflict:
                self.send_json(409, {"error": "Az adatok megváltoztak. Töltsd újra az oldalt."})
            except recovery.BAD:
                self.send_json(400, {"error": "A művelet sikertelen. Ellenőrizd a tárhelyet vagy válassz másik mentést. Az adatok nem változtak."})
            else:
                self.send_json(200, result)
            return
        if self.path == "/api/savings-history":
            if not self.allowed():
                return
            if self.headers.get_content_type() != "application/json":
                self.reject_before_body(415, "JSON required.")
                return
            try:
                raw = self.read_body()
                if json.loads(raw) != {}:
                    raise ValueError()
                with self.server.write_lock:
                    if self.server.stopping:
                        self.send_json(409, {"error": "The server is stopping."})
                        return
                    history = row_store.history if getattr(self.server,"rows",False) else savings_history
                    rows, changed = history(self.server.database)
                    self.server.history_dirty = self.server.history_dirty or changed
                self.send_json(200, {"history": rows})
            except RequestRejected:
                return
            except (ValueError, RecursionError, TypeError, AttributeError, OverflowError):
                self.send_json(400, {"error": "Invalid request."})
            except (OSError, sqlite3.Error):
                self.send_json(500, {"error": "History unavailable."})
            return
        if self.path == "/api/market-quotes":
            if not self.allowed():
                return
            if self.headers.get_content_type() != "application/json":
                self.reject_before_body(415, "JSON required.")
                return
            try:
                symbols = json.loads(self.read_body())
                quotes = fetch_quotes(symbols)
            except RequestRejected:
                return
            except (ValueError, RecursionError, TypeError, AttributeError, OverflowError):
                self.send_json(400, {"error": "Invalid ticker list."})
                return
            self.send_json(200, {"quotes": quotes})
            return
        if self.path in ("/api/backup", "/api/shutdown"):
            self.manage_session()
            return
        if self.path == "/api/cib-preview" or self.path.startswith("/api/splitwise-preview/"):
            if not self.allowed():
                return
            try:
                raw = self.read_body()
                rows = (read_report(raw) if self.path == "/api/cib-preview" else
                        read_splitwise(raw, self.path.removeprefix("/api/splitwise-preview/")))
            except RequestRejected:
                return
            except ValueError as exc:
                self.send_json(400, {"error": str(exc)})
                return
            self.send_json(200, {"rows": rows})
            return
        self.write_state("/api/migrate")

    def manage_session(self):
        if not self.allowed():
            return
        if self.headers.get_content_type() != "application/json":
            self.reject_before_body(415, "JSON szükséges.")
            return
        server = self.server
        stopping = self.path == "/api/shutdown"
        with server.write_lock:
            if server.stopping:
                self.send_json(409, {"error": "A NOCTIS leállítása folyamatban van."})
                return
            try:
                revision = self.read_budget(server.database)["revision"]
                path = None
                if not stopping or revision != server.backed_up_revision or server.history_dirty:
                    path = backup(server.database, server.backup_dir)
                    server.backed_up_revision = self.read_budget(path)["revision"]
                    server.history_dirty = False
                    if stopping:
                        recovery.mark_automatic(path, getattr(server, "rows", False))
            except (OSError, sqlite3.Error, ValueError):
                self.send_json(500, {"error": "A biztonsági másolat készítése sikertelen. Ellenőrizd a tárhelyet és a backups mappa írhatóságát, majd próbáld újra."})
                return
            server.stopping = stopping
            try:
                self.send_json(200, {"backup": str(path) if path else None})
            finally:
                if stopping:
                    server.shutdown()

    def write_state(self, route):
        if not self.allowed():
            return
        if self.path != route:
            self.reject_before_body(404, "Ismeretlen útvonal.")
            return
        if self.headers.get_content_type() != "application/json":
            self.reject_before_body(415, "JSON szükséges.")
            return
        try:
            body = self.read_body()
        except RequestRejected:
            return
        try:
            data = json.loads(body)
            with self.server.write_lock:
                if self.server.stopping:
                    self.send_json(409, {"error": "A NOCTIS leállítása folyamatban van."})
                    return
                use_rows = getattr(self.server,"rows",False)
                if route == "/api/migrate":
                    imported = (row_store.import_legacy if use_rows else import_legacy)(self.server.database, encode_state(data))
                    result = {"imported": imported}
                elif use_rows and isinstance(data,dict) and set(data) == {"revision","changes"}:
                    result = {"revision": row_store.write(self.server.database,data["revision"],data["changes"],delta=True)}
                else:
                    if not isinstance(data, dict) or set(data) != {"revision", "state"}:
                        raise ValueError()
                    writer = row_store.write if use_rows else save_state
                    result = {"revision": writer(self.server.database, data["revision"], data["state"])}
        except Conflict:
            self.send_json(409, {"error": "Az adatok megváltoztak. Töltsd újra az oldalt."})
        except (ValueError, RecursionError, TypeError, AttributeError, OverflowError):
            self.send_json(400, {"error": "A mentés adatai érvénytelenek vagy túl nagyok."})
        except (sqlite3.Error, OSError):
            self.send_json(500, {"error": "A helyi mentés sikertelen."})
        else:
            self.send_json(200, result)


class LocalServer(ThreadingHTTPServer):
    allow_reuse_address = False
    allow_reuse_port = False

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def make_server(path, port):
    server = LocalServer(("127.0.0.1", port), Handler)
    server.write_lock = threading.Lock()
    server.stopping = False
    server.backed_up_revision = 0
    server.history_dirty = False
    server.backup_dir = ROOT / "backups"
    server.database = path
    return server
