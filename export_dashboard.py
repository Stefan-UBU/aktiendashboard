#!/usr/bin/env python3
"""
Rechnet alles vor, was die App braucht, und schreibt zwei Dateien:

  app/data.js      window.ORB_DATA     Trades je Einstellung, spaltenweise, fuer die Aktienauswahl
  app/profiles.js  window.ORB_PROFILES Profil je Aktie: Kursverlauf, Marktlage, Regel-Kennzahlen,
                                       News (Yahoo) und Quartalszahlen (SEC EDGAR, optional)

  python3 export_dashboard.py              # nutzt cache/ oder laedt neu
  python3 export_dashboard.py --refresh    # Cache leeren, alles frisch laden

SEC-Quartalszahlen brauchen eine Kontaktangabe (SEC-Regel), z. B.
  SEC_USER_AGENT="Vorname Nachname name@example.com" python3 export_dashboard.py
Ohne sie bleibt der Abschnitt im Profil leer, mit Hinweis. --sec-dir DIR liest gespeicherte
SEC-Dateien (company_tickers.json, companyfacts-CIK##########.json, submissions-CIK##########.json).
"""
import argparse
import gzip
import json
import os
import random
import shutil
import statistics as st
import time
import types
import urllib.request
from datetime import datetime, timezone

import backtest as bt
import snapshot as snap
import universe as uni

HERE = os.path.dirname(os.path.abspath(__file__))
STOPS = ("or-mid", "or-low")
TARGETS = (1.0, 1.5, 2.0, 2.5, 3.0)
COSTS = (("none", 0.0), ("low", 0.5), ("real", 1.0), ("high", 2.0))
BASE = dict(spread=3.0, slip=2.0, stop_slip=5.0)
OUTCODE = {"target": "t", "stop": "s", "stop-gap": "s", "flat": "f"}

UA = {"User-Agent": "Mozilla/5.0"}


def get_json(url, headers=UA, cache=None, pause=0.35):
    if cache and os.path.exists(cache):
        with gzip.open(cache, "rt") as f:
            return json.load(f)
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=30) as r:
        raw = r.read()
    if cache:
        os.makedirs(os.path.dirname(cache), exist_ok=True)
        with gzip.open(cache, "wb") as f:
            f.write(raw)
    time.sleep(pause)
    return json.loads(raw)


def cfg(mk):
    return types.SimpleNamespace(or_bars=3, first_bar=mk.idx(mk.first), last_bar=mk.idx(mk.last),
                                 flat_bar=mk.idx(mk.flat), min_risk_pct=0.15, baseline_draws=20)


# ------------------------------------------------------------------ Trades

def build_trades(universe, days):
    """Trades je Aktie und Einstellung: d (Tag-Index), o (Ausgang), r/b je Kostenstufe in tausendstel R."""
    dix = {d: i for i, d in enumerate(days)}
    per = {s: {} for s in universe}
    cr = lambda v: None if v is None else int(round(v * 1000))
    for mk in (bt.US, bt.EU):
        sub = {s: v for s, v in universe.items() if bt.market_of(s) is mk}
        if not sub:
            continue
        c = cfg(mk)
        for stp in STOPS:
            for k in TARGETS:
                runs = []
                for _, m in COSTS:
                    costs = bt.Costs(BASE["spread"] * m, BASE["slip"] * m, BASE["stop_slip"] * m, 0.0)
                    t, _ = bt.backtest(sub, stp, k, costs, c, random.Random(7))
                    runs.append(t)
                ref = runs[0]
                for r in runs[1:]:
                    assert len(r) == len(ref) and all(x["day"] == y["day"] and x["sym"] == y["sym"] for x, y in zip(r, ref))
                key = "%s|%g" % (stp, k)
                for sym in sub:
                    idx = [i for i, x in enumerate(ref) if x["sym"] == sym]
                    per[sym][key] = {"d": [dix[ref[i]["day"]] for i in idx], "o": "".join(OUTCODE[ref[i]["outcome"]] for i in idx),
                                     "r": [[cr(run[i]["r"]) for i in idx] for run in runs],
                                     "b": [[cr(run[i]["b"]) for i in idx] for run in runs]}
                print("%s %-7s %.1fR  %d Trades" % (mk.key, stp, k, len(ref)))
    return per


