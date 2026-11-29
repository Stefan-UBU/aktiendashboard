#!/usr/bin/env python3
"""
Schnappschuss-Bausteine fuer die App, nach den Regeln von day-trader-skill
(github.com/Jakeschincariol/day-trader-skill, MIT), hier neu geschrieben:

  scan_daily(rows)        trader-scanner "daily": Setups aus Tagesschlusskursen
  orb_status(data, now)   trader-scanner "orb" / trader-entry: Opening-Range der juengsten Sitzung
  tag_news(title)         trader-news: Kategorien einer Schlagzeile
  house_ptrs(...)         trader-pelosi: Wertpapiermeldungen (PTR) des US-Repraesentantenhauses

Nur Standardbibliothek; fuer PTR-PDFs wird `pdftotext` (poppler) gebraucht.
"""
import io
import os
import re
import shutil
import subprocess
import time
import urllib.request
import zipfile
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

NY = ZoneInfo("America/New_York")

# NYSE-Kalender, uebernommen aus trader-alerts/alerts.py (Quelle dort: nyse.com, gelesen 2026-10-13)
NYSE_HOLIDAYS = {
    "2026-01-01": "Neujahr", "2026-01-19": "Martin Luther King Day", "2026-02-16": "Presidents' Day",
    "2026-04-03": "Karfreitag", "2026-05-25": "Memorial Day", "2026-06-19": "Juneteenth",
    "2026-07-03": "Unabhängigkeitstag (nachgeholt)", "2026-09-07": "Labor Day", "2026-11-26": "Thanksgiving",
    "2026-12-25": "Weihnachten", "2027-01-01": "Neujahr", "2027-01-18": "Martin Luther King Day",
    "2027-02-15": "Presidents' Day", "2027-03-26": "Karfreitag", "2027-05-31": "Memorial Day",
    "2027-06-18": "Juneteenth (nachgeholt)", "2027-07-05": "Unabhängigkeitstag (nachgeholt)",
    "2027-09-06": "Labor Day", "2027-11-25": "Thanksgiving", "2027-12-24": "Weihnachten (nachgeholt)",
}
NYSE_EARLY_CLOSE = {"2026-11-27": "Tag nach Thanksgiving", "2026-12-24": "Heiligabend", "2027-11-26": "Tag nach Thanksgiving"}


# ------------------------------------------------------------------ Scanner (Tageskurse)

def rsi_wilder(closes, n=14):
    if len(closes) <= n:
        return []
    gains = [max(closes[i] - closes[i - 1], 0) for i in range(1, len(closes))]
    losses = [max(closes[i - 1] - closes[i], 0) for i in range(1, len(closes))]
    ag, al = sum(gains[:n]) / n, sum(losses[:n]) / n
    out = [None] * n
    out.append(100.0 if al == 0 else 100 - 100 / (1 + ag / al))
    for i in range(n, len(gains)):
        ag = (ag * (n - 1) + gains[i]) / n
        al = (al * (n - 1) + losses[i]) / n
        out.append(100.0 if al == 0 else 100 - 100 / (1 + ag / al))
    return out  # gleiche Laenge wie closes


def scan_daily(closes, volumes, min_price=5.0, min_volume=1_000_000):
    """Setups auf abgeschlossenen Tagesschlusskursen (Regeln aus trader-scanner/SKILL.md)."""
    c = closes
    if len(c) < 30:
        return {"liquid": False, "setups": []}
    liquid = c[-1] >= min_price and (volumes[-1] or 0) >= min_volume
    setups = []
    if c[-1] > max(c[-21:-1]):
        setups.append("breakout_20d")
    if c[-6] / c[-16] - 1 > 0.10 and max(c[-5:]) / min(c[-5:]) - 1 <= 0.05:
        setups.append("bull_flag")
    if c[-2] < sum(c[-21:-1]) / 20 and c[-1] > sum(c[-20:]) / 20:
        setups.append("reclaim_ma20")
    r = rsi_wilder(c)
    if r and r[-1] is not None and r[-1] < 30:
        setups.append("oversold")
    if len(r) > 1 and r[-2] is not None and r[-2] < 30 and c[-1] > c[-2]:
        setups.append("oversold_bounce")
    return {"liquid": liquid, "setups": setups, "rsi": round(r[-1], 1) if r and r[-1] is not None else None,
            "high20": round(max(c[-21:-1]), 2), "sma20": round(sum(c[-20:]) / 20, 2)}


