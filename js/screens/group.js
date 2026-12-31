// Bereich „Gruppe“: oben die Karte mit eurer Strecke, darunter die Leute und das Wichtigste.
// Alles Seltene steht auf der Seite „Einstellungen“ (Zahnrad, settings.js) und den Seiten dahinter.
import { state, update, personById, persons, todayIso, effectivePrice } from '../state.js';
import { isActive, driverPlanAt, planFor } from '../model.js';
import { inGroup, isAdmin, isLoggedIn, groupName, removeMember, newClaims, ackClaim, refreshGroups } from '../account.js';
import { me } from '../actions.js';
import { fullStops, displayRoute } from '../engine.js';
import { miniMap } from '../minimap.js';
import { h, icon, section, list, row, btn, banner, avatar, initials, personColor, roundBtn, openSheet, attempt } from '../kit.js';
import { landscape } from '../road.js';
import { nameOf, absenceText } from '../plan.js';
import { fmtPrice, fmtDuration } from '../ui.js';
import { placeName } from '../dayroute.js';

function claimNotices() {
  return newClaims().map((c) => banner({
    lead: avatar(c.personId, 44), title: c.self ? `${nameOf(c.personId)} ist neu dabei` : `${nameOf(c.personId)} hat jetzt die App`,
    text: `Angemeldet als ${c.name}`,
    buttons: [
      btn('Rückgängig', { small: true, onClick: () => { if (confirm(`${c.name} aus der Gruppe entfernen? Der Platz „${nameOf(c.personId)}“ ist dann wieder frei.`)) attempt(async () => { await removeMember(c.userId); ackClaim(c.userId); }); } }),
      btn('Passt', { kind: 'primary', small: true, onClick: () => ackClaim(c.userId) }),
    ],
  }));
}

/** Fahrtage als fünf Punkte (sieben, wenn auch am Wochenende). */
function dayDots(p) {
  const v = planFor(p, todayIso());
  if (absenceText(p)?.includes(' bis ')) return h('small', {}, absenceText(p));
  if (!p.plan?.length) return h('small', {}, 'kein Plan');
  if (v.mode === 'flex') return h('small', {}, 'ab und zu');
  const both = state.roundTrip !== false;
  const n = [5, 6].some((i) => v.hin[i] || v.rueck[i]) ? 7 : 5;
  return h('span', { class: 'plan-dots', style: { '--pc': personColor(p.id) } }, Array.from({ length: n }, (_, i) => h('i', { class: v.hin[i] && (v.rueck[i] || !both) ? 'on' : v.hin[i] || (both && v.rueck[i]) ? 'half' : '' })));
}

function personTile(p, { mine, admin, driver }) {
  const own = p.id === mine;
  const open = own ? () => openSheet('me') : admin ? () => openSheet('person', { pid: p.id }) : null;
  return h(open ? 'button' : 'div', { type: open ? 'button' : null, class: 'person-tile', onclick: open },
    h('span', { class: 'pt-face' }, avatar(p.id, 76, { markApp: true }), driver ? h('span', { class: 'pt-wheel', title: 'fährt' }, icon('steering-wheel', { size: 20, label: 'fährt' })) : null),
    h('span', { class: 'pt-name' }, own ? 'Du' : p.name), dayDots(p));
}

/** Karte mit der Strecke; ohne Ziel und Start ein Knopf zum Festlegen. */
function mapHead(admin) {
  const head = h('div', { class: 'map-head' },
    h('button', { type: 'button', class: 'pill-btn', 'aria-haspopup': 'dialog', onclick: () => { refreshGroups(); openSheet('groups'); } }, h('span', {}, groupName() || (isLoggedIn() ? 'Auf diesem Gerät' : 'Meine Fahrten')), icon('chevron-down', { size: 20 })),
    roundBtn('settings', 'Einstellungen', () => openSheet('settings')));
  const toRoute = () => { update((s) => { s.ui.screen = 'route'; }); };
  const ready = personById(state.defaultDriver)?.address?.lat && state.destination?.lat;
  if (!ready) {
    return h('div', { class: 'group-map is-empty' }, landscape(), head,
      h('div', { class: 'gm-empty' }, h('p', {}, 'Eure Strecke fehlt noch'), admin ? btn('Festlegen', { kind: 'yellow', onClick: toRoute }) : null));
  }
  const stops = fullStops('hin');
  const r = displayRoute('hin');
  const pins = stops.map((s) => (s.id === 'dest' ? { lat: s.lat, lng: s.lng, cls: 'dest' }
    : s.pids?.length ? { lat: s.lat, lng: s.lng, color: personColor(s.pids[0]), text: initials(nameOf(s.pids[0])) } : null)).filter(Boolean);
  return h('div', { class: 'group-map' },
    miniMap({ id: 'group', still: true, pad: [114, 44, 52, 44], key: [stops.map((s) => `${s.lat},${s.lng}`).join(';'), r?.key, r?.distance].join('|'), stops: pins, coords: r?.coords }),
    h('button', { type: 'button', class: 'gm-open', 'aria-label': 'Strecke ansehen', onclick: toRoute }), head);
}

function routeRow() {
  const from = placeName(personById(state.defaultDriver)?.address?.label);
  const to = placeName(state.destination?.label);
  if (!from || !to) return null;
  const r = displayRoute('hin');
  const t = state.times || {};
  const facts = [r ? `${Math.round(r.distance / 1000)} km, ${fmtDuration(r.duration)}` : null, t.arrive ? `Ankunft ${t.arrive}` : null, state.roundTrip !== false && t.leave ? `Rückfahrt ${t.leave}` : null].filter(Boolean);
  return row({ title: `Von ${from} nach ${to}`, sub: facts.join(', ') || null, onClick: () => { update((s) => { s.ui.screen = 'route'; }); } });
}

export function renderGroup(el) {
  const admin = isAdmin();
  const mine = me();
  const people = persons().filter(isActive).sort((a, b) => (b.id === mine) - (a.id === mine));
  const plan = driverPlanAt(state, todayIso());
  const drivers = new Set(plan?.ids?.length ? plan.ids.filter(Boolean) : [plan?.id || state.defaultDriver]);
  const hol = state.holidays || {};
  const holText = hol.enabled && hol.public?.enabled ? 'Ja' : hol.enabled || hol.public?.enabled ? 'Teilweise' : 'Nein';
  const way = routeRow();
  el.append(h('section', { class: 'group' },
    mapHead(admin),
    h('div', { class: 'group-sheet' },
      ...claimNotices(),
      way ? list(way) : null,
      section('Wer fährt mit?', h('div', { class: 'people-grid' },
        people.map((p) => personTile(p, { mine, admin, driver: drivers.has(p.id) })),
        admin ? h('button', { type: 'button', class: 'person-tile add', onclick: () => openSheet(inGroup() ? 'invite' : 'add-person') }, h('span', { class: 'pt-face' }, h('span', { class: 'pt-plus' }, icon('plus', { size: 30 }))), h('span', { class: 'pt-name' }, inGroup() ? 'Einladen' : 'Hinzufügen')) : null)),
      list(
        !inGroup() ? row({ title: 'Gemeinsam nutzen', sub: 'Lade die anderen ein, dann trägt sich jeder selbst ein', onClick: () => (isLoggedIn() ? openSheet('upload') : update((s) => { s.ui.flow = 'login'; })) }) : null,
        row({ title: 'Spritpreis', value: h('strong', {}, fmtPrice(effectivePrice())), onClick: admin ? () => openSheet('fuel') : null }),
        row({ title: 'Ferien und Feiertage frei', value: h('strong', {}, holText), onClick: () => openSheet('free') })))));
}