# ------------------------------------------------------------------ Profile

def sma(a, n):
    return sum(a[-n:]) / n if len(a) >= n else None


def intraday_stats(sessions, mk):
    """Typische Spanne, Stop-Abstaende und Signalhaeufigkeit aus den 5-Minuten-Kerzen."""
    c = cfg(mk)
    widths, smid, slow, sig_bars, n_sig = [], [], [], [], 0
    for d, bars in sessions.items():
        sig, hi, lo = bt.orb_signal(bars, c.or_bars, c.first_bar, c.last_bar)
        o = bars[0][0]
        widths.append((hi - lo) / o * 100)
        if sig is not None:
            n_sig += 1
            pe = bars[sig][3]
            smid.append((pe - (hi + lo) / 2) / pe * 100)
            slow.append((pe - lo) / pe * 100)
            sig_bars.append(sig)
    med = lambda a: round(st.median(a), 3) if a else None
    sb = med(sig_bars)
    return {
        "orWidthPct": med(widths), "stopMidPct": med(smid), "stopLowPct": med(slow),
        "signalRate": round(n_sig / len(sessions), 3) if sessions else None,
        "signalTime": None if sb is None else "%02d:%02d" % divmod(mk.open + int(round(sb)) * 5 + 5, 60),
        "sessions": len(sessions),
    }


def daily_profile(sym, cache, mk):
    d = get_json("https://query2.finance.yahoo.com/v8/finance/chart/%s?range=1y&interval=1d" % sym,
                 cache=os.path.join(cache, "daily", sym + ".json.gz"))
    r = d["chart"]["result"][0]
    q = r["indicators"]["quote"][0]
    rows = [(ts, o, h, l, c, v) for ts, o, h, l, c, v in zip(r["timestamp"], q["open"], q["high"], q["low"], q["close"], q["volume"])
            if None not in (o, h, l, c)]
    closes = [x[4] for x in rows]
    now_ny = datetime.now(mk.tz)
    done = rows
    last_day = datetime.fromtimestamp(rows[-1][0], mk.tz).date()
    close_min = mk.open + mk.bars * 5
    if last_day == now_ny.date() and now_ny.hour * 60 + now_ny.minute < close_min:
        done = rows[:-1]          # heutige Tageskerze ist noch nicht fertig (Regel aus trader-scanner)
    scan = snap.scan_daily([x[4] for x in done], [x[5] for x in done], min_volume=1_000_000 if mk is bt.US else 100_000)
    scan["asOf"] = datetime.fromtimestamp(done[-1][0], mk.tz).date().isoformat()
    trs = [max(rows[i][2], rows[i - 1][4]) - min(rows[i][3], rows[i - 1][4]) for i in range(1, len(rows))]
    rets = [closes[i] / closes[i - 1] - 1 for i in range(1, len(closes))]
    last, prev = closes[-1], closes[-2]
    ago = lambda n: round((last / closes[-1 - n] - 1) * 100, 2) if len(closes) > n else None
    meta = r["meta"]
    return {
        "currency": meta.get("currency", "USD"),
        "exchange": meta.get("fullExchangeName") or meta.get("exchangeName"),
        "last": round(last, 2), "lastDate": datetime.fromtimestamp(rows[-1][0], timezone.utc).strftime("%Y-%m-%d"),
        "chgPct": round((last / prev - 1) * 100, 2),
        "closes": [round(x, 2) for x in closes],
        "start": datetime.fromtimestamp(rows[0][0], timezone.utc).strftime("%Y-%m-%d"),
        "hi52": round(max(x[2] for x in rows), 2), "lo52": round(min(x[3] for x in rows), 2),
        "sma50": round(sma(closes, 50), 2) if sma(closes, 50) else None,
        "sma200": round(sma(closes, 200), 2) if sma(closes, 200) else None,
        "atr14": round(sum(trs[-14:]) / 14, 2) if len(trs) >= 14 else None,
        "vol20": round(st.pstdev(rets[-20:]) * (252 ** 0.5) * 100, 1) if len(rets) >= 20 else None,
        "ret1m": ago(21), "ret3m": ago(63), "ret1y": ago(len(closes) - 1),
        "dollarVol": round(st.median(x[4] * x[5] for x in rows[-20:] if x[5]) / 1e6, 1),
        "scan": scan,
    }


