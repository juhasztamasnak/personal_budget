"""Row schema, verified conversion and state reconstruction."""
from contextlib import closing
from decimal import Decimal
import json
import sqlite3

from database import read_state
from validation import validate

# Fixed names only. List order matters during import and rendering.
LISTS = ("categories", "assets", "bankRows", "bankRules", "splitwiseRows", "receipts")
AUX = ("legacy_import", "savings_history")


def encode(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def cents(value):
    return int(Decimal(str(value)) * 100)


def unpack(db):
    revision, fields = db.execute("SELECT revision, fields FROM meta").fetchone()
    state = {key: [] for key in json.loads(fields)}
    for raw, note in db.execute("SELECT body,note FROM transactions ORDER BY pos"):
        row = json.loads(raw)
        if note is not None:
            row["note"] = note
        state["transactions"].append(row)
    for table in LISTS:
        if table in state:
            state[table] = [json.loads(r[0]) for r in db.execute(
                f"SELECT body FROM {table} ORDER BY pos")]
    for pos, raw in db.execute("SELECT receipt,body FROM receipt_items ORDER BY receipt,pos"):
        state["receipts"][pos]["tetelek"].append(json.loads(raw))
    if "bankAliases" in state:
        state["bankAliases"] = dict(db.execute("SELECT name,alias FROM aliases"))
    validate(state)
    return dict(revision=revision, state=state)


def migrate(snapshot, db):
    """Populate an empty scratch database from a verified, isolated backup."""
    original = read_state(snapshot)
    state = original["state"]
    with closing(sqlite3.connect(snapshot.as_uri() + "?mode=ro", uri=True)) as src, db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("CREATE TABLE meta(revision INTEGER NOT NULL,fields TEXT NOT NULL)")
        db.execute("INSERT INTO meta VALUES (?,?)", (original["revision"], encode(list(state))))
        db.execute("""CREATE TABLE transactions(
            pos INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, owner TEXT NOT NULL,
            day TEXT NOT NULL, kind TEXT NOT NULL, cents INTEGER NOT NULL,
            note TEXT, body TEXT NOT NULL)""")
        db.execute("CREATE INDEX period ON transactions(owner, day)")
        for pos, row in enumerate(state["transactions"]):
            body = row.copy()
            note = body.pop("note", None)
            db.execute("INSERT INTO transactions VALUES (?,?,?,?,?,?,?,?)",
                       (pos, row["id"], row.get("owner","tomi"), row["date"], row["type"],
                        cents(row["amount"]), note, encode(body)))
        db.execute("CREATE TABLE receipt_items(receipt INTEGER,pos INTEGER,body TEXT,PRIMARY KEY(receipt,pos))")
        for table in LISTS:
            db.execute(f"CREATE TABLE {table}(pos INTEGER PRIMARY KEY,body TEXT NOT NULL)")
            for pos, row in enumerate(state.get(table, [])):
                if table == "receipts":
                    for idx, item in enumerate(row["tetelek"]):
                        db.execute("INSERT INTO receipt_items VALUES (?,?,?)", (pos,idx,encode(item)))
                    row = dict(row, tetelek=[])
                db.execute(f"INSERT INTO {table} VALUES (?,?)", (pos,encode(row)))
        db.execute("CREATE TABLE aliases(name TEXT PRIMARY KEY, alias TEXT NOT NULL)")
        db.executemany("INSERT INTO aliases VALUES (?,?)", state.get("bankAliases",{}).items())
        for table in AUX:
            columns = ("id INTEGER PRIMARY KEY,digest TEXT" if table == "legacy_import"
                       else "day TEXT PRIMARY KEY,tomi INTEGER,timi INTEGER")
            db.execute(f"CREATE TABLE {table}({columns})")
            rows = src.execute(f"SELECT * FROM {table} ORDER BY 1").fetchall()
            params = "?,?" if table == "legacy_import" else "?,?,?"
            db.executemany(f"INSERT INTO {table} VALUES ({params})", rows)
            if db.execute(f"SELECT * FROM {table} ORDER BY 1").fetchall() != rows:
                raise ValueError(table)
        if unpack(db) != original or db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise ValueError("Migration verification failed")
        check_totals(state, db)


def check_totals(state, db):
    for period in (4,7):
        expected = {}
        for row in state["transactions"]:
            key = row.get("owner","tomi"), row["date"][:period], row["type"]
            expected[key] = expected.get(key,0) + cents(row["amount"])
        actual = {(o,d,k):v for o,d,k,v in db.execute(
            "SELECT owner,substr(day,1,?),kind,sum(cents) FROM transactions GROUP BY 1,2,3", (period,))}
        if expected != actual:
            raise ValueError("Cash totals differ")


