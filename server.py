"""Local NOCTIS server and database maintenance commands."""
import argparse
import errno
from pathlib import Path
import sqlite3
import webbrowser

from config import DATABASE, DEFAULT_PORT, ROOT
from database import Conflict, import_export, initialize, read_state
from db_backup import automatic_backup, backup
from http_api import make_server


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
