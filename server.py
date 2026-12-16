"""Local NOCTIS server and database maintenance commands."""
from categories import validate_catalog, with_categories
from cib_import import read_report
from splitwise_import import read_splitwise, validate_rows
from decimal import Decimal
from market_prices import fetch_quotes, fetch_eur_huf, validate_tracking

import argparse
import errno
from contextlib import closing
from datetime import date
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import sqlite3
import socket
import tempfile
import threading
import webbrowser

ROOT = Path(__file__).resolve().parent
DATABASE = ROOT / "data" / "noctis.db"
DEFAULT_PORT = 8001
MAX_BYTES = 16 * 1024 * 1024


class Conflict(Exception):
    pass


class RequestRejected(Exception):
    pass


def valid_receipt_text(value):
    return isinstance(value, str) and bool(value.strip()) and len(value) <= 160


def validate(state):
    if not isinstance(state, dict) or set(state) - {"bankRows", "bankAliases", "bankRules", "splitwiseRows", "receipts"} not in ({"transactions", "assets"}, {"transactions", "assets", "categories"}):
        raise ValueError("A JSON-exportból hiányzik a tranzakciók vagy megtakarítások listája.")
    receipts = state.get("receipts", [])
    if not isinstance(receipts, list):
        raise ValueError("Érvénytelen nyugtalista.")
    for receipt in receipts:
        if (not isinstance(receipt, dict) or not valid_receipt_text(receipt.get("bolt"))
                or not isinstance(receipt.get("datum"), str)
                or date.fromisoformat(receipt["datum"]).isoformat() != receipt["datum"]
                or type(receipt.get("vegosszeg")) is not int
                or not isinstance(receipt.get("tetelek"), list) or not receipt["tetelek"]):
            raise ValueError("Érvénytelen nyugta.")
        for item in receipt["tetelek"]:
            if (not isinstance(item, dict) or not valid_receipt_text(item.get("nev"))
                    or not valid_receipt_text(item.get("kategoria")) or type(item.get("osszeg")) is not int
                    or abs(item["osszeg"]) > 10**12):
                raise ValueError("Érvénytelen nyugtatétel.")
        if sum(item["osszeg"] for item in receipt["tetelek"]) != receipt["vegosszeg"]:
            raise ValueError("A nyugta tételei eltérnek a végösszegtől.")
    validate_rows(state.get("splitwiseRows", []))
    aliases = state.get("bankAliases", {})
    rules = state.get("bankRules", [])
    if not isinstance(rules, list):
        raise ValueError("Érvénytelen szabálylista.")
    for rule in rules:
        if (not isinstance(rule, dict) or rule.get("owner") not in ("tomi", "timi")
                or not isinstance(rule.get("text"), str) or not rule["text"].strip() or len(rule["text"]) > 160
                or "cents" not in rule or (rule["cents"] is not None and
                    (type(rule["cents"]) is not int or not 0 < abs(rule["cents"]) <= 10**14))
                or not isinstance(rule.get("categoryId"), str) or not rule["categoryId"]):
            raise ValueError("Érvénytelen besorolási szabály.")
    if not isinstance(aliases, dict) or any(not isinstance(v, str) or not 1 <= len(v) <= 160 for v in aliases.values()):
        raise ValueError("Érvénytelen szolgáltatónév.")
    for collection, fields, minimum in (
        ("transactions", {"id", "type", "date", "category", "description"}, 0.01),
        ("assets", {"id", "name", "type", "date"}, 0),
    ):
        if not isinstance(state[collection], list):
            raise ValueError("Érvénytelen lista a mentésben.")
        ids = set()
        for row in state[collection]:
            if (
                not isinstance(row, dict)
                or not isinstance(row.get("note", ""), str) or len(row.get("note", "")) > 500
                or not fields.issubset(row)
                or any(not isinstance(row[key], str) or not row[key].strip() for key in fields)
                or type(row.get("amount")) not in ((int, float) if collection == "transactions" else (int,))
                or not minimum <= row["amount"] <= 10**12
                or Decimal(str(row["amount"])).as_tuple().exponent < -2
                or row.get("owner", "tomi") not in ("tomi", "timi")
                or row["id"] in ids
                or (collection == "transactions" and row["type"] not in ("expense", "income"))
            ):
                raise ValueError("Érvénytelen vagy ismétlődő tétel a mentésben.")
            if date.fromisoformat(row["date"]).isoformat() != row["date"]:
                raise ValueError("Érvénytelen dátum a mentésben.")
            if "allocation" in row:
                allocation = row["allocation"]
                if (collection != "transactions" or row["type"] != "expense"
                        or not isinstance(allocation, dict) or set(allocation) != {"start", "months"}
                        or not isinstance(allocation["start"], str) or type(allocation["months"]) is not int):
                    raise ValueError("Érvénytelen elhatárolás.")
                first = date.fromisoformat(allocation["start"] + "-01")
                remaining = (9999 - first.year) * 12 + 13 - first.month
                if first.isoformat()[:7] != allocation["start"] or not 1 <= allocation["months"] <= remaining:
                    raise ValueError("Érvénytelen elhatárolási időszak.")
            if collection == "assets":
                validate_tracking(row)
            ids.add(row["id"])
    seen = set()
    if not isinstance(state.get("bankRows", []), list):
        raise ValueError("Érvénytelen importnapló.")
    for row in state.get("bankRows", []):
        if (not isinstance(row, dict)
                or not isinstance(row.get("note", ""), str) or len(row.get("note", "")) > 500
                or any(not isinstance(row.get(k), str) for k in ("id", "date", "kind", "memo", "party"))
                or row["id"] in seen or type(row.get("cents")) is not int
                or row.get("owner") not in ("tomi", "timi")
                or row.get("decision") not in ("pending", "booked", "own", "skip", "existing", "discarded")
                or date.fromisoformat(row["date"]).isoformat() != row["date"]):
            raise ValueError("Érvénytelen importált sor.")
        seen.add(row["id"])
    if "categories" in state:
        validate_catalog(state)


