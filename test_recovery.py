from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from database import initialize, save_state, read_state, Conflict
from db_backup import backup
from migration_lab import sample
import row_store
import recovery as r


class Recovery(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.db = self.root/"budget.db"
        initialize(self.db)
        save_state(self.db, 0, sample(6))
        self.server = SimpleNamespace(database=self.db, rows=False, backup_dir=self.root/"copies")

    def snapshot(self):
        path = backup(self.server.database, self.server.backup_dir)
        request = dict(action="preview", id=path.parent.name)
        preview = r.recover(self.server, request)
        self.assertEqual(preview["transactions"], 6)
        request.update(action="restore", token=preview["token"], confirm=True, revision=2)
        return path, request

    def roundtrip(self, read, save):
        path, req = self.snapshot()
        db = self.server.database
        save(db, 1, sample(3))
        with self.assertRaises(Conflict):
            r.recover(self.server, dict(req, revision=1))
        with self.assertRaises(ValueError):
            r.recover(self.server, dict(req, token="changed"))
        with patch.object(r, "backup", side_effect=OSError("disk full")), self.assertRaises(OSError):
            r.recover(self.server, req)
        self.assertEqual(read(db)["state"], sample(3))
        result = r.recover(self.server, req)
        self.assertEqual(read(db), dict(revision=3, state=sample(6)))
        safety = self.server.backup_dir/result["safety"]/"noctis.db"
        self.assertEqual(read(safety)["state"], sample(3))
        self.assertEqual(read(path)["revision"], 1)
        with self.assertRaises(Conflict):
            r.recover(self.server, req)

    def test_default(self):
        self.roundtrip(read_state, save_state)

    def test_rows(self):
        self.server.database = self.root/"rows.db"
        self.server.rows = True
        row_store.prepare(self.db, self.server.database, self.root/"seed")
        self.roundtrip(row_store.read, row_store.write)

    def test_invalid(self):
        path, req = self.snapshot()
        with self.assertRaises(ValueError):
            r.recover(self.server, dict(req,id="../copies/"+req["id"]))
        path.write_bytes(b"bad")
        with self.assertRaises(r.BAD):
            r.recover(self.server, dict(req,revision=1))
        self.assertEqual(read_state(self.db)["revision"], 1)
        self.snapshot()

    def test_retention(self):
        root = self.server.backup_dir
        manual, _ = self.snapshot()
        protected = backup(self.db, root)
        (protected.parent/"safety").touch()
        for _ in range(7):
            r.automatic(backup(self.db,root),False)
        self.assertEqual(len(r.entries(root)),9)
        r.configure(root, 5)
        r.automatic(backup(self.db,root),False)
        self.assertEqual(len(r.entries(root)),7)
        self.assertTrue(manual.exists() and protected.exists())