def search_profile(sym, cache):
    d = get_json("https://query2.finance.yahoo.com/v1/finance/search?q=%s&newsCount=10&quotesCount=3" % sym,
                 cache=os.path.join(cache, "search", sym + ".json.gz"))
    q = next((x for x in d.get("quotes", []) if x.get("symbol") == sym), {})
    news = []
    for n in d.get("news", []):
        if n.get("link") and n.get("title"):
            news.append({"t": n.get("providerPublishTime"), "title": n["title"], "pub": n.get("publisher"),
                         "link": n["link"], "rel": n.get("relatedTickers") or [], "tags": snap.tag_news(n["title"])})
    news.sort(key=lambda n: n["t"] or 0, reverse=True)
    return {"name": q.get("longname") or q.get("shortname") or sym,
            "sector": q.get("sectorDisp") or q.get("sector") or ("Index-Fonds" if q.get("quoteType") == "ETF" else None),
            "industry": q.get("industryDisp") or q.get("industry"),
            "type": q.get("quoteType"), "news": news}


# ------------------------------------------------------------------ SEC

REV_TAGS = ("RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "RevenuesNetOfInterestExpense",
            "SalesRevenueNet")


class Sec:
    def __init__(self, ua, offline_dir, cache):
        self.ua, self.dir, self.cache = ua, offline_dir, cache
        self.ok = bool(ua or offline_dir)
        self._map = None

    def _get(self, name, url):
        if self.dir:
            with open(os.path.join(self.dir, name)) as f:
                return json.load(f)
        return get_json(url, headers={"User-Agent": self.ua, "Accept-Encoding": "identity"},
                        cache=os.path.join(self.cache, "sec", name + ".gz"), pause=0.15)

    def cik(self, sym):
        if self._map is None:
            raw = self._get("company_tickers.json", "https://www.sec.gov/files/company_tickers.json")
            self._map = {v["ticker"].upper(): int(v["cik_str"]) for v in raw.values()}
        return self._map.get(sym.replace("-", ".").upper()) or self._map.get(sym.replace("-", "").upper())

    def report(self, sym):
        cik = self.cik(sym)
        if not cik:
            return None
        c10 = "%010d" % cik
        facts = self._get("companyfacts-CIK%s.json" % c10, "https://data.sec.gov/api/xbrl/companyfacts/CIK%s.json" % c10)
        g = facts.get("facts", {}).get("us-gaap", {})

        def quarters(tags, unit):
            for t in tags:
                vals = g.get(t, {}).get("units", {}).get(unit)
                if not vals:
                    continue
                q = {}
                for f in vals:
                    fr = f.get("frame", "")
                    if fr.startswith("CY") and "Q" in fr and not fr.endswith("I"):
                        q[fr] = f
                if q:
                    return q
            return {}

        rev = quarters(REV_TAGS, "USD")
        ni = quarters(("NetIncomeLoss",), "USD")
        eps = quarters(("EarningsPerShareDiluted",), "USD/shares")
        frames = sorted(set(rev) | set(ni) | set(eps), key=lambda f: (int(f[2:6]), int(f[-1])))[-5:]
        yago = lambda f: "CY%d%s" % (int(f[2:6]) - 1, f[6:])
        val = lambda d, f: d[f]["val"] if f in d else None
        yoy = lambda d, f: round((d[f]["val"] / d[yago(f)]["val"] - 1) * 100, 1) if f in d and yago(f) in d and d[yago(f)]["val"] else None
        rows = [{"q": f, "end": (rev.get(f) or ni.get(f) or eps.get(f))["end"],
                 "rev": val(rev, f), "revYoY": yoy(rev, f), "ni": val(ni, f), "niYoY": yoy(ni, f),
                 "eps": val(eps, f), "epsYoY": yoy(eps, f),
                 "filed": (rev.get(f) or ni.get(f) or eps.get(f)).get("filed")} for f in frames]

        sub = self._get("submissions-CIK%s.json" % c10, "https://data.sec.gov/submissions/CIK%s.json" % c10)
        r = sub["filings"]["recent"]
        last = None
        for i, form in enumerate(r["form"]):
            if form == "8-K" and "2.02" in (r["items"][i] or ""):
                acc = r["accessionNumber"][i]
                last = {"date": r["filingDate"][i],
                        "link": "https://www.sec.gov/Archives/edgar/data/%d/%s/%s" % (cik, acc.replace("-", ""), r["primaryDocument"][i])}
                break
        return {"cik": cik, "quarters": rows, "earnings8k": last}


