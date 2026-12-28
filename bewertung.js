// Bewertung eines Messergebnisses und Einordnung der IP-Angaben. Ohne DOM, damit testbar.
const zahl = (n, d = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: d });

// Stufen: 0 gut, 1 in Ordnung, 2 schwach
export const WORT = ['Gut', 'In Ordnung', 'Schwach'];
const hoch = (v, gut, ok) => (v >= gut ? 0 : v >= ok ? 1 : 2);
const tief = (v, gut, ok) => (v <= gut ? 0 : v <= ok ? 1 : 2);

export function bewerte(m) {
  const zeilen = [];
  const plus = (name, wert, stufe, text) => zeilen.push({ name, wert, stufe, text });

  if (m.down != null) {
    const s = hoch(m.down, 50, 15);
    plus('Download', `${zahl(m.down, m.down < 10 ? 1 : 0)} Mbit/s`, s, [
      'Reicht auch, wenn mehrere gleichzeitig streamen oder etwas herunterladen.',
      'Reicht für einen 4K-Stream. Mit mehreren Leuten kann es eng werden.',
      'Unter 15 Mbit/s, dem Mindestwert der Grundversorgung in Deutschland.'][s]);
  }
  if (m.up != null) {
    const s = hoch(m.up, 10, 5);
    plus('Upload', `${zahl(m.up, m.up < 10 ? 1 : 0)} Mbit/s`, s, [
      'Videocalls und Backups laufen problemlos.',
      'Ein Videocall geht gut, große Uploads dauern.',
      'Unter 5 Mbit/s, dem Mindestwert der Grundversorgung in Deutschland.'][s]);
  }
  if (m.ping != null) {
    const s = tief(m.ping, 50, 100);
    plus('Latenz', `${zahl(m.ping)} ms`, s, [
      'Im Rahmen. Seiten und Anrufe reagieren zügig.',
      'Etwas träge, für Surfen und Videocalls aber in Ordnung.',
      m.ping > 150 ? 'Zu hoch. Die Grundversorgung erlaubt höchstens 150 ms.' : 'Hoch. In Gesprächen und Spielen merkst du die Verzögerung.'][s]);
  }
  if (m.jit != null) {
    const s = tief(m.jit, 20, 50);
    plus('Jitter', `${zahl(m.jit, 1)} ms`, s, [
      'Im Rahmen. Die Verbindung ist gleichmäßig.',
      'Schwankt spürbar. Oft liegt das am WLAN.',
      'Schwankt stark. Ton und Bild können aussetzen.'][s]);
  }
  if (m.last != null && m.ping != null) {
    const mehr = Math.max(0, m.last - m.ping), s = tief(mehr, 50, 100);
    plus('Latenz unter Last', `${zahl(m.last)} ms`, s, [
      'Bleibt stabil, auch wenn die Leitung voll ist.',
      `Steigt um ${zahl(mehr)} ms, sobald die Leitung voll ist. Meist noch erträglich.`,
      `Steigt um ${zahl(mehr)} ms, sobald die Leitung voll ist. Ein Download kann dann einen Videocall stören.`][s]);
  }
  if (m.vdown && m.down != null && m.verb !== 'Mobilfunk') {
    const p = m.down / m.vdown * 100, s = hoch(p, 90, 50);
    plus('Anteil vom Vertrag', `${zahl(p)} %`, s, [
      'Du bekommst, was im Vertrag steht.',
      'Weniger als das vereinbarte Maximum.',
      'Weniger als die Hälfte des vereinbarten Maximums.'][s]
      + (s && m.verb === 'WLAN' ? ' Miss noch einmal per LAN-Kabel, WLAN bremst oft.' : ''));
  }

  const nr = Math.max(0, ...zeilen.map(z => z.stufe)), wo = zeilen.filter(z => z.stufe === nr).map(z => z.name);
  const liste = wo.length > 1 ? wo.slice(0, -1).join(', ') + ' und ' + wo.at(-1) : wo[0];
  const titel = !zeilen.length ? '' : nr === 0 ? 'Deine Verbindung ist gut' : nr === 1 ? 'Deine Verbindung ist in Ordnung' : 'Deine Verbindung hat Schwächen';
  const text = !zeilen.length ? '' : nr === 0 ? 'Alle gemessenen Werte liegen im grünen Bereich.' : nr === 1 ? `Nicht ganz optimal: ${liste}.` : `Schwach: ${liste}.`;

  const mehr = m.last != null && m.ping != null ? m.last - m.ping : 0;
  const zwecke = [
    ['Film in 4K', m.down == null ? null : m.down >= 15],
    ['Videocall in Full HD', m.down == null || m.up == null ? null : m.down >= 3 && m.up >= 3.8 && m.jit <= 50 && m.last <= 200],
    ['Online-Spiele', m.ping == null ? null : m.ping <= 50 && m.jit <= 20 && mehr <= 50],
  ].filter(z => z[1] != null).map(([name, geht]) => ({ name, geht }));
  return { stufe: nr, titel, text, zeilen, zwecke };
}

