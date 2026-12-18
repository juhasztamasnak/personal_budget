"""Read the two-person HUF group export. Member columns are net balances."""
import csv
import hashlib
import io
import json
import re
from collections import Counter
from datetime import date
from decimal import Decimal, InvalidOperation


def cents(value):
    try:
        number = Decimal(value) * 100
        if not number.is_finite() or abs(number) > 10**14 or number != number.to_integral_value():
            raise ValueError()
        return int(number)
    except (InvalidOperation, ValueError, TypeError):
        raise ValueError("Érvénytelen összeg a Splitwise-exportban.") from None


def read_splitwise(raw, month):
    if not re.fullmatch(r"[0-9]{4}-(0[1-9]|1[0-2])", month):
        raise ValueError("Válassz hónapot.")
    reader = csv.DictReader(io.StringIO(raw.decode("utf-8-sig"), newline=""), strict=True)
    members = {"Timi": "timi", "Tamas Juhasz": "tomi"}
    expected = {"Date", "Description", "Category", "Cost", "Currency", *members}
    try:
        fields = reader.fieldnames or []
    except csv.Error as exc:
        raise ValueError("Sérült CSV-fájl.") from exc
    if set(fields) != expected or len(fields) != len(expected):
        raise ValueError("A Tomi–Timi csoport kétszemélyes Splitwise CSV-exportja szükséges.")
    rows, counts = [], Counter()
    try:
        for record in reader:
            day = record["Date"] or ""
            if not day.startswith(month + "-"):
                continue
            if (record["Description"] or "").strip().lower() == "total balance":
                continue
            date.fromisoformat(day)
            if record["Currency"] != "HUF":
                raise ValueError(f"{day}: csak HUF-tételek támogatottak.")
            amount = cents(record["Cost"])
            timi, tomi = (cents(record[name]) for name in members)
            if not (amount > 0 and timi == -tomi and 0 < abs(timi) <= amount):
                raise ValueError(f"{day}: a fizető fél vagy a megosztás nem állapítható meg.")
            payment = record["Category"] == "Payment"
            if payment and abs(timi) != amount:
                raise ValueError(f"{day}: hibás elszámolási összeg.")
            row = dict(date=day, description=record["Description"], category=record["Category"],
                       cents=amount, payer="timi" if timi > 0 else "tomi", payment=payment,
                       otherCents=abs(timi), links={})
            key = json.dumps(row, sort_keys=True)
            counts[key] += 1
            row["id"] = hashlib.sha256(f"{key}/{counts[key]}".encode()).hexdigest()
            rows.append(row)
    except csv.Error as exc:
        raise ValueError("Sérült CSV-fájl.") from exc
    validate_rows(rows)
    return rows


def validate_rows(rows):
    if not isinstance(rows, list):
        raise ValueError("Érvénytelen Splitwise-lista.")
    seen, linked = set(), set()
    for r in rows:
        if (not isinstance(r, dict) or any(not isinstance(r.get(k), str) or not r[k].strip()
                for k in ("id", "date", "description", "category"))
                or r["id"] in seen or date.fromisoformat(r["date"]).isoformat() != r["date"]
                or r.get("payer") not in ("timi", "tomi") or type(r.get("payment")) is not bool
                or type(r.get("cents")) is not int or type(r.get("otherCents")) is not int
                or not 0 < r["otherCents"] <= r["cents"] <= 10**14
                or (r["payment"] and r["otherCents"] != r["cents"])
                or not isinstance(r.get("links"), dict)):
            raise ValueError("Érvénytelen Splitwise-tétel.")
        seen.add(r["id"])
        for owner, bank_id in r["links"].items():
            if (owner not in ("tomi", "timi") or (not r["payment"] and owner != r["payer"])
                    or not isinstance(bank_id, str) or not bank_id or bank_id in linked):
                raise ValueError("Érvénytelen vagy ismételt banki párosítás.")
            linked.add(bank_id)
