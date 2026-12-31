// Standort beim Fahren: einmal zustimmen (am Steuer) und das Auto auf der Karte (als Mitfahrer).
/* global L */
import { h, icon, btn, sheet, registerSheet, openSheet, backSheet, closeSheet, dot, banner, toast, initials, personColor } from '../kit.js';
import { me } from '../actions.js';
import { locate, makeLine, clockOf } from '../live.js';
import { consent, setConsent, goesAlone, alwaysLabel, askPhone, startSharing, startDemo, stopDemo, demoView, liveTest, liveNow, setLiveHooks } from '../liveride.js';
import { addBaseMap } from '../basemap.js';
import { escapeHtml } from '../map.js';
import { color } from '../look.js';
import { openLink } from '../platform.js';
import { nameOf } from '../plan.js';

// ---------- Am Steuer ----------

const point = (ic, title, text) => h('div', { class: 'why' }, dot(ic), h('span', {}, h('strong', {}, title), h('span', {}, text)));

/** go: Link zur Navigation – dann geht es nach den Antworten gleich los. Ohne go kommt die Seite aus den Einstellungen. */
registerSheet('live-consent', ({ date, go }) => {
  const answer = async (yes) => {
    setConsent(me(), yes);
    if (yes && await askPhone() && alwaysLabel() && !goesAlone()) openSheet('live-always', { date, go });
    else proceed(date, go);
  };
  return sheet({
    title: 'Dürfen deine Mitfahrer sehen, wo du bist?', sub: 'So wissen alle, wann sie rausmüssen, und du musst niemandem schreiben.',
    body: [
      alwaysLabel()
        ? point('navigation', 'Es geht von selbst los', 'Spritfair nutzt deinen Standort auch, wenn die App geschlossen ist, und merkt so, dass du zu Hause wegfährst. Das passiert nur an deinen Fahrtagen, rund um die Abfahrt.')
        : point('navigation', 'Es geht mit „Losfahren“ los', 'Erst wenn du darauf tippst, nutzt Spritfair deinen Standort, auch während die Navigation offen ist.'),
      point('clock', 'Auf der Karte erst 10 Minuten vorher', 'Dein Auto sieht nur die Person, die als Nächstes einsteigt. Vorher steht dort nur, wann du da bist.'),
      point('eye-off', 'Nichts wird gespeichert', 'Nach dem letzten Halt schaltet sich das Teilen von selbst aus. Es läuft nur auf der Hinfahrt.'),
      point('circle-stop', 'Du kannst es jederzeit beenden', 'Solange es läuft, steht das in deinen Mitteilungen.'),
    ],
    foot: h('div', { class: 'stack' },
      btn('Ja, teilen', { kind: 'primary', full: true, onClick: () => answer(true) }),
      btn(go ? 'Nein, nur losfahren' : 'Nein', { full: true, onClick: () => answer(false) })),
  });
});

/** Android fragt danach nicht in einem Fenster, sondern öffnet eine Seite in den Einstellungen. Deshalb vorher sagen, was dort zu tun ist. */
registerSheet('live-always', ({ date, go }) => {
  const done = () => { if (!go) backSheet(); proceed(date, go); }; // auch die Frage davor ist erledigt
  const on = async () => { if (await askPhone({ always: true })) toast('Fertig. Ab jetzt geht es von selbst.', 'ok'); done(); };
  return sheet({
    title: 'Noch ein Schritt', sub: `Wähle auf der nächsten Seite „${alwaysLabel()}“ und geh dann zurück.`,
    body: [
      point('map-pin', 'Wofür?', 'Nur damit merkt Spritfair bei geschlossener App, dass du losfährst.'),
      point('car', 'Und ohne?', 'Dann tippst du vor jeder Fahrt auf „Losfahren“.'),
    ],
    foot: h('div', { class: 'stack' },
      btn('Weiter', { kind: 'primary', full: true, onClick: on }),
      btn('Ich tippe lieber selbst', { full: true, onClick: done })),
  });
});

