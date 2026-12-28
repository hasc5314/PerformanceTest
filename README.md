# Internet-Speedtest für schieber.info

Eine statische Seite, die im Browser Download, Upload, Latenz, Jitter und Latenz unter Last misst und erklärt, ob die Werte gut sind. Kein Build, kein eigener Server.

- **Messung:** gegen `speed.cloudflare.com`, erst nach Klick auf „Test starten“ oder „Anbieter erkennen“.
- **Speicherung:** nur im `localStorage` des Browsers. Es gibt keine Datenbank.
- **Mobilfunk:** Ist als Verbindung „Mobilfunk“ gewählt, läuft ein kürzerer Test mit weniger Datenvolumen.
- **Kein amtlicher Nachweis:** Für eine Minderung zählt nur das Verfahren der Bundesnetzagentur.

## Lokal starten

```sh
python3 -m http.server 8000   # dann http://localhost:8000 öffnen
npm test                      # prüft Bewertung, Anbieter- und VPN-Erkennung
```

## Dateien

| Datei | Inhalt |
| --- | --- |
| `index.html`, `style.css` | Seite und Gestaltung |
| `app.js` | Messung, Speicherung, Anzeige |
| `bewertung.js` | Richtwerte und Erkennung von Anbieter und VPN |
| `fonts/` | Spectral und IBM Plex Sans (SIL Open Font License), selbst gehostet |
