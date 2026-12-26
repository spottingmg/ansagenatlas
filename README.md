# Ansagen-Atlas

Suchseite für Bahnhöfe: Welches Ansagesystem läuft dort (DSA, DSA+, IRIS, IRIS+), und spricht noch Alisa Palmer oder schon Heiko Grauel?

Datenquelle sind unsere geteilten Google-Maps-Listen. Eine GitHub Action liest sie jede Stunde aus, schreibt `data.json` und veröffentlicht die Seite auf GitHub Pages:
https://spottingmg.github.io/ansagenatlas/

## Einrichten (einmalig)

1. Alle Dateien dieses Ordners ins Repo `spottingmg/ansagenatlas` hochladen, Branch `main`. Der Ordner `.github` muss mit hoch.
2. Repo → **Settings → Pages → Build and deployment → Source: „GitHub Actions“**.
3. Repo → **Settings → Actions → General → Workflow permissions: „Read and write permissions“**.
4. Repo → **Actions → „Listen aktualisieren“ → Run workflow**. Danach läuft es von selbst stündlich.

## Pflege

- Einfach die Listen in Google Maps bearbeiten. Spätestens nach einer Stunde ist die Seite aktuell. Sofort geht es über *Actions → Run workflow*.
- **Erkennung** in Listenname, Listenbeschreibung und Notiz: `DSA`, `DSA+`, `IRIS`, `IRIS+`, `IRIS(+)`, `Alisa`/`Palmer`, `Heiko`/`Grauel`. `Alisa+Heiko` oder `Sonderansagen von Heiko` = normal Alisa, Sonderansagen Heiko. `Nur Abfertigung` / `Nur Zugbetrieb` / `Nur Zugdurchfahrten` = Alisa eingeschränkt; `mit Zugbetrieb` ändert nichts. `S-Bahn Berlin/Hamburg/München` markiert nur das Netz, das System bleibt das der Liste.
- Ohne Notiz gilt, was im **Listennamen** oder in der **Listenbeschreibung** steht (z. B. „IRIS+ Alisa“). Steht dort kein System, kann man es in `lists.json` bei `"system"` fest eintragen.
- Weitere Liste: in `lists.json` einen Eintrag mit dem Teilen-Link ergänzen. Die Liste muss „Jeder mit dem Link“ freigegeben sein.
- Regel auf der Seite: Bei IRIS/IRIS+ steht in den Listen nur Alisa. Fehlt ein Bahnhof dort, zeigt die Seite „meist schon Heiko Grauel“.

## Daten pflegen ohne GitHub

Unten auf der Seite: Takeout-CSV importieren, Text aus Google Maps einfügen, Bahnhof von Hand eintragen, mit anderen teilen (JSON), JSON-Editor. Ohne Schnittstelle wird nur im eigenen Browser gespeichert (Teilen per „Daten kopieren“). Mit Schnittstelle (unten) wird für alle gespeichert.

### Schnittstelle mit Google Tabelle (empfohlen, ca. 5 Minuten)

Braucht nur ein Google-Konto, kein Cloudflare und keinen GitHub-Token. Die manuellen Einträge landen in einer Google Tabelle, die ihr auch direkt bearbeiten könnt. Änderungen sind für alle sofort sichtbar.

1. **Projekt anlegen:** script.google.com öffnen → *Neues Projekt*. (Sind im Browser mehrere Google-Konten angemeldet, zeigt Google oft „Datei kann derzeit nicht geöffnet werden“ – dann in einem privaten/Inkognito-Fenster nur mit einem Konto anmelden.)
2. **Code einfügen:** Den Inhalt von `apps-script/Code.gs` komplett hineinkopieren (vorhandenen Code ersetzen). `PASSWORT` leer lassen = jeder mit dem Link darf bearbeiten (Standard). Wer ein Passwort will: dort eintragen und in `config.json` zusätzlich `"passwort": true` setzen. Speichern.
3. **Einmal einrichten:** Oben in der Funktionsauswahl `einrichten` wählen → *Ausführen* → Berechtigung zulassen (bei „Google hat diese App nicht überprüft“: *Erweitert → Weiter zu …*). Das legt in eurem Drive die Tabelle „Ansagen-Atlas Einträge“ an.
   **Bereitstellen:** *Bereitstellen → Neue Bereitstellung* → Typ (Zahnrad) *Web-App*. „Ausführen als“: **Ich**. „Zugriff“: **Jeder**. → *Bereitstellen*.
