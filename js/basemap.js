// Kartengrund: bewusst schlicht. Nur Land, Wasser, Wald und die Straßen, dazu wenige Ortsnamen – die Hauptsache ist eure Strecke.
// Daten: OpenFreeMap (OpenStreetMap, ohne Konto und Schlüssel). Gezeichnet wird auf dem Gerät mit protomaps-leaflet in unseren Farben.
/* global L, protomapsL */
import { color, onLookChange } from './look.js';

const TILES = 'https://tiles.openfreemap.org/planet/latest/{z}/{x}/{y}.pbf';
const CREDIT = '<a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>';

const colors = () => ({ land: color('map'), wood: color('map-wood'), water: color('map-water'), road: color('map-road'), edge: color('map-edge'), text: color('map-text') });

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

/** Plätze für einen Ortsnamen, die besten zuerst: Richtung vom Ort aus und Abstand in Pixeln. */
const SPOTS = [['N', 0, -20], ['S', 0, 20], ['N', 0, -34], ['S', 0, 34], ['E', 34, 0], ['W', -34, 0], ['N', 0, -58], ['S', 0, 58]];
// Halber Halt und halbe Strecke, großzügig: Auf halben Zoomstufen zeichnet Leaflet die Karte kleiner, Halte und Strecke aber nicht
const PIN = 30;
const LINE = 7;

/** Berührt ein Kasten einen der Punkte (Abstand r)? */
export const hitsPoint = (box, points, r) => points.some((p) =>
  Math.hypot(p.x - Math.max(box.minX, Math.min(p.x, box.maxX)), p.y - Math.max(box.minY, Math.min(p.y, box.maxY))) < r);

/**
 * Ortsname, der den Halten ausweicht und möglichst auch der Strecke. Ist nirgends Platz, bleibt er weg:
 * Ein halb verdeckter Name hilft niemandem. `obstacles(zoom)` liefert { pins, crossesRoute(box) } in Kartenpixeln.
 */
function placeName(options, obstacles) {
  const P = protomapsL;
  const spots = SPOTS.map(([side, offsetX, offsetY]) => new P.OffsetTextSymbolizer({ ...options, offsetX, offsetY, placements: [P.TextPlacements[side]] }));
  return {
    place(layout, geom, feature) {
      const { pins, crossesRoute } = obstacles(layout.zoom);
      // Derselbe Ort steckt auch in den Nachbarkacheln: Mit diesem Schlüssel zeichnet ihn die Bibliothek nur einmal
      const once = (labels) => labels?.map((l) => ({ ...l, deduplicationKey: feature.props.name, deduplicationDistance: 150 }));
      let second;
      for (const spot of spots) {
        const label = spot.place(layout, geom, feature);
        if (!label || label.some((l) => l.bboxes.some((b) => hitsPoint(b, pins, PIN)))) continue;
        if (!label.some((l) => l.bboxes.some(crossesRoute))) return once(label);
        second ||= label;
      }
      return once(second);
    },
  };
}

function labelRules(c, obstacles) {
  const P = protomapsL;
  const font = { fontFamily: 'Barlow, sans-serif', fill: c.text, stroke: c.land, width: 4 };
  const place = (classes, minzoom, size, weight = 600, only = () => true) => ({
    dataLayer: 'place', minzoom, maxzoom: weight === 600 ? 13 : 17,
    filter: (z, f) => classes.includes(f.props.class) && only(z, f.props),
    sort: (a, b) => (a.rank || 99) - (b.rank || 99),
    symbolizer: placeName({ ...font, labelProps: ['name:de', 'name'], fontSize: size, fontWeight: weight }, obstacles),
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

/**
 * Legt den Kartengrund auf eine Leaflet-Karte und färbt ihn um, wenn das Gerät auf dunkel oder hell wechselt.
 * Zurück kommt `avoid({ stops, route })`: Dort halten die Ortsnamen Abstand (Punkte als [Breite, Länge]).
 */
export function addBaseMap(map) {
  map.attributionControl.setPrefix(false);
  let layer = null;
  let keepFree = { stops: [], route: [] };
  let byZoom = new Map();
  let timer = 0;

  const obstacles = (zoom) => {
    if (!byZoom.has(zoom)) {
      const px = (points) => points.map((p) => map.project(p, zoom));
      const line = px(keepFree.route);
      byZoom.set(zoom, {
        pins: px(keepFree.stops),
        crossesRoute: (b) => {
          const area = L.bounds([b.minX - LINE, b.minY - LINE], [b.maxX + LINE, b.maxY + LINE]);
          return line.some((p, i) => i > 0 && !!L.LineUtil.clipSegment(line[i - 1], p, area));
        },
      });
    }
    return byZoom.get(zoom);
  };

  const draw = () => {
    layer?.remove();
    // Ohne Bibliothek (offline, gesperrt) bleibt die Fläche einfarbig: Strecke und Halte sind trotzdem zu sehen
    if (!window.protomapsL) return;
    const c = colors();
    layer = protomapsL.leafletLayer({
      url: TILES, maxDataZoom: 14, maxZoom: 19, attribution: CREDIT, backgroundColor: c.land,
      devicePixelRatio: Math.min(window.devicePixelRatio || 1, 2), // schärfer sieht man nicht, kostet aber viel Speicher
      paintRules: paintRules(c), labelRules: labelRules(c, obstacles), tasks: [document.fonts.load('600 16px Barlow')],
    }).addTo(map);
  };
  draw();
  onLookChange(draw);

  return {
    avoid(points) {
      keepFree = { ...keepFree, ...points };
      byZoom = new Map();
      // Halte und Strecke ändern sich meist zusammen: nur einmal neu zeichnen
      clearTimeout(timer);
      timer = setTimeout(() => { layer?.clearLayout(); layer?.rerenderTiles(); }, 0);
    },
  };
}
