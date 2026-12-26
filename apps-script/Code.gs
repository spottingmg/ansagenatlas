/**
 * Ansagen-Atlas – Schnittstelle für manuelle Einträge (Google Apps Script + Google Tabelle)
 *
 * Einrichten: siehe README, Abschnitt „Schnittstelle mit Google Tabelle“.
 * Am einfachsten: script.google.com → Neues Projekt → diesen Code einfügen → (optional Passwort setzen) →
 * oben „einrichten“ auswählen → Ausführen → Bereitstellen als Web-App (Zugriff: Jeder).
 * Die Einträge stehen im Blatt „Einträge“ und können dort auch direkt bearbeitet werden.
 *   Spalte „Systeme“: z. B.  DSA+: Alisa Palmer; IRIS+: Heiko Grauel
 *   Spalte „Ausgeblendet“: ja  → Bahnhof wird aus den Maps-Daten ausgeblendet
 */

const PASSWORT = '';   // leer = jeder mit dem Link darf bearbeiten; sonst Passwort eintragen

const BLATT = 'Einträge';
const KOPF = ['Bahnhof', 'Systeme', 'Notiz', 'Ausgeblendet', 'Breite', 'Länge', 'Maps-Link', 'Von', 'Geändert'];
const SYS = ['IRIS+', 'IRIS(+)', 'IRIS', 'DSA+', 'DSA', 'S-Bahn Berlin', 'S-Bahn Hamburg', 'S-Bahn München', '?'];
const SPK = ['Alisa Palmer', 'Heiko Grauel', 'Alisa Palmer + Heiko Grauel', 'Alisa Palmer (nur Abfertigung/Zugbetrieb)', '?'];
const ALT = [];   // keine Sperre: bei jedem System jeder Sprecher erlaubt
const MAX = 5000;

// Lesen:     GET …/exec                       → {"entries":[…]}
// Schreiben: GET …/exec?payload=<JSON>         (die Seite nutzt das, weil Browser POST an Apps Script blockieren)
// Mit &callback=name kommt die Antwort als JSONP (name({...});) – funktioniert ohne CORS.
function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.payload) {
    let body;
    try { body = JSON.parse(p.payload); } catch (err) { return antwort_({ error: 'Ungültige Anfrage' }, p.callback); }
    return antwort_(verarbeiten_(body), p.callback);
  }
  return antwort_({ entries: lesen_() }, p.callback);
}

function doPost(e) {
  let body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return antwort_({ error: 'Ungültige Anfrage' }); }
  return antwort_(verarbeiten_(body));
}

function verarbeiten_(body) {
  if (!body || (PASSWORT && body.password !== PASSWORT)) {
    Utilities.sleep(800);
    return { error: 'Falsches Passwort' };
  }
  const von = text_(body.by, 40);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { error: 'Gerade speichert jemand anderes, bitte nochmal versuchen' };
  try {
    let eintraege = lesen_();
    const ohne = names => eintraege.filter(x => !names.has(schluessel_(x.name)));
    if (body.action === 'upsert' || body.action === 'merge') {
      const liste = body.action === 'upsert' ? [body.entry] : body.entries;
      if (!Array.isArray(liste) || !liste.length) return { error: 'Keine Einträge' };
      const neu = new Map();
      liste.slice(0, MAX).forEach(x => { const c = pruefen_(x, von); neu.set(schluessel_(c.name), c); });
      eintraege = ohne(new Set(neu.keys())).concat([...neu.values()]);
    } else if (body.action === 'delete') {
      eintraege = ohne(new Set([schluessel_(body.name)]));
    } else if (body.action === 'replace') {
      if (!Array.isArray(body.entries)) return { error: 'entries muss eine Liste sein' };
      const neu = new Map();
      body.entries.slice(0, MAX).forEach(x => { const c = pruefen_(x, von, true); neu.set(schluessel_(c.name), c); });
      eintraege = [...neu.values()];
    } else {
      return { error: 'Unbekannte Aktion' };
    }
    eintraege.sort((a, b) => a.name.localeCompare(b.name, 'de'));
    schreiben_(eintraege);
    return { entries: eintraege };
  } catch (err) {
    return { error: String(err && err.message || err) };
  } finally {
    lock.releaseLock();
  }
}

// ---------- Hilfsfunktionen ----------
function antwort_(obj, callback) {
  const json = JSON.stringify(obj);
  if (callback && /^[A-Za-z_$][\w$.]{0,60}$/.test(callback)) {
    return ContentService.createTextOutput(callback + '(' + json + ');').setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}
function text_(v, n) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
}
function schluessel_(s) {
  return text_(s, 200).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/\b(hbf|hbhf|hauptbf)\b\.?/g, 'hauptbahnhof').replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(bahnhof|bf)\b/g, ' ').replace(/\s+/g, ' ').trim();
}
// Formeln in der Tabelle verhindern
function zelle_(s) {
  s = String(s == null ? '' : s);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}
