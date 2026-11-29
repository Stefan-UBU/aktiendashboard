# Stefans Aktien-Dashboard

Aktien-Dashboard als installierbare Web-App (PWA) für über 200 in Deutschland handelbare Aktien
aus DAX, TecDAX, Euro Stoxx, Nasdaq-100 und Dow Jones. Es verbindet eine ehrliche
Rückrechnung der Opening-Range-Breakout-Strategie (mit Kosten, Vergleich gegen zufälligen
Einstieg, Bootstrap über Handelstage) mit den Funktionen von
[day-trader-skill](https://github.com/Jakeschincariol/day-trader-skill) (MIT):

| Bereich | aus day-trader-skill | was die App daraus macht |
| --- | --- | --- |
| Heute | trader-scanner, trader-entry, trader-alerts | Börsenuhr mit NYSE-Feiertagen, Ausbrüche aus der Morgen-Spanne, Tageschart-Muster |
| Order-Zettel | trader-exit, trader-budget, trader-risk, trader-broker | Stop, Ziel, Stückzahl, Risiko-Prüfungen, kopierbarer Zettel. Keine Orders. |
| Backtest | ersetzt trader-timemachine | Rückrechnung mit Kosten für 1 bis 20 eigene Aktien, US- und Xetra-Handelszeiten |
| News | trader-news | Schlagzeilen zu deinen Aktien mit Themen-Filter |
| Kongress | trader-pelosi | Wertpapier-Meldungen des US-Repräsentantenhauses |
| Profil je Aktie | trader-analyst | Kursverlauf, Marktlage, Signale, Quartalszahlen (SEC) |

Die App hat keinen Server. Alle Daten sind Schnappschüsse, die `export_dashboard.py` erzeugt
(lokal oder per GitHub-Workflow mehrmals pro Handelstag). Für Einstiege im Minutentakt ist das zu
langsam: Kurse immer beim Broker prüfen. Keine Anlageberatung.

## Inhalt

| Datei | Zweck |
| --- | --- |
| `backtest.py` | Backtest auf der Kommandozeile (`python3 backtest.py --help`) |
| `universe.py` | die Aktienliste (Yahoo-Kürzel je Index, aus dem Gedächtnis zusammengestellt) |
| `export_dashboard.py` | lädt alles und schreibt `app/universe.js` (Liste, Signale), `app/data/<KÜRZEL>.json` (Trades, Profil) und `app/snapshot.js` (Kalender, Kongress) |
| `snapshot.py` | Scanner-Regeln, Morgen-Spanne, News-Themen, Kongress-Parser (nach day-trader-skill neu geschrieben) |
| `app/` | die App: `index.html`, `app.css`, `app.js`, Daten, `manifest.webmanifest`, `sw.js`, `icons/`, `screenshots/` |
| `.github/workflows/pages.yml` | veröffentlicht `app/` auf GitHub Pages, rechnet werktags die Daten neu |

Nur Python-Standardbibliothek (3.9+). Die App lädt nichts außer der Schrift von Google Fonts.

## Lokal ansehen

```bash
python3 export_dashboard.py
cd app && python3 -m http.server 8000
```

Dann <http://localhost:8000> öffnen. Installieren klappt auch auf `localhost`.

## Als App teilen

Eine PWA ist nur über **HTTPS** installierbar. Drei Wege, vom einfachsten an:

1. **Netlify Drop** (ohne Konto möglich, der Link ist dann aber nur vorübergehend):
   den Ordner `app/` auf <https://app.netlify.com/drop> ziehen. Mit kostenlosem Konto bleibt der Link.
2. **GitHub Pages** (dauerhaft, Daten aktualisieren sich werktags selbst):
   diesen Ordner als eigenes Repository pushen, dann unter
   *Settings → Pages → Source* „GitHub Actions“ wählen. Die Adresse ist
   `https://<name>.github.io/<repo>/`.
3. **Jeder andere statische Hoster** (Cloudflare Pages, Vercel, eigener Server): den Inhalt von `app/` hochladen.

So installieren Empfänger die App:

- **Android, Chrome, Edge (Windows/macOS):** Knopf „App installieren“ in der App oder das Installieren-Symbol in der Adressleiste.
- **iPhone/iPad:** in Safari öffnen, *Teilen → Zum Home-Bildschirm*. Die App zeigt dazu eine Anleitung.
- **Firefox (Desktop):** kann keine Web-Apps installieren, die Seite funktioniert aber normal.

## Daten aktualisieren

```bash
python3 export_dashboard.py --refresh
```

Quartalszahlen kommen von der SEC. Die SEC verlangt bei automatischen Abrufen einen Namen
mit E-Mail-Adresse im User-Agent. Ohne diese Angabe bleibt der Abschnitt im Profil leer:

```bash
SEC_USER_AGENT="Vorname Nachname name@example.com" python3 export_dashboard.py --refresh
```

Auf GitHub: *Settings → Secrets and variables → Actions → Variables* eine Variable
`SEC_USER_AGENT` mit diesem Wert anlegen. Der Workflow nutzt sie automatisch.

Kongress-Meldungen brauchen `pdftotext` (Paket `poppler-utils`). Ohne Netz zum House Clerk:
`--house-dir` mit gespeicherten Dateien oder `--no-house`.

Andere Aktien aufnehmen: Liste in `universe.py` ändern (Yahoo-Kürzel, deutsche Werte mit `.DE`).
Die App kann nur vorberechnete Aktien anzeigen, weil Yahoo direkte Abrufe aus dem Browser nicht erlaubt.
Ein Lauf über alle Werte dauert etwa 10 Minuten.

Ein Handelstag zählt für den Backtest, wenn die ersten 15 Minuten vollständig sind und höchstens
10 % der 5-Minuten-Kerzen fehlen (Fenster ohne Umsatz werden mit dem letzten Kurs gefüllt).
Sehr kleine Werte (z. B. einige TecDAX-Titel) fallen dadurch heraus; der Export nennt sie.

Danach `app/` neu hochladen. Installierte Apps holen sich die neuen Daten beim nächsten Start
und zeigen „Neue Daten verfügbar“. Wer `index.html` oder die Icons ändert, erhöht in `app/sw.js`
die Konstante `VERSION`, damit alte Caches verworfen werden.

## Grenzen

- Yahoo liefert 5-Minuten-Kurse nur für rund 60 Tage, also ein einziges Marktregime.
- Rund 200 große Werte aus wenigen Indizes, nicht alle in Deutschland handelbaren Aktien (über 10.000).
- Die Indexmitglieder stammen nicht aus einer offiziellen Liste und können veraltet sein.
- Xetra-Feiertage sind aus dem Regelkalender übernommen; bei Abweichungen gilt xetra.com.
- Quartalszahlen gibt es nur für US-Unternehmen (SEC).
- Schlagzeilen und Profile sind ein Schnappschuss vom Zeitpunkt des Datenabrufs, nicht live.
- Die Kostenannahmen (3 bps Spread, 2 bps Slippage, 5 bps extra beim Stop) sind Schätzungen.
- Yahoos Kurs-Schnittstelle ist inoffiziell und kann sich ändern oder Abrufe drosseln.
