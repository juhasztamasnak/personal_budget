"""HTTP tests use a fresh, disposable database and never touch user data."""
import http.client
import re
import threading
import unittest
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory

from database import initialize, read_state
from http_api import make_server, STATIC_ASSETS


class HttpSecurityTest(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.db = Path(directory.name).resolve() / "test.db"
        initialize(self.db)
        self.server = make_server(self.db, 0)
        self.thread = threading.Thread(target=self.server.serve_forever)
        self.thread.start()
        self.addCleanup(self.stop_server)

    def stop_server(self):
        self.server.shutdown()
        self.thread.join()
        self.server.server_close()

    def request(self, method, path, body=None, headers=None):
        with closing(http.client.HTTPConnection(*self.server.server_address, timeout=5)) as connection:
            connection.request(method, path, body=body, headers=headers or {})
            response = connection.getresponse()
            return response.status, dict(response.getheaders()), response.read()

    def test_external_assets_and_security_headers(self):
        status, headers, body = self.request("GET", "/")
        self.assertEqual(status, 200)
        self.assertEqual(headers["X-Frame-Options"], "DENY")
        self.assertEqual(headers["Referrer-Policy"], "no-referrer")
        self.assertIn("script-src 'self'", headers["Content-Security-Policy"])
        self.assertNotIn("<script>", body.decode("utf-8"))
        self.assertNotIn("<style>", body.decode("utf-8"))
        sources = re.findall(r'(?:src|href)="(/[^"]+)"', body.decode("utf-8"))
        self.assertCountEqual(sources, STATIC_ASSETS.keys())
        for source in sources:
            status, headers, data = self.request("GET", source)
            self.assertEqual(status, 200, source)
            self.assertEqual(headers["Content-Type"], STATIC_ASSETS[source])
            self.assertTrue(data)
        for path in ("/data/noctis.db", "/backups/noctis.db", "/server.py", "/schema.sql", "/.git/config", "/%2e%2e/database.py"):
            self.assertEqual(self.request("GET", path)[0], 404, path)

    def test_cross_origin_and_invalid_requests_do_not_write(self):
        valid_headers = {"Content-Type": "application/json"}
        before = read_state(self.db)
        for site in ("cross-site", "same-site"):
            headers = dict(valid_headers, **{"Sec-Fetch-Site": site})
            self.assertEqual(self.request("GET", "/api/state", headers=headers)[0], 403)
            self.assertEqual(self.request("POST", "/api/shutdown", "{}", headers)[0], 403)
            self.assertEqual(self.request("POST", "/api/savings-history", "{}", headers)[0], 403)
        self.assertEqual(self.request("PUT", "/api/state", headers={"Origin": "https://example.invalid"})[0], 403)
        self.assertEqual(self.request("PUT", "/api/state", headers=valid_headers)[0], 413)
        self.assertEqual(self.request("POST", "/unknown", headers=valid_headers)[0], 404)
        self.assertEqual(self.request("PUT", "/api/state", "{", valid_headers)[0], 400)
        self.assertEqual(self.request("POST", "/api/splitwise-preview/2026-12", b'"unclosed', {"Content-Type": "text/csv"})[0], 400)
        self.assertEqual(read_state(self.db), before)
        self.assertFalse(self.server.stopping)