const ANBIETER = [
  ['Telekom', /deutsche telekom|t-mobile|telekom deutschland/i],
  ['Vodafone', /vodafone|kabel deutschland|unitymedia|liberty global/i],
  ['O2', /telef[oó]nica|\bo2\b|e-plus/i],
  ['1&1', /1\s?(&|&amp;|und|and)\s?1|versatel|drillisch/i],
];
const WEITERE = /netcologne|m-net|ewe|deutsche glasfaser|pyur|tele ?columbus|wilhelm\.?tel|starlink|space exploration|swisscom|a1 telekom|magenta|sunrise|stadtwerke|willy\.?tel|htp|swb|dokom|glasfaser/i;
const RECHENZENTRUM = /vpn|mullvad|nordvpn|m247|datacamp|cdn77|packethub|clouvider|leaseweb|hetzner|ovh|contabo|netcup|digitalocean|digital ocean|linode|akamai|fastly|cloudflare|amazon|aws|google|microsoft|oracle|vultr|choopa|constant company|ionos|strato|scaleway|online s\.?a\.?s|quadranet|hosting|datacenter|data center|proton|tzulo|zenlayer|g-core|gcore/i;

export function erkenne(meta, zeitzone = '') {
  const org = String(meta?.asOrganization ?? '').trim(), land = String(meta?.country ?? '');
  const anbieter = ANBIETER.find(a => a[1].test(org))?.[0] ?? null;
  const ort = [meta?.postalCode, meta?.city].filter(Boolean).join(' ');
  const deutscheUhr = /^Europe\/(Berlin|Busingen)$/.test(zeitzone);
  let vpn = 'unklar', text = `Der Anbieter ${org || 'deiner IP'} ist uns nicht bekannt. Ob ein VPN aktiv ist, lässt sich nicht sagen.`;
  if (!anbieter && RECHENZENTRUM.test(org)) {
    vpn = 'ja'; text = `Deine IP gehört ${org}, keinem üblichen Internetanbieter. Wahrscheinlich läuft ein VPN, iCloud Privat-Relay oder ein Firmennetz. Schalte es für den Test aus, sonst misst du dessen Tempo.`;
  } else if (deutscheUhr && land && land !== 'DE') {
    vpn = 'ja'; text = `Deine IP liegt im Land ${land}, dein Gerät steht aber auf deutscher Zeit. Das spricht für ein VPN oder Roaming.`;
  } else if (anbieter || WEITERE.test(org)) {
    vpn = 'nein'; text = 'Kein Hinweis auf ein VPN. Ganz ausschließen lässt es sich nicht.';
  }
  return { org, anbieter, ort, land, vpn, text };
}

// Tempo in Mbit/s aus Zählerständen [Zeit in ms, Bytes]. Gerechnet wird ab dem Ende der Anlaufphase bis zum letzten Eintrag.
// Kam danach länger als eine Sekunde nichts mehr an, zählt der Stillstand mit.
export function rate(start, basis, letzter, schluss) {
  const ende = schluss - letzter[0] > 1000 ? schluss : letzter[0];
  const [t, bytes] = basis && ende - basis[0] > 500 ? basis : start;
  return (letzter[1] - bytes) * 8 / (ende - t) / 1000;
}
