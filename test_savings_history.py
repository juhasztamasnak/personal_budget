import http.client
import json
import threading
import unittest
from contextlib import closing
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from database import (Conflict, initialize, save_state, connect,
                      record_savings_snapshot, savings_history)
from db_backup import backup
from http_api import make_server


def asset(id, amount, owner="tomi"):
    return {"id":id,"name":id,"type":"Bankszámla","amount":amount,"date":"2026-12-01","owner":owner}


class SavingsHistoryTests(unittest.TestCase):
    def setUp(self):
        directory=TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root=Path(directory.name).resolve()
        self.db=self.root/"test.db"
        initialize(self.db)

    def test_daily_upsert_and_profiles(self):
        with closing(connect(self.db)) as db, db:
            self.assertFalse(record_savings_snapshot(db,[],"2026-12-01"))
            self.assertTrue(record_savings_snapshot(db,[asset("a",100),asset("b",200,"timi")],"2026-12-01"))
            self.assertTrue(record_savings_snapshot(db,[asset("a",150),asset("b",200,"timi")],"2026-12-01"))
            self.assertFalse(record_savings_snapshot(db,[asset("a",150),asset("b",200,"timi")],"2026-12-01"))
            record_savings_snapshot(db,[asset("a",140),asset("b",220,"timi")],"2026-12-03")
            self.assertEqual(db.execute("SELECT * FROM savings_history ORDER BY day").fetchall(),
                             [("2026-12-01",150,200),("2026-12-03",140,220)])

    def test_save_rollback_and_backup(self):
        data={"transactions":[],"assets":[asset("a",100)]}
        save_state(self.db,0,data)
        with self.assertRaises(Conflict):
            save_state(self.db,0,{"transactions":[],"assets":[asset("a",500)]})
        rows,changed=savings_history(self.db)
        self.assertFalse(changed)
        self.assertEqual(rows,[{"day":date.today().isoformat(),"tomi":100,"timi":0}])
        save_state(self.db,1,{"transactions":[],"assets":[]})
        self.assertEqual(savings_history(self.db)[0][0]["tomi"],0)
        copy=backup(self.db,self.root/"backups")
        self.assertEqual(savings_history(copy),savings_history(self.db))

    def test_api_records_open_day_and_serves_script(self):
        save_state(self.db,0,{"transactions":[],"assets":[asset("a",500)]})
        with closing(connect(self.db)) as db, db:
            db.execute("DELETE FROM savings_history")
        with make_server(self.db,0) as server:
            thread=threading.Thread(target=server.serve_forever,daemon=True)
            thread.start()
            try:
                c=http.client.HTTPConnection("127.0.0.1",server.server_port,timeout=5)
                c.request("POST","/api/savings-history","{}",{"Content-Type":"application/json"})
                result=c.getresponse()
                self.assertEqual(result.status,200)
                self.assertEqual(json.loads(result.read())["history"][0]["tomi"],500)
                self.assertTrue(server.history_dirty)
                c.request("GET","/savings-history.js")
                result=c.getresponse()
                self.assertEqual(result.status,200)
                self.assertIn(b"portfolioPoints",result.read())
                c.close()
            finally:
                server.shutdown()
                thread.join(timeout=3)

if __name__=="__main__": unittest.main()