function proceed(date, go) {
  if (!go) { backSheet(); return; }
  closeSheet();
  if (consent(me())) leave(date, go);
  else openLink(go);
}

/** „Losfahren“ mit Standort: erst das Teilen starten (dafür muss die App zu sehen sein), dann die Navigation öffnen. */
export async function leave(date, go) { if (await startSharing(date)) openLink(go); }

export const consentText = () => (!consent(me()) ? 'Aus' : goesAlone() ? 'Startet von selbst, wenn du wegfährst' : 'Startet, wenn du auf „Losfahren“ tippst');

// ---------- Testfahrt ----------

/** Hinweis über der Fahrt, nur mit Testschalter: Testfahrt starten oder beenden. */
export function demoBanner() {
  if (!liveTest()) return null;
  const d = demoView();
  if (d) {
    return banner({ ic: 'clock', title: `Testfahrt, ${clockOf(liveNow())} Uhr`, text: `So sieht es ${nameOf(d.viewer)}, nur 20-mal so schnell wie in Wirklichkeit.`, buttons: [btn('Testfahrt beenden', { small: true, onClick: stopDemo })] });
  }
  return banner({
    ic: 'car', title: 'Testfahrt ansehen', text: 'Die Fahrt ist nur nachgestellt. Es wird nichts verschickt.',
    buttons: [btn('Als Mitfahrer', { kind: 'primary', small: true, onClick: () => startDemo('rider') }), btn('Am Steuer', { small: true, onClick: () => startDemo('driver') })],
  });
}

// ---------- Als Mitfahrer: das Auto auf der Karte ----------

let mm = null; // { el, map, car, line, … } – bleibt beim Neuzeichnen stehen, damit nichts flackert

