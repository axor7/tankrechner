// Kartenansicht (Leaflet).
/* global L */
import { icon } from './icons.js';
import { h } from './ui.js';
import { tone } from './colors.js';
import { addBaseMap } from './basemap.js';
import { color } from './look.js';

/** Text für Leaflet: Zeichenketten würde es als HTML einsetzen – Namen und Orte kommen aber von anderen Leuten. */
const plain = (text) => h('span', {}, text);

/** Halt: Kreis in der Farbe der Person mit Anfangsbuchstaben, das Ziel als gelber Ring. */
function stopIcon(s) {
  const goal = s.id === 'dest';
  const size = goal ? 38 : 34;
  const html = h('div', { class: goal ? 'pin pin-goal' : 'pin', style: { width: `${size}px`, height: `${size}px`, ...(goal ? {} : { '--pc': tone(s.color) }) } }, goal ? null : h('span', {}, (s.label?.[0] || '').toUpperCase()));
  return L.divIcon({ className: '', html, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
}

/** Runder Marker mit Symbol (Umleitung, Sperrung, Baustelle). */
function badgeIcon(name, cls, size = 30) {
  return L.divIcon({ className: '', html: `<div class="map-badge ${cls}">${icon(name, { size: Math.round(size * 0.55) }).outerHTML}</div>`, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
}

const INCIDENT = {
  closure: { icon: 'octagon-x', size: 30, z: 950 },
  // Baustellen und kurze Störungen: nur ein kleiner Punkt, damit die Strecke zu sehen bleibt (Einzelheiten stehen in der Liste)
  works: { size: 18, z: 850 },
  short: { size: 18, z: 800 },
};
// Popups nicht unter die Bedienelemente oben (Zoom, Hin/Rück) schieben
const POPUP = { maxWidth: 300, autoPanPaddingTopLeft: [12, 64], autoPanPaddingBottomRight: [12, 12] };
const incidentClass = (it) => (it.kind === 'closure' || it.kind === 'ramp' ? 'closure' : it.kind === 'short' ? 'short' : 'works');

export class MapView {
  constructor(el, handlers) {
    this.h = handlers;
    this.map = L.map(el, { zoomControl: true, maxZoom: 19, zoomSnap: 0.5 }).setView([51.1, 10.4], 6);
    this.base = addBaseMap(this.map);
    this.stopLayer = L.layerGroup().addTo(this.map);
    this.routeLayer = L.layerGroup().addTo(this.map);
    this.incidentLayer = L.layerGroup().addTo(this.map);
    this.suggestLayer = L.layerGroup().addTo(this.map);
    this.incidentMarkers = new Map();
    this.map.on('click', (e) => this.showAddMenu(e.latlng));
    this.fitted = false;
  }

  invalidate() { setTimeout(() => this.map.invalidateSize(), 50); }

  showAddMenu(latlng) {
    const box = document.createElement('div');
    box.className = 'map-menu';
    const items = typeof this.h.menuItems === 'function' ? this.h.menuItems() : this.h.menuItems || [['start', 'Start'], ['via', 'Zwischenstopp'], ['end', 'Ziel']];
    if (!items.length) return;
    if (items.length > 1) { // bei nur einem Knopf sagt der schon alles
      const title = document.createElement('div');
      title.className = 'map-menu-title';
      title.textContent = 'Punkt setzen als …';
      box.append(title);
    }
    for (const [kind, label] of items) {
      const b = document.createElement('button');
      b.className = `btn btn-small btn-${kind}`;
      b.textContent = label;
      b.onclick = () => { this.map.closePopup(); this.h.onAddPoint(kind, latlng); };
      box.append(b);
    }
    L.popup({ closeButton: false }).setLatLng(latlng).setContent(box).openOn(this.map);
  }

  /** Stopps in Fahrtrichtung (A = Start, Zahlen = Abholpunkte, B = Ende); Umleitungen (via) als eigene Marker. */
  setStops(stops) {
    this.stopLayer.clearLayers();
    const valid = stops.filter((s) => s.lat != null);
    const count = valid.filter((s) => !s.via).length;
    this.base.avoid({ stops: valid.map((s) => [s.lat, s.lng]) });
    let k = 0;
    for (const s of valid) {
      const ic = s.via ? badgeIcon(s.wp ? 'map-pin' : 'signpost', s.wp ? 'detour wp' : 'detour') : stopIcon(s);
      const m = L.marker([s.lat, s.lng], { icon: ic, draggable: s.draggable !== false, autoPan: true, zIndexOffset: s.via ? 900 : 1000 });
      m.bindTooltip(plain(s.label || 'Punkt'), { direction: 'top', offset: s.via ? [0, -16] : [0, -34] });
      if (s.popup) m.bindPopup(() => s.popup(), POPUP);
      m.on('dragend', () => this.h.onStopMoved(s.id, m.getLatLng()));
      m.on('contextmenu', () => this.h.onStopRemove(s.id));
      m.addTo(this.stopLayer);
    }
  }

  setRoute(route) {
    this.routeLayer.clearLayers();
    this.route = route;
    this.base.avoid({ route: route?.coords || [] });
    if (!route?.coords) return;
    L.polyline(route.coords, { color: '#fff', weight: 9, opacity: 0.9, interactive: false }).addTo(this.routeLayer);
    L.polyline(route.coords, { color: color('route'), weight: 6, opacity: 0.95, interactive: false }).addTo(this.routeLayer);
  }

  /** Sperrungen & Baustellen: Abschnitt als Linie + Marker; Klick zeigt popup(item). */
  setIncidents(items, { popup } = {}) {
    this.incidentLayer.clearLayers();
    this.incidentMarkers = new Map();
    for (const it of items) {
      const c = INCIDENT[incidentClass(it)];
      const pts = it.shown || it.coords; // nur der Teil auf unserer Strecke
      if (c.icon && pts.length > 1) {
        const line = L.polyline(pts, { color: color('red'), weight: 7, opacity: 0.9, lineCap: 'butt' });
        if (popup) line.bindPopup(() => popup(it), POPUP);
        line.addTo(this.incidentLayer);
      }
      const mid = pts[Math.floor(pts.length / 2)];
      const m = L.marker(mid, { icon: c.icon ? badgeIcon(c.icon, 'incident closure', c.size) : L.divIcon({ className: 'map-dot', iconSize: [c.size, c.size] }), zIndexOffset: c.z, title: it.title });
      if (popup) m.bindPopup(() => popup(it), POPUP);
      m.addTo(this.incidentLayer);
      this.incidentMarkers.set(it.id, m);
    }
  }

  /** Vorschläge für Ausweichrouten: gestrichelt und nummeriert; closure = markierte Sperrung. */
  setSuggestions(list, closure) {
    this.suggestLayer.clearLayers();
    const colors = ['#7c3aed', '#0891b2', '#db2777', '#65a30d', '#ca8a04'];
    list.forEach((x, k) => {
      const color = colors[k % colors.length];
      L.polyline(x.coords, { color: '#fff', weight: 8, opacity: 0.8, interactive: false }).addTo(this.suggestLayer);
      L.polyline(x.coords, { color, weight: 5, opacity: 0.95, dashArray: '10 8' })
        .bindTooltip(plain(`Vorschlag ${k + 1}: über ${x.place || ''}`), { sticky: true }).addTo(this.suggestLayer);
      L.marker([x.lat, x.lng], {
        icon: L.divIcon({ className: '', html: `<div class="sugg-pin" style="background:${color}">${k + 1}</div>`, iconSize: [24, 24], iconAnchor: [12, 12] }),
        zIndexOffset: 1100,
      }).bindTooltip(plain(`Vorschlag ${k + 1}: über ${x.place || ''}`)).addTo(this.suggestLayer);
    });
    if (closure) {
      const p = closure.coords?.length ? closure.coords[Math.floor(closure.coords.length / 2)] : [closure.lat, closure.lng];
      L.marker(p, { icon: badgeIcon('octagon-x', 'incident closure', 30), zIndexOffset: 1200 })
        .bindTooltip('Gesperrte Stelle').addTo(this.suggestLayer);
    }
  }

  fitLines(lines) {
    const pts = lines.flat();
    if (pts.length) this.map.fitBounds(L.latLngBounds(pts).pad(0.15));
  }

  focusIncident(it) {
    this.map.fitBounds(L.latLngBounds(it.shown || it.coords).pad(0.6), { maxZoom: 14 });
    const m = this.incidentMarkers.get(it.id);
    if (m) setTimeout(() => m.openPopup(), 350);
  }

  fit(stops, route) {
    const pts = route ? route.coords : stops.filter((s) => s.lat != null).map((s) => [s.lat, s.lng]);
    if (!pts.length) return;
    if (pts.length === 1) this.map.setView(pts[0], 13);
    else this.map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [40, 176], paddingBottomRight: [40, 60] }); // oben liegen die Knöpfe, links auch die zum Zoomen
  }
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
