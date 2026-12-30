"""N01: isolated storage experiment. No production routes or file arguments."""
from contextlib import closing, contextmanager
from datetime import date, timedelta
import json
from pathlib import Path
import sqlite3
from statistics import median
from tempfile import TemporaryDirectory
from time import perf_counter

from categories import with_categories
from database import Conflict, initialize, read_state, save_state
from db_backup import backup
from row_schema import migrate, unpack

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
