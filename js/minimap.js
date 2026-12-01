// Kleine Karte im Tag-Fenster: die abgerechnete Strecke eines Tages, gestrichelt die übliche Route.
// Eine einzige Karte, die beim Neuzeichnen des Fensters wiederverwendet wird (kein Flackern, Kacheln bleiben).
/* global L */
import { h } from './ui.js';
import { escapeHtml } from './map.js';

let mm = null;

/** Antippen im Bearbeiten-Modus: kleines Fenster mit einem Knopf („Hier lang fahren“). */
function tapMenu(latlng) {
  if (!mm.onTap) return;
  const box = document.createElement('div');
  box.className = 'map-menu';
  const b = document.createElement('button');
  b.className = 'btn btn-small btn-via';
  b.type = 'button';
  b.textContent = mm.tapLabel || 'Hier lang fahren';
  b.onclick = () => { mm.map.closePopup(); mm.onTap(latlng); };
  box.append(b);
  L.popup({ closeButton: false }).setLatLng(latlng).setContent(box).openOn(mm.map);
}

/**
 * key: ändert sich, wenn etwas anderes gezeigt wird · stops: [{ lat, lng, text, color, cls, onMove? }]
 * coords: Route [[lat, lng]] (sonst gerade Linien) · usual: übliche Route zum Vergleich
 * onTap(latlng): Antippen der Karte (Bearbeiten-Modus), tapLabel: Text des Knopfs
 */
export function miniMap({ key, viewKey = key, stops, coords, usual, color = '#0a7cff', onTap = null, tapLabel = '' }) {
  if (!window.L) return h('div', { class: 'day-map is-empty' }, 'Karte wird geladen …');
  if (!mm) {
    const el = h('div', { class: 'day-map', role: 'img', 'aria-label': 'Karte der Strecke' });
    const map = L.map(el, { zoomControl: false, scrollWheelZoom: false, attributionControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
    mm = { el, map, layer: L.layerGroup().addTo(map), key: null, fit: null };
    map.on('click', (e) => tapMenu(e.latlng));
  }
  mm.onTap = onTap;
  mm.tapLabel = tapLabel;
  mm.el.classList.toggle('is-picking', !!onTap);
  if (onTap) { mm.map.scrollWheelZoom.enable(); if (!mm.zoom) mm.zoom = L.control.zoom({ position: 'topleft' }).addTo(mm.map); }
  else if (mm.zoom) { mm.zoom.remove(); mm.zoom = null; mm.map.scrollWheelZoom.disable(); }
  if (mm.key !== key) {
    mm.key = key;
    mm.layer.clearLayers();
    const line = coords?.length ? coords : stops.map((s) => [s.lat, s.lng]);
    if (usual?.length) L.polyline(usual, { color: '#c75b00', weight: 4, opacity: 0.85, dashArray: '6 8', interactive: false }).addTo(mm.layer);
    L.polyline(line, { color: '#fff', weight: 9, opacity: 0.9, interactive: false }).addTo(mm.layer);
    L.polyline(line, { color, weight: 5, opacity: 0.95, dashArray: coords?.length ? null : '2 9', interactive: false }).addTo(mm.layer);
    for (const s of stops) {
      const m = L.marker([s.lat, s.lng], {
        interactive: !!s.onMove, draggable: !!s.onMove, keyboard: false, zIndexOffset: s.cls === 'dest' ? 500 : s.onMove ? 1200 : 1000,
        icon: L.divIcon({ className: '', html: `<div class="dm-pin ${s.cls || ''}" style="--pc:${escapeHtml(s.color || '#8e8e93')}">${escapeHtml(s.text || '')}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] }),
      }).addTo(mm.layer);
      if (s.onMove) m.on('dragend', () => s.onMove(m.getLatLng()));
    }
    // Beim Bearbeiten (Wegpunkt gesetzt/verschoben) den Ausschnitt nicht springen lassen – nur bei einer anderen Fahrt neu einpassen
    if (!onTap || mm.viewKey !== viewKey) mm.fit = [...line, ...(usual || [])];
    mm.viewKey = viewKey;
  }
  const m = mm;
  requestAnimationFrame(() => {
    if (!m.el.isConnected) return;
    m.map.invalidateSize();
    if (m.fit?.length) { m.map.fitBounds(L.latLngBounds(m.fit), { padding: [26, 26], maxZoom: 15 }); m.fit = null; }
  });
  return mm.el;
}

