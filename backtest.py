#!/usr/bin/env python3
"""
ORB-Backtest mit Kosten, Zufalls-Baseline, Tages-Bootstrap und Walk-Forward.

Ersetzt die Monte-Carlo-"Time Machine" aus day-trader-skill durch einen
ereignisbasierten Test der echten Regel ueber viele Ticker:

  1. Regel: 15-Min-Opening-Range, Signal = erste 5-Min-Kerze, die UEBER dem
     Range-Hoch schliesst (Signal zwischen 9:45 und 15:30 ET). Stop = Range-Mitte
     oder -Tief, Ziel = k * Risiko, flat um 15:55.
  2. Ausfuehrung ehrlich: Einstieg zur Eroeffnung der NAECHSTEN Kerze (nicht zum
     Signal-Schlusskurs), plus halber Spread + Slippage. Stop = Market-Order mit
     Extra-Slippage; Gap unter den Stop fuellt zur Eroeffnung. Beruehren Stop und
     Ziel dieselbe Kerze, zaehlt der Stop.
  3. Baseline: an denselben Tagen, gleiche Risiko-Geometrie, aber zufaelliger
     Einstiegszeitpunkt. Misst, ob der Breakout-ZEITPUNKT etwas bringt oder ob nur
     die Tagesauswahl/Drift das Ergebnis traegt.
  4. Statistik: Bootstrap ueber HANDELSTAGE (Trades am selben Tag sind ueber
     Ticker korreliert) -> 95-%-Intervall fuer den Erwartungswert in R und fuer
     den Abstand zur Baseline.
  5. Walk-Forward: Parameter (Stop-Regel, k) nur auf den ersten 60 % der Tage
     waehlen, Ergebnis nur auf den restlichen 40 % berichten.

Nur Standardbibliothek. Daten: Yahoo v8 chart (5m, max ~60 Tage, inoffiziell)
oder --data DIR mit <TICKER>.json(.gz) im selben Format.

Beispiel:
  python3 backtest.py                       # Standard-Universum, Live-Download
  python3 backtest.py --tickers TSLA NVDA --stop or-mid --k 1
  python3 backtest.py --spread-bps 5 --slip-bps 3 --stop-slip-bps 10
"""
import argparse
import gzip
import json
import math
import os
import random
import sys
import time
import urllib.request
from datetime import datetime
from zoneinfo import ZoneInfo

NY = ZoneInfo("America/New_York")
BARS = 78                     # 9:30 .. 15:55, 5-Minuten-Kerzen (US)


class Market:
    """Handelszeit eines Marktes: Zeitzone, Eroeffnung in Minuten nach Mitternacht, Zahl der 5-Minuten-Kerzen."""
    def __init__(self, key, tz, open_min, bars, first, last, flat):
        self.key, self.tz, self.open, self.bars = key, ZoneInfo(tz), open_min, bars
        self.first, self.last, self.flat = first, last, flat

    def idx(self, hhmm):
        hh, mm = map(int, hhmm.split(":"))
        return (hh * 60 + mm - self.open) // 5


US = Market("US", "America/New_York", 570, 78, "09:45", "15:30", "15:55")      # NYSE/Nasdaq 9:30-16:00
EU = Market("EU", "Europe/Berlin", 540, 102, "09:15", "17:00", "17:25")       # Xetra/Euronext/Mailand/Madrid 9:00-17:30 MEZ


def market_of(sym):
    return EU if "." in sym and sym.rsplit(".", 1)[1] in ("DE", "F", "PA", "AS", "BR", "MI", "MC", "HE", "LS", "VI", "IR") else US
DEFAULT_TICKERS = (
    "SPY QQQ AAPL MSFT NVDA AMZN META GOOGL TSLA AMD AVGO NFLX JPM BAC XOM "
    "CVX WMT COST LLY UNH V MA ORCL CRM ADBE INTC MU QCOM PLTR COIN"
).split()


def bar_index(hh, mm):
    return (hh * 60 + mm - 570) // 5


# ------------------------------------------------------------------ Daten

