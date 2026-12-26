// Ansagen-Atlas – Schreib-Schnittstelle für manuelle Einträge (Cloudflare Worker)
//
// GET  /  → {"entries": [...]}               (manual.json aus dem Repo, immer aktuell)
// POST /  → {"password", "by", "action", ...}
//           action "upsert"  + entry {name, f:[{sys,spk}], note, net, url, lat, lng, hidden}
//           action "merge"   + entries [...]   (Import, mehrere auf einmal)
//           action "delete"  + name
//           action "replace" + entries [...]   (JSON-Editor)
//
// Geheimnisse (Cloudflare → Worker → Settings → Variables and Secrets):
//   GITHUB_TOKEN   Fine-grained Token, nur Repo ansagenatlas, Recht "Contents: Read and write"
//   EDIT_PASSWORD  Passwort, das ihr drei zum Bearbeiten benutzt
// Variablen:
//   REPO           spottingmg/ansagenatlas
//   ORIGIN         https://spottingmg.github.io

const SYS = ['IRIS+', 'IRIS(+)', 'IRIS', 'DSA+', 'DSA', 'S-Bahn Berlin', 'S-Bahn Hamburg', 'S-Bahn München', '?'];
const NETS = ['S-Bahn Berlin', 'S-Bahn Hamburg', 'S-Bahn München'];
const SPK = ['Alisa Palmer', 'Heiko Grauel', 'Alisa Palmer + Heiko Grauel', 'Alisa Palmer (nur Abfertigung/Zugbetrieb)', '?'];
const OLD = ['DSA', 'IRIS'];
const MAX = 5000;

const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const key = s => str(s, 200).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .replace(/\bhbf\b\.?/g, 'hauptbahnhof').replace(/[^a-z0-9]+/g, ' ').replace(/\b(bahnhof|bf)\b/g, ' ').replace(/\s+/g, ' ').trim();

function clean(e, by) {
  const name = str(e && e.name, 120);
  if (!name) throw new Error('Name fehlt');
  const out = { name };
  if (e.hidden) out.hidden = true;
  else {
    const net = NETS.includes(e.net) ? e.net : null;   // ältere Einträge: Netz → System
    const f = (Array.isArray(e.f) ? e.f : []).slice(0, 10).map(x => ({ sys: str(x && x.sys, 30), spk: str(x && x.spk, 60) }))
      .map(x => net && x.sys === 'IRIS(+)' ? { sys: net, spk: x.spk } : x)
      .filter(x => SYS.includes(x.sys) && SPK.includes(x.spk))
      .map(x => OLD.includes(x.sys) && x.spk.includes('Heiko') ? { sys: x.sys, spk: 'Alisa Palmer' } : x);
    if (!f.length) throw new Error(`Kein gültiges System bei „${name}“`);
    out.f = f;
    const note = str(e.note, 500); if (note) out.note = note;
    const url = str(e.url, 500); if (/^https:\/\//.test(url)) out.url = url;
    const lat = Number(e.lat), lng = Number(e.lng);
    if (e.lat != null && e.lng != null && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) { out.lat = lat; out.lng = lng; }
  }
  out.by = str(e.by || by, 40) || undefined;
  out.updated = e.updated && !isNaN(Date.parse(e.updated)) ? new Date(e.updated).toISOString() : new Date().toISOString();
  return out;
}

const b64 = s => { const bytes = new TextEncoder().encode(s); let bin = ''; for (const b of bytes) bin += String.fromCharCode(b); return btoa(bin); };
const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, '')), c => c.charCodeAt(0)));

export default {
  async fetch(req, env) {
    const cors = {
      'Access-Control-Allow-Origin': env.ORIGIN || '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Cache-Control': 'no-store',
    };
    const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });

    const api = `https://api.github.com/repos/${env.REPO}/contents/manual.json`;
    const gh = (url, init = {}) => fetch(url, { ...init, headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, 'User-Agent': 'ansagenatlas-worker', Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(init.headers || {}) } });
    async function load() {
      const r = await gh(api + '?ref=main');
      if (r.status === 404) return { sha: null, entries: [] };
      if (!r.ok) throw new Error('GitHub ' + r.status);
      const j = await r.json();
      const entries = JSON.parse(unb64(j.content) || '[]');
      return { sha: j.sha, entries: Array.isArray(entries) ? entries : [] };
    }

    try {
      if (req.method === 'GET') return json({ entries: (await load()).entries });
      if (req.method !== 'POST') return json({ error: 'Nur GET/POST' }, 405);

      const body = await req.json().catch(() => null);
      if (!body) return json({ error: 'Ungültige Anfrage' }, 400);
      if (!env.EDIT_PASSWORD || body.password !== env.EDIT_PASSWORD) {
        await new Promise(r => setTimeout(r, 800));
        return json({ error: 'Falsches Passwort' }, 403);
      }
      const by = str(body.by, 40);

      for (let attempt = 0; attempt < 3; attempt++) {
        const { sha, entries } = await load();
        let next, msg;
        if (body.action === 'upsert') {
          const e = clean({ ...body.entry, by: by || (body.entry && body.entry.by), updated: null }, by);
          next = entries.filter(x => key(x.name) !== key(e.name)).concat(e);
          msg = `${e.hidden ? 'Ausgeblendet' : 'Bearbeitet'}: ${e.name}${by ? ' (' + by + ')' : ''}`;
        } else if (body.action === 'merge') {
          if (!Array.isArray(body.entries) || !body.entries.length) return json({ error: 'entries fehlt' }, 400);
          const add = new Map();
          for (const x of body.entries.slice(0, MAX)) { const e = clean({ ...x, by: by || x.by, updated: null }, by); add.set(key(e.name), e); }
          next = entries.filter(x => !add.has(key(x.name))).concat([...add.values()]);
          msg = add.size === 1 ? `${[...add.values()][0].hidden ? 'Ausgeblendet' : 'Bearbeitet'}: ${[...add.values()][0].name}${by ? ' (' + by + ')' : ''}` : `Import: ${add.size} Bahnhöfe${by ? ' (' + by + ')' : ''}`;
        } else if (body.action === 'delete') {
          next = entries.filter(x => key(x.name) !== key(body.name));
          msg = `Zurückgesetzt: ${str(body.name, 120)}${by ? ' (' + by + ')' : ''}`;
        } else if (body.action === 'replace') {
          if (!Array.isArray(body.entries)) return json({ error: 'entries muss eine Liste sein' }, 400);
          const seen = new Map();
          for (const x of body.entries.slice(0, MAX)) { const e = clean(x, by); seen.set(key(e.name), e); }
          next = [...seen.values()];
          msg = `JSON bearbeitet: ${next.length} Einträge${by ? ' (' + by + ')' : ''}`;
        } else return json({ error: 'Unbekannte Aktion' }, 400);

        next.sort((a, b) => a.name.localeCompare(b.name, 'de'));
        if (next.length > MAX) return json({ error: 'Zu viele Einträge' }, 400);
        const r = await gh(api, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: msg, content: b64(JSON.stringify(next, null, 1) + '\n'), branch: 'main', ...(sha ? { sha } : {}) }) });
        if (r.ok) return json({ entries: next });
        if (r.status !== 409 && r.status !== 422) throw new Error('GitHub ' + r.status + ': ' + (await r.text()).slice(0, 200));
      }
      return json({ error: 'Gleichzeitige Änderung, bitte nochmal speichern' }, 409);
    } catch (e) {
      return json({ error: e.message || String(e) }, e instanceof SyntaxError || /Name fehlt|Kein gültiges/.test(e.message) ? 400 : 500);
    }
  },
};