4. **Adresse eintragen:** Die angezeigte Web-App-URL (`https://script.google.com/macros/s/…/exec`) in `config.json` bei `"api"` eintragen und committen.

Fertig. In der Tabelle steht im Blatt „Einträge“ pro Bahnhof eine Zeile. Spalte „Systeme“ im Format `IRIS+: Heiko Grauel; DSA+: Alisa Palmer`, Spalte „Ausgeblendet“ mit `ja` blendet einen Maps-Eintrag aus. Wer das Skript später ändert: *Bereitstellen → Bereitstellungen verwalten → Bearbeiten → Version: Neu*, sonst bleibt die alte Fassung aktiv.

Einträge, die vorher nur im eigenen Browser lagen, schiebt man oben bei „Daten pflegen“ mit „Jetzt für alle speichern“ hoch.

### Alternative: Schnittstelle mit Cloudflare (einmalig einrichten)

Auf der Seite gibt es „Bearbeiten“ und „Bahnhof hinzufügen“ sowie unten einen JSON-Editor. Gespeichert wird in `manual.json` im Repo. Dafür braucht es eine kleine Schreib-Schnittstelle bei Cloudflare (kostenlos), weil die Seite selbst kein GitHub-Passwort enthalten darf. Ihr drei braucht danach nur ein gemeinsames Passwort.

1. **GitHub-Token:** GitHub → Settings → Developer settings → Personal access tokens → *Fine-grained tokens* → Generate. Repository access: nur `ansagenatlas`. Permissions: *Contents: Read and write*. Token kopieren.
2. **Worker anlegen:** dash.cloudflare.com → Workers & Pages → *Create* → *Create Worker* → Name `ansagenatlas` → Deploy → *Edit code*. Den Inhalt von `worker/worker.js` hineinkopieren → Deploy.
3. **Einstellungen des Workers** → *Variables and Secrets*:
   - `REPO` (Text): `spottingmg/ansagenatlas`
   - `ORIGIN` (Text): `https://spottingmg.github.io`
   - `GITHUB_TOKEN` (Secret): der Token aus Schritt 1
   - `EDIT_PASSWORD` (Secret): euer gemeinsames Passwort
4. Die Adresse des Workers (z. B. `https://ansagenatlas.DEINNAME.workers.dev`) in `config.json` bei `"api"` eintragen und committen.

Danach: Bearbeiten speichert sofort (andere sehen es nach Neuladen), die GitHub-Seite selbst zieht 1–2 Minuten später nach. Manuelle Einträge gehen vor die Maps-Daten; „Aus dem Atlas ausblenden“ versteckt falsche Maps-Einträge; „Manuelle Änderung zurücksetzen“ macht es rückgängig. Bei DSA und IRIS (ohne +) lässt sich Heiko nicht auswählen.

## Wenn der Abruf scheitert

Google hat für Listen keine offizielle API. Pro Liste werden bis zu 5000 Orte abgefragt; meldet der Lauf eine Warnung „evtl. abgeschnitten“, liefert Google weniger. Das Skript nutzt den Endpunkt, den Google Maps selbst beim Öffnen einer geteilten Liste aufruft. Ändert Google das, wird der Workflow rot, und die Seite zeigt weiter den letzten Stand. Die Rohantwort von Google liegt dann im Workflow-Lauf unter *Artifacts → raw*. Damit lässt sich `scripts/fetch_lists.py` anpassen.