# ------------------------------------------------------------------ Opening Range der juengsten Sitzung

def orb_status(data, now_ny, or_bars=3, first="09:45", last="15:30"):
    """Status der Opening-Range-Regel fuer die juengste Sitzung in einem Yahoo-5m-Chart.
    Zaehlt nur abgeschlossene 5-Minuten-Kerzen (Start + 5 Min. <= jetzt)."""
    res = data["chart"]["result"][0]
    q = res["indicators"]["quote"][0]
    by_day = {}
    for i, ts in enumerate(res.get("timestamp") or []):
        o, h, l, cl = q["open"][i], q["high"][i], q["low"][i], q["close"][i]
        if None in (o, h, l, cl):
            continue
        t = datetime.fromtimestamp(ts, NY)
        if t.second or t.minute % 5:
            continue
        j = (t.hour * 60 + t.minute - 570) // 5
        if j < 0 or j >= 78 or t + timedelta(minutes=5) > now_ny:
            continue
        by_day.setdefault(t.date(), {})[j] = (round(o, 4), round(h, 4), round(l, 4), round(cl, 4))
    if not by_day:
        return None
    d = max(by_day)
    bars = by_day[d]
    hm = lambda s: (int(s[:2]) * 60 + int(s[3:]) - 570) // 5
    fb, lb = hm(first), hm(last)
    if d.isoformat() in NYSE_EARLY_CLOSE:
        lb -= 36                  # Schluss um 13:00: Einstiegsfenster endet 3 Stunden frueher (wie trader-risk)
        out_early = True
    else:
        out_early = False
    out = {"date": d.isoformat(), "bars": len(bars), "earlyClose": out_early}
    if any(j not in bars for j in range(or_bars)):
        out["status"] = "notyet" if len(bars) < or_bars else "gap"
        return out
    hi = max(bars[j][1] for j in range(or_bars))
    lo = min(bars[j][2] for j in range(or_bars))
    out.update(orHigh=round(hi, 2), orLow=round(lo, 2))
    last_j = max(bars)
    out["last"] = round(bars[last_j][3], 2)
    out["lastTime"] = "%02d:%02d" % divmod(570 + last_j * 5 + 5, 60)
    for j in range(max(or_bars, fb), min(lb, last_j) + 1):
        if j not in bars:
            out["status"] = "gap"
            return out
        if bars[j][3] > hi:
            out.update(status="triggered", time="%02d:%02d" % divmod(570 + j * 5 + 5, 60),
                       price=round(bars[j][3], 2), overPct=round((bars[j][3] / hi - 1) * 100, 2))
            return out
    out["status"] = "expired" if last_j >= lb else ("waiting" if last_j >= fb - 1 else "notyet")
    out["distPct"] = round((hi / bars[last_j][3] - 1) * 100, 2)
    return out


# ------------------------------------------------------------------ News-Kategorien (trader-news KEYWORDS)

NEWS_TAGS = [
    ("Zahlen", r"\bearnings\b|\bresults\b|\bEPS\b|\bguidance\b|\bforecast\b"),
    ("Analysten", r"\bupgrade[sd]?\b|\bdowngrade[sd]?\b|price target|\boutperform\b|\bunderperform\b"),
    ("Recht", r"\blawsuit\b|\bsued\b|\bprobe\b|\binvestigation\b|\bSEC charges\b|\bantitrust\b|\bjudge\b|\bcourt\b"),
    ("Übernahme", r"\bacqui(?:re|res|red|sition)\b|\bmerger\b|\bbuyout\b|\btakeover\b|\bdeal\b"),
    ("Kapital", r"\bdividend\b|\bbuyback\b|\brepurchase\b|\bstock split\b|\boffering\b"),
    ("Personal", r"\bCEO\b|\bCFO\b|\bresign|\bsteps down\b|\bappoint"),
    ("Risiko", r"\brecall\b|\bbankrupt|\bdefault\b|\bdelist|\bhack|\bbreach\b|\boutage\b"),
    ("Handelsstopp", r"\bhalt(?:s|ed)?\b|\btrading (?:pause|suspen)"),
    ("Behörden", r"\bFDA\b|\bapproval\b|\bapproves\b|\bclinical\b|\bFTC\b|\bDOJ\b"),
    ("Konjunktur", r"\bFed\b|\bFOMC\b|\bCPI\b|\binflation\b|\bjobs report\b|\bpayrolls\b|\btariffs?\b|\bfutures\b"),
]


