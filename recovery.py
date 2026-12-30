"""N02. Only read snapshots from the active storage mode's own directory."""
from contextlib import closing
import json
import re
import sqlite3

from database import Conflict, connect
from db_backup import backup, digest
from row_schema import LISTS, unpack, check_totals
from validation import validate

LIMITS = (0, 5, 10, 30, 60)
BAD = (OSError, sqlite3.Error, ValueError, TypeError, IndexError, KeyError,
       AttributeError, RecursionError, OverflowError)
COMMON = ("legacy_import", "savings_history")


def entries(root):
    if not root.exists():
        return []
    result = []
    for folder in root.glob("noctis-*"):
        file = folder / "noctis.db"
        if (not re.fullmatch(r"noctis-[a-z0-9_]{8}", folder.name)
                or folder.is_symlink() or file.is_symlink() or not file.is_file()
                or file.resolve().parent.parent != root.resolve()):
            continue
        stat = file.stat()
        kind = "safety" if (folder/"safety").exists() else (
            "auto" if (folder/"automatic").is_file() else "manual")
        result.append(dict(id=folder.name, time=stat.st_mtime_ns//1000000,
                           size=stat.st_size, kind=kind))
    return sorted(result, key=lambda x:x["time"], reverse=True)


def limit(root):
    try:
        n = int((root/"retention.txt").read_text())
        return n if n in LIMITS else 0
    except (ValueError, OSError):
        return 0


def configure(root, n):
    if type(n) is not int or n not in LIMITS:
        raise ValueError()
    root.mkdir(parents=True, exist_ok=True)
    tmp = root/"retention.tmp"
    with tmp.open("x") as f:
        f.write(str(n))
    tmp.replace(root/"retention.txt")


def tables(rows):
    return COMMON + (("meta", "transactions", *LISTS, "receipt_items", "aliases")
                     if rows else ("budget", "category_catalog"))


def verify(db, rows):
    if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
        raise ValueError()
    if db.execute("PRAGMA user_version").fetchone()[0] != (2 if rows else 0):
        raise ValueError()
    names = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    if names != set(tables(rows)):
        raise ValueError()
    if rows:
        if db.execute("SELECT count(*) FROM meta").fetchone()[0] != 1:
            raise ValueError()
        result = unpack(db)
        check_totals(result["state"], db)
    else:
        rev, data = db.execute("SELECT revision,payload FROM budget WHERE id=1").fetchone()
        state = json.loads(data)
        catalog = db.execute("SELECT payload FROM category_catalog WHERE id=1").fetchone()
        if catalog:
            state["categories"] = json.loads(catalog[0])
        validate(state)
        result = dict(state=state, revision=rev)
    if type(result["revision"]) is not int or result["revision"] < 0:
        raise ValueError()
    return result


def snapshot(path):
    checksum = path.parent/"checksum"
    if checksum.exists() and checksum.read_text(encoding="ascii") != digest(path):
        raise ValueError()
    db = sqlite3.connect(path.as_uri()+"?mode=ro", uri=True)
    db.execute("PRAGMA trusted_schema=OFF")
    db.execute("BEGIN")
    return db


def automatic(path, rows):
    # A failed check must never trigger deletion of an older backup.
    with closing(snapshot(path)) as db:
        verify(db, rows)
    (path.parent/"automatic").touch()
    root = path.parent.parent
    keep = limit(root)
    if not keep:
        return
    candidates = [i for i in entries(root) if i["kind"] == "auto"]
    if len(candidates) <= keep:
        return
    valid = 1
    for entry in candidates:
        if entry["kind"] != "auto" or entry["id"] == path.parent.name:
            continue
        old = root/entry["id"]/"noctis.db"
        try:
            with closing(snapshot(old)) as db:
                verify(db, rows)
        except BAD:
            continue
        valid += 1
        if valid > keep:
            old.unlink()
            (old.parent/"automatic").unlink()
            (old.parent/"checksum").unlink(missing_ok=True)
            if not any(old.parent.iterdir()):
                old.parent.rmdir()


def recover(server, request):
    root = server.backup_dir
    rows = getattr(server, "rows", False)
    action = request["action"]
    if action == "limit":
        configure(root, request["keep"])
    items = entries(root)
    if action in ("list", "limit"):
        return dict(items=items, keep=limit(root))
    name = request["id"]
    if name not in {i["id"] for i in items}:
        raise ValueError()
    path = root/name/"noctis.db"
    with closing(snapshot(path)) as src:
        data = verify(src, rows)
        token = digest(path)
        state = data["state"]
        if action == "preview":
            return dict(token=token, revision=data["revision"],
                        transactions=len(state["transactions"]), assets=len(state["assets"]),
                        days=src.execute("SELECT count(*) FROM savings_history").fetchone()[0])
        if action != "restore" or request["token"] != token or request["confirm"] is not True:
            raise ValueError()
        with closing(connect(server.database)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            table = "meta" if rows else "budget"
            revision = db.execute(f"SELECT revision FROM {table}").fetchone()[0]
            if type(request["revision"]) is not int or revision != request["revision"]:
                raise Conflict()
            # Hold the writer reservation across the safety snapshot and replacement.
            safety = backup(server.database, root)
            (safety.parent/"safety").touch()
            with closing(snapshot(safety)) as check:
                verify(check, rows)
            for name in tables(rows):
                cols = [c[1] for c in db.execute(f"PRAGMA table_info({name})")]
                if cols != [c[1] for c in src.execute(f"PRAGMA table_info({name})")]:
                    raise ValueError()
                db.execute(f"DELETE FROM {name}")
                marks = ",".join("?" for _ in cols)
                db.executemany(f"INSERT INTO {name} VALUES ({marks})",
                               src.execute(f"SELECT * FROM {name}"))
            if verify(db, rows) != data:
                raise ValueError()
            db.execute(f"UPDATE {table} SET revision=?", (max(revision,data["revision"])+1,))
        server.history_dirty = True
        return dict(safety=safety.parent.name)


def mark_automatic(path, rows):
    if path:
        try:
            automatic(path, rows)
        except BAD as error:
            print(f"A mentés ellenőrzése vagy rendezése sikertelen: {error}", flush=True)
