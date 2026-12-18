"""Consistent, integrity-checked SQLite backups."""
from contextlib import closing
from pathlib import Path
import sqlite3
import tempfile

from config import ROOT
from database import connect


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
