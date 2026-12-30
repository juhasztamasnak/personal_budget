import http.client
import json
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

from database import Conflict, initialize, read_state, save_state
from db_backup import backup
from http_api import make_server
from migration_lab import sample
from validation import encode_state
import row_store as store


class Rows(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.old = self.root / "source.db"
        self.path = self.root / "rows.db"
        initialize(self.old)
        self.state = sample(10)
        save_state(self.old,0,self.state)
        store.prepare(self.old,self.path,self.root/"snapshots")

    def test_patch_reopen_backup_conflict(self):
        row = dict(self.state["transactions"][1],amount=567.89,owner="tomi",note="Árvíz")
        change = {"transactions":{"length":10,"rows":[[1,row]]}}
        with patch.object(store,"unpack",side_effect=AssertionError("full read")):
            self.assertEqual(store.write(self.path,1,change,delta=True),2)
        with self.assertRaises(Conflict):
            store.write(self.path,1,change,delta=True)
        with self.assertRaises(ValueError):
            store.write(self.path,2,{"transactions":{"length":10,"rows":[[1,dict(row,amount=-1)]]}},delta=True)
        store.prepare(self.old,self.path,self.root/"snapshots")
        self.assertEqual(read_state(self.old)["state"],self.state)
        self.state["transactions"][1]=row
        self.assertEqual(store.read(backup(self.path,self.root/"copies")),dict(revision=2,state=self.state))

    def test_compound_edit_atomicity(self):
        rows = self.state["transactions"]
        changes = dict(transactions=dict(length=9,rows=[[0,rows[1]],[1,rows[0]]]),
                       receipts=dict(length=0,rows=[]),bankAliases={"cart":"Bolt"},
                       assets=dict(length=1,rows=[[0,dict(self.state["assets"][0],amount=34)]]))
        store.write(self.path,1,changes,delta=True)
        before = store.read(self.path)
        self.assertEqual(before["state"]["transactions"],[rows[1],rows[0]]+rows[2:9])
        self.assertEqual(before["state"]["receipts"],[])
        self.assertEqual(store.history(self.path)[0][-1]["timi"],34)
        for bad in [dict(length=10**9,rows=[]),dict(length=9,rows=[[0,rows[0]]]),dict(length=9,rows=[[-1,rows[0]]])]:
            with self.assertRaises(ValueError):
                store.write(self.path,2,{"transactions":bad},delta=True)
            self.assertEqual(store.read(self.path),before)

    def test_import_idempotence(self):
        old = self.root/"empty.db"
        initialize(old)
        new = self.root/"new.db"
        store.prepare(old,new,self.root/"snapshots")
        payload = encode_state(self.state)
        self.assertTrue(store.import_legacy(new,payload))
        self.assertFalse(store.import_legacy(new,payload))
        self.assertEqual(store.read(new)["state"],self.state)

    def test_loopback(self):
        with make_server(self.path,0) as srv:
            srv.rows=True
            srv.backup_dir=self.root/"backup"
            worker=threading.Thread(target=srv.serve_forever,daemon=True)
            worker.start()
            def call(method,url,body=None):
                con=http.client.HTTPConnection("127.0.0.1",srv.server_port,timeout=4)
                try:
                    con.request(method,url,json.dumps(body) if body else None,{"Content-Type":"application/json"})
                    r=con.getresponse()
                    return r.status,json.loads(r.read())
                finally:
                    con.close()
            try:
                self.assertTrue(call("GET","/api/catalog-state")[1]["rowStorage"])
                change=dict(revision=1,changes=dict(receipts=dict(length=0,rows=[])))
                self.assertEqual(call("PUT","/api/state",change),(200,{"revision":2}))
                self.assertEqual(call("PUT","/api/state",change)[0],409)
                self.assertEqual(call("GET","/api/state")[1]["state"]["receipts"],[])
                self.assertEqual(call("POST","/api/backup")[0],200)
                def recover(**data):
                    return call("POST","/api/recovery",data)
                status,listing = recover(action="list")
                self.assertEqual(status,200)
                name=listing["items"][0]["id"]
                status,detail=recover(action="preview",id=name)
                self.assertEqual(status,200)
                req=dict(action="restore",id=name,token=detail["token"],confirm=True,revision=2)
                self.assertEqual(recover(**dict(req,confirm=False))[0],400)
                self.assertEqual(recover(**req)[0],200)
                self.assertEqual(recover(**req)[0],409)
                self.assertEqual(call("GET","/api/state")[1]["revision"],3)
            finally:
                srv.shutdown()
                worker.join()