def load_yahoo(sym, data_dir, cache_dir):
    for d in (data_dir, cache_dir):
        if not d:
            continue
        for ext in (".json.gz", ".json"):
            p = os.path.join(d, sym + ext)
            if os.path.exists(p):
                op = gzip.open if ext.endswith(".gz") else open
                with op(p, "rt") as f:
                    return json.load(f)
    if data_dir:
        raise FileNotFoundError("keine Datei fuer %s in %s" % (sym, data_dir))
    url = ("https://query2.finance.yahoo.com/v8/finance/chart/%s"
           "?range=60d&interval=5m&includePrePost=false" % sym)
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        raw = r.read()
    data = json.loads(raw)
    if cache_dir:
        os.makedirs(cache_dir, exist_ok=True)
        with gzip.open(os.path.join(cache_dir, sym + ".json.gz"), "wb") as f:
            f.write(raw)
    time.sleep(0.4)
    return data


def sessions_from_yahoo(data, mk=None):
    mk = mk or US
    """{datum: [(o,h,l,c,v) * 78]} nur fuer vollstaendige regulaere Sitzungen."""
    res = data["chart"]["result"][0]
    q = res["indicators"]["quote"][0]
    days = {}
    for i, ts in enumerate(res.get("timestamp") or []):
        o, h, l, c, v = q["open"][i], q["high"][i], q["low"][i], q["close"][i], q["volume"][i]
        if None in (o, h, l, c):
            continue
        t = datetime.fromtimestamp(ts, mk.tz)
        j = (t.hour * 60 + t.minute - mk.open) // 5
        if 0 <= j < mk.bars and not t.minute % 5:
            days.setdefault(t.date().isoformat(), {})[j] = (o, h, l, c, v or 0)
    out = {}
    for d, bars in days.items():
        # Ein Tag zaehlt, wenn die ersten 15 Minuten vollstaendig sind und hoechstens 10 % der Kerzen fehlen.
        # Fehlende Kerzen (kein einziger Umsatz in 5 Minuten) werden mit dem letzten Schlusskurs gefuellt.
        if len(bars) >= 0.9 * mk.bars and all(j in bars for j in range(3)):
            seq, last = [], None
            for j in range(mk.bars):
                if j in bars:
                    last = bars[j]
                    seq.append(last)
                else:
                    c = last[3]
                    seq.append((c, c, c, c, 0))
            out[d] = seq
    # der juengste Tag kann noch laufen: nur behalten, wenn vollstaendig (oben geprueft)
    return out


# ------------------------------------------------------------------ Ausfuehrung

class Costs:
    def __init__(self, spread_bps, slip_bps, stop_slip_bps, comm_per_share):
        self.half = spread_bps / 2e4
        self.slip = slip_bps / 1e4
        self.stop_slip = stop_slip_bps / 1e4
        self.comm = comm_per_share

    def buy_market(self, px):
        return px * (1 + self.half + self.slip)

    def sell_market(self, px):
        return px * (1 - self.half - self.slip)

    def sell_stop(self, px):
        return px * (1 - self.half - self.slip - self.stop_slip)


def run_trade(bars, fill_bar, entry_fill, stop, target, flat_bar, costs, gross=False):
    """Long-Trade ab Kerze fill_bar (Einstieg zu deren Eroeffnung). Rueckgabe: (exit_px, outcome)."""
    for i in range(fill_bar, len(bars)):
        o, h, l, c, _ = bars[i]
        if i >= flat_bar:                                  # flat by 15:55 -> Eroeffnung dieser Kerze
            return (o if gross else costs.sell_market(o)), "flat"
        if i > fill_bar and o <= stop:                     # Gap durch den Stop
            return (o if gross else costs.sell_stop(o)), "stop-gap"
        if l <= stop:
            return (stop if gross else costs.sell_stop(stop)), "stop"
        if h >= target + 0.01:                             # Limit braucht Durchhandeln
            return (max(target, o) if i > fill_bar else target), "target"
    return bars[-1][3], "flat"


