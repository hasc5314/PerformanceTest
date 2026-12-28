import { bewerte, erkenne, WORT } from './bewertung.js';

// Als Claude-Artefakt sind fremde Server gesperrt. Dort wird nur gegen eigene Dateien gemessen, ohne Upload.
const IM_ARTEFAKT = !!window.claude || /claude|\.frame\./.test(location.hostname);
const CF = 'https://speed.cloudflare.com';
const ZIEL = IM_ARTEFAKT
  ? { down: 'messdaten.png', ping: 'ping.txt', up: null, meta: null }
  : { down: CF + '/__down?bytes=25000000', ping: CF + '/__down?bytes=0', up: CF + '/__up', meta: CF + '/meta' };
const NORMAL = { dauer: 8000, down: 300e6, up: 120e6 }, SPARSAM = { dauer: 5000, down: 60e6, up: 25e6 };
const ANLAUF = 1500;
const STOERUNG = {
  'Telekom': 'https://www.telekom.de/hilfe/hilfe-bei-stoerungen',
  'Vodafone': 'https://www.vodafone.de/hilfe/stoerung.html',
  'O2': 'https://www.o2online.de/netz/netzstoerung/',
  '1&1': 'https://hilfe-center.1und1.de/hilfe/stoerung-und-technische-hilfe/stoerung-selbst-beheben-oder-melden',
};
const FELDER = ['anbieter', 'verb', 'technik', 'vdown', 'vup', 'plz'];

const $ = id => document.getElementById(id);
const z = (n, d = 0) => n == null ? '–' : n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
const tempo = n => z(n, n != null && n < 10 ? 1 : 0);
const warte = ms => new Promise(r => setTimeout(r, ms));
const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
const datum = (t, o = { dateStyle: 'medium', timeStyle: 'short' }) => new Date(t).toLocaleString('de-DE', o);
const el = (tag, text, eltern) => { const e = document.createElement(tag); if (text != null) e.textContent = text; eltern?.append(e); return e; };
const lade = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const sichere = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

$('anbieter').append(new Option('Bitte wählen', ''), ...Object.keys(STOERUNG).map(n => new Option(n)), new Option('Anderer'));

let liste = lade('st-liste', []), form = lade('st-form', null), merken = !!form || liste.length > 0;
let letzte = liste[0] ?? null, laeuft = false, serie = null, punkte = [], grenze = NORMAL, nr = 0;

/* ---------- Messung ---------- */
const adresse = u => { const a = new URL(u, location.href); a.searchParams.set('n', Date.now() + '-' + nr++); return a.href; };
const pruefe = r => { if (!r.ok) throw Error(r.status === 429 ? 'Der Testserver bremst gerade, bitte in ein paar Minuten noch einmal' : 'Der Testserver antwortet mit Status ' + r.status); return r; };
const serverzeit = r => [...(r.headers.get('server-timing') ?? '').matchAll(/cfSpeed[a-z]*;\s*dur=([\d.]+)/gi)].reduce((s, m) => s + +m[1], 0);

async function ping() {
  const u = adresse(ZIEL.ping), t = performance.now(), r = pruefe(await fetch(u, { cache: 'no-store' }));
  await r.text();
  const e = performance.getEntriesByName(u).pop();
  const ms = e?.requestStart > 0 && e.responseStart > e.requestStart ? e.responseStart - e.requestStart : performance.now() - t;
  return Math.max(0.1, ms - serverzeit(r));
}

