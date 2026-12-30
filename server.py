"""Local NOCTIS server and database maintenance commands."""
import argparse
import errno
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import row_store
from recovery import mark_automatic
import webbrowser

from config import DATABASE, DEFAULT_PORT, ROOT
from database import Conflict, import_export, initialize, read_state
from db_backup import automatic_backup, backup
from http_api import make_server


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command")
    serve = commands.add_parser("serve")
    serve.add_argument("--rows", action="store_true", help="Külön soralapú adatbázis használata")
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
            rows = getattr(args, "rows", False)
            path = DATABASE.with_name("noctis-rows.db") if rows else DATABASE
            reader = row_store.read if rows else read_state
            port = getattr(args, "port", None)
            if rows and port is None:
                port = 0  # Isolate test tabs from the normal browser origin.
            try:
                listener = make_server(path, DEFAULT_PORT if port is None else port)
            except OSError as error:
                occupied = error.errno == errno.EADDRINUSE or getattr(error, "winerror", None) in (10013, 10048)
                if port is not None or not occupied:
                    raise
                listener = make_server(path, 0)
                print("A 8001-es port foglalt. A NOCTIS az alább kiírt címen indul.", flush=True)
            with listener as server:
                server.rows = rows
                if rows:
                    with TemporaryDirectory() as tmp:
                        seed = DATABASE
                        if not path.exists() and not seed.exists():
                            seed = Path(tmp).resolve() / "seed.db"
                            initialize(seed)
                        row_store.prepare(seed, path, ROOT / "backups" / "before-rows")
                    server.backup_dir = ROOT / "backups" / "rows"
                    print(f"NOCTIS N01 – külön adatbázis: {path}", flush=True)
                else:
                    initialize(DATABASE)
                initial_revision = reader(path)["revision"]
                if initial_revision:
                    copy = backup(path, server.backup_dir) if rows else automatic_backup(DATABASE)
                    mark_automatic(copy, rows)
                    if copy:
                        server.backed_up_revision = reader(copy)["revision"]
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
                    if reader(path)["revision"] != server.backed_up_revision or server.history_dirty:
                        copy = backup(path,server.backup_dir) if rows else automatic_backup(DATABASE)
                        mark_automatic(copy, rows)
    except Conflict:
        parser.exit(1, "Az adatbázist már használták. Az import nem ír felül adatokat.\n")
    except (OSError, sqlite3.Error, ValueError) as error:
        parser.exit(1, f"NOCTIS hiba: {error}\n")
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