function liveMap(v) {
  if (!window.L) return h('div', { class: 'day-map is-empty' }, 'Karte wird geladen …');
  if (!mm) {
    const el = h('div', { class: 'day-map', role: 'img', 'aria-label': 'Karte mit dem Auto und deinem Halt' });
    const map = L.map(el, { zoomControl: false, attributionControl: true, maxZoom: 18, zoomSnap: 0.25 });
    addBaseMap(map);
    mm = { el, map, layer: L.layerGroup().addTo(map), key: '', at: null, held: 0 };
    // Selbst verschoben: eine Weile so lassen, dann folgt die Karte wieder dem Auto
    for (const ev of ['pointerdown', 'wheel']) el.addEventListener(ev, () => { mm.held = Date.now(); }, { passive: true });
  }
  const { ride } = v;
  const stop = ride.stops.find((s) => s.pickup && s.personIds.includes(v.mine));
  const key = `${ride.rideId}|${v.mine}|${ride.coords.length}`;
  if (mm.key !== key) {
    Object.assign(mm, { key, at: null, stop, line: makeLine(ride), held: 0 });
    mm.layer.clearLayers();
    mm.back = L.polyline([], { color: '#fff', weight: 11, interactive: false }).addTo(mm.layer);
    mm.way = L.polyline([], { color: color('route'), weight: 6, interactive: false }).addTo(mm.layer);
    const pin = (cls, size, pid, html) => L.divIcon({ className: '', html: `<div class="${cls}" style="--pc:${personColor(pid)}">${html}</div>`, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
    L.marker([stop.lat, stop.lng], { interactive: false, keyboard: false, icon: pin('live-stop', 44, v.mine, escapeHtml(initials(nameOf(v.mine)))) }).addTo(mm.layer);
    mm.car = L.marker([v.pos.lat, v.pos.lng], { interactive: false, keyboard: false, zIndexOffset: 1000, icon: pin('live-car', 52, ride.driver, icon('car', { size: 28 }).outerHTML) }).addTo(mm.layer);
  }
  requestAnimationFrame(() => { if (mm.el.isConnected) { mm.map.invalidateSize(); moveCar(v.pos); } });
  return mm.el;
}

/** Auto weiterschieben: gleitet in etwa einer Sekunde zum neuen Ort, statt zu springen. */
function moveCar(pos) {
  if (!mm?.car || !mm.el.isConnected) return;
  const from = mm.at;
  cancelAnimationFrame(mm.frame);
  const show = (p) => {
    mm.at = p;
    mm.car.setLatLng(p);
    drawWay(p);
  };
  const calm = !from || demoView() || matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (calm) show(pos);
  else {
    const t0 = performance.now();
    const run = (t) => {
      const k = Math.min(1, (t - t0) / 1000);
      show({ lat: from.lat + (pos.lat - from.lat) * k, lng: from.lng + (pos.lng - from.lng) * k });
      if (k < 1) mm.frame = requestAnimationFrame(run);
    };
    mm.frame = requestAnimationFrame(run);
  }
  follow(pos, !from);
}
setLiveHooks({ move: moveCar });

/** Die Strecke vom Auto bis zu mir. Fährt es einen anderen Weg, zeigt eine gepunktete Linie nur die Richtung. */
function drawWay(p) {
  const { line, stop } = mm;
  const end = locate(line, stop);
  const now = locate(line, p, 0, end.d);
  const direct = now.off > 250;
  const way = [[p.lat, p.lng], ...(direct ? [] : line.pts.filter((_, i) => line.cum[i] > now.d && line.cum[i] < end.d).map((q) => [q.lat, q.lng])), [stop.lat, stop.lng]];
  mm.back.setLatLngs(way);
  mm.way.setLatLngs(way).setStyle({ dashArray: direct ? '2 10' : null });
}

/** Ausschnitt: Auto und Halt immer im Bild. Nur neu wählen, wenn eins davon an den Rand kommt oder beide sehr klein beieinander liegen. */
function follow(pos, first) {
  if (Date.now() - mm.held < 15_000) return;
  const both = L.latLngBounds([pos, mm.stop]);
  const opts = { paddingTopLeft: [48, 96], paddingBottomRight: [48, 72], maxZoom: 16 };
  const best = mm.map.getBoundsZoom(both, false, L.point(96, 168));
  const size = mm.map.getSize();
  const inside = !first && [pos, mm.stop].every((q) => { const p = mm.map.latLngToContainerPoint(q); return p.x > 30 && p.y > 70 && p.x < size.x - 30 && p.y < size.y - 50; });
  if (inside && Math.min(16, best) - mm.map.getZoom() < 0.8) return;
  mm.map.fitBounds(both, { ...opts, animate: !first && !matchMedia('(prefers-reduced-motion: reduce)').matches });
}

/** „Live“ oder, wenn länger nichts kam, von wann der Standort ist. */
function livePill(age) {
  const old = age > 60_000;
  const min = Math.round(age / 60_000);
  return h('span', { class: `live-pill ${old ? 'is-old' : ''}` }, h('i', { 'aria-hidden': 'true' }), old ? `Zuletzt vor ${min} Min.` : 'Live');
}

/** Ganze Fläche „Fahrt“, solange das Auto zu sehen ist. actions: die beiden Knöpfe wie sonst auch. */
export function liveScreen(v, { actions, cls }) {
  const here = v.phase === 'arrived';
  const name = nameOf(v.ride.driver);
  const late = v.delay >= 2 ? `, ${v.delay} Minuten später als geplant` : '';
  return h('section', { class: `ride is-live ${cls}` },
    h('div', { class: 'live-map' }, h('div', { class: 'live-canvas' }, liveMap(v)), h('div', { class: 'live-top' }, livePill(v.age || 0), demoView() ? btn('Testfahrt beenden', { kind: 'white', small: true, onClick: stopDemo }) : null)),
    h('div', { class: 'live-panel' },
      h('h1', {}, here ? `${name} ist` : `${name} kommt in`),
      h('p', { class: 'live-big' }, here ? 'da' : `${v.minutes} Min.`),
      h('p', {}, here ? `Wartet in ${v.place} auf dich` : `${v.place}, ${clockOf(v.etaAt)}${late}`),
      h('div', { class: 'ride-actions' }, actions)));
}