function pruefen_(e, von, datumBehalten) {
  const name = text_(e && e.name, 120);
  if (!name) throw new Error('Name fehlt');
  const out = { name: name };
  if (e.hidden) out.hidden = true;
  else {
    const f = (Array.isArray(e.f) ? e.f : []).slice(0, 10)
      .map(x => ({ sys: text_(x && x.sys, 30), spk: text_(x && x.spk, 60) }))
      .filter(x => SYS.indexOf(x.sys) >= 0 && SPK.indexOf(x.spk) >= 0)
      .map(x => ALT.indexOf(x.sys) >= 0 && x.spk.indexOf('Heiko') >= 0 ? { sys: x.sys, spk: 'Alisa Palmer' } : x);
    if (!f.length) throw new Error('Kein gültiges System bei „' + name + '“');
    out.f = f;
    const note = text_(e.note, 500); if (note) out.note = note;
    const url = text_(e.url, 500); if (/^https:\/\//.test(url)) out.url = url;
    const lat = Number(e.lat), lng = Number(e.lng);
    if (e.lat != null && e.lng != null && e.lat !== '' && isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) { out.lat = lat; out.lng = lng; }
  }
  const by = text_(von || e.by, 40); if (by) out.by = by;
  out.updated = datumBehalten && e.updated && !isNaN(Date.parse(e.updated)) ? new Date(e.updated).toISOString() : new Date().toISOString();
  return out;
}
// Funktioniert an eine Tabelle gebunden (Erweiterungen → Apps Script) und als eigenes Projekt
// auf script.google.com: dann wird beim ersten Speichern die Tabelle „Ansagen-Atlas Einträge“ angelegt.
function tabelle_() {
  const aktiv = SpreadsheetApp.getActiveSpreadsheet();
  if (aktiv) return aktiv;
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('TABELLE_ID');
  if (id) { try { return SpreadsheetApp.openById(id); } catch (e) {} }
  const neu = SpreadsheetApp.create('Ansagen-Atlas Einträge');
  props.setProperty('TABELLE_ID', neu.getId());
  return neu;
}
// Einmal im Editor ausführen (oben „einrichten“ wählen → Ausführen): legt die Tabelle an und fragt die Berechtigungen ab.
function einrichten() {
  const ss = tabelle_();
  blatt_();
  Logger.log('Tabelle: ' + ss.getUrl());
}
function blatt_() {
  const ss = tabelle_();
  let sh = ss.getSheetByName(BLATT);
  if (!sh) {
    sh = ss.insertSheet(BLATT);
    sh.getRange(1, 1, 1, KOPF.length).setValues([KOPF]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}
function lesen_() {
  const werte = blatt_().getDataRange().getValues();
  const out = [];
  for (let i = 1; i < werte.length; i++) {
    const r = werte[i], name = text_(r[0], 120);
    if (!name) continue;
    const e = { name: name };
    if (r[3] === true || /^(ja|x|true|1)$/i.test(String(r[3]).trim())) e.hidden = true;
    else {
      e.f = String(r[1] || '').split(/[;\n]/).map(s => s.trim()).filter(Boolean).map(s => {
        const k = s.lastIndexOf(':');
        return k < 0 ? null : { sys: s.slice(0, k).trim(), spk: s.slice(k + 1).trim() };
      }).filter(x => x && SYS.indexOf(x.sys) >= 0 && SPK.indexOf(x.spk) >= 0);
      if (!e.f.length) continue;
      if (r[2] !== '') e.note = String(r[2]);
      if (r[4] !== '' && r[5] !== '' && isFinite(Number(r[4])) && isFinite(Number(r[5]))) { e.lat = Number(r[4]); e.lng = Number(r[5]); }
      if (r[6] !== '') e.url = String(r[6]);
    }
    if (r[7] !== '') e.by = String(r[7]);
    if (r[8] !== '') { const d = new Date(r[8]); if (!isNaN(d)) e.updated = d.toISOString(); }
    out.push(e);
  }
  return out;
}
function schreiben_(eintraege) {
  const sh = blatt_();
  const alt = sh.getLastRow();
  if (alt > 1) sh.getRange(2, 1, alt - 1, KOPF.length).clearContent();
  if (!eintraege.length) return;
  const zeilen = eintraege.map(e => [
    zelle_(e.name),
    e.hidden ? '' : (e.f || []).map(x => x.sys + ': ' + x.spk).join('; '),
    zelle_(e.note || ''),
    e.hidden ? 'ja' : '',
    e.lat != null ? e.lat : '',
    e.lng != null ? e.lng : '',
    zelle_(e.url || ''),
    zelle_(e.by || ''),
    e.updated ? new Date(e.updated) : new Date()
  ]);
  sh.getRange(2, 1, zeilen.length, KOPF.length).setValues(zeilen);
}
