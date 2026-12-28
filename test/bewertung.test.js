import test from 'node:test';
import assert from 'node:assert/strict';
import { bewerte, erkenne, rate } from '../bewertung.js';

const gut = { down: 240, up: 38, ping: 18, jit: 2, last: 35, vdown: 250, verb: 'LAN-Kabel' };

test('guter Anschluss', () => {
  const b = bewerte(gut);
  assert.equal(b.stufe, 0);
  assert.ok(b.zwecke.length === 3 && b.zwecke.every(z => z.geht));
});
test('hohe Latenz unter Last wird benannt', () => {
  const b = bewerte({ ...gut, last: 400 });
  assert.equal(b.stufe, 2);
  assert.match(b.text, /Latenz unter Last/);
  assert.equal(b.zwecke.find(z => z.name.startsWith('Videocall')).geht, false);
});
test('Grenzen der Grundversorgung', () => {
  const s = m => bewerte(m).zeilen[0].stufe;
  assert.deepEqual([s({ down: 14.9 }), s({ down: 15 }), s({ up: 4.9 }), s({ up: 5 }), s({ ping: 151 })], [2, 1, 2, 1, 2]);
});
test('ohne Upload keine Aussage zum Videocall', () => {
  assert.ok(!bewerte({ ...gut, up: null }).zwecke.some(z => z.name.startsWith('Videocall')));
});
test('Mobilfunk wird nicht am Festnetzvertrag gemessen', () => {
  assert.ok(!bewerte({ ...gut, verb: 'Mobilfunk' }).zeilen.some(z => z.name.includes('Vertrag')));
});
test('Anbieter und VPN', () => {
  const e = (asOrganization, country = 'DE') => erkenne({ asOrganization, country, city: 'X' }, 'Europe/Berlin');
  assert.deepEqual([e('Deutsche Telekom AG').anbieter, e('Deutsche Telekom AG').vpn], ['Telekom', 'nein']);
  assert.equal(e('Vodafone GmbH').anbieter, 'Vodafone');
  assert.equal(e('1&1 Versatel Deutschland GmbH').anbieter, '1&1');
  assert.equal(e('Telefonica Germany GmbH & Co.OHG').anbieter, 'O2');
  assert.equal(e('M247 Europe SRL').vpn, 'ja');
  assert.equal(e('Cloudflare, Inc.').vpn, 'ja');
  assert.equal(e('NetCologne GmbH').vpn, 'nein');
  assert.equal(e('Swisscom AG', 'CH').vpn, 'ja');
  assert.equal(e('Unbekannt GmbH').vpn, 'unklar');
});

test('Tempo zählt einen Stillstand am Ende mit', () => {
  const start = [0, 0], basis = [2000, 1e6];
  assert.equal(rate(start, basis, [7900, 6.9e6], 8000), 8);
  assert.equal(rate(start, basis, [5000, 7e6], 8000), 8);
  assert.equal(rate(start, null, [900, 1e6], 1000).toFixed(2), '8.89');
});