# ------------------------------------------------------------------ main

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--refresh", action="store_true")
    ap.add_argument("--tickers", nargs="*")
    ap.add_argument("--sec-dir")
    ap.add_argument("--house-dir", help="offline: Ordner mit <JAHR>FD.zip und ptr-<DocID>.txt")
    ap.add_argument("--no-house", action="store_true")
    a = ap.parse_args()
    cache = os.path.join(HERE, "cache")
    if a.refresh and os.path.isdir(cache):
        shutil.rmtree(cache)
    all_syms, group_of = uni.universe()
    wanted = a.tickers or all_syms

    universe, raw5m, failed = {}, {}, []
    for s in wanted:
        mk = bt.market_of(s)
        try:
            raw5m[s] = bt.load_yahoo(s, None, cache)
            d = bt.sessions_from_yahoo(raw5m[s], mk)
            if len(d) >= 20:
                universe[s] = d
            else:
                failed.append(s); print("zu wenige volle Sitzungen:", s, len(d))
        except Exception as e:  # noqa: BLE001
            failed.append(s)
            print("uebersprungen (5m):", s, e)
    # Veraltete Werte ausschliessen: letzte volle Sitzung mehr als 7 Tage vor der juengsten (z. B. Delisting)
    newest = max(max(v) for v in universe.values())
    for s in list(universe):
        if (datetime.fromisoformat(newest) - datetime.fromisoformat(max(universe[s]))).days > 7:
            print("veraltet, ausgeschlossen:", s, "letzte Sitzung", max(universe[s]))
            failed.append(s)
            del universe[s]
    tickers = [s for s in wanted if s in universe]
    days = sorted({d for v in universe.values() for d in v})
    _, _, _, cut = bt.split_days(universe, 0.6)
    trades = build_trades(universe, days)

    sec = Sec(os.environ.get("SEC_USER_AGENT"), a.sec_dir, cache)
    sec_note = None if sec.ok else "Für Quartalszahlen fehlt die SEC-Kontaktangabe (SEC_USER_AGENT)."
    now_dt = datetime.now(timezone.utc)
    now = now_dt.strftime("%Y-%m-%dT%H:%MZ")
    out_dir = os.path.join(HERE, "app", "data")
    if os.path.isdir(out_dir):
        shutil.rmtree(out_dir)
    os.makedirs(out_dir)
    meta = {}
    for s in tickers:
        mk = bt.market_of(s)
        p = {}
        try:
            p.update(search_profile(s, cache))
        except Exception as e:  # noqa: BLE001
            p.update({"name": s, "news": []}); print("News fehlen:", s, e)
        try:
            p.update(daily_profile(s, cache, mk))
        except Exception as e:  # noqa: BLE001
            print("Tageskurse fehlen:", s, e)
        m5 = raw5m[s]["chart"]["result"][0].get("meta", {})
        p.setdefault("currency", m5.get("currency") or ("EUR" if mk is bt.EU else "USD"))
        p.setdefault("exchange", m5.get("fullExchangeName") or m5.get("exchangeName"))
        p["intraday"] = intraday_stats(universe[s], mk)
        try:
            p["orb"] = snap.orb_status(raw5m[s], now_dt, mk)
        except Exception as e:  # noqa: BLE001
            p["orb"] = None; print("ORB-Status fehlt:", s, e)
        p["reports"] = None
        if sec.ok and mk is bt.US and p.get("type") != "ETF":
            try:
                p["reports"] = sec.report(s)
            except Exception as e:  # noqa: BLE001
                print("SEC fehlt:", s, e)
                sec_note = "SEC-Daten konnten nicht für alle Aktien geladen werden."
        light = ("name", "sector", "industry", "type", "currency", "exchange", "last", "lastDate", "chgPct", "ret1m", "scan", "orb")
        meta[s] = {k: p.get(k) for k in light}
        meta[s].update(market=mk.key, group=group_of.get(s, ""))
        heavy = {k: v for k, v in p.items() if k not in light or k in ("name", "currency")}
        with open(os.path.join(out_dir, s + ".json"), "w") as f:
            json.dump({"trades": trades[s], "profile": heavy}, f, separators=(",", ":"), ensure_ascii=False)

    index = {"generated": now, "from": days[0], "to": days[-1], "oosFrom": cut, "days": days,
             "tickers": tickers, "defaultPick": [s for s in uni.DEFAULT_PICK if s in universe][:20],
             "costBps": BASE, "stops": STOPS, "targets": TARGETS, "costLevels": [c for c, _ in COSTS],
             "secNote": sec_note, "meta": meta, "skipped": failed}
    congress = {"filings": [], "note": "Kongress-Meldungen wurden bei diesem Abruf nicht geladen."}
    if not a.no_house:
        y = datetime.now(snap.NY).year
        congress = snap.house_ptrs([y, y - 1] if datetime.now(snap.NY).month <= 2 else [y],
                                   os.path.join(cache, "house"), offline_dir=a.house_dir)
        if a.house_dir:
            congress["note"] = "Beispieldaten aus dem day-trader-skill-Repo, nicht aktuell. Aktuelle Meldungen kommen mit dem nächsten Online-Abruf."
        if not congress["filings"]:
            congress["note"] = "Der House Clerk war beim Abruf nicht erreichbar."
    snapshot = {"generated": now, "calendar": {"holidays": snap.NYSE_HOLIDAYS, "early": snap.NYSE_EARLY_CLOSE,
                                               "xetra": snap.XETRA_HOLIDAYS}, "congress": congress}
    for name, var, obj in (("universe.js", "ORB_UNI", index), ("snapshot.js", "ORB_SNAP", snapshot)):
        out = os.path.join(HERE, "app", name)
        with open(out, "w") as f:
            f.write("window.%s=%s;\n" % (var, json.dumps(obj, separators=(",", ":"), ensure_ascii=False)))
        print("geschrieben:", out, os.path.getsize(out) // 1024, "KB")
    size = sum(os.path.getsize(os.path.join(out_dir, f)) for f in os.listdir(out_dir))
    print("je Aktie:", len(tickers), "Dateien,", size // 1024, "KB")
    if failed:
        print("ohne Daten (%d):" % len(failed), " ".join(failed))


if __name__ == "__main__":
    main()
