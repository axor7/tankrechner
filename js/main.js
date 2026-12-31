// Start der App: vier Bereiche (Fahrt, Woche, Kasse, Gruppe) mit dem Plus-Knopf in der Mitte, die Strecke als
// Unterseite, Abläufe im Vollbild. Auf Tablet und Computer stehen Fahrt, Woche und Kasse zusammen auf der „Übersicht“.
// Bei jeder Änderung wird der sichtbare Bildschirm neu gezeichnet.
import { state, update, subscribe, personById, onSaveFailed } from './state.js';
import { reverseGeocode } from './api.js';
import { MapView } from './map.js';
import { initAccount, inGroup, isAdmin, isLoggedIn, claims, newClaims, groupName, syncState, hasUnsent } from './account.js';
import { me, adminSet, setAddress } from './actions.js';
import { myBalance, toConfirm } from './derived.js';
import { initBack } from './back.js';
import { setupVersion } from './version.js';
import { startAutoRefresh } from './fuel.js';
import { setHooks, background, ensureHolidays, fullStops, displayRoute, routeDir, routeInfo, getTraffic, getSuggestions, loadTraffic, mapIncidents, resetGroupCaches, startTrafficRefresh } from './engine.js';
import { statusText, cleanTitle } from './traffic.js';
import { h, icon, appMark, toast, btn, avatar, initSheets, renderSheet, sheetIsOpen, openSheet, backSheet, closeSheet } from './kit.js';
import { renderRide } from './screens/ride.js';
import { renderWeek } from './screens/week.js';
import { renderMoney } from './screens/money.js';
import { renderGroup } from './screens/group.js';
import { renderRoute, routeTop, setRouteHooks, pickingVia, addGroupWaypoint, moveGroupWaypoint } from './screens/route.js';
import { currentFlow, renderFlow } from './screens/start.js';
import './screens/settings.js';
import './screens/membership.js';
import './screens/enter.js';
import './screens/day.js';
import './screens/costs.js';
import './screens/people.js';
import { openTripCalc } from './screens/tripcalc.js';
import { onBackButton, systemBars } from './platform.js';
import { setLiveHooks, startLive } from './liveride.js';
import { isDark, colorAt, onLookChange } from './look.js';
import { initGlance, passOutlook } from './glance.js';
import { initPush } from './push.js';

const $ = (id) => document.getElementById(id);
const TABS = [
  { id: 'rides', label: 'Fahrt', icon: 'route' },
  { id: 'week', label: 'Woche', icon: 'calendar-days' },
  { id: 'money', label: 'Kasse', icon: 'wallet' },
  { id: 'group', label: 'Gruppe', icon: 'users' },
];
const OVERVIEW = { id: 'home', label: 'Übersicht', icon: 'route' };

/** Handy: ein Bereich nach dem anderen. Tablet hoch: Übersicht und Leiste unten. Quer und Computer: Leiste links. */
const layout = () => (window.innerWidth >= 1000 ? 'side' : window.innerWidth >= 760 ? 'tablet' : 'phone');

// ---------- Karte (nur auf „Strecke“) ----------

let map = null;
let mapKeys = {};

function ensureMap() {
  if (map || !window.L) return map;
  map = new MapView($('map'), {
    // „Weg ändern“ auf der Strecke: Antippen setzt einen Wegpunkt
    menuItems: () => (pickingVia() ? [['via', 'Hier entlangfahren']] : []),
    onAddPoint(kind, latlng) { if (kind === 'via') addGroupWaypoint(latlng); },
    onStopRemove() {},
    async onStopMoved(id, latlng) {
      if (id.startsWith('via:')) { moveGroupWaypoint(id.slice(4), latlng); return; }
      const addr = { label: await reverseGeocode(latlng.lat, latlng.lng), lat: latlng.lat, lng: latlng.lng };
      try {
        if (id === 'dest') adminSet((s) => { s.destination = addr; }, `Ziel: ${addr.label}`);
        else if (id.startsWith('p:')) setAddress(id.slice(2), addr);
      } catch (e) { toast(e.message, 'error'); }
    },
  });
  mapKeys = {};
  return map;
}

function incidentPopup(it) {
  return h('div', { class: 'map-pop' }, h('strong', {}, cleanTitle(it)), h('div', {}, `${it.road}, ${statusText(it)}`));
}

