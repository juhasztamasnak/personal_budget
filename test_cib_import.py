import unittest

from cib_import import read_report, read_sheet


class ReportSheet:
    def __init__(self, entries):
        self.rows = [["Számla:"], ["teszt"], ["DÁTUM", "TRANZAKCIÓTÍPUS", "KÖZLEMÉNY", "ÖSSZEG", "DEVIZANEM"], *entries]
        self.nrows = len(self.rows)

    def row_values(self, index):
        return self.rows[index]

    def cell_value(self, row, column):
        return self.rows[row][column]


class CibImportTest(unittest.TestCase):
    def test_exact_amount_and_duplicate_occurrences(self):
        entry = ["2026.11.05", "DÍJ, KAMAT", "", -215.10, " HUF "]
        other = ["2026.11.06", "ÁTUTALÁS", "közlemény", 100, "HUF"]
        rows = read_sheet(ReportSheet([entry, other, entry]), 0)
        self.assertEqual(rows[0]["cents"], -21510)
        self.assertNotEqual(rows[0]["id"], rows[2]["id"])
        reordered = read_sheet(ReportSheet([other, entry, entry]), 0)
        self.assertEqual({r["id"] for r in rows}, {r["id"] for r in reordered})

    def test_unrecognized_report_fails_before_import(self):
        with self.assertRaises(ValueError):
            read_report(b"not an Excel report")
        with self.assertRaises(ValueError):
            read_sheet(ReportSheet([["2026.11.05", "ÁTUTALÁS", "", 100, "EUR"]]), 0)