// Lässt mehrere Übertragungen parallel laufen, misst nebenbei die Latenz und zeichnet den Verlauf.
async function lauf(feld, stroeme, limit, uebertrage) {
  const ab = new AbortController(), t0 = performance.now(), latenz = [];
  let bytes = 0, fehler = null, fertig = false, basis = null, letzter = null;
  const zaehle = n => { bytes += n; letzter = [performance.now(), bytes]; };
  const alle = Array.from({ length: stroeme }, async () => { try { while (!fertig) await uebertrage(zaehle, ab.signal); } catch (e) { if (!fertig) fehler = e; } });
  const pings = (async () => { while (!fertig) { await warte(300); if (fertig) break; try { latenz.push(await ping()); } catch { /* einzelne Ausfälle zählen nicht */ } } })();
  let vor = 0, vt = t0; punkte = [];
  while (!fertig) {
    await warte(250);
    const t = performance.now(), d = t - t0;
    if (!basis && d >= ANLAUF && letzter) basis = letzter;
    punkte.push([Math.min(d, grenze.dauer), (bytes - vor) * 8 / (t - vt) / 1000]); vor = bytes; vt = t;
    $('w-' + feld).textContent = tempo(glatt(punkte.length - 1));
    zeichne();
    if (fehler || d >= grenze.dauer || bytes >= limit) fertig = true;
  }
  const ende = letzter, summe = bytes;
  ab.abort(); await Promise.all(alle); await Promise.race([pings, warte(1500)]);
  if (fehler) throw fehler;
  if (!ende) throw Error('Es kamen keine Daten an');
  const [bt, bb] = basis && ende[0] - basis[0] > 500 ? basis : [t0, 0];
  return { mbit: (ende[1] - bb) * 8 / (ende[0] - bt) / 1000, last: median(latenz), mb: summe / 1e6 };
}
const herunter = () => lauf('down', 4, grenze.down, async (zaehle, signal) => {
  const u = adresse(ZIEL.down), r = pruefe(await fetch(u, { cache: 'no-store', signal })), leser = r.body.getReader();
  for (;;) { const { done, value } = await leser.read(); if (done) break; zaehle(value.length); }
  const e = performance.getEntriesByName(u).pop();
  if (e?.transferSize === 0 && e.decodedBodySize > 0) throw Error('Die Daten kamen aus dem Zwischenspeicher, das wäre kein echter Messwert');
});
function hinauf() {
  const block = new Uint8Array(65536); crypto.getRandomValues(block);
  let stuecke = 2; // je 64 KB; wächst, bis eine Anfrage etwa 400 ms dauert
  return lauf('up', 3, grenze.up, async (zaehle, signal) => {
    const n = stuecke, t = performance.now();
    pruefe(await fetch(adresse(ZIEL.up), { method: 'POST', body: new Blob(Array(n).fill(block)), signal }));
    const dauer = performance.now() - t; zaehle(n * block.length);
    if (dauer < 300) stuecke = Math.min(160, Math.max(stuecke, n * 2)); else if (dauer > 900) stuecke = Math.max(1, n >> 1);
  });
}

async function frageIp() {
  if (!ZIEL.meta) return null;
  const e = erkenne(await pruefe(await fetch(ZIEL.meta, { cache: 'no-store' })).json(), Intl.DateTimeFormat().resolvedOptions().timeZone);
  zeigeIp(e);
  if (e.anbieter && !$('anbieter').value) { $('anbieter').value = e.anbieter; if (form) { form = liesForm(); if (merken) sichere('st-form', form); zeigeAnschluss(); } }
  return e;
}

async function test() {
  if (laeuft) return;
  laeuft = true; $('start').disabled = true; $('start').textContent = 'Test läuft';
  for (const i of ['down', 'up', 'ping', 'jit', 'last']) $('w-' + i).textContent = '–';
  punkte = []; zeichne(); stelleEin(); performance.setResourceTimingBufferSize?.(2000); performance.clearResourceTimings?.();
  try {
    $('stand').textContent = 'Latenz wird gemessen.';
    const ip = await frageIp().catch(() => null);
    await ping(); await ping();
    const p = []; for (let i = 0; i < 20; i++) { p.push(await ping()); await warte(50); }
    const ruhe = median(p), jit = p.slice(1).reduce((s, v, i) => s + Math.abs(v - p[i]), 0) / (p.length - 1);
    $('w-ping').textContent = z(ruhe); $('w-jit').textContent = z(jit, 1);
    $('stand').textContent = 'Download wird gemessen.';
    const d = await herunter(); $('w-down').textContent = tempo(d.mbit); $('w-last').textContent = z(d.last);
    let u = null;
    if (ZIEL.up) { $('stand').textContent = 'Upload wird gemessen.'; u = await hinauf(); $('w-up').textContent = tempo(u.mbit); }
    const a = liesForm(), lasten = [d.last, u?.last].filter(x => x != null);
    letzte = { zeit: Date.now(), ...a, vdown: +a.vdown || null, vup: +a.vup || null, down: d.mbit, up: u?.mbit ?? null, ping: ruhe, jit, last: lasten.length ? Math.max(...lasten) : null, vpn: ip?.vpn ?? null };
    let wo = 'Nicht gespeichert.';
    if (merken) { liste.unshift(letzte); liste = liste.slice(0, 500); wo = sichere('st-liste', liste) ? 'Auf diesem Gerät gespeichert.' : 'Speichern hat der Browser nicht erlaubt.'; }
    $('stand').textContent = `Fertig. ${z(d.mb + (u?.mb ?? 0))} MB übertragen. ${wo}`;
    zeigeErgebnis();
  } catch (e) {
    for (const i of ['down', 'up', 'ping', 'jit', 'last']) $('w-' + i).textContent = '–';
    $('bewertung').hidden = true;
    $('stand').textContent = `Abgebrochen: ${e instanceof TypeError ? 'keine Verbindung zum Testserver' : e.message}. Es wurde kein Wert übernommen.`;
  }
  laeuft = false; $('start').disabled = false; $('start').textContent = 'Noch einmal testen';
}

