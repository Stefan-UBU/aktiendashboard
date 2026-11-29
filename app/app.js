/* Breakout-Check: Backtest plus die Werkzeuge aus day-trader-skill (Scanner, Entry, Exit, Budget, Risk,
   Alerts-Uhr, News, Analyst, Pelosi) als reine Web-App auf Schnappschuss-Daten. Keine Orders, kein Server. */
(function () {
  "use strict";
  var D = window.ORB_DATA, PRmeta = window.ORB_PROFILES || {}, PR = PRmeta.profiles || {}, SN = window.ORB_SNAP || {};
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var eur = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 2 });
  var eur0 = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
  var usd = new Intl.NumberFormat("de-DE", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
  var usd0 = new Intl.NumberFormat("de-DE", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
  var pct = new Intl.NumberFormat("de-DE", { style: "percent", maximumFractionDigits: 0 });
  var dec1 = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  var dec2 = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 });
  var int = new Intl.NumberFormat("de-DE");
  var big = new Intl.NumberFormat("de-DE", { notation: "compact", maximumFractionDigits: 1 });
  var dshort = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short" });
  var dmon = new Intl.DateTimeFormat("de-DE", { month: "short", year: "2-digit" });
  var dlong = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "long", year: "numeric" });
  var dwd = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long" });
  var tloc = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit" });
  var dtloc = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  var day = function (s) { return new Date(s + "T12:00:00"); };
  var signed = function (v, f) { return (v > 0 ? "+" : v < 0 ? "−" : "") + (f || eur).format(Math.abs(v)); };
  var spct = function (v) { return v == null ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + dec1.format(Math.abs(v)) + " %"; };
  var NS = "http://www.w3.org/2000/svg";
  var MAXPICK = 20;
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };

  var ICON = {
    bad: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M15 9l-6 6M9 9l6 6"/></svg>',
    good: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M7.5 12.5l3 3 6-6.5"/></svg>',
    warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/></svg>',
    wait: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 7v5l3 2"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 11v6M12 7h.01"/></svg>',
    ext: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/></svg>'
  };

  if (!D) { document.querySelector("main").innerHTML = '<p class="empty">Die Daten fehlen. Bitte export_dashboard.py ausführen und die Seite neu laden.</p>'; return; }
  var TIX = {}; D.tickers.forEach(function (s, i) { TIX[s] = i; });
  var OOS = D.days.indexOf(D.oosFrom);

  // ================================================================ Zustand
  var DEFAULTS = { stop: "or-mid", k: "1", cost: "real", stake: 10, pick: D.defaultPick.slice() };
  var state = Object.assign(JSON.parse(JSON.stringify(DEFAULTS)), store.get("orb-settings", {}));
  state.pick = (state.pick || []).filter(function (s) { return s in TIX; }).slice(0, MAXPICK);
  if (!state.pick.length) state.pick = DEFAULTS.pick.slice();
  var save = function () { store.set("orb-settings", state); };
  var COSTIX = function () { return D.costLevels.indexOf(state.cost); };
  var nameOf = function (s) { return (PR[s] && PR[s].name) || s; };

  // ================================================================ Zeit New York
  var NYF = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, weekday: "short" });
  function ny(date) {
    var o = {}; NYF.formatToParts(date).forEach(function (p) { o[p.type] = p.value; });
    var h = +o.hour % 24;
    return { y: +o.year, m: +o.month, d: +o.day, h: h, mi: +o.minute, wd: o.weekday, iso: o.year + "-" + o.month + "-" + o.day, min: h * 60 + +o.minute };
  }
  function nyToDate(iso, h, mi) {
    var p = iso.split("-").map(Number), guess = Date.UTC(p[0], p[1] - 1, p[2], h, mi), n = ny(new Date(guess));
    var want = Date.UTC(p[0], p[1] - 1, p[2], h, mi), got = Date.UTC(n.y, n.m - 1, n.d, n.h, n.mi);
    return new Date(guess + (want - got));
  }
  var CAL = SN.calendar || { holidays: {}, early: {} };
  function sessionOf(iso) {
    var wd = new Date(iso + "T12:00:00Z").getUTCDay();
    if (wd === 0 || wd === 6) return { open: false, why: "Wochenende" };
    if (CAL.holidays[iso]) return { open: false, why: "Feiertag: " + CAL.holidays[iso] };
    var early = !!CAL.early[iso];
    return { open: true, early: early, why: early ? "Früher Schluss: " + CAL.early[iso] : "", close: early ? 13 * 60 : 16 * 60,
      winFrom: 9 * 60 + 45, winTo: early ? 12 * 60 + 30 : 15 * 60 + 30, flat: early ? 12 * 60 + 55 : 15 * 60 + 55 };
  }
  function addDays(iso, n) { var d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function nextOpenFrom(iso, minNow) {
    for (var i = 0; i < 12; i++) {
      var di = addDays(iso, i), s = sessionOf(di);
      if (s.open && (i > 0 || minNow < 9 * 60 + 30)) return { iso: di, date: nyToDate(di, 9, 30), s: s };
    }
    return null;
  }
  function clockNow() {
    var now = new Date(), n = ny(now), s = sessionOf(n.iso), st;
    if (!s.open) st = "closed";
    else if (n.min < 9 * 60 + 30) st = "pre";
    else if (n.min < s.close) st = "open";
    else st = "post";
    return { now: now, n: n, s: s, st: st };
  }
  var hm = function (min) { return ("0" + Math.floor(min / 60)).slice(-2) + ":" + ("0" + min % 60).slice(-2); };
  var localAt = function (iso, min) { return tloc.format(nyToDate(iso, Math.floor(min / 60), min % 60)); };
  function dur(ms) { var m = Math.max(0, Math.round(ms / 60000)), h = Math.floor(m / 60), d = Math.floor(h / 24); return d >= 1 ? d + " T. " + (h % 24) + " Std." : h ? h + " Std. " + (m % 60) + " Min." : m + " Min."; }

  // ================================================================ Navigation
  var VIEWS = [
    { id: "heute", label: "Heute", icon: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>' },
    { id: "order", label: "Order-Zettel", icon: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>' },
    { id: "backtest", label: "Backtest", icon: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>' },
    { id: "news", label: "News", icon: '<path d="M4 5h13v14H6a2 2 0 01-2-2z"/><path d="M17 8h3v9a2 2 0 01-2 2M8 9h5M8 13h5"/>' },
    { id: "kongress", label: "Kongress", icon: '<path d="M3 21h18M5 21V10M19 21V10M9 21V10M15 21V10M2 10l10-6 10 6z"/>' }
  ];
  document.querySelectorAll("[data-tabs]").forEach(function (t) {
    t.innerHTML = VIEWS.map(function (v) { return '<a href="#' + v.id + '" data-view="' + v.id + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">' + v.icon + "</svg>" + v.label + "</a>"; }).join("");
  });
  var view = "heute";
  function show(v, focus) {
    if (!VIEWS.some(function (x) { return x.id === v; })) v = "heute";
    view = v;
    VIEWS.forEach(function (x) { $("v-" + x.id).hidden = x.id !== v; });
    document.querySelectorAll("[data-view]").forEach(function (a) { if (a.dataset.view === v) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    renderView();
    if (focus) { var h = $("v-" + v).querySelector("h1"); if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); } window.scrollTo(0, 0); }
  }
  function renderView() {
    if (view === "heute") renderToday();
    if (view === "order") renderOrder();
    if (view === "backtest") renderBacktest();
    if (view === "news") renderNews();
    if (view === "kongress") renderCongress();
  }
  function route(focus) {
    var h = decodeURIComponent(location.hash.slice(1));
    if (h.indexOf("aktie-") === 0) { if (!$("profDlg").open || profSym !== h.slice(6)) openProfile(h.slice(6), true); return; }
    if ($("profDlg").open) $("profDlg").close();
    show(h || "heute", focus);
  }
  window.addEventListener("hashchange", function () { route(true); });

  // ================================================================ Meine Aktien
  function renderPicked() {
    $("pickCount").textContent = "(" + state.pick.length + " von " + MAXPICK + ")";
    $("picked").innerHTML = state.pick.map(function (s) {
      return '<span class="tk"><button type="button" class="open" data-prof="' + s + '" title="Profil: ' + esc(nameOf(s)) + '">' + s + '</button>' +
        '<button type="button" class="rm" data-rm="' + s + '" aria-label="' + s + ' entfernen"' + (state.pick.length === 1 ? " disabled" : "") + ">×</button></span>";
    }).join("");
  }
  function picksChanged() { save(); renderPicked(); renderView(); }
  $("picked").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    if (b.dataset.prof) openProfile(b.dataset.prof);
    if (b.dataset.rm) {
      if (state.pick.length === 1) { toast("Mindestens eine Aktie muss gewählt sein"); return; }
      state.pick = state.pick.filter(function (s) { return s !== b.dataset.rm; }); picksChanged();
      var nxt = $("picked").querySelector(".open"); if (nxt) nxt.focus();
      toast(b.dataset.rm + " entfernt");
    }
  });
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-prof]"); if (b && !b.closest("#picked")) openProfile(b.dataset.prof);
    var o = e.target.closest("[data-order]"); if (o) { orderSym = o.dataset.order; prefillOrder(true); if ($("profDlg").open) $("profDlg").close(); location.hash = "#order"; }
  });

  // ================================================================ Rechnen (Backtest)
  function rng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function aggregate(syms, stop, k, ci, noBoot) {
    var c = D.combos[stop + "|" + k], R = c.r[ci], B = c.b[ci], sel = {};
    syms.forEach(function (s) { sel[TIX[s]] = 1; });
    var nd = D.days.length, dS = new Float64Array(nd), dN = new Float64Array(nd), bS = new Float64Array(nd), bN = new Float64Array(nd);
    var n = 0, sum = 0, wins = 0, sB = 0, nB = 0, out = { t: 0, s: 0, f: 0 }, per = {}, oS = 0, oN = 0;
    for (var i = 0; i < c.d.length; i++) {
      if (!sel[c.s[i]]) continue;
      var r = R[i] / 1000, d = c.d[i], sym = D.tickers[c.s[i]];
      n++; sum += r; if (r > 0) wins++; out[c.o[i]]++;
      dS[d] += r; dN[d]++;
      if (B[i] !== null) { bS[d] += B[i] / 1000; bN[d]++; sB += B[i] / 1000; nB++; }
      if (d >= OOS) { oS += r; oN++; }
      var p = per[sym] || (per[sym] = { n: 0, s: 0 }); p.n++; p.s += r;
    }
    var res = { n: n, mean: n ? sum / n : 0, win: n ? wins / n : 0, base: nB ? sB / nB : 0, out: out, per: per, oos: oN ? oS / oN : null, days: 0, curve: [], baseCurve: [] };
    var a = 0, b = 0, used = [];
    for (var j = 0; j < nd; j++) { a += dS[j]; b += bS[j]; res.curve.push(a); res.baseCurve.push(b); if (dN[j]) used.push(j); }
    res.days = used.length;
    if (n && !noBoot) {
      var rand = rng(7), means = [], diffs = [];
      for (var it = 0; it < 1500; it++) {
        var s1 = 0, n1 = 0, s2 = 0, n2 = 0;
        for (var q = 0; q < used.length; q++) { var dd = used[(rand() * used.length) | 0]; s1 += dS[dd]; n1 += dN[dd]; s2 += bS[dd]; n2 += bN[dd]; }
        var m = s1 / n1; means.push(m); if (n2) diffs.push(m - s2 / n2);
      }
      means.sort(function (x, y) { return x - y; }); diffs.sort(function (x, y) { return x - y; });
      var Q = function (arr, p) { return arr[Math.min(arr.length - 1, Math.floor(p * arr.length))]; };
      res.ci = [Q(means, .025), Q(means, .975)];
      res.pLoss = means.filter(function (x) { return x <= 0; }).length / means.length;
      res.edgeCi = diffs.length ? [Q(diffs, .025), Q(diffs, .975)] : [0, 0];
    }
    return res;
  }

  // ================================================================ SVG-Helfer
  function el(tag, attrs, parent) { var e = document.createElementNS(NS, tag); for (var k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; }
  function txt(parent, x, y, s, attrs) { var t = el("text", Object.assign({ x: x, y: y }, attrs || {}), parent); t.textContent = s; return t; }
  function titleNode(s) { var t = document.createElementNS(NS, "title"); t.textContent = s; return t; }
  function niceTicks(min, max, n) {
    var span = max - min || 1, step = Math.pow(10, Math.floor(Math.log10(span / n))), err = n / span * step;
    if (err <= .15) step *= 10; else if (err <= .35) step *= 5; else if (err <= .75) step *= 2;
    var t = [], v = Math.ceil(min / step) * step;
    for (; v <= max + 1e-9; v += step) t.push(Math.round(v / step) * step);
    return t;
  }
  function width(node) { return Math.max(260, Math.round(node.clientWidth || 600)); }
  function lineChart(box, opts) {
    box.innerHTML = "";
    var W = width(box), H = Math.round(Math.min(opts.maxH || 340, Math.max(200, W * 0.45)));
    var m = { t: 14, r: 16, b: 30, l: opts.left || 62 }, n = opts.series[0].vals.length, all = [];
    opts.series.forEach(function (s) { s.vals.forEach(function (v) { if (v != null) all.push(v); }); });
    if (opts.zero) all.push(0);
    var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all), pad = (hi - lo) * 0.08 || 1;
    var ticks = niceTicks(lo - pad, hi + pad, 5), y0 = Math.min(ticks[0], lo), y1 = Math.max(ticks[ticks.length - 1], hi);
    var X = function (i) { return m.l + (W - m.l - m.r) * (n === 1 ? 0 : i / (n - 1)); };
    var Y = function (v) { return m.t + (H - m.t - m.b) * (1 - (v - y0) / (y1 - y0)); };
    var svg = el("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H }, box), g = el("g", { class: "grid" }, svg);
    ticks.forEach(function (t) {
      if (!(opts.zero && t === 0)) el("line", { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), "stroke-dasharray": "2 4" }, g);
      txt(svg, m.l - 8, Y(t) + 4, opts.fmt(t), { "text-anchor": "end" });
    });
    if (opts.zero) el("line", { x1: m.l, x2: W - m.r, y1: Y(0), y2: Y(0), class: "zero" }, svg);
    if (opts.shadeFrom > 0) {
      el("rect", { x: X(opts.shadeFrom), y: m.t, width: W - m.r - X(opts.shadeFrom), height: H - m.t - m.b, fill: "var(--surface-2)", opacity: .6 }, svg);
      txt(svg, X(opts.shadeFrom) + 6, m.t + 14, opts.shadeLabel, { style: "font-size:11px" });
    }
    (opts.xTicks || []).forEach(function (i, k, arr) { txt(svg, X(i), H - 8, opts.label(i, true), { "text-anchor": k === 0 ? "start" : k === arr.length - 1 ? "end" : "middle" }); });
    var path = function (arr) { var s = "", on = false; arr.forEach(function (v, i) { if (v == null) { on = false; return; } s += (on ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1); on = true; }); return s; };
    opts.series.slice().reverse().forEach(function (s) {
      if (s.area) el("path", { d: path(s.vals) + "L" + X(n - 1) + " " + Y(opts.zero ? 0 : y0) + "L" + X(0) + " " + Y(opts.zero ? 0 : y0) + "Z", fill: s.color, opacity: .1 }, svg);
      el("path", { d: path(s.vals), fill: "none", stroke: s.color, "stroke-width": s.width || 2, "stroke-dasharray": s.dash || "none", "stroke-linejoin": "round" }, svg);
    });
    var s0 = opts.series[0];
    el("circle", { cx: X(n - 1), cy: Y(s0.vals[n - 1]), r: 4.5, fill: s0.color, stroke: "var(--surface)", "stroke-width": 2 }, svg);
    var cross = el("line", { y1: m.t, y2: H - m.b, stroke: "var(--fg-3)", "stroke-width": 1, visibility: "hidden" }, svg);
    var dots = opts.series.map(function (s) { return el("circle", { r: 5, fill: s.color, stroke: "var(--surface)", "stroke-width": 2, visibility: "hidden" }, svg); });
    var hit = el("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: "transparent" }, svg);
    var tip = document.createElement("div"); tip.className = "tip"; tip.hidden = true; box.appendChild(tip);
    var idx = n - 1;
    function showAt(i) {
      i = Math.max(0, Math.min(n - 1, i)); idx = i;
      cross.setAttribute("visibility", "visible"); cross.setAttribute("x1", X(i)); cross.setAttribute("x2", X(i));
      var html = "<b>" + opts.label(i, false) + "</b>";
      opts.series.forEach(function (s, k) {
        var v = s.vals[i];
        if (v == null) { dots[k].setAttribute("visibility", "hidden"); return; }
        dots[k].setAttribute("visibility", "visible"); dots[k].setAttribute("cx", X(i)); dots[k].setAttribute("cy", Y(v));
        html += '<div class="row"><span><i class="sw" style="background:' + s.color + '"></i> ' + s.name + "</span><b>" + opts.fmtTip(v) + "</b></div>";
      });
      tip.hidden = false; tip.innerHTML = html;
      var sx = box.clientWidth / W, left = X(i) * sx + 12;
      if (left + tip.offsetWidth > box.clientWidth) left = X(i) * sx - tip.offsetWidth - 12;
      tip.style.left = Math.max(0, left) + "px"; tip.style.top = (m.t * sx) + "px";
    }
    function hide() { cross.setAttribute("visibility", "hidden"); dots.forEach(function (d) { d.setAttribute("visibility", "hidden"); }); tip.hidden = true; }
    hit.addEventListener("pointermove", function (ev) { var r = svg.getBoundingClientRect(), x = (ev.clientX - r.left) * (W / r.width); showAt(Math.round((x - m.l) / (W - m.l - m.r) * (n - 1))); });
    hit.addEventListener("pointerleave", hide);
    box.onkeydown = function (ev) {
      var step = ev.shiftKey ? 10 : 1;
      if (ev.key === "ArrowRight" || ev.key === "ArrowLeft") { ev.preventDefault(); showAt(idx + (ev.key === "ArrowRight" ? step : -step)); }
      if (ev.key === "Home") { ev.preventDefault(); showAt(0); } if (ev.key === "End") { ev.preventDefault(); showAt(n - 1); }
      if (ev.key === "Escape" && !tip.hidden) { ev.preventDefault(); ev.stopPropagation(); hide(); }
    };
    box.onblur = hide;
  }

  // ================================================================ HEUTE: Börsenuhr + Scanner
  var scope = store.get("orb-scope", "mine");
  function renderClock() {
    var c = clockNow(), n = c.n, s = c.s, html, times = [], note = "";
    var label = { closed: "Geschlossen", pre: "Noch nicht geöffnet", open: "Geöffnet", post: "Handel beendet" }[c.st];
    html = '<span class="pill ' + (c.st === "open" ? "open" : "closed") + '"><span class="dot"></span>' + label + "</span>" +
      '<span class="muted">New York: ' + hm(n.min) + " Uhr · bei dir: " + tloc.format(c.now) + " Uhr</span>";
    if (c.st === "open") {
      var closeAt = nyToDate(n.iso, Math.floor(s.close / 60), s.close % 60);
      times.push(fact("Schluss in", dur(closeAt - c.now), "um " + tloc.format(closeAt) + " Uhr bei dir"));
      if (n.min < s.winFrom) times.push(fact("Einstiege ab", localAt(n.iso, s.winFrom) + " Uhr", "erst nach der Morgen-Spanne"));
      else if (n.min <= s.winTo) times.push(fact("Einstiegsfenster", "offen bis " + localAt(n.iso, s.winTo), "danach keine neuen Trades"));
      else times.push(fact("Einstiegsfenster", "geschlossen", "heute keine neuen Trades mehr"));
      times.push(fact("Glattstellen", localAt(n.iso, s.flat) + " Uhr", "15:55 Uhr New York" + (s.early ? " (heute früher)" : "")));
    } else {
      var nx = nextOpenFrom(n.iso, n.min);
      if (nx) {
        times.push(fact("Nächste Eröffnung", dwd.format(nx.date), tloc.format(nx.date) + " Uhr bei dir, in " + dur(nx.date - c.now)));
        times.push(fact("Einstiege frühestens", localAt(nx.iso, nx.s.winFrom) + " Uhr", "nach der 15-Minuten-Spanne"));
        times.push(fact("Glattstellen", localAt(nx.iso, nx.s.flat) + " Uhr", nx.s.early ? "früher Schluss an diesem Tag" : "15:55 Uhr New York"));
      }
      if (!s.open) note = s.why;
    }
    if (s.early && s.open) note = s.why + ": Die Börse schließt um 13:00 Uhr New York.";
    var age = (Date.now() - new Date(D.generated)) / 60000;
    var stale = c.st === "open" && age > 20;
    $("clkState").innerHTML = html;
    $("clkTimes").innerHTML = times.join("");
    $("clkNote").innerHTML = (note ? '<p class="small muted">' + esc(note) + "</p>" : "") +
      '<div class="callout' + (stale ? "" : " info") + '" style="margin-top:8px">' + (stale ? ICON.warn : ICON.info) + "<p>" +
      (stale ? "<b>Die Kursdaten sind " + dur(age * 60000) + " alt.</b> Für einen Einstieg viel zu alt. Prüfe Kurs und Morgen-Spanne bei deinem Broker." :
        "Kursdaten vom " + dtloc.format(new Date(D.generated)) + " Uhr. Die App zeigt Schnappschüsse, keine Live-Kurse.") + "</p></div>";
  }
  function inScope(s) { return scope === "all" || state.pick.indexOf(s) >= 0; }
  var SETUP = {
    breakout_20d: ["20-Tage-Hoch", "Der letzte Schlusskurs liegt über allen Schlusskursen der 20 Tage davor."],
    bull_flag: ["Bullen-Flagge", "Mehr als 10 % gestiegen in 10 Tagen, danach 5 Tage seitwärts in einer Spanne von höchstens 5 %."],
    reclaim_ma20: ["Zurück über 20-Tage-Schnitt", "Gestern unter dem Durchschnitt der letzten 20 Tage geschlossen, heute darüber."],
    oversold: ["Überverkauft", "Der RSI (14 Tage) liegt unter 30. Der Kurs ist stark gefallen. Fallen kann er trotzdem weiter."],
    oversold_bounce: ["Erholung nach Überverkauft", "Gestern war der RSI unter 30, heute schloss die Aktie höher."]
  };
  function renderToday() {
    renderClock();
    $("orbScope").innerHTML = [["mine", "Meine Aktien (" + state.pick.length + ")"], ["all", "Alle " + D.tickers.length]].map(function (o) {
      return '<button type="button" data-scope="' + o[0] + '" aria-pressed="' + (scope === o[0]) + '">' + o[1] + "</button>"; }).join("");
    var list = D.tickers.filter(inScope).map(function (s) { return { s: s, o: (PR[s] || {}).orb }; }).filter(function (x) { return x.o; });
    var trig = list.filter(function (x) { return x.o.status === "triggered"; }).sort(function (a, b) { return a.o.time < b.o.time ? -1 : 1; });
    var wait = list.filter(function (x) { return x.o.status === "waiting"; }).sort(function (a, b) { return a.o.distPct - b.o.distPct; });
    var rest = list.length - trig.length - wait.length;
    var od = list.length ? list[0].o.date : null, todayNY = ny(new Date()).iso;
    $("orb-sub").innerHTML = od ? "Sitzung vom " + dwd.format(day(od)) + (od === todayNY ? " (heute)" : ", nicht heute") + ". " +
      trig.length + " von " + list.length + " Aktien sind über ihre Morgen-Spanne ausgebrochen. Signal = erste 5-Minuten-Kerze, die über dem Hoch der ersten 15 Minuten schließt." : "";
    var tz = function (o) { return o.time ? o.time + " Uhr NY (" + localAt(o.date, +o.time.slice(0, 2) * 60 + +o.time.slice(3)) + " bei dir)" : ""; };
    var rows = trig.map(function (x) {
      return '<li><button type="button" class="rowbtn" data-prof="' + x.s + '"><span class="sym">' + x.s + '</span><span class="main"><span>' + esc(nameOf(x.s)) + "</span><small>Ausbruch um " + tz(x.o) + " bei " + usd.format(x.o.price) + " · Spanne " + usd.format(x.o.orLow) + " – " + usd.format(x.o.orHigh) + '</small></span><span class="side"><b>' + spct(x.o.overPct) + "</b><small>über Hoch</small></span></button></li>";
    }).concat(wait.map(function (x) {
      return '<li><button type="button" class="rowbtn" data-prof="' + x.s + '"><span class="sym">' + x.s + '</span><span class="main"><span>' + esc(nameOf(x.s)) + "</span><small>Noch kein Ausbruch · zuletzt " + usd.format(x.o.last) + " um " + x.o.lastTime + ' Uhr NY</small></span><span class="side"><b>' + spct(x.o.distPct) + "</b><small>bis zum Hoch</small></span></button></li>";
    }));
    $("orbList").innerHTML = rows.length ? rows.join("") + (rest ? '<li><p class="small muted" style="padding:12px 6px">' + rest + " weitere ohne Ausbruch im Einstiegsfenster (bis 15:30 Uhr NY).</p></li>" : "") :
      '<li class="empty">Keine Ausbrüche bei ' + (scope === "mine" ? "deinen Aktien" : "den Aktien der App") + " in dieser Sitzung.</li>";

    var hits = D.tickers.filter(inScope).map(function (s) { return { s: s, sc: (PR[s] || {}).scan }; }).filter(function (x) { return x.sc && x.sc.setups.length; });
    var asOf = (PR[D.tickers[0]] || {}).scan; asOf = asOf && asOf.asOf;
    $("setup-sub").textContent = "Aus Tagesschlusskursen bis " + (asOf ? dlong.format(day(asOf)) : "–") + ". " + hits.length + " Treffer. Regeln wie im Scanner von day-trader-skill.";
    $("setupList").innerHTML = hits.length ? hits.map(function (x) {
      return '<li><button type="button" class="rowbtn" data-prof="' + x.s + '"><span class="sym">' + x.s + '</span><span class="main"><span>' + esc(nameOf(x.s)) + "</span><small>" +
        x.sc.setups.map(function (k) { return '<span class="tag">' + SETUP[k][0] + "</span>"; }).join("") + '</small></span><span class="side">' + (x.sc.rsi != null ? "RSI " + dec1.format(x.sc.rsi) : "") + "</span></button></li>";
    }).join("") : '<li class="empty">Kein Muster bei ' + (scope === "mine" ? "deinen Aktien" : "den Aktien der App") + ".</li>";
    $("setupGloss").innerHTML = Object.keys(SETUP).map(function (k) { return "<div><dt>" + SETUP[k][0] + "</dt><dd>" + SETUP[k][1] + "</dd></div>"; }).join("");
  }
  $("orbScope").addEventListener("click", function (e) { var b = e.target.closest("[data-scope]"); if (!b) return; scope = b.dataset.scope; store.set("orb-scope", scope); renderToday(); });
  setInterval(function () { if (view === "heute" && !document.hidden) renderClock(); }, 30000);

  // ================================================================ ORDER-ZETTEL (Exit + Budget + Risk)
  var RULES_DEF = [
    ["budget", "Kapital für Daytrading (€)", 5000, "Nur Geld, dessen Verlust du verkraftest."],
    ["cashBuffer", "Bargeld-Puffer (%)", 10, "Bleibt immer frei."],
    ["maxPos", "Größte Position (% des Kapitals)", 75, ""],
    ["maxOrder", "Größte Order (€)", 4000, ""],
    ["minOrder", "Kleinste Order (€)", 5, ""],
    ["maxLoss", "Höchstverlust je Trade (€)", 50, "Verlust, wenn der Stop greift."],
    ["maxDaily", "Höchstverlust je Tag (€)", 150, "Summe der möglichen Verluste aller Einstiege."],
    ["maxTrades", "Höchstens Trades pro Tag", 3, ""],
    ["minRR", "Mindest-Chance/Risiko", 1, "Ziel geteilt durch Risiko."]
  ];
  var rules = Object.assign({}, RULES_DEF.reduce(function (o, r) { o[r[0]] = r[2]; return o; }, {}), store.get("orb-rules", {}));
  var orderSym = store.get("orb-order-sym", state.pick[0]);
  $("rules").innerHTML = RULES_DEF.map(function (r) {
    return '<label class="f">' + r[1] + '<input type="number" step="any" min="0" data-rule="' + r[0] + '" value="' + rules[r[0]] + '" inputmode="decimal">' + (r[3] ? "<small>" + r[3] + "</small>" : "") + "</label>";
  }).join("");
  $("rules").addEventListener("input", function (e) { var k = e.target.dataset.rule; if (!k) return; var v = parseFloat(e.target.value); if (isFinite(v) && v >= 0) { rules[k] = v; store.set("orb-rules", rules); calcOrder(); } });
  ["tHi", "tLo", "tFx", "tTrades", "tRiskUsed"].forEach(function (id) { $(id).addEventListener("input", function () { if (id === "tFx") store.set("orb-fx", $("tFx").value); calcOrder(); }); });
  $("tFx").value = store.get("orb-fx", "1.10");
  document.querySelectorAll('input[name="tStop"], input[name="tK"]').forEach(function (r) { r.addEventListener("change", calcOrder); });
  $("tSym").addEventListener("change", function () { orderSym = this.value; store.set("orb-order-sym", orderSym); prefillOrder(true); });

  function renderOrder() {
    if (!(orderSym in TIX)) orderSym = state.pick[0];
    var mine = state.pick.slice(), others = D.tickers.filter(function (s) { return mine.indexOf(s) < 0; });
    var opt = function (s) { return '<option value="' + s + '"' + (s === orderSym ? " selected" : "") + ">" + s + " · " + esc(nameOf(s)) + "</option>"; };
    $("tSym").innerHTML = '<optgroup label="Meine Aktien">' + mine.map(opt).join("") + '</optgroup><optgroup label="Weitere">' + others.map(opt).join("") + "</optgroup>";
    if (!$("tHi").value) prefillOrder(false); else calcOrder();
  }
  function prefillOrder(force) {
    var p = PR[orderSym] || {}, o = p.orb, it = p.intraday || {}, todayNY = ny(new Date()).iso;
    store.set("orb-order-sym", orderSym);
    if (force || !$("tHi").value) {
      if (o && o.orHigh && o.date === todayNY) {
        $("tHi").value = o.orHigh; $("tLo").value = o.orLow;
        $("tSrc").innerHTML = "Morgen-Spanne von heute aus den Daten (Stand " + o.lastTime + " Uhr NY). Vergleiche sie mit deinem Broker.";
      } else if (p.last && it.orWidthPct) {
        $("tHi").value = (p.last * (1 + it.orWidthPct / 200)).toFixed(2); $("tLo").value = (p.last * (1 - it.orWidthPct / 200)).toFixed(2);
        $("tSrc").innerHTML = "<b>Beispielwerte</b> aus dem letzten Schlusskurs (" + usd.format(p.last) + ") und der typischen Spanne von " + orderSym + ". Trage nach " + localAt(todayNY, 9 * 60 + 45) + " Uhr die echten Werte ein.";
      }
    }
    if ($("tSym").value !== orderSym && $("tSym").querySelector('option[value="' + orderSym + '"]')) $("tSym").value = orderSym;
    calcOrder();
  }
  function calcOrder() {
    var g = function (id) { return parseFloat(String($(id).value).replace(",", ".")); };
    var hi = g("tHi"), lo = g("tLo"), fx = g("tFx"), tradesToday = g("tTrades") || 0, riskUsed = g("tRiskUsed") || 0;
    var stopRule = document.querySelector('input[name="tStop"]:checked').value, k = +document.querySelector('input[name="tK"]:checked').value;
    var checks = [], row = function (a, b) { return "<div><span>" + a + "</span><b>" + b + "</b></div>"; };
    var add = function (kind, title, detail) { checks.push({ kind: kind, title: title, detail: detail }); };
    if (!(hi > 0 && lo > 0 && fx > 0) || lo >= hi) {
      $("tVerdict").innerHTML = '<span class="pill warn">' + ICON.warn + "<span>Eingaben prüfen</span></span>";
      $("tLevels").innerHTML = row(lo >= hi ? "Das Tief muss unter dem Hoch liegen." : "Bitte Hoch, Tief und Wechselkurs eintragen.", "");
      $("tChecks").innerHTML = ""; $("tSlip").textContent = ""; return;
    }
    var entry = hi, stop = +(stopRule === "or-mid" ? (hi + lo) / 2 : lo).toFixed(2), rps = entry - stop, target = +(entry + k * rps).toFixed(2);
    var R = rules, cap = R.budget * fx, lim = [
      ["Höchstverlust je Trade", Math.floor(R.maxLoss * fx / rps)],
      ["größte Position", Math.floor(cap * R.maxPos / 100 / entry)],
      ["größte Order", Math.floor(R.maxOrder * fx / entry)],
      ["Bargeld nach Puffer", Math.floor(cap * (1 - R.cashBuffer / 100) / entry)]
    ];
    var qty = Math.min.apply(null, lim.map(function (l) { return l[1]; })), by = lim.filter(function (l) { return l[1] === qty; })[0][0];
    qty = Math.max(0, qty);
    var valUsd = qty * entry, valEur = valUsd / fx, lossUsd = qty * rps, lossEur = lossUsd / fx;
    // Prüfungen nach trader-risk
    add("ok", "Verlust-Ausstieg gesetzt", "Stop " + usd.format(stop) + " liegt unter dem Einstieg.");
    if (rps / entry * 100 < 0.15) add("block", "Stop zu eng", "Nur " + dec2.format(rps / entry * 100) + " % Abstand. Die Rückrechnung lässt solche Trades aus, weil Kosten sie auffressen.");
    if (qty < 1) add("block", "Stop zu weit für dein Risiko", "Schon 1 Aktie würde mehr als " + eur0.format(R.maxLoss) + " riskieren. Keine kleinere Order, sondern kein Trade.");
    else add("ok", "Verlust je Trade", eur.format(lossEur) + " von höchstens " + eur0.format(R.maxLoss) + ". Stückzahl begrenzt durch: " + by + ".");
    add(k >= R.minRR ? "ok" : "block", "Chance/Risiko " + dec2.format(k) + " : 1", "Mindestens " + dec2.format(R.minRR) + " : 1 verlangt.");
    if (qty >= 1) add(valEur >= R.minOrder ? "ok" : "block", "Ordergröße", eur0.format(valEur) + " (zwischen " + eur0.format(R.minOrder) + " und " + eur0.format(R.maxOrder) + ").");
    add(riskUsed + lossEur <= R.maxDaily ? "ok" : "block", "Tagesverlust-Grenze", "Bisher " + eur0.format(riskUsed) + " riskiert, mit diesem Trade " + eur0.format(riskUsed + lossEur) + " von höchstens " + eur0.format(R.maxDaily) + ".");
    add(tradesToday < R.maxTrades ? "ok" : "block", "Trades pro Tag", tradesToday + " von höchstens " + R.maxTrades + " schon gehandelt.");
    var c = clockNow(), n = c.n, s = c.s;
    if (c.st === "open" && n.min >= s.winFrom && n.min <= s.winTo) add("ok", "Einstiegsfenster offen", "Bis " + localAt(n.iso, s.winTo) + " Uhr bei dir.");
    else if (c.st === "open" && n.min > s.winTo) add("block", "Einstiegsfenster geschlossen", "Nach " + localAt(n.iso, s.winTo) + " Uhr bei dir keine neuen Einstiege mehr.");
    else { var nx = c.st === "open" || c.st === "pre" ? { iso: n.iso, s: s } : nextOpenFrom(n.iso, n.min); add("wait", "Noch nicht im Einstiegsfenster", nx ? "Frühestens " + (nx.iso === n.iso ? "heute" : dwd.format(day(nx.iso))) + " ab " + localAt(nx.iso, nx.s.winFrom) + " Uhr bei dir." : ""); }
    if (s.open && s.early) add("wait", "Heute früher Schluss", "Die Börse schließt um 13:00 Uhr New York, glattstellen bis " + localAt(n.iso, s.flat) + " Uhr bei dir.");
    var bt = aggregate([orderSym], stopRule, String(k), D.costLevels.indexOf("real"), true);
    if (bt.n) add(bt.mean > 0 ? "ok" : "wait", "Rückrechnung " + orderSym + " (diese Einstellung)", signed(bt.mean * R.maxLoss) + " je Trade bei " + eur0.format(R.maxLoss) + " Risiko, " + bt.n + " Trades, nach Kosten. " + (bt.mean > 0 ? "Bei so wenigen Trades kann das Zufall sein." : "Die Regel hat hier Geld verloren."));
    var blocks = checks.filter(function (x) { return x.kind === "block"; }).length, waits = checks.filter(function (x) { return x.kind === "wait"; }).length;
    $("tVerdict").innerHTML = blocks ? '<span class="pill bad">' + ICON.bad + "<span>Nicht handeln: " + blocks + (blocks === 1 ? " Regel verletzt" : " Regeln verletzt") + "</span></span>" :
      waits ? '<span class="pill warn">' + ICON.wait + "<span>Regeln erfüllt, aber noch warten</span></span>" : '<span class="pill good">' + ICON.good + "<span>Regeln erfüllt</span></span>";
    var flatIso = c.st === "open" || c.st === "pre" ? n.iso : (nextOpenFrom(n.iso, n.min) || { iso: n.iso }).iso, flatS = sessionOf(flatIso);
    $("tLevels").innerHTML =
      row("Kaufsignal: 5-Minuten-Kerze schließt über", usd.format(entry)) +
      row("Verlust-Ausstieg (" + (stopRule === "or-mid" ? "Mitte der Spanne" : "Tief der Spanne") + ")", usd.format(stop) + " (−" + dec2.format(rps / entry * 100) + " %)") +
      row("Gewinnziel (" + dec2.format(k) + "× Risiko)", usd.format(target) + " (+" + dec2.format(k * rps / entry * 100) + " %)") +
      row("Stückzahl", qty >= 1 ? int.format(qty) + " Stück · " + usd0.format(valUsd) + " ≈ " + eur0.format(valEur) : "keine") +
      row("Möglicher Verlust am Stop", qty >= 1 ? usd.format(lossUsd) + " ≈ " + eur.format(lossEur) : "–") +
      row("Spätestens glattstellen", (flatS.open ? localAt(flatIso, flatS.flat) : "21:55") + " Uhr bei dir");
    var ok = function (kd) { return { ok: ICON.good, block: ICON.bad, wait: ICON.wait }[kd]; };
    $("tChecks").innerHTML = checks.map(function (x) { return '<li class="' + x.kind + '">' + ok(x.kind) + "<div><b>" + esc(x.title) + "</b><small>" + esc(x.detail) + "</small></div></li>"; }).join("");
    $("tSlip").textContent = qty < 1 || blocks ? "Kein Zettel: " + (qty < 1 ? "Stop zu weit für dein Risiko." : "mindestens eine Regel ist verletzt (siehe Prüfungen).") :
      "ORDER-ZETTEL  " + orderSym + " · " + nameOf(orderSym) + "\n" +
      "Nur gültig, wenn eine 5-Minuten-Kerze über " + usd.format(entry) + " schließt.\n\n" +
      "Kauf:         " + qty + " Stück, nach Schluss der Signal-Kerze\n" +
      "Ordertyp:     Bracket-Order (Kauf mit Stop-Loss und Take-Profit), nur heute gültig\n" +
      "Stop-Loss:    " + usd.format(stop) + "   (Verlust ca. " + eur.format(lossEur) + ")\n" +
      "Take-Profit:  " + usd.format(target) + "\n" +
      "Glattstellen: spätestens " + (flatS.open ? localAt(flatIso, flatS.flat) : "21:55") + " Uhr deutscher Zeit\n\n" +
      "Einsatz ca. " + usd0.format(valUsd) + " (≈ " + eur0.format(valEur) + " bei " + dec2.format(fx) + " $/€).\n" +
      "Kauft der Broker teurer als " + usd.format(entry) + ", steigt der Verlust am Stop.\n" +
      "Ein Stop ist kein garantierter Kurs.";
  }
  $("tCopy").addEventListener("click", function () {
    var t = $("tSlip").textContent;
    var fallback = function () { var r = document.createRange(); r.selectNodeContents($("tSlip")); var s = getSelection(); s.removeAllRanges(); s.addRange(r); toast("Text markiert: jetzt kopieren"); };
    if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { toast("Zettel kopiert"); }, fallback); else fallback();
  });

  // ================================================================ BACKTEST
  function fmtBps(m) { var b = (D.costBps.spread / 2 + D.costBps.slip) * m; return new Intl.NumberFormat("de-DE", { maximumFractionDigits: 3 }).format(b / 100) + " %"; }
  var costText = { none: "Ohne Kosten. Unrealistisch, zeigt aber, ob die Idee überhaupt funktioniert.", low: "Etwa " + fmtBps(0.5) + " je Kauf. Sehr gute Ausführung bei großen Aktien.",
    real: "Etwa " + fmtBps(1) + " je Kauf, beim Verlust-Ausstieg mehr. Typisch für große US-Aktien.", high: "Etwa " + fmtBps(2) + " je Kauf. Hektische Märkte oder kleinere Aktien." };
  var stopText = { "or-mid": "Ausstieg in der Mitte der Morgen-Spanne. Kleinere Verluste, aber er greift öfter.", "or-low": "Ausstieg am Tiefpunkt der Morgen-Spanne. Greift seltener, dafür passen weniger Aktien in dein Risiko." };
  function syncInputs() {
    document.querySelectorAll('aside input[type=radio]').forEach(function (r) { r.checked = String(state[r.name]) === r.value; });
    $("stake").value = state.stake;
  }
  document.querySelectorAll('aside input[type=radio]').forEach(function (r) { r.addEventListener("change", function () { state[r.name] = r.value; save(); renderBacktest(); }); });
  $("stake").addEventListener("input", function () { var v = parseFloat(String(this.value).replace(",", ".")); if (isFinite(v) && v > 0) { state.stake = Math.min(v, 100000); save(); renderBacktest(); } });
  $("resetBtn").addEventListener("click", function () { var p = state.pick; state = JSON.parse(JSON.stringify(DEFAULTS)); state.pick = p; save(); syncInputs(); renderBacktest(); toast("Einstellungen zurückgesetzt"); });
  function chip(a, b) { return '<span class="chip">' + a + ": <b>" + b + "</b></span>"; }
  function kpi(l, v, h, sign) { var cls = sign === undefined ? "" : sign < 0 ? " neg" : sign > 0 ? " pos" : ""; return '<div class="kpi"><span class="label">' + l + '</span><span class="value' + cls + '">' + v + '</span><span class="hint">' + h + "</span></div>"; }
  function renderBacktest() {
    var S = +state.stake, c = aggregate(state.pick, state.stop, state.k, COSTIX());
    $("stop-help").textContent = stopText[state.stop]; $("cost-help").textContent = costText[state.cost];
    if (!c.n) {
      $("v-pill").className = "pill warn"; $("v-pill").innerHTML = ICON.warn + "<span>Keine Trades</span>";
      $("v-lead").textContent = "Bei dieser Auswahl hat die Regel im Zeitraum kein einziges Mal ausgelöst. Wähle weitere Aktien.";
      ["v-chips", "kpis", "eqChart", "outChart", "ciChart", "tkChart", "eqTable", "tkTable"].forEach(function (id) { $(id).innerHTML = ""; }); return;
    }
    var kind = c.ci[1] < 0 ? "bad" : (c.ci[0] > 0 && c.edgeCi[0] > 0 ? "good" : "warn");
    $("v-pill").className = "pill " + kind; $("v-pill").innerHTML = ICON[kind] + "<span>" + { bad: "Verliert Geld", good: "Verdient Geld", warn: "Kein klares Ergebnis" }[kind] + "</span>";
    var total = c.mean * c.n * S, who = state.pick.length === 1 ? "bei " + state.pick[0] : "bei deinen " + state.pick.length + " Aktien";
    $("v-lead").innerHTML = kind === "bad" ? "Mit diesen Einstellungen hättest du " + who + " pro Trade im Schnitt <strong>" + eur.format(Math.abs(c.mean * S)) + "</strong> verloren, nach " + int.format(c.n) + " Trades also <strong>" + eur0.format(Math.abs(total)) + "</strong>."
      : kind === "good" ? "Mit diesen Einstellungen hättest du " + who + " pro Trade im Schnitt <strong>" + eur.format(c.mean * S) + "</strong> verdient, nach " + int.format(c.n) + " Trades also <strong>" + eur0.format(total) + "</strong>."
      : "Im Schnitt " + (c.mean < 0 ? "Verlust" : "Gewinn") + " von <strong>" + eur.format(Math.abs(c.mean * S)) + "</strong> pro Trade " + who + ", aber das kann auch Zufall sein" + (c.n < 150 ? ": " + int.format(c.n) + " Trades sind zu wenige für ein klares Urteil." : ".");
    $("v-chips").innerHTML = chip(c.mean > c.base ? "Besser als zufällig kaufen" : "Schlechter als zufällig kaufen", signed((c.mean - c.base) * S) + " je Trade") +
      (c.oos !== null ? chip("Jüngste " + (D.days.length - OOS) + " Tage", signed(c.oos * S) + " je Trade") : "") +
      chip("Geprüft", int.format(c.n) + " Trades, " + state.pick.length + (state.pick.length === 1 ? " Aktie, " : " Aktien, ") + c.days + " Tage");
    $("kpis").innerHTML = kpi("Gesamtergebnis", signed(total, eur0), "bei " + eur0.format(S) + " Risiko je Trade", total) + kpi("Pro Trade", signed(c.mean * S), "Durchschnitt", c.mean) +
      kpi("Trefferquote", pct.format(c.win), "Trades mit Gewinn") + kpi("Verlust-Wahrscheinlichkeit", pct.format(c.pLoss), "dass die Strategie im Schnitt verliert");
    drawEquity(c, S); drawOutcomes(c); drawCI(c, S); drawTickers(c, S);
  }
  function drawEquity(c, S) {
    var a = c.curve.map(function (v) { return v * S; }), b = c.baseCurve.map(function (v) { return v * S; }), n = a.length;
    lineChart($("eqChart"), { series: [{ vals: a, color: "var(--series-1)", name: "Strategie", area: true, width: 2.25 }, { vals: b, color: "var(--series-2)", name: "Zufällig", dash: "6 4" }],
      zero: true, fmt: function (v) { return eur0.format(v); }, fmtTip: function (v) { return signed(v, eur0); }, label: function (i, sh) { return (sh ? dshort : dlong).format(day(D.days[i])); },
      xTicks: [0, OOS, n - 1], shadeFrom: OOS, shadeLabel: "jüngste Tage" });
    $("eqChart").setAttribute("aria-label", "Liniendiagramm Kontoverlauf. Pfeiltasten zeigen einzelne Tage.");
    $("eq-desc").textContent = "Am Ende: Strategie " + signed(a[n - 1], eur0) + ", zufälliger Kaufzeitpunkt " + signed(b[n - 1], eur0) + ". Mit Maus, Finger oder Pfeiltasten siehst du jeden Tag einzeln.";
    $("eqTable").innerHTML = "<table><thead><tr><th>Tag</th><th>Strategie</th><th>Zufällig</th></tr></thead><tbody>" + D.days.map(function (d, i) { return "<tr><td>" + dlong.format(day(d)) + "</td><td>" + signed(a[i], eur0) + "</td><td>" + signed(b[i], eur0) + "</td></tr>"; }).join("") + "</tbody></table>";
  }
  function drawOutcomes(c) {
    var box = $("outChart"); box.innerHTML = "";
    var W = width(box), o = c.out, tot = o.t + o.s + o.f;
    var parts = [{ k: "Gewinnziel erreicht", v: o.t, col: "var(--series-1)" }, { k: "Verlust-Ausstieg", v: o.s, col: "var(--series-2)" }, { k: "Abends verkauft", v: o.f, col: "var(--series-3)" }];
    var svg = el("svg", { viewBox: "0 0 " + W + " 28", width: W, height: 28 }, box), x = 0, avail = W - 4;
    parts.forEach(function (p) { var w = avail * p.v / tot; if (w > 0) el("rect", { x: x, y: 0, width: w, height: 28, rx: 4, fill: p.col }, svg).appendChild(titleNode(p.k + ": " + int.format(p.v))); x += w + 2; });
    var lg = document.createElement("div"); lg.className = "legend"; lg.style.marginTop = "12px";
    lg.innerHTML = parts.map(function (p) { return '<span><i class="box" style="background:' + p.col + '"></i>' + p.k + " <b>" + pct.format(p.v / tot) + "</b></span>"; }).join("");
    box.appendChild(lg);
    $("out-desc").textContent = "Bei " + pct.format(o.s / tot) + " der Trades griff der Verlust-Ausstieg, " + pct.format(o.t / tot) + " erreichten das Gewinnziel.";
  }
  function drawCI(c, S) {
    var box = $("ciChart"); box.innerHTML = "";
    var W = width(box), H = 118, m = { l: 12, r: 12 };
    var rows = [{ k: "Strategie", mean: c.mean * S, lo: c.ci[0] * S, hi: c.ci[1] * S, col: "var(--series-1)" }, { k: "Vorsprung vor Zufall", mean: (c.mean - c.base) * S, lo: c.edgeCi[0] * S, hi: c.edgeCi[1] * S, col: "var(--fg-2)" }];
    var vals = [0]; rows.forEach(function (r) { vals.push(r.lo, r.hi); });
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals), pad = (hi - lo) * .15 || 1; lo -= pad; hi += pad;
    var X = function (v) { return m.l + (W - m.l - m.r) * (v - lo) / (hi - lo); };
    var svg = el("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H }, box);
    el("line", { x1: X(0), x2: X(0), y1: 4, y2: H - 18, class: "zero", "stroke-dasharray": "3 3" }, svg);
    txt(svg, X(0), H - 4, "0 € = weder Gewinn noch Verlust", { "text-anchor": X(0) > W * .6 ? "end" : X(0) < W * .4 ? "start" : "middle" });
    rows.forEach(function (r, i) {
      var y = 28 + i * 44;
      txt(svg, m.l, y - 10, r.k, { style: "font-weight:700;fill:var(--fg)" });
      el("rect", { x: X(r.lo), y: y - 3, width: Math.max(2, X(r.hi) - X(r.lo)), height: 6, rx: 3, fill: r.col, opacity: .35 }, svg);
      el("circle", { cx: X(r.mean), cy: y, r: 6, fill: r.col, stroke: "var(--surface)", "stroke-width": 2 }, svg).appendChild(titleNode(r.k + ": " + signed(r.mean) + " (" + signed(r.lo) + " bis " + signed(r.hi) + ")"));
      var right = X(r.hi) + 120 > W;
      txt(svg, right ? X(r.lo) - 8 : X(r.hi) + 8, y + 4, signed(r.lo) + " bis " + signed(r.hi), { "text-anchor": right ? "end" : "start", style: "font-size:11px" });
    });
    $("ci-desc").textContent = (c.pLoss >= .95 || c.pLoss <= .05 ? "Das Ergebnis ist ziemlich eindeutig: " : "Das Ergebnis ist unsicher: ") + "In " + pct.format(c.pLoss) + " der 1.500 Neumischungen lag die Strategie im Schnitt im Minus. " +
      (c.edgeCi[1] < 0 ? "Sie war fast immer schlechter als zufälliges Kaufen." : c.edgeCi[0] > 0 ? "Sie war fast immer besser als zufälliges Kaufen." : "Ob sie besser ist als zufälliges Kaufen, lässt sich nicht sagen.");
  }
  function drawTickers(c, S) {
    var box = $("tkChart"); box.innerHTML = "";
    var list = state.pick.map(function (k) { var p = c.per[k]; return { k: k, n: p ? p.n : 0, v: p ? p.s / p.n * S : 0 }; }).sort(function (p, q) { return q.v - p.v; });
    var W = width(box), row = 36, m = { t: 4, l: 64, r: 104 }, H = m.t + row * list.length + 4;
    var mx = Math.max.apply(null, list.map(function (p) { return Math.abs(p.v); })) || 1, mid = m.l + (W - m.l - m.r) / 2, half = (W - m.l - m.r) / 2 - 4;
    var svg = el("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H }, box);
    list.forEach(function (p, i) {
      var y = m.t + i * row, w = half * Math.abs(p.v) / mx;
      var g = el("g", { class: "rowhit", tabindex: 0, role: "button", "aria-label": "Profil " + p.k + ": " + (p.n ? signed(p.v) + " je Trade, " + p.n + " Trades" : "kein Signal") }, svg);
      el("rect", { class: "bg", x: 0, y: y, width: W, height: row - 2, rx: 8, fill: "transparent" }, g);
      txt(g, 10, y + 22, p.k, { style: "fill:var(--accent);font-weight:700;font-size:13px" });
      if (p.n) el("rect", { x: p.v >= 0 ? mid : mid - w, y: y + 10, width: Math.max(1, w), height: row - 22, rx: 3, fill: p.v >= 0 ? "var(--pos)" : "var(--neg)" }, g);
      txt(g, W - 10, y + 22, p.n ? signed(p.v) + " · " + p.n + "×" : "kein Signal", { "text-anchor": "end", style: "font-size:12px" });
      g.addEventListener("click", function () { openProfile(p.k); });
      g.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openProfile(p.k); } });
    });
    el("line", { x1: mid, x2: mid, y1: 0, y2: H, class: "zero" }, svg);
    $("tk-desc").textContent = list.filter(function (p) { return p.v > 0; }).length + " von " + list.length + " Aktien lagen im Plus. Hinter dem Betrag steht die Zahl der Trades; bei so wenigen Trades je Aktie entscheidet oft der Zufall.";
    $("tkTable").innerHTML = "<table><thead><tr><th>Aktie</th><th>Trades</th><th>Pro Trade</th><th>Summe</th></tr></thead><tbody>" +
      list.map(function (p) { return '<tr><td><button type="button" class="linkbtn" data-prof="' + p.k + '">' + p.k + "</button></td><td>" + p.n + "</td><td>" + signed(p.v) + "</td><td>" + signed(p.v * p.n, eur0) + "</td></tr>"; }).join("") + "</tbody></table>";
  }

  // ================================================================ NEWS
  var newsTag = "Alle";
  function ago(t) { var h = (Date.now() / 1000 - t) / 3600; if (h < 1) return "vor wenigen Minuten"; if (h < 24) return "vor " + Math.round(h) + " Std."; var d = Math.round(h / 24); return d === 1 ? "gestern" : "vor " + d + " Tagen"; }
  function touches(n, s) { var nm = (nameOf(s) || "").split(/[ ,.]/)[0].toLowerCase(); return n.rel.indexOf(s) >= 0 || n.title.indexOf(s) >= 0 || (nm.length > 2 && n.title.toLowerCase().indexOf(nm) >= 0); }
  function relevant(n, s) { var nm = (nameOf(s) || "").split(/[ ,.]/)[0].toLowerCase(); return n.title.indexOf(s) >= 0 || (nm.length > 2 && n.title.toLowerCase().indexOf(nm) >= 0) || n.rel[0] === s; }
  function renderNews() {
    var seen = {}, items = [];
    state.pick.forEach(function (s) {
      ((PR[s] || {}).news || []).forEach(function (n) {
        if (!relevant(n, s)) return;
        if (seen[n.link]) return; seen[n.link] = 1;
        items.push(Object.assign({}, n, { mine: state.pick.filter(function (x) { return touches(n, x); }) }));
      });
    });
    items.sort(function (a, b) { return (b.t || 0) - (a.t || 0); });
    var tags = {}; items.forEach(function (n) { (n.tags || []).forEach(function (t) { tags[t] = (tags[t] || 0) + 1; }); });
    if (newsTag !== "Alle" && !tags[newsTag]) newsTag = "Alle";
    $("news-sub").textContent = items.length + " Schlagzeilen von Yahoo Finance zu deinen " + state.pick.length + " Aktien, abgerufen am " + dtloc.format(new Date(PRmeta.generated)) + " Uhr. Eine Schlagzeile ist ein Hinweis, keine geprüfte Tatsache. Lies den Artikel, bevor du dich darauf verlässt.";
    $("newsFilter").innerHTML = ["Alle"].concat(Object.keys(tags).sort(function (a, b) { return tags[b] - tags[a]; })).map(function (t) {
      return '<button type="button" data-tag="' + esc(t) + '" aria-pressed="' + (t === newsTag) + '">' + esc(t) + (t === "Alle" ? " (" + items.length + ")" : " (" + tags[t] + ")") + "</button>"; }).join("");
    var shown = items.filter(function (n) { return newsTag === "Alle" || (n.tags || []).indexOf(newsTag) >= 0; });
    $("newsList").innerHTML = shown.length ? shown.slice(0, 80).map(function (n) {
      return '<li><a href="' + esc(n.link) + '" target="_blank" rel="noopener noreferrer">' + esc(n.title) + " " + ICON.ext + "</a><small>" + esc(n.pub || "") + (n.t ? " · " + ago(n.t) : "") + "</small><div>" +
        n.mine.map(function (s) { return '<button type="button" class="tag mine" data-prof="' + s + '" style="border:0;cursor:pointer">' + s + "</button>"; }).join("") +
        (n.tags || []).map(function (t) { return '<span class="tag">' + esc(t) + "</span>"; }).join("") + "</div></li>";
    }).join("") : '<li class="empty">Keine Schlagzeilen zu deinen Aktien gespeichert.</li>';
  }
  $("newsFilter").addEventListener("click", function (e) { var b = e.target.closest("[data-tag]"); if (b) { newsTag = b.dataset.tag; renderNews(); } });

  // ================================================================ KONGRESS
  var cScope = "all";
  function renderCongress() {
    var C = SN.congress || { filings: [] }, q = $("cq").value.trim().toLowerCase();
    $("congressNote").innerHTML = C.note ? '<div class="callout info">' + ICON.info + "<p>" + esc(C.note) + "</p></div>" : "";
    $("cScope").innerHTML = [["all", "Alle Meldungen"], ["app", "Nur Aktien aus der App"], ["mine", "Nur meine Aktien"]].map(function (o) {
      return '<button type="button" data-cscope="' + o[0] + '" aria-pressed="' + (cScope === o[0]) + '">' + o[1] + "</button>"; }).join("");
    var keepTx = function (t) { return cScope === "all" || (cScope === "app" && t.ticker in TIX) || (cScope === "mine" && state.pick.indexOf(t.ticker) >= 0); };
    var out = [];
    (C.filings || []).forEach(function (f) {
      var tx = (f.tx || []).filter(keepTx);
      var match = !q || f.name.toLowerCase().indexOf(q) >= 0 || (f.tx || []).some(function (t) { return (t.ticker || "").toLowerCase() === q || t.asset.toLowerCase().indexOf(q) >= 0; });
      if (q && f.name.toLowerCase().indexOf(q) < 0) tx = tx.filter(function (t) { return (t.ticker || "").toLowerCase() === q || t.asset.toLowerCase().indexOf(q) >= 0; });
      if (!match || (cScope !== "all" && !tx.length)) return;
      out.push('<li style="padding:14px 4px"><div style="display:flex;flex-wrap:wrap;gap:4px 12px;align-items:baseline;justify-content:space-between"><b>' + esc(f.name) + ' <span class="muted small">' + esc(f.district) + "</span></b>" +
        '<span class="small muted">gemeldet am ' + dlong.format(day(f.filed)) + ' · <a href="' + esc(f.link) + '" target="_blank" rel="noopener noreferrer">Meldung (PDF) ' + ICON.ext + "</a></span></div>" +
        (f.tx ? (tx.length ? '<div class="tablewrap" style="margin-top:8px"><table><thead><tr><th>Wertpapier</th><th>Art</th><th>Datum</th><th>Betrag</th><th>Inhaber</th><th>Gemeldet nach</th></tr></thead><tbody>' +
          tx.map(function (t) {
            var tk = t.ticker ? (t.ticker in TIX ? '<button type="button" class="linkbtn" data-prof="' + t.ticker + '">' + t.ticker + "</button>" : esc(t.ticker)) : "";
            var mine = state.pick.indexOf(t.ticker) >= 0 ? ' <span class="tag mine">meine</span>' : "";
            return "<tr><td style=\"white-space:normal;min-width:180px\">" + (tk ? tk + mine + " · " : "") + '<span class="small">' + esc(t.asset.replace(/\s*\([A-Z.\-]+\)\s*$/, "")) + (t.kind === "OP" ? " <b>(Option)</b>" : "") + "</span>" + (t.desc ? '<br><small class="muted">' + esc(t.desc) + "</small>" : "") +
              "</td><td>" + esc(t.type) + "</td><td>" + dlong.format(day(t.date)) + "</td><td>" + esc(t.amount) + "</td><td>" + esc(t.owner) + "</td><td>" + t.delayDays + " Tagen" + (t.delayDays > 45 ? ' <span class="tag" style="background:var(--bad-bg);color:var(--bad)">verspätet</span>' : "") + "</td></tr>";
          }).join("") + "</tbody></table></div>" : '<p class="small muted">Keine passenden Geschäfte in dieser Meldung.</p>') :
          '<p class="small muted" style="margin-top:4px">Nur als PDF verfügbar.</p>') + "</li>");
    });
    $("cList").innerHTML = out.length ? out.join("") : '<li class="empty">Keine Meldungen passen zur Auswahl.</li>';
  }
  $("cScope").addEventListener("click", function (e) { var b = e.target.closest("[data-cscope]"); if (b) { cScope = b.dataset.cscope; renderCongress(); } });
  $("cq").addEventListener("input", renderCongress);

  // ================================================================ Dialoge
  function openDlg(d) { if (!d.open) { d.showModal(); document.documentElement.classList.add("locked"); } }
  document.querySelectorAll("dialog").forEach(function (d) {
    d.addEventListener("close", function () { if (!document.querySelector("dialog[open]")) document.documentElement.classList.remove("locked"); var t = $("toast"); if (t.parentNode !== document.body) document.body.appendChild(t); });
    d.addEventListener("click", function (e) { if (e.target === d) d.close(); else if (e.target.closest("[data-close]")) d.close(); });
  });

  // ================================================================ Aktienauswahl
  var draft = [];
  var SECTOR_DE = { "Technology": "Technologie", "Communication Services": "Kommunikation", "Consumer Cyclical": "Konsum (zyklisch)", "Consumer Defensive": "Konsum (Basis)",
    "Financial Services": "Finanzen", "Healthcare": "Gesundheit", "Energy": "Energie", "Industrials": "Industrie", "Basic Materials": "Rohstoffe", "Real Estate": "Immobilien", "Utilities": "Versorger", "Index-Fonds": "Index-Fonds" };
  var sectorOf = function (s) { var p = PR[s] || {}; return SECTOR_DE[p.sector] || p.sector || "Sonstige"; };
  var PRESETS = [{ k: "Beliebt", f: function () { return D.defaultPick; } }], sectors = {};
  D.tickers.forEach(function (s) { (sectors[sectorOf(s)] = sectors[sectorOf(s)] || []).push(s); });
  Object.keys(sectors).sort(function (a, b) { return sectors[b].length - sectors[a].length; }).forEach(function (sec) { PRESETS.push({ k: sec, f: function () { return sectors[sec].slice(0, MAXPICK); } }); });
  $("presets").innerHTML = PRESETS.map(function (p, i) { return '<button type="button" class="btn" data-preset="' + i + '">' + esc(p.k) + "</button>"; }).join("");
  $("presets").addEventListener("click", function (e) {
    var b = e.target.closest("[data-preset]"); if (!b) return;
    var p = PRESETS[+b.dataset.preset]; draft = p.f().slice(0, MAXPICK); renderList();
    $("pickMsg").textContent = "Schnellauswahl „" + p.k + "“: " + draft.length + " Aktien gewählt";
  });
  function renderList() {
    var q = $("q").value.trim().toLowerCase(), shown = 0;
    $("plist").innerHTML = D.tickers.map(function (s) {
      var p = PR[s] || {}, hay = (s + " " + (p.name || "") + " " + sectorOf(s) + " " + (p.industry || "")).toLowerCase();
      if (q && hay.indexOf(q) < 0) return "";
      shown++;
      var on = draft.indexOf(s) >= 0, ch = p.ret1m;
      return '<li><label><input type="checkbox" value="' + s + '"' + (on ? " checked" : "") + ">" + '<span class="sym">' + s + '</span><span class="nm"><span>' + esc(p.name || s) + "</span><small>" + esc(sectorOf(s)) + (p.industry ? " · " + esc(p.industry) : "") + "</small></span>" +
        '<span class="chg ' + (ch > 0 ? "up" : ch < 0 ? "down" : "") + '">' + (ch == null ? "" : spct(ch) + '<br><small class="muted">1 Monat</small>') + "</span></label></li>";
    }).join("");
    $("plistEmpty").hidden = shown > 0;
    updateList();
  }
  function updateList() {
    var full = draft.length >= MAXPICK;
    $("plist").querySelectorAll("input").forEach(function (i) { i.disabled = !i.checked && full; });
    $("pickDone").disabled = !draft.length;
    $("pickDone").textContent = draft.length ? "Fertig (" + draft.length + ")" : "Mindestens 1 wählen";
    $("pickMsg").textContent = full ? "Maximum erreicht: 20 Aktien. Wähle eine ab, um eine andere zu nehmen." : draft.length + " von 20 gewählt";
  }
  $("plist").addEventListener("change", function (e) {
    var s = e.target.value;
    if (e.target.checked) { if (draft.length < MAXPICK && draft.indexOf(s) < 0) draft.push(s); else e.target.checked = false; }
    else draft = draft.filter(function (x) { return x !== s; });
    updateList();
  });
  $("q").addEventListener("input", renderList);
  $("pickBtn").addEventListener("click", function () { draft = state.pick.slice(); $("q").value = ""; renderList(); openDlg($("pickDlg")); $("q").focus(); });
  $("pickClear").addEventListener("click", function () { draft = []; renderList(); $("pickMsg").textContent = "Alle abgewählt"; });
  $("pickDone").addEventListener("click", function () {
    if (!draft.length) return;
    state.pick = draft.slice(0, MAXPICK); $("pickDlg").close(); picksChanged(); toast(state.pick.length + (state.pick.length === 1 ? " Aktie" : " Aktien") + " ausgewählt");
  });

  // ================================================================ Profil
  var profSym = null;
  function openProfile(sym, fromHash) {
    if (!(sym in TIX)) return;
    profSym = sym; renderProfile(); openDlg($("profDlg")); $("profDlg").scrollTop = 0;
    if (!fromHash && location.hash !== "#aktie-" + sym) history.replaceState(null, "", "#aktie-" + sym);
    $("profDlg").querySelector("[data-close]").focus();
  }
  $("profDlg").addEventListener("close", function () { profSym = null; if (location.hash.indexOf("#aktie-") === 0) history.replaceState(null, "", "#" + view); });
  $("profToggle").addEventListener("click", function () {
    var s = profSym, i = state.pick.indexOf(s);
    if (i >= 0) { if (state.pick.length === 1) { toast("Mindestens eine Aktie muss gewählt sein"); return; } state.pick.splice(i, 1); toast(s + " aus der Auswahl entfernt"); }
    else { if (state.pick.length >= MAXPICK) { toast("Maximum von 20 Aktien erreicht"); return; } state.pick.push(s); toast(s + " zur Auswahl hinzugefügt"); }
    picksChanged(); $("profToggle").textContent = state.pick.indexOf(s) >= 0 ? "Aus Auswahl entfernen" : "Zur Auswahl hinzufügen";
  });
  function smaSeries(a, n) { var out = [], s = 0; for (var i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; out.push(i >= n - 1 ? s / n : null); } return out; }
  function fact(l, v, h) { return '<div class="fact"><span class="label">' + l + '</span><span class="value">' + v + '</span><span class="hint">' + h + "</span></div>"; }
  function renderProfile() {
    var s = profSym, p = PR[s] || { name: s, news: [] };
    $("prof-h").textContent = s;
    $("profToggle").textContent = state.pick.indexOf(s) >= 0 ? "Aus Auswahl entfernen" : "Zur Auswahl hinzufügen";
    var S = +state.stake, ci = COSTIX(), mine = aggregate([s], state.stop, state.k, ci, true), it = p.intraday || {}, o = p.orb, sc = p.scan, h = [];
    h.push('<div class="phead"><p class="muted">' + esc(p.name) + (p.exchange ? " · " + esc(p.exchange) : "") + "</p>" +
      (p.last != null ? '<div class="price"><b>' + usd.format(p.last) + '</b><span class="' + (p.chgPct >= 0 ? "up" : "down") + '">' + spct(p.chgPct) + " zum Vortag</span></div>" : "") +
      '<p class="small muted">' + esc(sectorOf(s)) + (p.industry ? " · " + esc(p.industry) : "") + (p.lastDate ? " · Kurs vom " + dlong.format(day(p.lastDate)) : "") + "</p>" +
      '<div style="margin-top:6px"><button type="button" class="btn primary" data-order="' + s + '">Order-Zettel für ' + s + "</button></div></div>");
    // Signale
    var sig = [];
    if (o && o.orHigh) sig.push(fact("Morgen-Spanne " + dshort.format(day(o.date)), usd.format(o.orLow) + " – " + usd.format(o.orHigh), o.status === "triggered" ? "Ausbruch um " + o.time + " Uhr NY bei " + usd.format(o.price) : o.status === "waiting" ? "noch kein Ausbruch, " + spct(o.distPct) + " bis zum Hoch" : "kein Ausbruch im Einstiegsfenster"));
    if (sc) sig.push(fact("Tageschart-Muster", sc.setups.length ? sc.setups.map(function (k) { return SETUP[k][0]; }).join(", ") : "keins", "RSI " + (sc.rsi != null ? dec1.format(sc.rsi) : "–") + " · 20-Tage-Hoch " + usd.format(sc.high20)));
    if (sig.length) h.push('<section class="sect"><h3>Signale der letzten Sitzung</h3><div class="facts">' + sig.join("") + "</div></section>");
    if (p.closes && p.closes.length > 20) h.push('<section class="sect"><h3>Kursverlauf, 1 Jahr</h3><div class="legend" aria-hidden="true"><span><i style="background:var(--series-1)"></i>Kurs</span><span><i style="background:var(--series-2)"></i>50-Tage-Schnitt</span><span><i style="background:var(--series-3)"></i>200-Tage-Schnitt</span></div><div class="chart" id="pChart" tabindex="0" role="img" aria-label="Kursverlauf ' + s + ' über ein Jahr. Pfeiltasten zeigen einzelne Tage."></div></section>');
    if (p.last != null) {
      var trend = p.sma200 == null ? null : p.last > p.sma200 ? "Über" : "Unter", pos52 = p.hi52 > p.lo52 ? (p.last - p.lo52) / (p.hi52 - p.lo52) : .5;
      var volTxt = p.vol20 == null ? "" : p.vol20 < 25 ? "Ruhig" : p.vol20 < 45 ? "Normal" : p.vol20 < 70 ? "Unruhig" : "Sehr unruhig";
      h.push('<section class="sect"><h3>Marktlage</h3><p class="small muted">Fakten zur aktuellen Lage, keine Prognose. Ein Trend kann jederzeit drehen.</p><div class="facts">' +
        fact("Trend", trend ? trend + " 200-Tage-Schnitt" : "–", p.sma200 ? "Schnitt " + usd.format(p.sma200) + ", Abstand " + spct((p.last / p.sma200 - 1) * 100) : "") +
        fact("Entwicklung 1 / 3 Monate", spct(p.ret1m) + " / " + spct(p.ret3m), "1 Jahr: " + spct(p.ret1y)) +
        '<div class="fact"><span class="label">52-Wochen-Spanne</span><span class="value">' + usd.format(p.lo52) + " – " + usd.format(p.hi52) + '</span><div class="range" role="img" aria-label="Kurs liegt bei ' + pct.format(pos52) + ' der Jahresspanne"><i style="left:' + (pos52 * 100).toFixed(1) + '%"></i></div><span class="hint">Kurs liegt bei ' + pct.format(pos52) + " der Spanne</span></div>" +
        fact("Schwankung", p.vol20 == null ? "–" : volTxt, p.vol20 == null ? "" : dec1.format(p.vol20) + " % aufs Jahr gerechnet") +
        fact("Tagesspanne (ATR)", p.atr14 == null ? "–" : usd.format(p.atr14), p.atr14 ? dec1.format(p.atr14 / p.last * 100) + " % des Kurses an einem normalen Tag" : "") +
        fact("Handelsvolumen", p.dollarVol ? big.format(p.dollarVol * 1e6) + " $" : "–", "pro Tag, Median 20 Tage") + "</div></section>");
    }
    var tbl = "";
    D.stops.forEach(function (st) { D.targets.forEach(function (k) {
      var a = aggregate([s], st, String(k), ci, true), cur = st === state.stop && String(k) === String(state.k);
      tbl += '<tr class="' + (cur ? "current" : "") + '"><td>' + (st === "or-mid" ? "Eng" : "Weit") + ", " + dec2.format(k) + "×" + (cur ? " (gewählt)" : "") + "</td><td>" + a.n + "</td><td>" + (a.n ? pct.format(a.win) : "–") + "</td><td>" + (a.n ? signed(a.mean * S) : "–") + "</td></tr>";
    }); });
    h.push('<section class="sect"><h3>So lief die Breakout-Regel bei ' + s + "</h3>" +
      (mine.n ? '<div class="facts">' + fact("Trades", int.format(mine.n), "in " + D.days.length + " Handelstagen") + fact("Pro Trade", signed(mine.mean * S), "bei " + eur0.format(S) + " Risiko") + fact("Trefferquote", pct.format(mine.win), "Trades mit Gewinn") + fact("Gegen Zufall", signed((mine.mean - mine.base) * S), "je Trade") + "</div>" : '<p class="muted">Bei diesen Einstellungen gab es kein Signal.</p>') +
      "<details><summary>Alle Einstellungen für " + s + ' vergleichen</summary><div class="tablewrap"><table><thead><tr><th>Stop, Ziel</th><th>Trades</th><th>Treffer</th><th>Pro Trade</th></tr></thead><tbody>' + tbl + "</tbody></table></div>" +
      '<p class="help" style="margin-top:8px">Vorsicht: Die beste Zeile ist fast immer Zufall. Bei rund ' + (mine.n || 30) + " Trades je Aktie findet sich nachträglich immer eine Einstellung, die gut aussieht.</p></details>" +
      '<p class="help">Typisch bei ' + s + ": Signal an " + (it.signalRate != null ? pct.format(it.signalRate) : "–") + " der Tage, meist gegen " + (it.signalTime || "–") + " Uhr NY. Stop-Abstand im Median " + (it.stopMidPct != null ? dec2.format(it.stopMidPct) + " % (eng) bzw. " + dec2.format(it.stopLowPct) + " % (weit)" : "–") + ".</p></section>");
    var news = (p.news || []).filter(function (n) { return relevant(n, s); }).sort(function (a, b) { return b.t - a.t; });
    h.push('<section class="sect"><h3>News</h3><p class="small muted">Schlagzeilen von Yahoo Finance, abgerufen am ' + dlong.format(new Date(PRmeta.generated)) + ". Eine Schlagzeile ist ein Hinweis, keine geprüfte Tatsache.</p>" +
      (news.length ? '<ul class="news">' + news.slice(0, 8).map(function (n) { return '<li><a href="' + esc(n.link) + '" target="_blank" rel="noopener noreferrer">' + esc(n.title) + " " + ICON.ext + "</a><small>" + esc(n.pub || "") + (n.t ? " · " + ago(n.t) : "") + "</small><div>" + (n.tags || []).map(function (t) { return '<span class="tag">' + esc(t) + "</span>"; }).join("") + "</div></li>"; }).join("") + "</ul>" : '<p class="muted">Keine Schlagzeilen gespeichert.</p>') + "</section>");
    var cg = [];
    ((SN.congress || {}).filings || []).forEach(function (f) { (f.tx || []).forEach(function (t) { if (t.ticker === s) cg.push(f.name + ": " + t.type + " am " + dlong.format(day(t.date)) + ", " + t.amount + (t.kind === "OP" ? " (Option)" : "")); }); });
    if (cg.length) h.push('<section class="sect"><h3>Im Kongress gemeldet</h3><ul class="small" style="margin:0;padding-left:18px">' + cg.slice(0, 6).map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + '</ul><p class="help">Meldungen kommen bis zu 45 Tage nach dem Geschäft. <a href="#kongress">Alle Meldungen</a></p></section>');
    var rp = p.reports, rh = '<section class="sect"><h3>Quartalszahlen</h3>';
    if (p.type === "ETF") rh += '<p class="muted">Index-Fonds veröffentlichen keine Quartalszahlen wie Unternehmen.</p>';
    else if (rp && rp.quarters && rp.quarters.length) {
      var cell = function (v, y, f) { return v == null ? "–" : f(v) + (y == null ? "" : '<br><small class="' + (y >= 0 ? "up" : "down") + '">' + spct(y) + "</small>"); };
      rh += '<p class="small muted">Aus den Pflichtmeldungen bei der US-Börsenaufsicht SEC. Darunter die Veränderung zum Vorjahresquartal.</p><div class="tablewrap"><table><thead><tr><th>Quartal bis</th><th>Umsatz</th><th>Gewinn</th><th>Gewinn je Aktie</th></tr></thead><tbody>' +
        rp.quarters.slice().reverse().map(function (q) { return "<tr><td>" + dlong.format(day(q.end)) + "</td><td>" + cell(q.rev, q.revYoY, function (v) { return big.format(v) + " $"; }) + "</td><td>" + cell(q.ni, q.niYoY, function (v) { return big.format(v) + " $"; }) + "</td><td>" + cell(q.eps, q.epsYoY, function (v) { return usd.format(v); }) + "</td></tr>"; }).join("") + "</tbody></table></div>" +
        (rp.earnings8k ? '<p class="small">Letzte Ergebnismeldung: ' + dlong.format(day(rp.earnings8k.date)) + ' · <a href="' + esc(rp.earnings8k.link) + '" target="_blank" rel="noopener noreferrer">bei der SEC lesen ' + ICON.ext + "</a></p>" : "");
    } else rh += '<div class="callout info">' + ICON.info + "<p>" + esc(PRmeta.secNote || "Für diese Aktie liegen keine Quartalszahlen vor.") + " Die Zahlen kommen direkt von der SEC und erscheinen nach dem nächsten Datenabruf.</p></div>";
    h.push(rh + '</section><p class="small muted">Keine Anlageberatung. Alle Werte stammen aus öffentlichen, teils inoffiziellen Quellen und können verzögert oder fehlerhaft sein.</p>');
    $("profBody").innerHTML = h.join("");
    if (p.closes && p.closes.length > 20) {
      var n = p.closes.length, start = day(p.start), lastD = day(p.lastDate), dateAt = function (i) { return new Date(start.getTime() + (lastD - start) * i / (n - 1)); };
      lineChart($("pChart"), { series: [{ vals: p.closes, color: "var(--series-1)", name: "Kurs" }, { vals: smaSeries(p.closes, 50), color: "var(--series-2)", name: "50 Tage", width: 1.5 }, { vals: smaSeries(p.closes, 200), color: "var(--series-3)", name: "200 Tage", width: 1.5 }],
        fmt: function (v) { return dec2.format(v) + " $"; }, fmtTip: function (v) { return usd.format(v); }, left: 58, maxH: 260,
        label: function (i, sh) { return sh ? dmon.format(dateAt(i)) : "ca. " + dlong.format(dateAt(i)); }, xTicks: [0, Math.round((n - 1) / 2), n - 1] });
    }
  }

  // ================================================================ Kopf, Start
  $("stand").textContent = "Daten vom " + dtloc.format(new Date(D.generated)) + " Uhr";
  $("meta").textContent = "Daten: Kurse und Schlagzeilen von Yahoo Finance (inoffiziell), Quartalszahlen von der SEC, Kongress-Meldungen vom House Clerk. Backtest: " + D.tickers.length + " US-Werte, " + D.days.length + " Handelstage (" + dlong.format(day(D.from)) + " – " + dlong.format(day(D.to)) + ").";
  syncInputs(); renderPicked(); route(false);
  var rt, lastW = innerWidth;
  window.addEventListener("resize", function () { if (innerWidth === lastW) return; lastW = innerWidth; clearTimeout(rt); rt = setTimeout(function () { renderView(); if (profSym) renderProfile(); }, 150); });

  // ================================================================ Toast, Teilen, Installieren, Offline
  var tt;
  function toast(msg, action, fn) {
    $("toastText").textContent = msg; var b = $("toastBtn"); b.hidden = !action; if (action) { b.textContent = action; b.onclick = fn; }
    var t = $("toast"), top = document.querySelector("dialog[open]");
    if (top && t.parentNode !== top) top.appendChild(t); else if (!top && t.parentNode !== document.body) document.body.appendChild(t);
    t.hidden = false; clearTimeout(tt); if (!action) tt = setTimeout(function () { t.hidden = true; }, 3200);
  }
  $("shareBtn").addEventListener("click", function () {
    var url = location.href.split("#")[0];
    if (navigator.share) { navigator.share({ title: "Breakout-Check", text: "Daytrading-Werkzeuge mit ehrlichem Backtest:", url: url }).catch(function () {}); return; }
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { toast("Link kopiert"); }, function () { toast("Link: " + url); }); else toast("Link: " + url);
  });
  var deferred = null, isStandalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  var isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); deferred = e; if (!isStandalone) $("installBtn").hidden = false; });
  window.addEventListener("appinstalled", function () { $("installBtn").hidden = true; toast("App installiert. Du findest sie auf dem Startbildschirm."); });
  if (isIOS && !isStandalone && location.protocol === "https:") $("installBtn").hidden = false;
  $("installBtn").addEventListener("click", function () { if (deferred) { deferred.prompt(); deferred.userChoice.finally(function () { deferred = null; $("installBtn").hidden = true; }); } else if (isIOS) openDlg($("iosDlg")); });
  function net() { $("offline").hidden = navigator.onLine; }
  window.addEventListener("online", net); window.addEventListener("offline", net); net();
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js").then(function (reg) {
      function ask(w) { toast("Neue Version verfügbar", "Aktualisieren", function () { w.postMessage("skipWaiting"); }); }
      if (reg.waiting && navigator.serviceWorker.controller) ask(reg.waiting);
      reg.addEventListener("updatefound", function () { var w = reg.installing; w && w.addEventListener("statechange", function () { if (w.state === "installed" && navigator.serviceWorker.controller) ask(w); }); });
    }).catch(function () {});
    var reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", function () { if (!reloaded) { reloaded = true; location.reload(); } });
  }
})();
