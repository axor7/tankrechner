// Kartengrund: bewusst schlicht. Nur Land, Wasser, Wald und die Straßen, dazu wenige Ortsnamen – die Hauptsache ist eure Strecke.
// Daten: OpenFreeMap (OpenStreetMap, ohne Konto und Schlüssel). Gezeichnet wird auf dem Gerät mit protomaps-leaflet in unseren Farben.
/* global protomapsL */

const TILES = 'https://tiles.openfreemap.org/planet/latest/{z}/{x}/{y}.pbf';
const CREDIT = '<a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>';

const COLORS = {
  light: { land: '#e6eefa', wood: '#dbe7f3', water: '#bcd5f5', road: '#ffffff', edge: '#c6d6ec', text: '#4c5b72', halo: '#e6eefa' },
  dark: { land: '#182a49', wood: '#1b3050', water: '#0e1c36', road: '#33496f', edge: '#182a49', text: '#b4c3da', halo: '#182a49' },
};

/** Ab welcher Zoomstufe eine Straße erscheint und wie breit sie dann wird. */
const ROADS = [
  { classes: ['minor', 'service'], from: 14, width: [[14, 1.5], [17, 9]] },
  { classes: ['tertiary'], from: 12, width: [[12, 1.2], [14, 4], [17, 13]] },
  { classes: ['secondary'], from: 11, width: [[11, 1.2], [14, 5], [17, 15]] },
  { classes: ['primary'], from: 9, width: [[9, 1], [12, 3], [14, 6], [17, 17]] },
  { classes: ['trunk'], from: 7, width: [[7, 1], [10, 2.5], [14, 7], [17, 19]] },
  { classes: ['motorway'], from: 5, width: [[5, 1], [8, 2], [10, 3.5], [14, 8], [17, 20]] },
];

function paintRules(c) {
  const P = protomapsL;
  const road = ({ classes, from, width }, grow, color) => ({
    dataLayer: 'transportation', minzoom: from,
    filter: (z, f) => classes.includes(f.props.class) && !(f.props.ramp && z < 12),
    symbolizer: new P.LineSymbolizer({ color, width: (z) => P.linear(width)(z) + grow, lineCap: 'round', lineJoin: 'round' }),
  });
  return [
    { dataLayer: 'landcover', filter: (z, f) => f.props.class === 'wood', symbolizer: new P.PolygonSymbolizer({ fill: c.wood }) },
    { dataLayer: 'water', symbolizer: new P.PolygonSymbolizer({ fill: c.water }) },
    { dataLayer: 'waterway', minzoom: 8, filter: (z, f) => f.props.class === 'river', symbolizer: new P.LineSymbolizer({ color: c.water, width: (z) => (z < 11 ? 1.5 : 3), lineCap: 'round', lineJoin: 'round' }) },
    // Erst alle Ränder, dann alle Flächen – sonst schneiden sich Kreuzungen
    ...ROADS.map((r) => ({ ...road(r, 1.5, c.edge), minzoom: Math.max(r.from, 8) })),
    ...ROADS.map((r) => road(r, 0, c.road)),
  ];
}

function labelRules(c) {
  const P = protomapsL;
  const font = { fontFamily: 'Barlow, sans-serif', fill: c.text, stroke: c.halo, width: 4 };
  // Namen etwas über den Ort setzen: Auf der Ortsmitte sitzt oft ein Halt und würde ihn verdecken
  const place = (classes, minzoom, size, weight = 600, only = () => true) => ({
    dataLayer: 'place', minzoom, maxzoom: weight === 600 ? 13 : 17,
    filter: (z, f) => classes.includes(f.props.class) && only(z, f.props),
    sort: (a, b) => (a.rank || 99) - (b.rank || 99),
    symbolizer: new P.OffsetTextSymbolizer({ ...font, labelProps: ['name:de', 'name'], fontSize: size, fontWeight: weight, offsetX: 0, offsetY: -20, placements: [P.TextPlacements.N], justify: P.Justify.Center }),
  });
  return [
    // Weit weg nur die größten Städte, je näher, desto mehr Orte
    place(['city'], 5, (z) => (z < 9 ? 14 : 17), 600, (z, p) => (p.rank || 99) <= (z < 7 ? 5 : z < 9 ? 9 : 20)),
    place(['town'], 11, 15), // mitten im Ort braucht es seinen Namen nicht mehr
    place(['village', 'suburb'], 13, 14, 500),
    { dataLayer: 'transportation_name', minzoom: 15, filter: (z, f) => f.props.class !== 'path',
      symbolizer: new P.LineLabelSymbolizer({ ...font, labelProps: ['name'], fontSize: 13, fontWeight: 500 }) },
  ];
}

const dark = window.matchMedia('(prefers-color-scheme: dark)');

/** Legt den Kartengrund auf eine Leaflet-Karte und färbt ihn um, wenn das Gerät auf dunkel oder hell wechselt. */
export function addBaseMap(map) {
  map.attributionControl.setPrefix(false);
  let layer = null;
  const draw = () => {
    layer?.remove();
    // Ohne Bibliothek (offline, gesperrt) bleibt die Fläche einfarbig: Strecke und Halte sind trotzdem zu sehen
    if (!window.protomapsL) return;
    const c = COLORS[dark.matches ? 'dark' : 'light'];
    layer = protomapsL.leafletLayer({
      url: TILES, maxDataZoom: 14, maxZoom: 19, attribution: CREDIT, backgroundColor: c.land,
      devicePixelRatio: Math.min(window.devicePixelRatio || 1, 2), // schärfer sieht man nicht, kostet aber viel Speicher
      paintRules: paintRules(c), labelRules: labelRules(c), tasks: [document.fonts.load('600 16px Barlow')],
    }).addTo(map);
  };
  draw();
  dark.addEventListener('change', draw);
}
