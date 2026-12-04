import unittest
from splitwise_import import read_splitwise

class SplitwiseTest(unittest.TestCase):
    def test_month_shares_settlement_and_identity(self):
        header = "Date,Description,Category,Cost,Currency,Timi,Tamas Juhasz\n"
        expense = '2026-11-02,"Bolt, piac",Groceries,11,HUF,-5.50,5.50\n'
        payment = '2026-11-03,Timi paid Tomi,Payment,100,HUF,100,-100\n'
        raw = (header + expense.replace("-11-", "-10-") + expense * 2 + payment).encode()
        rows = read_splitwise(raw, "2026-11")
        self.assertEqual(len(rows), 3)
        self.assertEqual(len({r["id"] for r in rows}), 3)
        self.assertEqual(rows, read_splitwise(raw, "2026-11"))
        self.assertEqual((rows[0]["payer"], rows[0]["otherCents"]), ("tomi", 550))
        self.assertTrue(rows[2]["payment"])
        self.assertEqual(rows[2]["payer"], "timi")