def tag_news(title):
    return [lab for lab, rx in NEWS_TAGS if re.search(rx, title, re.I)]


# ------------------------------------------------------------------ Kongress (House Clerk PTR)

HOUSE_ZIP = "https://disclosures-clerk.house.gov/public_disc/financial-pdfs/%d" + "FD.zip"
HOUSE_PDF = "https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/%d/%s.pdf"
TX_TYPE = {"P": "Kauf", "S": "Verkauf", "S (partial)": "Teilverkauf", "E": "Tausch"}
OWNER = {"SP": "Ehepartner", "JT": "gemeinsam", "DC": "Kind", "": "Abgeordnete/r"}
ROW = re.compile(r"^\s*(SP|JT|DC)?\s{2,}(\S.*?)\s+(P|S \(partial\)|S|E)\s+(\d\d/\d\d/\d{4})\s+(\d\d/\d\d/\d{4})\s+(\$[\d,]+(?:\s*-\s*(?:\$[\d,]+)?)?|Over \$[\d,]+)\s*$")


def _get(url, ua, pause=0.3):
    req = urllib.request.Request(url, headers={"User-Agent": ua})
    with urllib.request.urlopen(req, timeout=60) as r:
        raw = r.read()
    time.sleep(pause)
    return raw


def house_index(year, offline_dir=None, ua="Mozilla/5.0"):
    raw = open(os.path.join(offline_dir, "%dFD.zip" % year), "rb").read() if offline_dir else _get(HOUSE_ZIP % year, ua)
    z = zipfile.ZipFile(io.BytesIO(raw))
    xml = z.read([n for n in z.namelist() if n.endswith(".xml")][0]).decode("utf-8-sig", "replace")
    out = []
    for m in re.finditer(r"<Member>(.*?)</Member>", xml, re.S):
        g = lambda tag: (re.search(r"<%s>(.*?)</%s>" % (tag, tag), m.group(1), re.S) or [None, ""])[1].strip()
        if g("FilingType") != "P":
            continue
        mm, dd, yy = g("FilingDate").split("/")
        out.append({"doc": g("DocID"), "year": int(g("Year") or year),
                    "name": " ".join(x for x in (g("Prefix"), g("First"), g("Last"), g("Suffix")) if x),
                    "last": g("Last"), "district": g("StateDst"), "filed": "%s-%02d-%02d" % (yy, int(mm), int(dd))})
    out.sort(key=lambda f: (f["filed"], f["doc"]), reverse=True)
    return out