/* ---------- Anzeige ---------- */
// Mittel über die letzte Sekunde. Uploads werden erst am Ende jeder Anfrage gezählt, ohne Glättung zackt die Kurve.
const glatt = i => { const f = punkte.slice(Math.max(0, i - 3), i + 1); return f.reduce((s, p) => s + p[1], 0) / f.length; };
function zeichne() {
  const s = $('kurve'), b = s.clientWidth || 600, h = 170, sek = grenze.dauer / 1000;
  const skala = Math.max(10, ...punkte.map((p, i) => glatt(i))) * 1.15;
  s.setAttribute('viewBox', `0 0 ${b} ${h}`);
  const X = t => t / grenze.dauer * b, Y = v => h - 22 - v / skala * (h - 34);
  let o = `<line x1="0" x2="${b}" y1="${h - 22}" y2="${h - 22}" stroke="#ffffff88"/>`;
  for (let t = 0, schritt = sek > 5 ? 2 : 1; t <= sek; t += schritt) o += `<text x="${X(t * 1000)}" y="${h - 4}" fill="#D5E8E0" font-size="13" text-anchor="${t === 0 ? 'start' : t === sek ? 'end' : 'middle'}">${t} s</text>`;
  if (punkte.length > 1) {
    const l = punkte.map((p, i) => X(p[0]).toFixed(1) + ' ' + Y(glatt(i)).toFixed(1)).join('L');
    o += `<path d="M${X(punkte[0][0])} ${h - 22}L${l}L${X(punkte.at(-1)[0])} ${h - 22}Z" fill="#ffffff2e"/><path d="M${l}" fill="none" stroke="#fff" stroke-width="2.5"/>`;
  } else o += `<text x="${b / 2}" y="${h / 2}" fill="#D5E8E0" font-size="15" text-anchor="middle">Hier erscheint der Verlauf</text>`;
  s.innerHTML = o;
}
const liesForm = () => Object.fromEntries(FELDER.map(i => [i, $(i).value.trim()]));
const setzeForm = f => { for (const i of FELDER) if (f && f[i] != null) $(i).value = f[i]; };

