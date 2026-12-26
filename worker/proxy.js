// Ansagen-Atlas – Vermittler zwischen Webseite und Google Apps Script (Cloudflare Worker)
//
// Die Seite spricht nur mit diesem Worker. Der Worker holt die Daten auf dem Server bei Google ab,
// dadurch stören Browser-Probleme mit Google (mehrere Konten, Blocker, CORS) nicht mehr.
// Keine Geheimnisse nötig: das Passwort prüft weiterhin das Apps Script.
//
// Einrichten: Cloudflare → Workers & Pages → Create → Worker → Deploy → Edit code →
// diesen Code einfügen → Deploy → Worker-Adresse (…workers.dev) in config.json bei "api" eintragen.

const GAS = 'https://script.google.com/macros/s/AKfycbwlsrUl8WYxRDRDb8K6VykzLtdeB1VJTflyNzMKYcdGsU5xSHJv4Djszhd8jAy8g3co/exec';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
};

export default {
  async fetch(req) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    let r;
    try {
      if (req.method === 'POST') {
        // als GET mit payload weitergeben – so verarbeitet das Apps Script es zuverlässig
        const body = await req.text();
        r = await fetch(GAS + '?payload=' + encodeURIComponent(body), { redirect: 'follow' });
        if (r.status === 414 || r.status === 400) {
          r = await fetch(GAS, { method: 'POST', body, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow' });
        }
      } else {
        const u = new URL(req.url);
        u.searchParams.delete('callback');
        r = await fetch(GAS + u.search, { redirect: 'follow' });
      }
    } catch (e) {
      return json({ error: 'Google nicht erreichbar: ' + (e.message || e) }, 502);
    }
    const txt = (await r.text()).trim();
    if (txt.startsWith('{')) return new Response(txt, { headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });
    // Google liefert bei Problemen eine HTML-Seite – lesbar zurückgeben
    const msg = txt.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
    return json({ error: 'Antwort von Google: ' + (msg || 'leer (HTTP ' + r.status + ')') }, 502);
  },
};

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });
}
