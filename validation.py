"""Validation for saved and imported budget data."""
from datetime import date
from decimal import Decimal
import json

from categories import validate_catalog
from config import MAX_BYTES
from market_prices import validate_tracking
from splitwise_import import validate_rows


def valid_receipt_text(value):
    return isinstance(value, str) and bool(value.strip()) and len(value) <= 160


def validate(state):
    if not isinstance(state, dict) or set(state) - {"bankRows", "bankAliases", "bankRules", "splitwiseRows", "receipts"} not in ({"transactions", "assets"}, {"transactions", "assets", "categories"}):
        raise ValueError("A JSON-exportból hiányzik a tranzakciók vagy megtakarítások listája.")
    receipts = state.get("receipts", [])
    if not isinstance(receipts, list):
        raise ValueError("Érvénytelen nyugtalista.")
    for receipt in receipts:
        if (not isinstance(receipt, dict) or not valid_receipt_text(receipt.get("bolt"))
                or not isinstance(receipt.get("datum"), str)
                or date.fromisoformat(receipt["datum"]).isoformat() != receipt["datum"]
                or type(receipt.get("vegosszeg")) is not int
                or not isinstance(receipt.get("tetelek"), list) or not receipt["tetelek"]):
            raise ValueError("Érvénytelen nyugta.")
        for item in receipt["tetelek"]:
            if (not isinstance(item, dict) or not valid_receipt_text(item.get("nev"))
                    or not valid_receipt_text(item.get("kategoria")) or type(item.get("osszeg")) is not int
                    or abs(item["osszeg"]) > 10**12):
                raise ValueError("Érvénytelen nyugtatétel.")
        if sum(item["osszeg"] for item in receipt["tetelek"]) != receipt["vegosszeg"]:
            raise ValueError("A nyugta tételei eltérnek a végösszegtől.")
    validate_rows(state.get("splitwiseRows", []))
    aliases = state.get("bankAliases", {})
    rules = state.get("bankRules", [])
    if not isinstance(rules, list):
        raise ValueError("Érvénytelen szabálylista.")
    for rule in rules:
        if (not isinstance(rule, dict) or rule.get("owner") not in ("tomi", "timi")
                or not isinstance(rule.get("text"), str) or not rule["text"].strip() or len(rule["text"]) > 160
                or "cents" not in rule or (rule["cents"] is not None and
                    (type(rule["cents"]) is not int or not 0 < abs(rule["cents"]) <= 10**14))
                or not isinstance(rule.get("categoryId"), str) or not rule["categoryId"]):
            raise ValueError("Érvénytelen besorolási szabály.")
    if not isinstance(aliases, dict) or any(not isinstance(v, str) or not 1 <= len(v) <= 160 for v in aliases.values()):
        raise ValueError("Érvénytelen szolgáltatónév.")
    for collection, fields, minimum in (
        ("transactions", {"id", "type", "date", "category", "description"}, 0.01),
        ("assets", {"id", "name", "type", "date"}, 0),
    ):
        if not isinstance(state[collection], list):
            raise ValueError("Érvénytelen lista a mentésben.")
        ids = set()
        for row in state[collection]:
            if (
                not isinstance(row, dict)
                or not isinstance(row.get("note", ""), str) or len(row.get("note", "")) > 500
                or not fields.issubset(row)
                or any(not isinstance(row[key], str) or not row[key].strip() for key in fields)
                or type(row.get("amount")) not in ((int, float) if collection == "transactions" else (int,))
                or not minimum <= row["amount"] <= 10**12
                or Decimal(str(row["amount"])).as_tuple().exponent < -2
                or row.get("owner", "tomi") not in ("tomi", "timi")
                or row["id"] in ids
                or (collection == "transactions" and row["type"] not in ("expense", "income"))
            ):
                raise ValueError("Érvénytelen vagy ismétlődő tétel a mentésben.")
            if date.fromisoformat(row["date"]).isoformat() != row["date"]:
                raise ValueError("Érvénytelen dátum a mentésben.")
            if "subscription" in row and (
                collection != "transactions" or row["type"] != "expense"
                or row["subscription"] not in ("monthly", "annual")
            ):
                raise ValueError("Érvénytelen előfizetési gyakoriság.")
            if "monthlyReview" in row and (
                collection != "transactions" or row["monthlyReview"] not in ("confirmed", "dismissed")
            ):
                raise ValueError("Érvénytelen ismétlődési döntés.")
            if "allocation" in row:
                allocation = row["allocation"]
                if (collection != "transactions" or row["type"] != "expense"
                        or not isinstance(allocation, dict) or set(allocation) != {"start", "months"}
                        or not isinstance(allocation["start"], str) or type(allocation["months"]) is not int):
                    raise ValueError("Érvénytelen elhatárolás.")
                first = date.fromisoformat(allocation["start"] + "-01")
                remaining = (9999 - first.year) * 12 + 13 - first.month
                if first.isoformat()[:7] != allocation["start"] or not 1 <= allocation["months"] <= remaining:
                    raise ValueError("Érvénytelen elhatárolási időszak.")
            if collection == "assets":
                validate_tracking(row)
            ids.add(row["id"])
    seen = set()
    if not isinstance(state.get("bankRows", []), list):
        raise ValueError("Érvénytelen importnapló.")
    for row in state.get("bankRows", []):
        if (not isinstance(row, dict)
                or not isinstance(row.get("note", ""), str) or len(row.get("note", "")) > 500
                or any(not isinstance(row.get(k), str) for k in ("id", "date", "kind", "memo", "party"))
                or row["id"] in seen or type(row.get("cents")) is not int
                or row.get("owner") not in ("tomi", "timi")
                or row.get("decision") not in ("pending", "booked", "own", "skip", "existing", "discarded")
                or date.fromisoformat(row["date"]).isoformat() != row["date"]):
            raise ValueError("Érvénytelen importált sor.")
        seen.add(row["id"])
    if "categories" in state:
        validate_catalog(state)


def encode_state(state):
    validate(state)
    payload = json.dumps(state, ensure_ascii=False, allow_nan=False, sort_keys=True, separators=(",", ":"))
    if len(payload.encode("utf-8")) > MAX_BYTES - 64:
        raise ValueError("A mentés túl nagy.")
    return payload