function stelleEin() {
  const mobil = $('verb').value === 'Mobilfunk'; grenze = mobil ? SPARSAM : NORMAL;
  const mb = (grenze.down + (ZIEL.up ? grenze.up : 0)) / 1e6;
  $('umfang').textContent = `Dauert etwa ${mobil ? 15 : 20} Sekunden und überträgt je nach Tempo bis etwa ${mb} MB.${mobil ? ' Das ist der sparsame Test für Mobilfunk.' : ''}`;
}
function zeigeAnschluss() {
  $('kurz').hidden = !form; $('formular').hidden = !!form;
  if (form) {
    const l = $('kurz-liste'); l.replaceChildren();
    const vertrag = [form.vdown, form.vup].some(Boolean) ? `${form.vdown || '?'} / ${form.vup || '?'} Mbit/s` : '';
    for (const [k, v] of [['Anbieter', form.anbieter], ['Verbindung', form.verb], ['Technik', form.technik === 'Weiß ich nicht' ? '' : form.technik], ['Vertrag (Download / Upload)', vertrag], ['Postleitzahl', form.plz]])
      if (v) { const d = el('div', null, l); el('dt', k, d); el('dd', v, d); }
  }
  stelleEin(); zeichne(); melde();
}
function zeigeIp(e) {
  const p = $('ip'); p.classList.toggle('warn', e.vpn === 'ja');
  p.textContent = `Über deine IP erkannt: ${e.org || 'Anbieter unbekannt'}${e.ort ? `, ungefähr ${e.ort}` : ''}. ${e.text}`;
  const gewaehlt = $('anbieter').value;
  if (e.anbieter && gewaehlt && gewaehlt !== e.anbieter && e.vpn !== 'ja') p.textContent += ` Eingetragen ist ${gewaehlt}. Das kann stimmen, manche Anbieter nutzen fremde Netze.`;
}
function ipKnopf() {
  const p = $('ip'); p.replaceChildren();
  if (!ZIEL.meta) { p.textContent = 'Anbieter und Ort über die IP erkennt erst die Version außerhalb von Claude.'; return; }
  const k = el('button', 'Anbieter erkennen', p); k.className = 'leise'; k.type = 'button';
  el('span', ' Fragt Cloudflare, zu wem deine IP gehört. Passiert sonst beim ersten Test.', p);
  k.onclick = () => frageIp().catch(() => { p.textContent = 'Das hat gerade nicht geklappt.'; });
}
function zeigeErgebnis() {
  const m = letzte;
  $('bewertung').hidden = !m;
  if (m) {
    for (const [i, t] of [['down', tempo(m.down)], ['up', tempo(m.up)], ['ping', z(m.ping)], ['jit', z(m.jit, 1)], ['last', z(m.last)]]) $('w-' + i).textContent = t;
    const b = bewerte(m); $('b-titel').textContent = b.titel; $('b-text').textContent = b.text + (m.vpn === 'ja' ? ' Vorsicht: Vermutlich war ein VPN aktiv, dann gelten die Werte nicht für deinen Anschluss.' : '');
    const f = $('b-zeilen'); f.replaceChildren();
    for (const r of b.zeilen) { const d = el('div', null, f); d.className = 'urteil'; el('b', r.name, d); el('span', r.wert, d).style.gridColumn = 'auto'; el('em', WORT[r.stufe], d).className = 's' + r.stufe; el('span', r.text, d); }
    const w = $('zwecke'); w.replaceChildren();
    for (const c of b.zwecke) { const p = el('p', c.name + ': ', w), e = el('strong', c.geht ? 'geht gut' : 'wird schwierig', p); e.className = c.geht ? 's0' : 's2'; }
  }
  const v = $('verlauf'); v.replaceChildren();
  if (!liste.length) el('p', merken ? 'Noch nichts gemessen.' : 'Noch nichts gespeichert. Trag oben deinen Anschluss ein und tippe auf „Merken“.', v);
  else {
    const zeit = liste.slice(0, 30).reverse(), max = Math.max(...zeit.map(x => x.down));
    if (zeit.length > 1) { const s = el('div', null, v); s.className = 'saeulen'; s.setAttribute('role', 'img'); s.setAttribute('aria-label', 'Download der letzten Messungen'); for (const x of zeit) { const i = el('i', null, s); i.style.height = x.down / max * 100 + '%'; i.title = `${datum(x.zeit)}: ${tempo(x.down)} Mbit/s`; } el('p', `Download der letzten ${zeit.length} Messungen, höchster Wert ${tempo(max)} Mbit/s`, v).className = 'mut'; }
    const h = el('div', null, v); h.className = 'scroll'; const t = el('table', null, h), k = t.createTHead().insertRow(), b = t.createTBody();
    for (const x of ['Zeit', 'Down', 'Up', 'Latenz', 'Last']) el('th', x, k);
    for (const x of liste.slice(0, 8)) { const r = b.insertRow(); for (const c of [datum(x.zeit, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }), tempo(x.down), tempo(x.up), z(x.ping), z(x.last)]) el('td', c, r); }
    const a = liste.map(x => x.down); const p = el('p', `${liste.length} ${liste.length === 1 ? 'Messung' : 'Messungen'}, Median ${tempo(median(a))}, niedrigster Wert ${tempo(Math.min(...a))} Mbit/s. Latenz in ms.`, v); p.className = 'mut'; p.style.marginTop = '10px';
  }
  melde();
}
function melde() {
  const m = letzte, a = $('anbieter').value, link = $('plink'); $('kopie').disabled = !m;
  link.hidden = !STOERUNG[a]; if (STOERUNG[a]) { link.href = STOERUNG[a]; link.textContent = `Störungsseite von ${a} öffnen`; }
  if (!m) { $('text').value = 'Erst messen, dann steht hier dein Meldetext.'; return; }
  const gleich = m.vdown ? liste.filter(x => x.vdown === m.vdown) : [], n = gleich.filter(x => x.down < x.vdown * .9).length;
  $('text').value = ['Guten Tag,', '', 'mein Internetanschluss ist langsamer als erwartet. Bitte prüfen Sie die Leitung und nennen Sie mir eine Ticketnummer.', '',
    'Kundennummer: [bitte ergänzen]', m.plz ? 'Postleitzahl: ' + m.plz : null, m.technik && m.technik !== 'Weiß ich nicht' ? 'Technik: ' + m.technik : null,
    `Gemessen am: ${datum(m.zeit)} Uhr, per ${m.verb}`,
    `Download: ${tempo(m.down)} Mbit/s${m.vdown ? ` (Vertrag: bis zu ${z(m.vdown)} Mbit/s)` : ''}`,
    m.up != null ? `Upload: ${tempo(m.up)} Mbit/s${m.vup ? ` (Vertrag: bis zu ${z(m.vup)} Mbit/s)` : ''}` : null,
    `Latenz: ${z(m.ping)} ms, unter Last ${z(m.last)} ms`,
    n > 1 ? `Insgesamt lagen ${n} von ${gleich.length} Messungen unter 90 % der Vertragsrate.` : null, '',
    'Es handelt sich um einen Browsertest, nicht um das Messprotokoll der Bundesnetzagentur.', '', 'Mit freundlichen Grüßen'].filter(x => x != null).join('\n');
}

