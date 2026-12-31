import http.client
from email.message import Message
import shutil
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import json
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

import server as app
import db_backup
import http_api
from categories import with_categories
from database import Conflict, import_export, import_legacy, initialize, read_state, save_state
from db_backup import backup
from http_api import make_server
from validation import encode_state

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

    def test_subscription_round_trip(self):
        state = with_categories(EXAMPLE)
        initialize(self.db)
        row = state["transactions"][0]
        for i, cycle in enumerate(("monthly", "annual")):
            row["subscription"] = cycle
            save_state(self.db, i, state)
            self.assertEqual(read_state(self.db)["state"], state)
        for cycle in ("weekly", False, None):
            row["subscription"] = cycle
            with self.assertRaises(ValueError):
                save_state(self.db, 2, state)
        row["subscription"] = "monthly"
        row["type"] = "income"
        with self.assertRaises(ValueError):
            save_state(self.db, 2, state)

    def test_monthly_review_round_trip(self):
        state = with_categories(EXAMPLE)
        initialize(self.db)
        for i, decision in enumerate(("confirmed", "dismissed")):
            state["transactions"][0]["monthlyReview"] = decision
            save_state(self.db, i, state)
            self.assertEqual(read_state(self.db)["state"], state)
        state["transactions"][0]["monthlyReview"] = "automatic"
        with self.assertRaises(ValueError):
            save_state(self.db, 2, state)

    def test_allocation_round_trip_and_validation(self):
        state = with_categories(EXAMPLE)
        row = state["transactions"][0]
        row.update(amount=60000, allocation={"start": "2026-12", "months": 4})
        initialize(self.db)
        save_state(self.db, 0, state)
        source = self.root / "export.json"
        source.write_text(json.dumps(read_state(self.db)["state"]), encoding="utf-8")
        restored = self.root / "restore.db"
        import_export(restored, source)
        self.assertEqual(read_state(restored)["state"], state)
        self.assertEqual(read_state(backup(self.db, self.root)), read_state(restored))
        for start, months in [("2026-13", 4), ("2026-12", 0), ("9999-12", 2), ("2026-12", True)]:
            row["allocation"] = {"start": start, "months": months}
            with self.subTest(start=start, months=months), self.assertRaises(ValueError):
                save_state(self.db, 1, state)
        self.assertEqual(read_state(self.db), read_state(restored))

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

    def test_category_migration_reassignment_and_restore(self):
        initialize(self.db)
        save_state(self.db, 0, EXAMPLE)
        state = with_categories(read_state(self.db)["state"])
        original = state["transactions"][0]
        parent = next(c for c in state["categories"] if c["id"] == original["categoryId"])
        self.assertEqual(parent["name"], original["category"])
        child = dict(parent, id="dairy", name="Tejtermék", parent=parent["id"], color="#003399")
        state["categories"].append(child)
        state["transactions"] = [dict(original, categoryId="dairy", category=child["name"])]
        parent["archived"] = True
        save_state(self.db, 1, state)
        self.assertEqual(read_state(self.db)["state"], state)
        self.assertEqual(state["transactions"][0]["amount"], EXAMPLE["transactions"][0]["amount"])
        with self.assertRaises(Conflict):
            save_state(self.db, 2, EXAMPLE)
        with self.assertRaises(Conflict):
            save_state(self.db, 1, dict(state, transactions=[]))
        export = self.root / "categories.json"
        export.write_text(json.dumps(state), encoding="utf-8")
        restored = self.root / "restored.db"
        self.assertTrue(import_export(restored, export))
        self.assertEqual(read_state(restored)["state"], state)
        self.assertFalse(import_export(restored, export))

    def test_invalid_hierarchy_and_references_are_atomic(self):
        initialize(self.db)
        state = with_categories(EXAMPLE)
        save_state(self.db, 0, state)
        before = read_state(self.db)
        for mutation in ("cycle", "cross_type", "unknown", "invalid_color"):
            invalid = json.loads(json.dumps(state))
            category = invalid["categories"][0]
            if mutation == "cycle":
                category["parent"] = category["id"]
            elif mutation == "cross_type":
                category["parent"] = invalid["categories"][-1]["id"]
            elif mutation == "unknown":
                invalid["transactions"][0]["categoryId"] = "missing"
            else:
                category["color"] = "not-a-color"
            with self.subTest(mutation=mutation), self.assertRaises(ValueError):
                save_state(self.db, 1, invalid)
            self.assertEqual(read_state(self.db), before)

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
            with patch.object(db_backup, "backup", side_effect=snapshot), patch(
                "sys.argv", ["server.py", "serve", "--open-browser"]
            ), patch.object(app.webbrowser, "open", return_value=True) as browser:
                app.main()
            browser.assert_called_once_with("http://127.0.0.1:8001/")
        copies = [read_state(path) for path in (self.root / "backups").glob("*/noctis.db")]
        self.assertCountEqual(copies, [
            {"revision": 1, "state": EXAMPLE},
            {"revision": 2, "state": updated},
        ])

    def test_session_backup_shutdown_and_restore(self):
        initialize(self.db)
        with make_server(self.db, 0) as server:
            server.backup_dir = self.root / "backups"
            handler = object.__new__(http_api.Handler)
            handler.server = server
            handler.headers = Message()
            handler.headers["Host"] = f"127.0.0.1:{server.server_port}"
            handler.headers["Content-Type"] = "application/json"
            replies = []
            handler.send_json = lambda status, data: replies.append((status, data))
            handler.path = "/api/backup"
            handler.do_POST()
            self.assertEqual(replies[-1][0], 200)
            first = Path(replies[-1][1]["backup"])
            self.assertEqual(read_state(first)["revision"], 0)

            save_state(self.db, 0, EXAMPLE)
            handler.path = "/api/shutdown"
            with patch.object(server, "shutdown") as stop:
                with patch.object(http_api, "backup", side_effect=OSError("disk full")):
                    handler.do_POST()
                self.assertEqual(replies[-1][0], 500)
                self.assertFalse(server.stopping)
                stop.assert_not_called()
                handler.do_POST()
                stop.assert_called_once()
            self.assertEqual(replies[-1][0], 200)
            restored = self.root / "restored.db"
            shutil.copyfile(replies[-1][1]["backup"], restored)
            initialize(restored)
            self.assertEqual(read_state(restored), {"revision": 1, "state": EXAMPLE})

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
