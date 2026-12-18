import json
import http.client
import threading
import unittest
from datetime import datetime, timezone
from unittest.mock import patch
from market_prices import parse_close, parse_fx, fetch_quotes, fetch_eur_huf, validate_tracking
from database import initialize, save_state, read_state
from http_api import make_server
from pathlib import Path
from tempfile import TemporaryDirectory

def stamp(day, hour=0):
    return int(datetime(2026, 12, day, hour, tzinfo=timezone.utc).timestamp())

def example(currency="EUR"):
    return {"chart": {"result": [{"meta": {"currency": currency, "instrumentType":"ETF", "gmtoffset":0,
        "currentTradingPeriod":{"regular":{"end":stamp(16, 17)}}},
        "timestamp":[stamp(15,9),stamp(16,9)],
        "indicators":{"quote":[{"close":[100, 110]}]}}]}}

FX = b'<Envelope><Cube><Cube time="2026-12-15"><Cube currency="HUF" rate="400"/><Cube currency="USD" rate="1.25"/></Cube></Cube></Envelope>'

class MarketTests(unittest.TestCase):
    def test_only_completed_daily_close(self):
        self.assertEqual(parse_close(example(),stamp(16,12))["price"],100)
        self.assertEqual(parse_close(example(),stamp(16,18))["price"],110)
        self.assertEqual(parse_close(example(),stamp(17,12))["priceDate"],"2026-12-16")
    def test_minor_units(self):
        self.assertEqual(parse_close(example("GBp"),stamp(16,12))["price"],1)
        self.assertEqual(parse_close(example("GBp"),stamp(16,12))["currency"],"GBP")
    def test_missing_and_unrecognized(self):
        data=example()
        data["chart"]["result"][0]["indicators"]["quote"][0]["close"]=[None,None]
        with self.assertRaises(ValueError): parse_close(data,stamp(16,12))
        data=example()
        data["chart"]["result"][0]["meta"]["instrumentType"]="CRYPTOCURRENCY"
        with self.assertRaises(ValueError): parse_close(data)
    def test_fx_and_provider_error(self):
        self.assertEqual(parse_fx(FX),("2026-12-15",{"EUR":1.0,"HUF":400.0,"USD":1.25}))
        def provider(url):
            if "ecb" in url: return FX
            if "BAD" in url: raise OSError()
            return json.dumps(example("USD")).encode()
        with patch("market_prices.get_bytes",side_effect=provider):
            result=fetch_quotes(["AAPL","AAPL","BAD"])
            self.assertEqual(result["AAPL"]["fxRate"],320)
            self.assertIn("error",result["BAD"])
            self.assertEqual(len(result),2)
        with patch("market_prices.get_bytes",side_effect=OSError):
            self.assertIn("error",fetch_quotes(["AAPL"])["AAPL"])
        with self.assertRaises(ValueError): fetch_quotes(["../bad"])
    def test_http_quote_route(self):
        with TemporaryDirectory() as d:
            db=Path(d)/"test.db"
            initialize(db)
            with make_server(db,0) as server:
                thread=threading.Thread(target=server.serve_forever,daemon=True)
                thread.start()
                try:
                    c=http.client.HTTPConnection("127.0.0.1",server.server_port,timeout=5)
                    with patch("http_api.fetch_quotes",return_value={"AAPL":{"error":"offline"}}) as fetch:
                        c.request("POST","/api/market-quotes",json.dumps(["AAPL"]),{"Content-Type":"application/json"})
                        response=c.getresponse()
                        self.assertEqual(response.status,200)
                        self.assertEqual(json.loads(response.read()),{"quotes":{"AAPL":{"error":"offline"}}})
                        fetch.assert_called_once_with(["AAPL"])
                    c.request("GET","/investment-ui.js")
                    response=c.getresponse()
                    self.assertEqual(response.status,200)
                    self.assertIn(b"refreshInvestments",response.read())
                    c.close()
                finally:
                    server.shutdown()
                    thread.join(timeout=3)
    def test_eur_bond_fx_and_roundtrip(self):
        with patch("market_prices.get_bytes",return_value=FX):
            self.assertEqual(fetch_eur_huf(),{"fxRate":400.0,"fxDate":"2026-12-15"})
        with patch("market_prices.get_bytes",side_effect=OSError):
            self.assertIn("error",fetch_eur_huf())
        a={"id":"bond-1","name":"EUR bond","type":"Állampapír / kötvény","owner":"tomi",
           "date":"2026-12-12","bondEur":1250.25,"amount":500100,
           "bondFx":{"fxRate":400,"fxDate":"2026-12-15"},"checkedOn":"2026-12-16"}
        with TemporaryDirectory() as d:
            db=Path(d)/"test.db"
            initialize(db)
            save_state(db,0,{"transactions":[],"assets":[a]})
            self.assertEqual(read_state(db)["state"]["assets"],[a])
        for bad in (dict(a,amount=1),dict(a,bondEur=-1),dict(a,bondEur=1250.251),dict(a,type="ETF")):
            with self.assertRaises(ValueError): validate_tracking(bad)
        validate_tracking({k:v for k,v in a.items() if k not in ("bondFx","checkedOn","bondEur")})
    def test_quote_state_roundtrip(self):
        a={"id":"1","name":"ETF","type":"ETF","owner":"tomi","date":"2026-12-15","amount":80000,
           "ticker":"VWCE.DE","quantity":2,"costBasis":75000,"checkedOn":"2026-12-16",
           "marketQuote":{"price":100,"currency":"EUR","priceDate":"2026-12-15","fxRate":400,"fxDate":"2026-12-15"}}
        with TemporaryDirectory() as d:
            db=Path(d)/"test.db"
            initialize(db)
            save_state(db,0,{"transactions":[],"assets":[a]})
            self.assertEqual(read_state(db)["state"]["assets"],[a])
        a["amount"]=12
        with self.assertRaises(ValueError): validate_tracking(a)

if __name__=="__main__": unittest.main()
