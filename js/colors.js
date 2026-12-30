// Farben der Personen für die Anzeige. Gespeichert bleibt, was in der Gruppe steht – hier wird nur dafür gesorgt,
// dass die weißen Buchstaben auf jeder Farbe gut lesbar sind.

// Die mitgelieferten Farben (COLORS in state.js) → ihre kräftigen, dunkleren Gegenstücke
/** Linien für vorgeschlagene Umleitungen (Karte und Liste zeigen dieselbe Farbe). */
const ROUTES = ['#7c3aed', '#0891b2', '#db2777', '#65a30d', '#ca8a04'];
export const routeColor = (k) => ROUTES[k % ROUTES.length];

const TONES = {
  '#007aff': '#1d5fc4', '#ff2d55': '#b8235a', '#34c759': '#1b7a4b', '#ff9500': '#a85100', '#af52de': '#7a3fb8',
  '#30b0c7': '#0b6e82', '#ffcc00': '#7a5c00', '#5856d6': '#4a45b8', '#a2845e': '#6e5236', '#ff3b30': '#b3261e',
};
const MIN_CONTRAST = 4.5; // weiße Schrift auf der Farbe (WCAG AA)

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lum = (c) => {
  const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Anzeigefarbe zu einer gespeicherten Farbe. */
export function tone(hex) {
  const key = String(hex || '').toLowerCase();
  if (TONES[key]) return TONES[key];
  if (!/^#[0-9a-f]{6}$/.test(key)) return '#4c5b72';
  let c = rgb(key);
  while (1.05 / (lum(c) + 0.05) < MIN_CONTRAST) c = c.map((v) => Math.floor(v * 0.94));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
