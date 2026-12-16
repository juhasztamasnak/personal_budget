"""Daily close quotes and HUF conversions; no portfolio data leaves NOCTIS."""
import json
import math
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, date, timezone, timedelta
from urllib.parse import quote
from urllib.request import Request, urlopen
from xml.etree import ElementTree

SYMBOL = re.compile(r"[A-Z0-9^][A-Z0-9.^=-]{0,29}\Z")
PRICE_URL = "https://query1.finance.yahoo.com/v8/finance/chart/"
FX_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml"


def valid_symbol(symbol):
    return isinstance(symbol, str) and SYMBOL.fullmatch(symbol) is not None


def positive(value):
    return type(value) in (int, float) and 0 < value <= 10**12 and math.isfinite(value)


def get_bytes(url):
    request = Request(url, headers={"User-Agent": "Mozilla/5.0 NOCTIS/1.1", "Accept": "*/*"})
    with urlopen(request, timeout=8) as response:
        data = response.read(2_000_001)
    if len(data) > 2_000_000:
        raise ValueError("Response too large")
    return data


def parse_close(data, now=None):
    now = time.time() if now is None else now
    result = data["chart"]["result"][0]
    meta = result["meta"]
    if meta.get("instrumentType") not in ("EQUITY", "ETF"):
        raise ValueError("Not an equity or ETF")
    zone = timezone(timedelta(seconds=meta.get("gmtoffset", 0)))
    local_today = datetime.fromtimestamp(now, zone).date()
    regular = meta.get("currentTradingPeriod", {}).get("regular", {})
    end = regular.get("end")
    complete_today = (type(end) in (int, float) and end <= now
                      and datetime.fromtimestamp(end, zone).date() == local_today)
    closes = result["indicators"]["quote"][0]["close"]
    candidates = []
    for stamp, close in zip(result["timestamp"], closes):
        day = datetime.fromtimestamp(stamp, zone).date()
        if positive(close) and (day < local_today or (day == local_today and complete_today)):
            candidates.append((day, close))
    if not candidates:
        raise ValueError("No completed daily close")
    day, close = max(candidates)
    currency = meta["currency"]
    # London and some other markets quote in minor units.
    if currency in {"GBp", "GBX", "ZAc", "ILA"}:
        currency = {"GBp": "GBP", "GBX": "GBP", "ZAc": "ZAR", "ILA": "ILS"}[currency]
        close /= 100
    if not re.fullmatch(r"[A-Z]{3}", currency):
        raise ValueError("Unsupported currency")
    return {"price": close, "currency": currency, "priceDate": day.isoformat()}


def parse_fx(data):
    root = ElementTree.fromstring(data)
    day = next(node for node in root.iter() if "time" in node.attrib)
    rates = {"EUR": 1.0}
    for node in day:
        rates[node.attrib["currency"]] = float(node.attrib["rate"])
    if not positive(rates.get("HUF")) or any(not positive(v) for v in rates.values()):
        raise ValueError("Invalid FX rates")
    return date.fromisoformat(day.attrib["time"]).isoformat(), rates


def fetch_eur_huf():
    try:
        fx_date, rates = parse_fx(get_bytes(FX_URL))
        return {"fxRate": rates["HUF"], "fxDate": fx_date}
    except (OSError, ValueError, KeyError, TypeError, StopIteration, ElementTree.ParseError):
        return {"error": "Nem elérhető EUR/HUF devizaárfolyam."}


def fetch_quotes(symbols):
    if (not isinstance(symbols, list) or not 1 <= len(symbols) <= 50
            or any(not valid_symbol(s) for s in symbols)):
        raise ValueError("Invalid ticker list")
    symbols = list(dict.fromkeys(symbols))
    try:
        fx_date, rates = parse_fx(get_bytes(FX_URL))
    except (OSError, ValueError, KeyError, TypeError, StopIteration, ElementTree.ParseError):
        fx_date, rates = None, {}

    def fetch_one(symbol):
        try:
            url = PRICE_URL + quote(symbol, safe="") + "?interval=1d&range=1mo"
            row = parse_close(json.loads(get_bytes(url)))
            currency = row["currency"]
            row["fxRate"] = 1.0 if currency == "HUF" else rates["HUF"] / rates[currency]
            row["fxDate"] = row["priceDate"] if currency == "HUF" else fx_date
            return symbol, row
        except (OSError, ValueError, KeyError, IndexError, TypeError, AttributeError, OverflowError):
            return symbol, {"error": "Nem elérhető záróár vagy devizaárfolyam."}

    with ThreadPoolExecutor(max_workers=5) as pool:
        return dict(pool.map(fetch_one, symbols))


def validate_tracking(row):
    if "bondEur" in row:
        from decimal import Decimal
        value = row["bondEur"]
        if (row["type"] != "Állampapír / kötvény"
                or any(k in row for k in ("ticker", "quantity", "marketQuote", "costBasis"))
                or type(value) not in (int, float) or not 0 <= value <= 10**12
                or Decimal(str(value)).as_tuple().exponent < -2):
            raise ValueError("Invalid EUR bond")
        if "bondFx" in row:
            q = row["bondFx"]
            if (not isinstance(q, dict) or set(q) != {"fxRate", "fxDate"}
                    or not positive(q["fxRate"]) or not isinstance(q["fxDate"], str)
                    or date.fromisoformat(q["fxDate"]).isoformat() != q["fxDate"]
                    or abs(row["amount"] - value * q["fxRate"]) > 0.500001):
                raise ValueError("Invalid EUR bond valuation")
        if "checkedOn" in row:
            checked = row["checkedOn"]
            if ("bondFx" not in row or not isinstance(checked, str)
                    or date.fromisoformat(checked).isoformat() != checked):
                raise ValueError("Invalid refresh date")
        return
    if "bondFx" in row:
        raise ValueError("Invalid bond FX fields")
    if "ticker" not in row:
        if any(k in row for k in ("quantity", "marketQuote", "checkedOn", "costBasis")):
            raise ValueError("Invalid tracking fields")
        return
    if (row["type"] not in ("Részvény / ETF", "Részvény", "ETF")
            or not valid_symbol(row["ticker"]) or not positive(row.get("quantity"))):
        raise ValueError("Invalid investment")
    if "costBasis" in row and (type(row["costBasis"]) is not int or not 0 <= row["costBasis"] <= 10**12):
        raise ValueError("Invalid cost basis")
    if "marketQuote" in row:
        q = row["marketQuote"]
        if (not isinstance(q, dict) or set(q) != {"price", "currency", "priceDate", "fxRate", "fxDate"}
                or not positive(q["price"]) or not positive(q["fxRate"])
                or not isinstance(q["currency"], str) or not re.fullmatch(r"[A-Z]{3}", q["currency"])):
            raise ValueError("Invalid market quote")
        for field in ("priceDate", "fxDate"):
            if not isinstance(q[field], str) or date.fromisoformat(q[field]).isoformat() != q[field]:
                raise ValueError("Invalid quote date")
        expected = row["quantity"] * q["price"] * q["fxRate"]
        if abs(row["amount"] - expected) > 0.500001 or row["date"] != q["priceDate"]:
            raise ValueError("Invalid market valuation")
    if "checkedOn" in row:
        checked = row["checkedOn"]
        if "marketQuote" not in row or not isinstance(checked, str) or date.fromisoformat(checked).isoformat() != checked:
            raise ValueError("Invalid refresh date")