function syncMap() {
  if (!ensureMap()) return;
  const dir = routeDir();
  const stops = fullStops(dir);
  const route = displayRoute(dir);
  const sk = JSON.stringify([dir, stops.map((s) => [s.id, s.lat, s.lng, s.label])]);
  if (sk !== mapKeys.stops) { map.setStops(stops); mapKeys.stops = sk; }
  const rk = [dir, route?.key, route?.distance].join('|');
  if (rk !== mapKeys.route) {
    map.setRoute(route?.coords ? route : null);
    if (route || stops.length) setTimeout(() => map.fit(stops, route), 60);
    mapKeys.route = rk;
  }
  const t = getTraffic();
  const inc = mapIncidents(dir);
  const ik = [dir, t.key, t.at, inc.map((it) => it.id).join()].join('|');
  if (ik !== mapKeys.traffic) { map.setIncidents(inc, { popup: incidentPopup }); mapKeys.traffic = ik; }
  const sg = getSuggestions();
  const s = sg && sg.dir === dir ? sg : null;
  const gk = s ? [dir, s.loading, s.list.length].join('|') : '';
  if (gk !== mapKeys.sugg) {
    map.setSuggestions(s?.loading ? [] : s?.list || [], s?.closure || null);
    if (s && !s.loading && s.list.length) setTimeout(() => map.fitLines(s.list.map((x) => x.coords)), 80);
    mapKeys.sugg = gk;
  }
}

setRouteHooks({
  focusIncident: (it) => { if (map) { window.scrollTo({ top: 0, behavior: 'smooth' }); map.focusIncident(it); } },
  fitLines: (lines) => map?.fitLines(lines),
  fitRoute: () => { if (map) { const dir = routeDir(); map.fit(fullStops(dir), displayRoute(dir)); } },
});

// ---------- Navigation ----------

function go(screen) {
  if (state.ui.screen === screen) window.scrollTo({ top: 0, behavior: 'smooth' }); // noch einmal getippt: nach oben
  else update((s) => { s.ui.screen = screen; });
}

/** Zurück-Pfeil des Bildschirms (Abläufe, „Strecke“). */
const backButton = () => document.querySelector('#screen .back, #map-top .back');
/** Ist etwas offen, das „Zurück“ schließen soll? (Seite, Unterseite, anderer Bereich als „Fahrt“ bzw. „Übersicht“) */
const canGoBack = () => sheetIsOpen() || !!backButton() || !['rides', 'home', 'flow'].includes(document.body.dataset.screen);
function goBack() {
  if (sheetIsOpen()) backSheet();
  else if (backButton()) backButton().click();
  else go('rides');
}

function badges() {
  const mine = me();
  const accounts = claims();
  const money = (mine ? myBalance(mine).owe.length : 0) + toConfirm(mine, { admin: isAdmin(), hasAccount: (pid) => !inGroup() || accounts.has(pid) }).length;
  return { money, group: newClaims().length };
}

function renderNav(screen, mode) {
  const b = badges();
  const home = mode !== 'phone';
  const active = screen === 'route' ? 'group' : home && screen !== 'group' ? 'home' : screen;
  const item = (t) => {
    const n = t.id === 'home' ? b.money : b[t.id];
    return h('button', {
      type: 'button', class: `nav-item ${t.id === active ? 'on' : ''}`, 'aria-current': t.id === active ? 'page' : null, onclick: () => go(t.id === 'home' ? 'rides' : t.id),
    }, h('span', { class: 'nav-ic' }, icon(t.icon, { size: 26 }), n ? h('span', { class: 'badge', 'aria-label': `${n} offen` }, String(n)) : null), h('span', { class: 'nav-label' }, t.label));
  };
  const add = h('button', { type: 'button', class: 'add-btn', 'aria-label': 'Eintragen', onclick: () => openSheet('add') }, icon('plus', { size: 30 }));
  const items = home ? [item(OVERVIEW), add, item(TABS[3])] : [item(TABS[0]), item(TABS[1]), add, item(TABS[2]), item(TABS[3])];
  $('tabs').replaceChildren(...(mode === 'side' ? [] : items));
  if (mode !== 'side') { $('rail').replaceChildren(); return; }
  const mine = me();
  $('rail').replaceChildren(
    h('div', { class: 'rail-brand' }, appMark(), h('img', { src: `./icons/spritfair${isDark() ? '-weiss' : ''}.svg`, alt: 'Spritfair' })),
    item(OVERVIEW), item(TABS[3]),
    h('button', { type: 'button', class: 'nav-item rail-calc', onclick: openTripCalc }, h('span', { class: 'nav-ic' }, icon('calculator', { size: 26 })), h('span', { class: 'nav-label' }, 'Kosten ausrechnen')),
    h('div', { class: 'rail-add' }, add, btn('Eintragen', { kind: 'primary', full: true, ic: 'plus', onClick: () => openSheet('add') })),
    mine ? h('button', { type: 'button', class: 'rail-me', 'aria-label': 'Dein Profil', onclick: () => openSheet('me') },
      avatar(mine, 48, { cls: 'white-ring' }), h('span', { class: 'rail-name' }, personById(mine)?.name || '', h('small', {}, groupName() || (isLoggedIn() ? 'Auf diesem Gerät' : 'Meine Fahrten'))),
      inGroup() ? h('span', { class: `sync ${syncState()}`, title: { synced: 'Gespeichert', saving: 'Wird gespeichert …', offline: 'Offline' }[syncState()] }) : null) : null);
}

