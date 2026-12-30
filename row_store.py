"""Opt-in N01 database. The legacy database is only used to take the initial snapshot."""
from contextlib import closing
from hashlib import sha256
import json
import sqlite3

from categories import with_categories
from database import Conflict, connect, record_savings_snapshot
from db_backup import backup
from row_schema import LISTS, cents, encode, migrate, unpack
from validation import validate

VERSION = 2


def prepare(source, target, backups):
    if target.exists():
        read(target)
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    snapshot = backup(source, backups)
    # Exclusive creation prevents a second launcher from replacing a running store.
    target.touch(exist_ok=False)
    try:
        with closing(connect(target)) as db, db:
            migrate(snapshot, db)
            db.execute("PRAGMA user_version=2")
    except Exception:
        target.unlink(missing_ok=True)
        raise


def begin(db, write=False):
    db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
    if db.execute("PRAGMA user_version").fetchone()[0] != VERSION:
        raise ValueError("Ismeretlen adatbázisverzió.")


def read(path):
    with closing(connect(path)) as db:
        begin(db)
        return unpack(db)


def history(path):
    with closing(connect(path)) as db, db:
        begin(db, True)
        assets = [json.loads(body) for (body,) in db.execute("SELECT body FROM assets")]
        changed = record_savings_snapshot(db, assets)
        rows = db.execute("SELECT day,tomi,timi FROM savings_history ORDER BY day").fetchall()
        return [dict(day=d,tomi=a,timi=b) for d,a,b in rows], changed


def apply_delta(state, changes):
    """Apply sparse index changes against exactly one revision, before validation."""
    if not isinstance(changes, dict) or not changes:
        raise ValueError()
    result = with_categories(state)
    result = dict(result)
    for field, patch in changes.items():
        if field == "bankAliases":
            result[field] = patch
            continue
        if field not in (*LISTS, "transactions") or not isinstance(patch, dict) or set(patch) != {"length","rows"}:
            raise ValueError()
        size, rows = patch["length"], patch["rows"]
        previous = result.get(field, [])
        if (type(size) is not int or size < 0 or not isinstance(rows, list)
                or size > len(previous)+len(rows)):
            raise ValueError()
        updated = previous[:size] + [None] * max(0, size-len(previous))
        seen = set()
        for pair in rows:
            if not isinstance(pair, list) or len(pair) != 2:
                raise ValueError()
            pos, obj = pair
            if type(pos) is not int or not 0 <= pos < size or pos in seen or not isinstance(obj, dict):
                raise ValueError()
            seen.add(pos)
            updated[pos] = obj
        if None in updated:
            raise ValueError()
        result[field] = updated
    return result


def changed_positions(old, new):
    # JSON comparison distinguishes booleans from integers, unlike Python equality.
    for pos, row in enumerate(new):
        if pos >= len(old) or (row is not old[pos] and encode(row) != encode(old[pos])):
            yield pos, row


def persist(db, old, state, rev):
    validate(state)
    if "categories" in old and "categories" not in state:
        raise Conflict()
    before, after = old["transactions"], state["transactions"]
    changed = list(changed_positions(before, after))
    db.execute("DELETE FROM transactions WHERE pos>=?", (len(after),))
    # Clear changed positions before reinsertion so swapping two unique IDs works.
    db.executemany("DELETE FROM transactions WHERE pos=?", ((p,) for p,_ in changed if p<len(before)))
    for pos, row in changed:
        body = row.copy()
        note = body.pop("note", None)
        db.execute("INSERT INTO transactions VALUES (?,?,?,?,?,?,?,?)",
                   (pos,row["id"],row.get("owner","tomi"),row["date"],row["type"],
                    cents(row["amount"]),note,encode(body)))
    for field in LISTS:
        items = state.get(field, [])
        db.execute(f"DELETE FROM {field} WHERE pos>=?", (len(items),))
        if field == "receipts":
            db.execute("DELETE FROM receipt_items WHERE receipt>=?", (len(items),))
        for pos, row in changed_positions(old.get(field, []), items):
            if field == "receipts":
                db.execute("DELETE FROM receipt_items WHERE receipt=?", (pos,))
                db.executemany("INSERT INTO receipt_items VALUES (?,?,?)",
                               ((pos,idx,encode(item)) for idx,item in enumerate(row["tetelek"])))
                row = dict(row,tetelek=[])
            db.execute(f"INSERT OR REPLACE INTO {field} VALUES (?,?)",(pos,encode(row)))
    if old.get("bankAliases") != state.get("bankAliases"):
        db.execute("DELETE FROM aliases")
        db.executemany("INSERT INTO aliases VALUES (?,?)",state.get("bankAliases",{}).items())
    record_savings_snapshot(db,state["assets"])
    db.execute("UPDATE meta SET revision=?,fields=?", (rev+1,encode(list(state))))
    return rev+1


def update_one(db, rev, value):
    """Fast path for an existing transaction. ID and position must match."""
    if not isinstance(value,dict) or set(value) != {"transactions"}:
        return False
    patch = value["transactions"]
    if (not isinstance(patch,dict) or set(patch) != {"length","rows"}
            or type(patch["length"]) is not int or not isinstance(patch["rows"], list)
            or len(patch["rows"]) != 1):
        return False
    pair = patch["rows"][0]
    if not isinstance(pair,list) or len(pair)!=2 or type(pair[0]) is not int or not isinstance(pair[1],dict):
        return False
    pos, row = pair
    if db.execute("SELECT max(pos)+1 FROM transactions").fetchone()[0] != patch["length"]:
        return False
    if db.execute("SELECT id FROM transactions WHERE pos=?", (pos,)).fetchone() != (row.get("id"),):
        return False
    fields = json.loads(db.execute("SELECT fields FROM meta").fetchone()[0])
    if "categories" not in fields:
        return False
    catalog = [json.loads(body) for (body,) in db.execute("SELECT body FROM categories ORDER BY pos")]
    validate(dict(transactions=[row],assets=[],categories=catalog))
    body = row.copy()
    note = body.pop("note", None)
    db.execute("""UPDATE transactions SET owner=?,day=?,kind=?,cents=?,note=?,body=? WHERE pos=?""",
               (row.get("owner","tomi"),row["date"],row["type"],cents(row["amount"]),note,encode(body),pos))
    db.execute("UPDATE meta SET revision=?", (rev+1,))
    assets = [json.loads(body) for (body,) in db.execute("SELECT body FROM assets")]
    record_savings_snapshot(db,assets)
    return True


def write(path, rev, value, *, delta=False):
    if type(rev) is not int or not 0 <= rev < 2**63-1:
        raise ValueError()
    with closing(connect(path)) as db, db:
        begin(db, True)
        if db.execute("SELECT revision FROM meta").fetchone() != (rev,):
            raise Conflict()
        if delta and update_one(db,rev,value):
            return rev+1
        old = unpack(db)["state"]
        return persist(db,old,apply_delta(old,value) if delta else value,rev)


def import_legacy(path, payload):
    digest = sha256(payload.encode()).hexdigest()
    with closing(connect(path)) as db, db:
        begin(db, True)
        prior = db.execute("SELECT digest FROM legacy_import WHERE id=1").fetchone()
        if prior == (digest,):
            return False
        current = unpack(db)
        if prior or current["revision"] or current["state"] != {"transactions":[],"assets":[]}:
            raise Conflict()
        persist(db,current["state"],json.loads(payload),0)
        db.execute("INSERT INTO legacy_import VALUES(1,?)",(digest,))
        return True
