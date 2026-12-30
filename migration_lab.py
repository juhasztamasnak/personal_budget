"""N01: isolated storage experiment. No production routes or file arguments."""
from contextlib import closing, contextmanager
from datetime import date, timedelta
from decimal import Decimal
import json
from pathlib import Path
import sqlite3
from statistics import median
from tempfile import TemporaryDirectory
from time import perf_counter

from categories import with_categories
from database import Conflict, initialize, read_state, save_state
from db_backup import backup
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


def edit_note(db, revision, key, note):
    if type(revision) is not int or not isinstance(note,str) or len(note)>500:
        raise ValueError("Invalid change")
    with db:
        if db.execute("UPDATE meta SET revision=revision+1 WHERE revision=?", (revision,)).rowcount != 1:
            raise Conflict()
        if db.execute("UPDATE transactions SET note=? WHERE id=?", (note,key)).rowcount != 1:
            raise KeyError(key)


def sample(count):
    rows = []
    for i in range(count):
        income = i%11 == 0
        rows.append(dict(id=f"tx-{i}", owner="tomi" if i%2 else "timi",
                         date=str(date(2022,1,1)+timedelta(days=i%1461)),
                         type="income" if income else "expense",
                         category="Fizetés" if income else "Élelmiszer",
                         description=f"Próba {i}", amount=(10001+i%77891)/100))
    return with_categories(dict(transactions=rows, assets=[
        dict(id="asset",name="Teszt",type="cash",date="2025-01-02",amount=12345,owner="timi")],
        receipts=[dict(bolt="Bolt",datum="2025-01-02",vegosszeg=280,tetelek=[
            dict(nev="Alma",kategoria="Gyümölcs",osszeg=300),dict(nev="Kupon",kategoria="Egyéb",osszeg=-20)])],
        bankAliases={"abc":"Bolt"}, bankRules=[],bankRows=[
            dict(id="bank1",owner="tomi",date="2025-01-02",kind="card",memo="teszt",party="Bolt",
                 cents=-28000,decision="booked")],
        splitwiseRows=[dict(id="split1",date="2025-01-02",description="Közös",category="Bolt",
                            payer="tomi",payment=False,cents=28000,otherCents=14000,links={"tomi":"bank1"})]))


@contextmanager
def sandbox(state):
    with TemporaryDirectory(prefix="noctis-n01-") as tmp:
        root = Path(tmp).resolve()
        source = root/"dummy.db"
        initialize(source)
        save_state(source,0,state)
        snapshot = backup(source,root/"snapshot")
        target = root/"rows.db"
        with closing(sqlite3.connect(target)) as db:
            migrate(snapshot,db)
            yield source, snapshot, target, db


def benchmark(n, repeats=7):
    state = sample(n)
    full, patch = [], []
    with sandbox(state) as (source, snapshot, target, db):
        for rev in range(1,repeats+2):
            row = state["transactions"][n//2]
            row["note"] = f"Próba {rev}"
            start = perf_counter()
            save_state(source,rev,state)
            full.append((perf_counter()-start)*1000)
            start = perf_counter()
            edit_note(db,rev,row["id"],row["note"])
            patch.append((perf_counter()-start)*1000)
        if unpack(db) != read_state(source):
            raise ValueError("Edits differ")
        return dict(rows=n,full_ms=round(median(full[1:]),3),note_ms=round(median(patch[1:]),3),
                    full_bytes=source.stat().st_size,prototype_bytes=target.stat().st_size)


if __name__ == "__main__":
    for size in (100,1000,10000):
        print(json.dumps(benchmark(size)))
