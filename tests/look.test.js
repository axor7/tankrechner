import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COLORS } from '../js/state.js';
import { tone } from '../js/colors.js';
import { roadPath, roadStep } from '../js/road.js';
import { navigationLink } from '../js/navigate.js';
import { systemBars } from '../js/platform.js';

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('Personenfarben: weiße Buchstaben sind auf jeder Farbe lesbar, auch auf selbst gewählten', () => {
  for (const c of [...COLORS, '#ffffff', '#ffff00', '#00ff88', '#123456', 'quatsch', undefined]) assert.ok(contrast(tone(c), '#ffffff') >= 4.5, String(c));
});

test('Aussehen: Schrift ist auf jeder Fläche lesbar, hell und dunkel', () => {
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
  assert.ok(!css.includes('prefers-color-scheme'), 'Dunkle Farben gehören an [data-theme="dark"], sonst gilt die eigene Wahl dort nicht');
  const vars = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));
  const start = css.indexOf(':root');
  const light = vars(css.slice(start, css.indexOf(':root[data-theme="dark"]')));
  const dark = { ...light, ...vars(css.slice(css.indexOf(':root[data-theme="dark"]'), css.indexOf('*, ::before'))) };
  const pairs = [['text', 'page'], ['muted', 'page'], ['link', 'page'], ['bad', 'page'], ['good', 'page'], ['warn', 'page'], ['soft-text', 'soft'], ['main-text', 'main'], ['text', 'week'], ['muted', 'week'], ['money-text', 'money'], ['ink', 'yellow'], ['pale', 'blue'], ['pale', 'night'], ['pale', 'ride'], ['map-text', 'map']];
  for (const [name, v] of [['hell', light], ['dunkel', dark]]) for (const [a, b] of pairs) assert.ok(contrast(v[a], v[b]) >= 4.5, `${name}: ${a} auf ${b} nur ${contrast(v[a], v[b]).toFixed(2)}`);
});

test('Straße: Halte abwechselnd links und rechts, Abstand bleibt lesbar', () => {
  const { points, path } = roadPath(3, { left: 60, right: 300, top: 30, step: 100 });
  assert.deepEqual(points, [{ x: 60, y: 30 }, { x: 300, y: 130 }, { x: 60, y: 230 }]);
  assert.equal(path.match(/C/g).length, 2);
  assert.equal(roadStep(6, 100), 76); // zu wenig Platz: lieber scrollen als überdecken
  assert.equal(roadStep(1, 500), 0);
  assert.equal(roadStep(2, 900), 190);
});

test('Losfahren: Google Maps beginnt am eigenen Standort, Halte dazwischen, Ziel am Ende', () => {
  const stops = [{ lat: 49, lng: 8.4 }, { lat: 48.89, lng: 8.7 }, { lat: null }, { lat: 48.78, lng: 9.18 }];
  const u = new URL(navigationLink(stops));
  assert.equal(u.origin + u.pathname, 'https://www.google.com/maps/dir/');
  assert.equal(u.searchParams.get('api'), '1');
  assert.equal(u.searchParams.get('origin'), null);
  assert.equal(u.searchParams.get('waypoints'), '48.890000,8.700000');
  assert.equal(u.searchParams.get('destination'), '48.780000,9.180000');
  assert.equal(navigationLink([stops[0]]), '');
  const many = Array.from({ length: 14 }, (_, i) => ({ lat: 48 + i / 10, lng: 9 }));
  assert.equal(new URL(navigationLink(many)).searchParams.get('waypoints').split('|').length, 9);
});

test('App: Farbe und Symbole der Status- und Navigationsleiste richten sich nach der Fläche', () => {
  const calls = [];
  globalThis.nativeApp = { systemBars: (x) => calls.push(x) };
  systemBars({ top: [11, 78, 162], bottom: [255, 255, 255] }); // Fahrt: oben blau, unten weiß
  systemBars({ top: [11, 78, 162], bottom: [255, 255, 255] }); // unverändert: nichts tun
  systemBars({ top: [255, 210, 63], bottom: null }); // Kasse: gelb
  delete globalThis.nativeApp;
  assert.deepEqual(calls, [
    { top: { color: '#0b4ea2', dark: true }, bottom: { color: '#ffffff', dark: false } },
    { top: { color: '#ffd23f', dark: false }, bottom: null },
  ]);
});