def orb_signal(bars, or_bars, first_bar, last_bar):
    hi = max(b[1] for b in bars[:or_bars])
    lo = min(b[2] for b in bars[:or_bars])
    for i in range(max(or_bars, first_bar), last_bar + 1):
        if bars[i][3] > hi:
            return i, hi, lo
    return None, hi, lo


def stop_price(rule, hi, lo):
    return round((hi + lo) / 2, 2) if rule == "or-mid" else round(lo, 2)


def r_of(entry_fill, exit_px, risk, costs, gross):
    pnl = exit_px - entry_fill - (0 if gross else 2 * costs.comm)
    return pnl / risk


def backtest(universe, stop_rule, k, costs, cfg, rng, gross=False):
    """Liefert ORB-Trades und Baseline-Trades je (tag, ticker)."""
    trades, base = [], []
    for sym, days in universe.items():
        for d, bars in days.items():
            sig, hi, lo = orb_signal(bars, cfg.or_bars, cfg.first_bar, cfg.last_bar)
            if sig is None or sig + 1 >= cfg.flat_bar:
                continue
            stop = stop_price(stop_rule, hi, lo)
            plan_entry = bars[sig][3]
            risk = plan_entry - stop
            if risk <= max(0.01, plan_entry * cfg.min_risk_pct / 100):
                continue
            target = round(plan_entry + k * risk, 2)
            fill_bar = sig + 1
            raw_fill = bars[fill_bar][0]
            if raw_fill <= stop or raw_fill >= target:     # Signal in der Eroeffnung schon erledigt
                continue
            entry_fill = raw_fill if gross else costs.buy_market(raw_fill)
            exit_px, outc = run_trade(bars, fill_bar, entry_fill, stop, target, cfg.flat_bar, costs, gross)
            trade = {"day": d, "sym": sym, "r": r_of(entry_fill, exit_px, risk, costs, gross),
                     "outcome": outc, "bar": sig, "b": None}
            trades.append(trade)

            # Baseline: selber Tag, gleiche Risiko-Geometrie in %, zufaelliger Zeitpunkt
            risk_pct = risk / plan_entry
            rs = []
            for _ in range(cfg.baseline_draws):
                j = rng.randint(max(cfg.or_bars, cfg.first_bar), min(cfg.last_bar, cfg.flat_bar - 2))
                pe = bars[j][3]
                st = round(pe * (1 - risk_pct), 2)
                tg = round(pe * (1 + k * risk_pct), 2)
                rf = bars[j + 1][0]
                if rf <= st or rf >= tg:
                    continue
                ef = rf if gross else costs.buy_market(rf)
                xp, _ = run_trade(bars, j + 1, ef, st, tg, cfg.flat_bar, costs, gross)
                rs.append(r_of(ef, xp, pe - st, costs, gross))
            if rs:
                trade["b"] = sum(rs) / len(rs)
                base.append({"day": d, "sym": sym, "r": trade["b"]})
    return trades, base


# ------------------------------------------------------------------ Statistik

def by_day(rows):
    g = {}
    for t in rows:
        g.setdefault(t["day"], []).append(t["r"])
    return g


def day_bootstrap(trades, base, B, rng):
    """Bootstrap ueber Handelstage: Mittelwert ORB, Mittelwert Baseline, Differenz."""
    gt, gb = by_day(trades), by_day(base)
    days = sorted(gt)
    if not days:
        return None
    means, diffs = [], []
    for _ in range(B):
        s = [rng.choice(days) for _ in days]
        rt = [r for d in s for r in gt[d]]
        rb = [r for d in s for r in gb.get(d, [])]
        mt = sum(rt) / len(rt)
        means.append(mt)
        if rb:
            diffs.append(mt - sum(rb) / len(rb))
    means.sort(); diffs.sort()
    q = lambda a, p: a[min(len(a) - 1, int(p * len(a)))]
    return {
        "mean_ci": (q(means, 0.025), q(means, 0.975)),
        "p_mean_le_0": sum(m <= 0 for m in means) / len(means),
        "edge_ci": (q(diffs, 0.025), q(diffs, 0.975)) if diffs else None,
        "p_edge_le_0": (sum(x <= 0 for x in diffs) / len(diffs)) if diffs else None,
    }


