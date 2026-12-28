// „Losfahren“: die Strecke mit allen Halten in Google Maps öffnen (App oder Browser).
// Reine Funktion ohne DOM – wird auch getestet.

const MAX_VIA = 9; // mehr Zwischenhalte nimmt Google Maps nicht an (im Handy-Browser ohne die App nur 3)

const point = (s) => `${Number(s.lat).toFixed(6)},${Number(s.lng).toFixed(6)}`;

/**
 * Link zur Navigation. stops: Halte in Fahrtrichtung [{ lat, lng }], der erste ist der Start.
 * Ohne origin beginnt Google Maps am eigenen Standort – der Start (zu Hause bzw. am Ziel) fällt deshalb weg.
 */
export function navigationLink(stops) {
  const pts = (stops || []).filter((s) => Number.isFinite(s?.lat) && Number.isFinite(s?.lng));
  if (pts.length < 2) return '';
  const via = pts.slice(1, -1).slice(0, MAX_VIA);
  const q = new URLSearchParams({ api: '1', destination: point(pts.at(-1)), travelmode: 'driving', dir_action: 'navigate' });
  if (via.length) q.set('waypoints', via.map(point).join('|'));
  return `https://www.google.com/maps/dir/?${q}`;
}
