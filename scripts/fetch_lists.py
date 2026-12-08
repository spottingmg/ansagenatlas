#!/usr/bin/env python3
"""Liest die öffentlich geteilten Google-Maps-Listen aus lists.json und schreibt data.json.

Google hat für Listen keine offizielle API. Genutzt wird der Endpunkt, den Google Maps
selbst beim Öffnen einer geteilten Liste aufruft (entitylist/getlist). Ändert Google das
Format, bricht der Abruf ab, und data.json bleibt auf dem letzten Stand. Die Rohantwort
landet zur Fehlersuche in raw/.
Nur Standardbibliothek, kein pip nötig.
"""
import json, re, sys, time, urllib.request, urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
HEADERS = {"User-Agent": UA, "Accept-Language": "de-DE,de;q=0.9", "Cookie": "CONSENT=YES+cb; SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmRlIAEaBgiA_LyaBg"}
GETLIST = ("https://www.google.com/maps/preview/entitylist/getlist?authuser=0&hl=de&gl=de"
           "&pb=!1m4!1s{id}!2e1!3m1!1e1!2e2!3e2!4i{limit}!16b1")


def get(url):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.geturl(), r.read().decode("utf-8", "replace")


def list_id(short_url):
    final, body = get(short_url)
    # Consent-Seite: das Ziel steckt im continue-Parameter
    if "consent.google" in final:
        cont = urllib.parse.parse_qs(urllib.parse.urlparse(final).query).get("continue", [""])[0]
        final = cont or final
    for text in (urllib.parse.unquote(final), body):
        for pat in (r"!11m\d+!2s([\w-]{10,})", r"/placelists/list/([\w-]{10,})", r"entitylist[^\"']*?!1s([\w-]{10,})"):
            m = re.search(pat, text)
            if m:
                return m.group(1), final
    raise RuntimeError(f"Keine Listen-ID gefunden in {final[:200]}")


def find_coords(node):
    """Sucht [None, None, lat, lng] irgendwo in der Struktur."""
    if isinstance(node, list):
        if len(node) >= 4 and node[0] is None and all(isinstance(x, (int, float)) for x in node[2:4]) \
                and -90 <= node[2] <= 90 and -180 <= node[3] <= 180 and node[2] != 0:
            return node[2], node[3]
        for x in node:
            c = find_coords(x)
            if c:
                return c
    return None


def first_str(node, depth=0):
    if isinstance(node, str):
        return node
    if isinstance(node, list) and depth < 3:
        for x in node:
            s = first_str(x, depth + 1)
            if s:
                return s
    return None


def parse(raw):
    data = json.loads(raw.split("\n", 1)[1] if raw.startswith(")]}'") else raw)
    head = data[0]
    title = head[4] if len(head) > 4 and isinstance(head[4], str) else ""
    # Listenbeschreibung: ein weiterer Klartext im Kopf (keine IDs/Links)
    description = next((x for i, x in enumerate(head) if i != 4 and isinstance(x, str) and " " in x.strip()
                        and not x.startswith("http")), "")
    places = []
    for p in (head[8] if len(head) > 8 and isinstance(head[8], list) else []):
        if not isinstance(p, list) or len(p) < 3:
            continue
        name = p[2] if isinstance(p[2], str) else first_str(p[2])
        if not name:
            continue
        note = p[3] if len(p) > 3 and isinstance(p[3], str) else ""
        info = p[1] if isinstance(p[1], list) else []
        coords = find_coords(info)
        address = ""
        for i in (4, 2):
            if len(info) > i and isinstance(info[i], str):
                address = info[i]
                break
        places.append({"name": name.strip(), "note": note.strip(), "address": address,
                       "lat": coords[0] if coords else None, "lng": coords[1] if coords else None})
    return title, description, places


def main():
    cfg = json.loads((ROOT / "lists.json").read_text("utf-8"))
    out_path = ROOT / "data.json"
    old = json.loads(out_path.read_text("utf-8")) if out_path.exists() else {"lists": []}
    raw_dir = ROOT / "raw"
    raw_dir.mkdir(exist_ok=True)
    lists, errors = [], 0
    for i, entry in enumerate(cfg):
        try:
            lid, final = list_id(entry["url"])
            raw, limit = "", 0
            for limit in (5000, 2000, 1000, 500):  # größte Menge, die Google akzeptiert
                try:
                    _, raw = get(GETLIST.format(id=lid, limit=limit))
                    break
                except Exception as e:
                    print(f"  limit {limit}: {e}", file=sys.stderr)
            if not raw:
                raise RuntimeError("Google hat die Liste nicht geliefert")
            (raw_dir / f"{lid}.txt").write_text(raw, "utf-8")
            title, description, places = parse(raw)
            if not places:
                raise RuntimeError("Liste leer oder Format geändert")
            lists.append({"id": lid, "title": title or entry.get("title", f"Liste {i + 1}"), "url": entry["url"],
                          "description": description.strip(), "system": entry.get("system", ""), "speaker": entry.get("speaker", ""), "places": places})
            print(f"OK  {title!r}: {len(places)} Orte (limit {limit})")
            if len(places) in (20, 100, 200, 500, 1000, 2000, 5000):
                print(f"::warning::Liste {title!r} hat genau {len(places)} Orte – evtl. abgeschnitten.")
        except Exception as e:  # letzten Stand dieser Liste behalten
            errors += 1
            print(f"FEHLER bei {entry['url']}: {e}", file=sys.stderr)
            prev = next((l for l in old.get("lists", []) if l.get("url") == entry["url"]), None)
            if prev:
                lists.append(prev)
        time.sleep(1)
    if not lists:
        print("Nichts abgerufen, data.json bleibt unverändert.", file=sys.stderr)
        sys.exit(1)
    new = {"lists": lists}
    if json.dumps(new.get("lists"), sort_keys=True) != json.dumps(old.get("lists"), sort_keys=True):
        new["updated"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        out_path.write_text(json.dumps(new, ensure_ascii=False, indent=1), "utf-8")
        print("data.json aktualisiert.")
    else:
        print("Keine Änderungen.")
    sys.exit(1 if errors == len(cfg) else 0)


if __name__ == "__main__":
    main()