/* ---------- Bedienung ---------- */
const kopiere = async (t, s) => { try { await navigator.clipboard.writeText(t); $(s).textContent = 'Kopiert.'; } catch { $(s).textContent = 'Kopieren hat nicht geklappt. Bitte den Text markieren und selbst kopieren.'; } };
const uebernimm = speichern => {
  form = liesForm(); merken = speichern;
  if (speichern) { sichere('st-form', form); if (letzte && !liste.length) { liste = [letzte]; sichere('st-liste', liste); } }
  else { sichere('st-form', null); }
  zeigeAnschluss(); zeigeErgebnis();
};
const planen = () => {
  const min = +$('takt').value, um = Date.now() + min * 6e4;
  serie = setTimeout(async () => { await test(); if (serie) planen(); }, min * 6e4);
  $('serie-stand').textContent = `Nächster Test um ${datum(um, { hour: '2-digit', minute: '2-digit' })} Uhr.`;
};
$('formular').onsubmit = e => { e.preventDefault(); uebernimm(true); };
$('nichtmerken').onclick = () => uebernimm(false);
$('aendern').onclick = () => { $('kurz').hidden = true; $('formular').hidden = false; $('anbieter').focus(); };
$('verb').oninput = () => { if ($('verb').value === 'Mobilfunk') $('technik').value = 'Mobilfunk'; stelleEin(); zeichne(); };
$('anbieter').oninput = melde;
$('start').onclick = test;
$('serie').onclick = () => {
  if (serie) { clearTimeout(serie); serie = null; $('serie').textContent = 'Serie starten'; $('serie-stand').textContent = 'Serie beendet.'; return; }
  $('serie').textContent = 'Serie beenden'; planen(); test();
};
$('kopie').onclick = () => kopiere($('text').value, 'k-stand');
$('kopie-csv').onclick = () => kopiere(['zeit;plz;anbieter;technik;verbindung;vertrag_down;vertrag_up;down_mbit;up_mbit;latenz_ms;jitter_ms;latenz_last_ms',
  ...liste.map(x => [new Date(x.zeit).toISOString(), (x.plz ?? '').replace(/\D/g, ''), x.anbieter, x.technik, x.verb, x.vdown ?? '', x.vup ?? '', ...[x.down, x.up, x.ping, x.jit, x.last].map(n => n == null ? '' : n.toFixed(1))].join(';'))].join('\n'), 'v-stand');
$('weg').onclick = () => {
  const b = $('weg');
  if (!b.dataset.s) { b.dataset.s = 1; b.textContent = 'Wirklich alles löschen?'; return; }
  delete b.dataset.s; b.textContent = 'Alles löschen'; liste = []; letzte = null; form = null; merken = false; sichere('st-liste', null); sichere('st-form', null);
  $('formular').reset(); for (const i of ['down', 'up', 'ping', 'jit', 'last']) $('w-' + i).textContent = '–';
  $('stand').textContent = 'Bereit. Noch nichts gemessen.'; $('v-stand').textContent = 'Angaben und Messungen sind gelöscht.'; zeigeAnschluss(); zeigeErgebnis();
};

/* ---------- Start ---------- */
if (IM_ARTEFAKT) {
  $('up-hin').textContent = 'erst auf GitHub';
  $('daten-extern').textContent = 'Diese Vorschau misst gegen den Server von Claude. Die Version auf GitHub nutzt den Testserver von Cloudflare und misst auch den Upload.';
}
function los(d) {
  const art = navigator.connection?.type; // nur Android
  if (!form && art) $('verb').value = { cellular: 'Mobilfunk', ethernet: 'LAN-Kabel' }[art] ?? 'WLAN';
  setzeForm(form); if (d?.form) setzeForm(d.form); letzte = d?.letzte ?? letzte;
  if (letzte) $('stand').textContent = `Letzte Messung vom ${datum(letzte.zeit)} Uhr.`;
  const ro = new ResizeObserver(zeichne); ro.observe($('kurve'));
  ipKnopf(); zeigeAnschluss(); zeigeErgebnis();
}
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ form: liesForm(), letzte }));
hot?.ready ? hot.ready(los) : los(hot?.data ?? {});