def parse_ptr_text(text):
    """Zeilen einer PTR (pdftotext -layout). Betrag als Spanne, nie als Einzelwert."""
    lines = text.splitlines()
    rows, cur = [], None
    for ln in lines:
        m = ROW.match(ln)
        if m:
            if cur:
                rows.append(cur)
            owner, asset, typ, tdate, ndate, amt = m.groups()
            cur = {"owner": owner or "", "asset": asset.strip(), "type": typ, "date": tdate, "notified": ndate,
                   "amount": amt.strip(), "desc": ""}
            continue
        if cur is None:
            continue
        s = ln.strip()
        if s.startswith("ID ") or re.search(r"Gains >|^\$200\?$|^Type\s+Date", s):
            continue
        if not s or s.startswith(("* For", "I CERTIFY")):
            if not s and cur.get("_d"):
                rows.append(cur)
                cur = None
            continue
        if re.match(r"^D\s+:", s):
            cur["desc"] = re.sub(r"^D\s+:\s*", "", s)
            cur["_d"] = True
            continue
        if re.match(r"^F\s+S\s+:", s) or re.match(r"^S\s+O\s*:", s) or re.match(r"^L\s*:", s):
            continue
        parts = re.split(r"\s{3,}", s)
        for p in parts:
            if p.startswith("$") and cur["amount"].endswith("-"):
                cur["amount"] += " " + p
            elif not p.startswith("$") and not cur.get("_d") and not re.search(r"\[[A-Z]{2}\]", cur["asset"]):
                cur["asset"] += " " + p
            elif cur.get("_d"):
                cur["desc"] += " " + p
    if cur:
        rows.append(cur)
    out = []
    for r in rows:
        r.pop("_d", None)
        tk = re.search(r"\(([A-Z][A-Z.\-]{0,6})\)", r["asset"])
        kind = re.search(r"\[([A-Z]{2})\]", r["asset"])
        mo, da, yr = r["date"].split("/")
        mo2, da2, yr2 = r["notified"].split("/")
        td, nd = date(int(yr), int(mo), int(da)), date(int(yr2), int(mo2), int(da2))
        out.append({"owner": OWNER.get(r["owner"], r["owner"]), "asset": re.sub(r"\s*\[[A-Z]{2}\]\s*", " ", r["asset"]).strip(),
                    "ticker": tk.group(1) if tk else None, "kind": kind.group(1) if kind else None,
                    "type": TX_TYPE.get(r["type"], r["type"]), "date": td.isoformat(), "notified": nd.isoformat(),
                    "amount": r["amount"].replace(" -", " –").replace("- ", "– "), "desc": r["desc"].strip()[:240]})
    return out


def house_ptrs(years, cache_dir, max_parse=25, offline_dir=None, ua="Mozilla/5.0", log=print):
    """Neueste PTR-Meldungen aller Abgeordneten; die neuesten max_parse werden gelesen (PDFs aendern sich nie: Cache)."""
    filings = []
    for y in years:
        try:
            filings += house_index(y, offline_dir, ua)
        except Exception as e:  # noqa: BLE001
            log("House-Index %d fehlt: %s" % (y, e))
    filings.sort(key=lambda f: (f["filed"], f["doc"]), reverse=True)
    filings = filings[:80]
    exe = shutil.which("pdftotext")
    note = None if exe or offline_dir else "pdftotext fehlt: Meldungen nur als Liste, ohne einzelne Geschäfte."
    for f in filings[:max_parse]:
        f["link"] = HOUSE_PDF % (f["year"], f["doc"])
        txt_path = os.path.join(cache_dir, "ptr", f["doc"] + ".txt")
        text = None
        if offline_dir:
            p = os.path.join(offline_dir, "ptr-%s.txt" % f["doc"])
            text = open(p).read() if os.path.exists(p) else None
        elif os.path.exists(txt_path):
            text = open(txt_path).read()
        elif exe:
            try:
                pdf = _get(f["link"], ua)
                os.makedirs(os.path.dirname(txt_path), exist_ok=True)
                pdf_path = txt_path[:-4] + ".pdf"
                with open(pdf_path, "wb") as fh:
                    fh.write(pdf)
                out = subprocess.run([exe, "-layout", pdf_path, "-"], capture_output=True, timeout=60)
                text = out.stdout.decode("utf-8", "replace") if out.returncode == 0 else ""
                with open(txt_path, "w") as fh:
                    fh.write(text)
            except Exception as e:  # noqa: BLE001
                log("PTR %s nicht gelesen: %s" % (f["doc"], e))
        if text is not None:
            f["tx"] = parse_ptr_text(text)
            filed = date.fromisoformat(f["filed"])
            for t in f["tx"]:
                t["delayDays"] = (filed - date.fromisoformat(t["date"])).days
    for f in filings[max_parse:]:
        f["link"] = HOUSE_PDF % (f["year"], f["doc"])
    return {"filings": filings, "note": note}
