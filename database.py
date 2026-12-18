"""SQLite persistence, optimistic revisions and legacy imports."""
from contextlib import closing
from datetime import date
from hashlib import sha256
import json
import sqlite3

from config import ROOT, MAX_BYTES
from validation import encode_state, validate


class Conflict(Exception):
    pass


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
