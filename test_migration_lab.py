import sqlite3
import unittest
from migration_lab import Conflict, edit_note, migrate, read_state, sample, sandbox, unpack


class MigrationTests(unittest.TestCase):
    def test_roundtrip(self):
        for state in ({"transactions":[],"assets":[]},sample(1800)):
            if state["transactions"]:
                state["transactions"][1]["allocation"] = {"start":"2025-07","months":3}
                state["transactions"][1]["note"] = ""
            with sandbox(state) as (source, snapshot, _, db):
                self.assertEqual(read_state(source),unpack(db))
                self.assertEqual(read_state(snapshot),unpack(db))
                with self.assertRaises(sqlite3.OperationalError):
                    migrate(snapshot, db)
                self.assertEqual(read_state(snapshot),unpack(db))

    def test_conflict_and_rollback(self):
        with sandbox(sample(10)) as (source,snapshot,_,db):
            before=read_state(source)
            edit_note(db,1,"tx-1","új")
            with self.assertRaises(Conflict):
                edit_note(db,1,"tx-1","elavult")
            with self.assertRaises(KeyError):
                edit_note(db,2,"missing","hibás")
            with self.assertRaises(ValueError):
                edit_note(db,2,"tx-1","x"*501)
            self.assertEqual(read_state(snapshot),before)
            self.assertEqual(read_state(source),before)
            before["state"]["transactions"][1]["note"]="új"
            before["revision"]=2
            self.assertEqual(unpack(db),before)
