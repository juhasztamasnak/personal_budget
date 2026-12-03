"""Read a CIB HUF transaction report without opening Excel."""
from collections import Counter
from datetime import date
from decimal import Decimal
from hashlib import sha256
import io
import json
import re

from vendor import xlrd


def digest(values):
    return sha256(json.dumps(values, ensure_ascii=False).encode()).hexdigest()


def read_report(raw):
    if not raw.startswith(bytes.fromhex("D0CF11E0A1B11AE1")):
        raise ValueError("A CIB eredeti .xls tranzakciós jelentését válaszd ki.")
    try:
        book = xlrd.open_workbook(file_contents=raw, logfile=io.StringIO(), on_demand=True)
        try:
            return read_sheet(book.sheet_by_index(0), book.datemode)
        finally:
            book.release_resources()
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError("Az XLS munkafüzet nem olvasható.") from exc


def read_sheet(sheet, datemode):
    header = ["DÁTUM", "TRANZAKCIÓTÍPUS", "KÖZLEMÉNY", "ÖSSZEG", "DEVIZANEM"]
    account = ""
    rows = []
    counts = Counter()
    started = False
    for i in range(sheet.nrows):
        cells = sheet.row_values(i)
        if not started:
            if "Számla:" in cells and i + 1 < sheet.nrows:
                account = str(sheet.cell_value(i + 1, cells.index("Számla:"))).strip()
            started = [str(x).strip() for x in cells[:5]] == header
            continue
        if not any(str(v).strip() for v in cells):
            continue
        when, kind, memo, amount, unit = cells[:5]
        try:
            day = (xlrd.xldate_as_datetime(when, datemode).date() if isinstance(when, float)
                   else date.fromisoformat(str(when).strip(".").replace(".", "-")))
            cents = Decimal(str(amount)) * 100
            if not account or str(unit).strip() != "HUF" or not kind or not cents or cents != int(cents):
                raise ValueError()
        except (ValueError, ArithmeticError, OverflowError) as exc:
            raise ValueError(f"A(z) {i+1}. sor nem értelmezhető HUF-tranzakcióként.") from exc
        memo = "\n".join(line.strip() for line in str(memo).splitlines()).strip()
        base = digest([account, day.isoformat(), kind, memo, int(cents)])
        counts[base] += 1
        party = re.match(r"^(\d{8}-\d{8}(?:-\d{8})?)(?:\s|$)", memo)
        rows.append(dict(id=f"{base}-{counts[base]}", date=day.isoformat(), kind=kind,
                         memo=memo, cents=int(cents), party=digest(party[1]) if party else ""))
    if not rows:
        raise ValueError("A jelentésben nem található a CIB fejléc vagy feldolgozható tétel.")
    return rows