def initialize(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(path)) as db:
        db.executescript((ROOT / "schema.sql").read_text(encoding="utf-8-sig"))


def connect(path):
    return sqlite3.connect(path.as_uri() + "?mode=rw", uri=True)


def read_state(path):
    with closing(connect(path)) as db:
        db.execute("BEGIN")
        revision, payload = db.execute("SELECT revision, payload FROM budget WHERE id = 1").fetchone()
        catalog = db.execute("SELECT payload FROM category_catalog WHERE id=1").fetchone()
    state = json.loads(payload)
    if catalog:
        state["categories"] = json.loads(catalog[0])
    validate(state)
    return {"revision": revision, "state": state}


def encode_state(state):
    validate(state)
    payload = json.dumps(state, ensure_ascii=False, allow_nan=False, sort_keys=True, separators=(",", ":"))
    if len(payload.encode("utf-8")) > MAX_BYTES - 64:
        raise ValueError("A mentés túl nagy.")
    return payload


def store_catalog(db, state, payload):
    if "categories" not in state:
        if db.execute("SELECT 1 FROM category_catalog").fetchone():
            raise Conflict()
        return payload
    db.execute("INSERT OR REPLACE INTO category_catalog(id, payload) VALUES(1, ?)",
               (json.dumps(state["categories"], ensure_ascii=False),))
    return json.dumps({k: v for k, v in state.items() if k != "categories"}, ensure_ascii=False)


def record_savings_snapshot(db, assets, day=None):
    """Keep the last recorded portfolio value of each actual observation day."""
    day = day or date.today().isoformat()
    if not assets and not db.execute("SELECT 1 FROM savings_history LIMIT 1").fetchone():
        return False
    totals = {"tomi": 0, "timi": 0}
    for asset in assets:
        totals[asset.get("owner", "tomi")] += asset["amount"]
    result = db.execute(
        """INSERT INTO savings_history(day, tomi, timi) VALUES (?, ?, ?)
           ON CONFLICT(day) DO UPDATE SET tomi=excluded.tomi, timi=excluded.timi
           WHERE savings_history.tomi != excluded.tomi OR savings_history.timi != excluded.timi""",
        (day, totals["tomi"], totals["timi"]),
    )
    return result.rowcount > 0


