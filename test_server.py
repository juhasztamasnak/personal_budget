import http.client
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import json
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

import server as app
from server import (
    Conflict, backup, encode_state, import_export, import_legacy, initialize,
    make_server, read_state, save_state,
)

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
        self.assertTrue(import_export(self.db, source))
        self.assertEqual(read_state(self.db), {"revision": 1, "state": EXAMPLE})
        self.assertFalse(import_export(self.db, source))
        revised = {"transactions": [], "assets": EXAMPLE["assets"]}
        save_state(self.db, 1, revised)
        self.assertFalse(import_export(self.db, source))
        source.write_text(json.dumps(revised), encoding="utf-8")
        with self.assertRaises(Conflict):
            import_export(self.db, source)
        self.assertEqual(read_state(self.db), {"revision": 2, "state": revised})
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

    def test_concurrent_imports_only_write_once(self):
        initialize(self.db)
        payload = encode_state(EXAMPLE)
        with ThreadPoolExecutor(max_workers=2) as workers:
            results = list(workers.map(import_legacy, [self.db, self.db], [payload, payload]))
        self.assertCountEqual(results, [True, False])
        self.assertEqual(read_state(self.db), {"revision": 1, "state": EXAMPLE})

    def test_used_database_stays_protected_even_after_all_rows_deleted(self):
        initialize(self.db)
        empty = {"transactions": [], "assets": []}
        save_state(self.db, 0, EXAMPLE)
        save_state(self.db, 1, empty)
        with self.assertRaises(Conflict):
            import_legacy(self.db, encode_state(EXAMPLE))
        self.assertEqual(read_state(self.db), {"revision": 2, "state": empty})

    def test_server_lifecycle_backs_up_existing_and_updated_data(self):
        initialize(self.db)
        save_state(self.db, 0, EXAMPLE)
        updated = {"transactions": [], "assets": EXAMPLE["assets"]}
        with patch.object(app, "DATABASE", self.db), patch.object(app, "make_server") as factory:
            local = factory.return_value.__enter__.return_value
            local.server_port = 8001

            def serve():
                save_state(self.db, 1, updated)
                raise KeyboardInterrupt

            def snapshot(path, directory):
                return backup(path, self.root / directory.name)

            local.serve_forever.side_effect = serve
            with patch.object(app, "backup", side_effect=snapshot), patch(
                "sys.argv", ["server.py", "serve", "--open-browser"]
            ), patch.object(app.webbrowser, "open", return_value=True) as browser:
                app.main()
            browser.assert_called_once_with("http://127.0.0.1:8001/")
        copies = [read_state(path) for path in (self.root / "backups").glob("*/noctis.db")]
        self.assertCountEqual(copies, [
            {"revision": 1, "state": EXAMPLE},
            {"revision": 2, "state": updated},
        ])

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
                self.assertEqual(request("POST", "/api/migrate", json.dumps(EXAMPLE), headers)[0], 409)
                self.assertEqual(json.loads(request("GET", "/api/state")[1])["state"], EXAMPLE)
            finally:
                server.shutdown()
                worker.join()
        initialize(self.db)
        self.assertEqual(read_state(self.db), {"revision": 1, "state": EXAMPLE})

    def test_browser_migration_api(self):
        initialize(self.db)
        with make_server(self.db, 0) as server:
            worker = threading.Thread(target=server.serve_forever)
            worker.start()
            try:
                def migrate(state, origin):
                    with closing(http.client.HTTPConnection(*server.server_address, timeout=5)) as conn:
                        conn.request("POST", "/api/migrate", json.dumps(state), {
                            "Content-Type": "application/json", "Origin": origin,
                        })
                        response = conn.getresponse()
                        return response.status, json.loads(response.read())

                origin = f"http://127.0.0.1:{server.server_port}"
                self.assertEqual(migrate(EXAMPLE, "https://other.test")[0], 403)
                self.assertEqual(migrate({}, origin)[0], 400)
                self.assertEqual(read_state(self.db)["revision"], 0)
                self.assertEqual(migrate(EXAMPLE, origin), (200, {"imported": True}))
                self.assertEqual(migrate(EXAMPLE, origin), (200, {"imported": False}))
                self.assertEqual(read_state(self.db), {"revision": 1, "state": EXAMPLE})
            finally:
                server.shutdown()
                worker.join()
