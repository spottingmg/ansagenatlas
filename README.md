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
- **Notiz/Beschreibung** eines Ortes wird erkannt: `DSA`, `DSA+`, `IRIS`, `IRIS+`, `S-Bahn Berlin`, `S-Bahn Hamburg`, `S-Bahn München`, `Alisa`/`Palmer`, `Heiko`/`Grauel`. `Alisa+Heiko` heißt: normale Ansagen Alisa, Sonderansagen Heiko. Mehrere Angaben mit Komma oder Semikolon trennen, z. B. `DSA+ Heiko; IRIS+ Alisa+Heiko`.
- Ohne Notiz gilt, was im **Listennamen** oder in der **Listenbeschreibung** steht (z. B. „IRIS+ Alisa“). Steht dort kein System, kann man es in `lists.json` bei `"system"` fest eintragen.
- Weitere Liste: in `lists.json` einen Eintrag mit dem Teilen-Link ergänzen. Die Liste muss „Jeder mit dem Link“ freigegeben sein.
- Regel auf der Seite: Bei IRIS/IRIS+ steht in den Listen nur Alisa. Fehlt ein Bahnhof dort, zeigt die Seite „meist schon Heiko Grauel“.

## Wenn der Abruf scheitert

Google hat für Listen keine offizielle API. Das Skript nutzt den Endpunkt, den Google Maps selbst beim Öffnen einer geteilten Liste aufruft. Ändert Google das, wird der Workflow rot, und die Seite zeigt weiter den letzten Stand. Die Rohantwort von Google liegt dann im Workflow-Lauf unter *Artifacts → raw*. Damit lässt sich `scripts/fetch_lists.py` anpassen.