def savings_history(path):
    with closing(connect(path)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        payload = db.execute("SELECT payload FROM budget WHERE id=1").fetchone()[0]
        changed = record_savings_snapshot(db, json.loads(payload)["assets"])
        rows = db.execute("SELECT day, tomi, timi FROM savings_history ORDER BY day").fetchall()
    return [{"day": day, "tomi": tomi, "timi": timi} for day, tomi, timi in rows], changed


def save_state(path, revision, state):
    if type(revision) is not int or not 0 <= revision < 2**63 - 1:
        raise ValueError("Érvénytelen adatverzió.")
    payload = encode_state(state)
    with closing(connect(path)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        payload = store_catalog(db, state, payload)
        updated = db.execute(
            "UPDATE budget SET payload = ?, revision = revision + 1 WHERE id = 1 AND revision = ?",
            (payload, revision),
        )
        if updated.rowcount != 1:
            raise Conflict()
        record_savings_snapshot(db, state["assets"])
    return revision + 1


def import_legacy(path, payload):
    digest = sha256(payload.encode("utf-8")).hexdigest()
    with closing(connect(path)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        previous = db.execute("SELECT digest FROM legacy_import WHERE id = 1").fetchone()
        if previous == (digest,):
            return False
        payload = store_catalog(db, json.loads(payload), payload)
        updated = db.execute(
            """UPDATE budget SET payload = ?, revision = 1
               WHERE id = 1 AND revision = 0 AND payload = ?""",
            (payload, '{"transactions":[],"assets":[]}'),
        )
        if updated.rowcount != 1 or previous is not None:
            raise Conflict()
        db.execute("INSERT INTO legacy_import (id, digest) VALUES (1, ?)", (digest,))
        record_savings_snapshot(db, json.loads(payload)["assets"])
        return True


def import_export(path, source):
    with source.open("rb") as file:
        raw = file.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError("A JSON-export túl nagy.")
    state = json.loads(raw.decode("utf-8-sig"))
    payload = encode_state(state)
    initialize(path)
    return import_legacy(path, payload)


def backup(path, directory):
    directory.mkdir(parents=True, exist_ok=True)
    destination = Path(tempfile.mkdtemp(prefix="noctis-", dir=directory))
    partial = destination / "noctis.db.partial"
    try:
        with closing(connect(path)) as source, closing(sqlite3.connect(partial)) as target:
            source.backup(target)
            if target.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
                raise ValueError("A mentés ellenőrzése sikertelen.")
        result = destination / "noctis.db"
        partial.replace(result)
        return result
    except Exception:
        partial.unlink(missing_ok=True)
        destination.rmdir()
        raise


def automatic_backup(path):
    try:
        result = backup(path, ROOT / "backups")
        print(f"SQLite mentés: {result}", flush=True)
        return result
    except (OSError, sqlite3.Error, ValueError) as error:
        print(f"Az automatikus mentés sikertelen: {error}", flush=True)


class Handler(BaseHTTPRequestHandler):
    timeout = 10

    def respond(self, status, body, content_type="application/json; charset=utf-8"):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, status, data):
        self.respond(status, json.dumps(data).encode("utf-8"))

    def allowed(self):
        host = f"127.0.0.1:{self.server.server_port}"
        if self.headers.get("Host") != host or self.headers.get("Origin") not in (None, f"http://{host}"):
            self.send_json(403, {"error": "Tiltott eredet."})
            return False
        return True

    def do_GET(self):
        if not self.allowed():
            return
        try:
            if self.path.partition("?")[0] == "/":
                self.respond(200, (ROOT / "index.html").read_bytes(), "text/html; charset=utf-8")
            elif self.path in ("/category-ui.js", "/bank-ui.js", "/splitwise-ui.js", "/receipt-ui.js", "/monthly-report.js", "/investment-ui.js", "/savings-history.js"):
                self.respond(200, (ROOT / self.path[1:]).read_bytes(), "text/javascript; charset=utf-8")
            elif self.path == "/api/catalog-state":
                result = read_state(self.server.database)
                result["state"] = with_categories(result["state"])
                self.send_json(200, result)
            elif self.path == "/api/eur-huf":
                self.send_json(200, fetch_eur_huf())
            elif self.path == "/api/state":
                self.send_json(200, read_state(self.server.database))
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
        return self.rfile.read(length)

    def do_PUT(self):
        self.write_state("/api/state")

    def do_POST(self):
        if self.path == "/api/savings-history":
            if not self.allowed():
                return
            if self.headers.get_content_type() != "application/json":
                self.send_json(415, {"error": "JSON required."})
                return
            try:
                raw = self.read_body()
                if json.loads(raw) != {}:
                    raise ValueError()
                with self.server.write_lock:
                    if self.server.stopping:
                        self.send_json(409, {"error": "The server is stopping."})
                        return
                    rows, changed = savings_history(self.server.database)
                    self.server.history_dirty = self.server.history_dirty or changed
                self.send_json(200, {"history": rows})
            except RequestRejected:
                return
            except (ValueError, RecursionError):
                self.send_json(400, {"error": "Invalid request."})
            except (OSError, sqlite3.Error):
                self.send_json(500, {"error": "History unavailable."})
            return
        if self.path == "/api/market-quotes":
            if not self.allowed():
                return
            if self.headers.get_content_type() != "application/json":
                self.send_json(415, {"error": "JSON required."})
                return
            try:
                symbols = json.loads(self.read_body())
                quotes = fetch_quotes(symbols)
            except RequestRejected:
                return
            except (ValueError, RecursionError):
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
            self.send_json(415, {"error": "JSON szükséges."})
            return
        server = self.server
        stopping = self.path == "/api/shutdown"
        with server.write_lock:
            if server.stopping:
                self.send_json(409, {"error": "A NOCTIS leállítása folyamatban van."})
                return
            try:
                revision = read_state(server.database)["revision"]
                path = None
                if not stopping or revision != server.backed_up_revision or server.history_dirty:
                    path = backup(server.database, server.backup_dir)
                    server.backed_up_revision = read_state(path)["revision"]
                    server.history_dirty = False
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
        try:
            body = self.read_body()
        except RequestRejected:
            return
        if not self.allowed():
            return
        if self.path != route:
            self.send_json(404, {"error": "Ismeretlen útvonal."})
            return
        if self.headers.get_content_type() != "application/json":
            self.send_json(415, {"error": "JSON szükséges."})
            return
        try:
            data = json.loads(body)
            with self.server.write_lock:
                if self.server.stopping:
                    self.send_json(409, {"error": "A NOCTIS leállítása folyamatban van."})
                    return
                if route == "/api/migrate":
                    imported = import_legacy(self.server.database, encode_state(data))
                    result = {"imported": imported}
                else:
                    if not isinstance(data, dict) or set(data) != {"revision", "state"}:
                        raise ValueError()
                    result = {"revision": save_state(self.server.database, data["revision"], data["state"])}
        except Conflict:
            self.send_json(409, {"error": "Az adatok megváltoztak. Töltsd újra az oldalt."})
        except (ValueError, RecursionError):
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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command")
    serve = commands.add_parser("serve")
    serve.add_argument("--port", type=int)
    serve.add_argument("--open-browser", action="store_true")
    migrate = commands.add_parser("import-json")
    migrate.add_argument("source", type=Path)
    commands.add_parser("backup")
    args = parser.parse_args()
    try:
        if args.command == "import-json":
            if import_export(DATABASE, args.source):
                print(f"Importálva: {DATABASE}")
                automatic_backup(DATABASE)
            else:
                print("Ezt a mentést már importáltad.")
        elif args.command == "backup":
            print(backup(DATABASE, ROOT / "backups"))
        else:
            port = getattr(args, "port", None)
            try:
                listener = make_server(DATABASE, DEFAULT_PORT if port is None else port)
            except OSError as error:
                occupied = error.errno == errno.EADDRINUSE or getattr(error, "winerror", None) in (10013, 10048)
                if port is not None or not occupied:
                    raise
                listener = make_server(DATABASE, 0)
                print("A 8001-es port foglalt. A NOCTIS az alább kiírt címen indul.", flush=True)
            with listener as server:
                initialize(DATABASE)
                initial_revision = read_state(DATABASE)["revision"]
                if initial_revision:
                    copy = automatic_backup(DATABASE)
                    if copy:
                        server.backed_up_revision = read_state(copy)["revision"]
                url = f"http://127.0.0.1:{server.server_port}/"
                print(f"NOCTIS: {url}", flush=True)
                if getattr(args, "open_browser", False):
                    try:
                        opened = webbrowser.open(url)
                    except (OSError, webbrowser.Error):
                        opened = False
                    if not opened:
                        print("Nyisd meg a fenti címet a böngészőben.", flush=True)
                try:
                    server.serve_forever()
                except KeyboardInterrupt:
                    if read_state(DATABASE)["revision"] != server.backed_up_revision or server.history_dirty:
                        automatic_backup(DATABASE)
    except Conflict:
        parser.exit(1, "Az adatbázist már használták. Az import nem ír felül adatokat.\n")
    except (OSError, sqlite3.Error, ValueError) as error:
        parser.exit(1, f"NOCTIS hiba: {error}\n")
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