/** Statusleiste (und in der App die Leiste unten) an die Fläche anpassen, die dort zu sehen ist – auch bei offener Seite. */
function paintBars() {
  const top = colorAt(window.innerWidth / 2, 1);
  const bottom = colorAt(window.innerWidth / 2, window.innerHeight - 2);
  if (top) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', `rgb(${top.join(' ')})`);
  systemBars({ top, bottom });
}

// ---------- Zeichnen ----------

let offlineShown = false;
const offlineNote = () => h('div', { class: 'offline', role: 'status' }, icon('refresh-cw', { size: 20 }), hasUnsent() ? 'Keine Verbindung. Deine Änderung wird später gesendet.' : 'Keine Verbindung. Du siehst den letzten Stand.');

let pointerDown = false;
let pending = false;
let rendering = false;

function requestRender() {
  if (pointerDown || rendering) { pending = true; return; }
  pending = false;
  rendering = true;
  try { render(); } finally { rendering = false; }
  if (pending) queueMicrotask(requestRender);
}

function releasePointer() {
  pointerDown = false;
  if (pending) setTimeout(requestRender, 0);
}

/** Übersicht auf Tablet und Computer: Fahrt, Woche und Kasse zugleich. */
function renderOverview(out, mode) {
  const box = (cls) => { const node = h('div', { class: `ov ${cls}` }); return { node, append: (...xs) => node.append(...xs.flat(Infinity).filter(Boolean)) }; };
  const ride = box('ov-ride');
  const week = box('ov-week');
  const money = box('ov-money');
  out.append(h('div', { class: `overview ${mode}` }, ride.node, week.node, money.node));
  renderRide(ride, { wide: true, upright: mode === 'tablet' });
  renderWeek(week);
  const inner = money.node.clientWidth;
  renderMoney(money, { width: Math.max(280, mode === 'side' ? (inner - 80) / 2 : inner - 40) });
}

let place = ''; // welcher Bereich oder Schritt zuletzt zu sehen war

let wanted = null; // auf Widget oder Mitteilung getippt: { screen, date }
function openWanted() {
  const { screen, date } = wanted;
  wanted = null;
  closeSheet();
  update((s) => { s.ui.screen = screen; });
  if (date) openSheet('cancel', { date });
}

