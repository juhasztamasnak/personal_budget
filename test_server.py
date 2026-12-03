import http.client
import json
from pathlib import Path
import tempfile
import threading
import unittest

from server import backup, Conflict, import_export, initialize, make_server, read_state

EXAMPLE = {
    "transactions": [
        dict(id="tx-1", type="expense", date="2026-12-03", category="Élelmiszer",
             description="Ebéd", amount=1700),
    ],
    "assets": [
        dict(id="asset-1", type="Bankszámla", date="2026-12-03", name="Tartalék", amount=0),
    ],
}


class NoctisTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve()
        self.db = self.root / "noctis.db"

    def test_import_backup_and_no_overwrite(self):
        source = self.root / "old.json"
        source.write_text(json.dumps(EXAMPLE, ensure_ascii=False), encoding="utf-8-sig")
        import_export(self.db, source)
        self.assertEqual(read_state(self.db), {"revision": 1, "state": EXAMPLE})
        with self.assertRaises(Conflict):
            import_export(self.db, source)
        first = backup(self.db, self.root / "backups")
        second = backup(self.db, self.root / "backups")
        self.assertNotEqual(first, second)
        self.assertEqual(read_state(first), read_state(self.db))

    def test_invalid_export_does_not_create_database(self):
        source = self.root / "invalid.json"
        source.write_text('{"transactions":[{}],"assets":[]}', encoding="utf-8")
        with self.assertRaises(ValueError):
            import_export(self.db, source)
        self.assertFalse(self.db.exists())

    def test_http_and_persistence(self):
        initialize(self.db)
        with make_server(self.db, 0) as server:
            self.assertEqual(server.server_address[0], "127.0.0.1")
            worker = threading.Thread(target=server.serve_forever)
            worker.start()
            try:
                def request(method, path, body=None, headers=None):
                    conn = http.client.HTTPConnection(*server.server_address, timeout=5)
                    try:
                        conn.request(method, path, body, headers or {})
                        result = conn.getresponse()
                        return result.status, result.read()
                    finally:
                        conn.close()

                self.assertIn(b"NOCTIS", request("GET", "/")[1])
                self.assertEqual(request("GET", "/data/noctis.db")[0], 404)
                self.assertEqual(request("GET", "/api/state", headers={"Host": "other.test"})[0], 403)
                self.assertEqual(json.loads(request("GET", "/api/state")[1])["revision"], 0)
                data = json.dumps({"revision": 0, "state": EXAMPLE})
                headers = {"Content-Type": "application/json"}
                self.assertEqual(request("PUT", "/api/state", data, {
                    **headers, "Origin": "https://other.test"
                })[0], 403)
                self.assertEqual(request("PUT", "/api/state", data)[0], 415)
                self.assertEqual(request("PUT", "/api/state", "{}", headers)[0], 400)
                self.assertEqual(request("PUT", "/api/state", data, headers)[0], 200)
                self.assertEqual(request("PUT", "/api/state", data, headers)[0], 409)
                self.assertEqual(json.loads(request("GET", "/api/state")[1])["state"], EXAMPLE)
            finally:
                server.shutdown()
                worker.join()
        initialize(self.db)
        self.assertEqual(read_state(self.db), {"revision": 1, "state": EXAMPLE})