def summarize(trades, base, B, rng):
    if not trades:
        return {"n": 0}
    rs = [t["r"] for t in trades]
    n = len(rs)
    mean = sum(rs) / n
    sd = math.sqrt(sum((r - mean) ** 2 for r in rs) / max(1, n - 1))
    outc = {}
    for t in trades:
        outc[t["outcome"]] = outc.get(t["outcome"], 0) + 1
    out = {"n": n, "days": len(by_day(trades)), "tickers": len({t["sym"] for t in trades}),
           "mean_r": mean, "sd_r": sd, "win_rate": sum(r > 0 for r in rs) / n,
           "baseline_mean_r": (sum(b["r"] for b in base) / len(base)) if base else None,
           "outcomes": outc}
    out.update(day_bootstrap(trades, base, B, rng) or {})
    return out


def split_days(universe, frac):
    days = sorted({d for s in universe.values() for d in s})
    cut = days[int(len(days) * frac)] if days else None
    ins = {s: {d: b for d, b in v.items() if d < cut} for s, v in universe.items()}
    oos = {s: {d: b for d, b in v.items() if d >= cut} for s, v in universe.items()}
    return ins, oos, days, cut


# ------------------------------------------------------------------ Ausgabe

def fmt(s, label):
    if not s.get("n"):
        return "%-28s keine Trades" % label
    lo, hi = s["mean_ci"]
    line = ("%-28s n=%4d  Tage=%3d  E[R]=%+.3f  [%+.3f, %+.3f]  P(E<=0)=%.2f  Treffer=%.0f%%"
            % (label, s["n"], s["days"], s["mean_r"], lo, hi, s["p_mean_le_0"], 100 * s["win_rate"]))
    if s.get("edge_ci"):
        elo, ehi = s["edge_ci"]
        line += "\n%-28s Baseline E[R]=%+.3f   Edge vs. Zufall=%+.3f  [%+.3f, %+.3f]  P(Edge<=0)=%.2f" % (
            "", s["baseline_mean_r"], s["mean_r"] - s["baseline_mean_r"], elo, ehi, s["p_edge_le_0"])
    return line


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--tickers", nargs="*", default=DEFAULT_TICKERS)
    ap.add_argument("--data", help="Ordner mit <TICKER>.json(.gz) im Yahoo-Format (offline)")
    ap.add_argument("--cache", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "cache"))
    ap.add_argument("--stop", choices=["or-mid", "or-low"], default="or-mid")
    ap.add_argument("--k", type=float, default=1.0, help="Ziel in R")
    ap.add_argument("--or-minutes", type=int, default=15)
    ap.add_argument("--first", default="09:45", help="fruehestes Signal (ET)")
    ap.add_argument("--last", default="15:30", help="spaetestes Signal (ET)")
    ap.add_argument("--flat", default="15:55")
    ap.add_argument("--min-risk-pct", type=float, default=0.15, help="Stops enger als das werden verworfen")
    ap.add_argument("--spread-bps", type=float, default=3.0)
    ap.add_argument("--slip-bps", type=float, default=2.0)
    ap.add_argument("--stop-slip-bps", type=float, default=5.0)
    ap.add_argument("--comm", type=float, default=0.0, help="Gebuehr je Aktie und Seite")
    ap.add_argument("--baseline-draws", type=int, default=20)
    ap.add_argument("--boot", type=int, default=3000)
    ap.add_argument("--is-frac", type=float, default=0.6)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--json", help="Ergebnis zusaetzlich als JSON speichern")
    a = ap.parse_args()

    hm = lambda s: bar_index(*map(int, s.split(":")))
    a.or_bars = a.or_minutes // 5
    a.first_bar, a.last_bar, a.flat_bar = hm(a.first), hm(a.last), hm(a.flat)
    costs = Costs(a.spread_bps, a.slip_bps, a.stop_slip_bps, a.comm)

    universe, failed = {}, []
    for sym in a.tickers:
        try:
            universe[sym] = sessions_from_yahoo(load_yahoo(sym, a.data, a.cache))
        except Exception as e:                              # noqa: BLE001
            failed.append("%s (%s)" % (sym, e))
    universe = {s: d for s, d in universe.items() if d}
    if not universe:
        sys.exit("keine Daten geladen: " + "; ".join(failed))
    ins, oos, days, cut = split_days(universe, a.is_frac)
    print("Daten: %d Ticker, %d volle Sitzungen (%s bis %s), Out-of-Sample ab %s"
          % (len(universe), len(days), days[0], days[-1], cut))
    if failed:
        print("Fehlgeschlagen:", ", ".join(failed))
    print("Kosten: Spread %.1f bps, Slippage %.1f bps, Stop-Extra %.1f bps, Gebuehr %.3f $/Aktie\n"
          % (a.spread_bps, a.slip_bps, a.stop_slip_bps, a.comm))

    rng = lambda: random.Random(a.seed)
    report = {}

    # 1) gewaehlte Parameter, komplette Periode: brutto vs. netto
    for gross in (True, False):
        t, b = backtest(universe, a.stop, a.k, costs, a, rng(), gross)
        s = summarize(t, b, a.boot, rng())
        key = "brutto" if gross else "netto"
        report["full_" + key] = s
        print(fmt(s, "Gesamt %s (%s, %.1fR)" % (key, a.stop, a.k)))
    print()

    # 2) Walk-Forward: Raster nur In-Sample bewerten, Sieger Out-of-Sample berichten
    grid = [(st, k) for st in ("or-mid", "or-low") for k in (1.0, 1.5, 2.0)]
    is_res = {}
    for st, k in grid:
        t, b = backtest(ins, st, k, costs, a, rng())
        is_res[(st, k)] = summarize(t, b, 200, rng())
    best = max(grid, key=lambda g: is_res[g].get("mean_r", -9))
    print("Walk-Forward: In-Sample-Raster (netto)")
    for g in grid:
        s = is_res[g]
        print("   %-7s %.1fR  n=%4d  E[R]=%+.3f%s" % (g[0], g[1], s.get("n", 0), s.get("mean_r", float("nan")),
                                                     "   <- gewaehlt" if g == best else ""))
    t, b = backtest(oos, best[0], best[1], costs, a, rng())
    s = summarize(t, b, a.boot, rng())
    report["oos"] = dict(s, params={"stop": best[0], "k": best[1]})
    print(fmt(s, "Out-of-Sample (%s, %.1fR)" % best))
    print()

    # 3) Kosten-Sensitivitaet: ab welchen Kosten kippt es?
    print("Kosten-Sensitivitaet (Gesamt, %s, %.1fR): Spread+Slippage je Seite" % (a.stop, a.k))
    for mult in (0, 0.5, 1, 2, 3):
        c = Costs(a.spread_bps * mult, a.slip_bps * mult, a.stop_slip_bps * mult, a.comm)
        t, _ = backtest(universe, a.stop, a.k, c, a, rng())
        m = sum(x["r"] for x in t) / len(t) if t else float("nan")
        print("   x%.1f  (%4.1f bps Einstieg)  E[R]=%+.3f" % (mult, (a.spread_bps / 2 + a.slip_bps) * mult, m))

    # 4) Urteil
    full = report["full_netto"]
    ok = (full.get("mean_ci", (-1,))[0] > 0 and (full.get("edge_ci") or (-1,))[0] > 0
          and report["oos"].get("mean_r", -1) > 0)
    print("\nUrteil:", "Edge statistisch belastbar (trotzdem: nur 60 Tage, ein Marktregime)."
          if ok else "KEIN belastbarer Edge: Untergrenze des Intervalls <= 0, "
                     "kein Vorsprung vor Zufallseinstieg oder Out-of-Sample negativ.")
    if a.json:
        with open(a.json, "w") as f:
            json.dump(report, f, indent=2, default=str)


if __name__ == "__main__":
    main()