function render() {
  const flow = currentFlow();
  const screen = ['rides', 'week', 'money', 'group', 'route'].includes(state.ui.screen) ? state.ui.screen : 'rides';
  const mode = layout();
  const home = !flow && mode !== 'phone' && !['group', 'route'].includes(screen);
  Object.assign(document.body.dataset, { mode: flow ? 'flow' : 'app', screen: flow ? 'flow' : home ? 'home' : screen, layout: mode });
  const el = $('screen');
  const focusKey = document.activeElement?.dataset?.focusKey;
  el.replaceChildren();
  const out = { append: (...xs) => el.append(...xs.flat(Infinity).filter(Boolean)) };
  if (flow) renderFlow(out, flow);
  else {
    renderNav(screen, mode);
    $('map-top').replaceChildren(...(screen === 'route' ? routeTop() : []));
    offlineShown = inGroup() && syncState() === 'offline';
    document.body.toggleAttribute('data-offline', offlineShown);
    if (home) renderOverview(out, mode);
    else if (screen === 'money') renderMoney(out, { width: el.clientWidth - 40 });
    else ({ rides: renderRide, week: renderWeek, group: renderGroup, route: renderRoute })[screen](out);
    if (offlineShown) out.append(offlineNote());
  }
  const now = [flow, screen, flow && state.ui.setupStep, flow && state.ui.memberStep].join();
  if (now !== place) { place = now; window.scrollTo({ top: 0 }); } // Neues beginnt immer oben
  requestAnimationFrame(paintBars);
  if (focusKey) {
    const f = el.querySelector(`[data-focus-key="${focusKey}"]`);
    f?.focus();
    try { if (f?.type === 'text') f.setSelectionRange(f.value.length, f.value.length); } catch { /* egal */ }
  }
  if (sheetIsOpen()) renderSheet();
  if (!flow && screen === 'route') { syncMap(); map?.invalidate(); }
  if (!flow) {
    background();
    // Admins: Sperrungen im Blick behalten (für den Hinweis auf „Fahrt“)
    if (isAdmin() && state.destination?.lat) { routeInfo('hin'); if (state.roundTrip !== false) routeInfo('rueck'); loadTraffic(); }
  } else if (flow === 'setup') ensureHolidays(); // Bundesland schon beim Einrichten zeigen
  if (!['loading', 'switching'].includes(flow)) passOutlook(); // vorher fehlt die Gruppe noch
  if (wanted && !flow) setTimeout(openWanted, 0);
  else if (flow !== 'loading') wanted = null;
}

function init() {
  setupVersion();
  setHooks({
    render: requestRender,
    routeReady: () => { if (state.ui.screen === 'route' && map) { const dir = routeDir(); map.fit(fullStops(dir), displayRoute(dir)); } },
  });
  initSheets(requestRender);
  // App: Zurück-Taste von Android, Website: Browserverlauf
  if (!onBackButton(() => { const open = canGoBack(); if (open) goBack(); return open; })) initBack({ canGoBack, goBack });
  onSaveFailed(() => toast('Der Speicher auf diesem Gerät ist voll. Bitte schaffe etwas Platz, sonst gehen Eingaben verloren.', 'error'));
  subscribe(requestRender);
  document.addEventListener('account-changed', requestRender);
  // Gruppe gewechselt: Fenster zu, Zwischenstände (Vorschläge, Verkehrsmeldungen, Karte) der vorigen Gruppe verwerfen
  document.addEventListener('group-switched', () => { closeSheet(); resetGroupCaches(); mapKeys = {}; });
  document.addEventListener('sync-status', () => {
    const dot = document.querySelector('#rail .sync');
    if (dot) dot.className = `sync ${syncState()}`;
    if (offlineShown !== (inGroup() && syncState() === 'offline')) requestRender();
  });
  document.addEventListener('pointerdown', () => { pointerDown = true; }, true);
  document.addEventListener('pointerup', releasePointer, true);
  document.addEventListener('pointercancel', releasePointer, true);
  // Drehen oder andere Fenstergröße: neu zeichnen (die Straße füllt die Höhe). Die Tastatur ändert nur die Höhe,
  // dann bleibt alles stehen, damit das Eingabefeld nicht springt.
  let size = [window.innerWidth, window.innerHeight];
  window.addEventListener('resize', () => {
    map?.invalidate();
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName || '');
    if (window.innerWidth === size[0] && (typing || Math.abs(window.innerHeight - size[1]) < 90)) return;
    size = [window.innerWidth, window.innerHeight];
    requestRender();
  });
  onLookChange(requestRender);
  new MutationObserver(() => requestAnimationFrame(paintBars)).observe($('sheet'), { attributes: true, childList: true });
  initGlance((x) => { wanted = x; requestRender(); });
  setLiveHooks({ render: requestRender });
  initAccount();
  requestRender();
  startLive();
  initPush(requestRender);
  startAutoRefresh();
  // Sperrungen: Admins (Hinweis auf „Fahrt“) und alle auf „Strecke“
  startTrafficRefresh(() => !!state.destination?.lat && (isAdmin() || state.ui.screen === 'route'));
}

init();

