// Seite „Strecke“ (aus „Gruppe“): oben die Karte mit Hin- oder Rückfahrt, darunter Sperrungen und Umleitung, die Halte in Reihenfolge.
// Admins legen hier Ziel, Start und Reihenfolge fest und wählen bei einer Sperrung die Ausweichroute.
import { state, update, rerender, model, personById, todayIso } from '../state.js';
import { effectiveOrder, isActive, driverOrder } from '../model.js';
import { routeGeometry, placeName, snapPoint } from '../dayroute.js';
import { isAdmin } from '../account.js';
import { adminSet, setAddress, applyDetour, setDetourDates, deleteDetour, normalRouteFromToday, addWaypoint, moveWaypoint } from '../actions.js';
import { isClosure, statusText, cleanTitle, trafficStamp } from '../traffic.js';
import { routeDir, displayRoute, routeInfo, variantInfo, findDetours, clearSuggestions, getSuggestions, getTraffic, loadTraffic, refreshTraffic, refreshRoute, relevantClosures, refreshDriverOrders, substitutes } from '../engine.js';
import { addressInput } from '../address.js';
import { h, icon, section, list, row, switchRow, seg, btn, note, field, avatar, dot, roundBtn, attempt, toast, registerSheet, openSheet, sheet } from '../kit.js';
import { ring, landscape } from '../road.js';
import { nameOf, shortLabel } from '../plan.js';
import { fmtKm, fmtDuration, fmtDate, joinNames } from '../ui.js';

const DIR = { hin: 'Hinfahrt', rueck: 'Rückfahrt' };
const ui = { edit: false, pending: null, showAll: false, pickVia: false };
let hooks = { focusIncident: () => {}, fitLines: () => {}, fitRoute: () => {} };
export function setRouteHooks(h2) { hooks = { ...hooks, ...h2 }; }

const plus = (v, unit) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(unit === 'km' ? 1 : 0).replace('.', ',')} ${unit}`;

/** Aktive (oder kommende) Umleitungen dieser Richtung, sortiert. */
const savedDetours = (dir) => (state.detours || []).filter((d) => d.kind !== 'via' && (d.dir === dir || d.dir === 'both') && d.use !== false && (!d.until || d.until >= todayIso()))
  .sort((a, b) => (a.from || '').localeCompare(b.from || ''));

// ---------- Zeitraum einer Umleitung ----------

function dateRange(r, onChange) {
  return h('div', { class: 'stack' },
    h('div', { class: 'two' },
      field('Gilt ab', h('input', { type: 'date', value: r.from, onchange: (e) => e.target.value && onChange({ ...r, from: e.target.value }) })),
      r.until ? field('Gilt bis', h('input', { type: 'date', value: r.until, min: r.from, onchange: (e) => e.target.value && onChange({ ...r, until: e.target.value }) })) : field('Gilt bis', h('span', { class: 'fake-input' }, 'offen'))),
    list(switchRow({ title: 'Ohne Enddatum', checked: !r.until, onChange: (v) => onChange({ ...r, until: v ? null : (r.fallback && r.fallback >= r.from ? r.fallback : r.from) }) })),
    r.from < todayIso() ? note(`Das gilt rückwirkend ab ${fmtDate(r.from)} Alle Fahrten seitdem werden neu berechnet.`) : null);
}

// ---------- Sperrung & Umleitung ----------

function closureCard(dir, x, admin) {
  const sg = getSuggestions();
  const mineSg = sg && sg.dir === dir ? sg : null;
  const saved = savedDetours(dir);
  const today = todayIso();
  const current = saved.find((d) => !d.from || d.from <= today);
  const v = current ? variantInfo(dir, current) : null;
  const body = [];
  if (current) {
    body.push(row({ lead: dot('check', 44, 'good'), title: `Ihr fahrt über ${current.place}`,
      sub: [v ? `${plus(v.extraKm, 'km')}, ${plus(v.extraMin, 'min')}` : null, current.until ? `bis ${fmtDate(current.until)}` : 'ohne Enddatum'].filter(Boolean).join(', ') }));
    if (admin) {
      body.push(ui.pending?.edit === current.id
        ? h('div', { class: 'inset' }, dateRange(ui.pending, (r) => { ui.pending = { ...ui.pending, ...r }; rerender(); }),
          h('div', { class: 'two' },
            btn('Speichern', { kind: 'primary', full: true, onClick: () => attempt(() => { setDetourDates(current.id, ui.pending); ui.pending = null; refreshRoute(); }) }),
            btn('Abbrechen', { kind: 'plain', full: true, onClick: () => { ui.pending = null; rerender(); } })))
        : h('div', { class: 'two' },
          btn('Zeitraum', { kind: 'tinted', full: true, onClick: () => { ui.pending = { edit: current.id, from: current.from, until: current.until, fallback: current.expectedUntil || x.zone.until }; rerender(); } }),
          btn('Normale Strecke', { kind: 'plain', full: true, onClick: () => { if (confirm('Ab heute wieder die normale Strecke fahren? Bei bisherigen Fahrten bleibt die Umleitung.')) attempt(() => { normalRouteFromToday(dir); refreshRoute(); }); } })));
      body.push(h('button', { type: 'button', class: 'link-btn danger', onclick: () => { if (confirm(`Umleitung über ${current.place} löschen? Sie gilt dann auch rückwirkend nicht mehr.`)) attempt(() => { deleteDetour(current.id); refreshRoute(); }); } }, 'Umleitung ganz löschen'));
    }
  } else if (x.passes) {
    body.push(note('Eure Strecke führt durch die Sperrung.'));
    if (admin) {
      if (mineSg?.loading) body.push(note(`Umleitungen werden gesucht … ${mineSg.total ? `${Math.round((mineSg.done / mineSg.total) * 100)} %` : ''}`));
      else if (!mineSg) body.push(btn('Umleitung wählen', { kind: 'primary', full: true, ic: 'route', onClick: () => findDetours(dir, x.zone) }));
    }
  }
  // Gefundene Ausweichrouten
  if (admin && mineSg && !mineSg.loading) {
    if (mineSg.error || !mineSg.list.length) body.push(note(mineSg.error ? 'Die Suche hat gerade nicht geklappt.' : 'Keine Umleitung gefunden.'));
    const COLORS = ['#7c3aed', '#0891b2', '#db2777', '#65a30d', '#ca8a04'];
    body.push(list(...mineSg.list.map((s, k) => {
      const key = `${dir}:${k}`;
      const open = ui.pending?.key === key;
      return h('div', {},
        row({
          lead: h('span', { class: 'num-dot', style: { background: COLORS[k % COLORS.length] } }, String(k + 1)),
          title: `Über ${s.place}`, sub: `${plus(s.extraKm, 'km')}, ${plus(s.extraMin, 'min')} (${fmtKm(s.km)}, ${fmtDuration(s.min * 60)})`, chevron: false,
          onClick: () => { ui.pending = { key, from: x.zone.from && x.zone.from < todayIso() ? x.zone.from : todayIso(), until: x.zone.until && x.zone.until >= todayIso() ? x.zone.until : null, fallback: x.zone.until }; hooks.fitLines([s.coords]); rerender(); },
        }),
        open ? h('div', { class: 'inset' }, dateRange(ui.pending, (r) => { ui.pending = { ...ui.pending, ...r }; rerender(); }),
          btn('Diese Umleitung fahren', {
            kind: 'primary', full: true,
            onClick: () => attempt(() => {
              applyDetour({ dir, lat: s.lat, lng: s.lng, bearing: s.bearing, label: s.label, place: s.place, note: 'Umfahrung der Sperrung', from: ui.pending.from, until: ui.pending.until, expectedUntil: x.zone.until });
              ui.pending = null; clearSuggestions(); refreshRoute(); toast(`Ihr fahrt über ${s.place}`, 'ok');
            }),
          })) : null);
    })));
    body.push(h('button', { type: 'button', class: 'link-btn', onclick: () => { ui.pending = null; clearSuggestions(); } }, 'Vorschläge schließen'));
  }
  return h('div', { class: `closure ${x.passes ? 'bad' : 'ok'}` },
    h('button', { type: 'button', class: 'closure-head', onclick: () => hooks.focusIncident(x.it) },
      icon(x.passes ? 'octagon-x' : 'check', { size: 26 }),
      h('span', {}, h('strong', {}, `Gesperrt: ${cleanTitle(x.it)}`), h('span', {}, `${x.it.road}, ${statusText(x.it)}`))),
    ...body);
}

// ---------- Halte & Abholreihenfolge ----------

const isMain = (driver) => !driver || driver === state.defaultDriver;

/**
 * Abhol- (hin) bzw. Absetz-Reihenfolge (zurück), wenn driver fährt (Standard: Hauptfahrer).
 * Vertretung: ihre eigene Reihenfolge (auch mit dem Hauptfahrer als Mitfahrer), zurück umgekehrt.
 */
export function orderSeq(dir, driver = state.defaultDriver) {
  const persons = model().persons.filter(isActive);
  if (!isMain(driver)) {
    const seq = driverOrder(state, persons, driver);
    return dir === 'rueck' ? [...seq].reverse() : seq;
  }
  const pickups = effectiveOrder(state, persons);
  if (dir !== 'rueck') return pickups;
  return state.returnOrder?.length
    ? [...state.returnOrder.filter((id) => pickups.includes(id)), ...[...pickups].reverse().filter((id) => !state.returnOrder.includes(id))]
    : [...pickups].reverse();
}

/** Ist die Reihenfolge von Hand festgelegt? (sonst: hin = kürzeste Strecke, zurück = Hinfahrt umgekehrt) */
export const orderManual = (dir, driver = state.defaultDriver) => (isMain(driver)
  ? !!(dir === 'rueck' ? state.returnOrder?.length : state.order?.length)
  : !!state.driverOrders?.[driver]?.order?.length);

/** Ist die beste Reihenfolge für diese Vertretung schon berechnet? */
export const orderComputed = (driver) => isMain(driver) || !!state.driverOrders?.[driver]?.best?.length;

/** „Anna, Ben, Clara“ */
export const orderText = (dir = 'hin', driver) => orderSeq(dir, driver).map(nameOf).join(', ');

/** Person in der Reihenfolge um einen Platz verschieben (d = -1 früher, +1 später). Nur Admins. */
function moveStop(dir, k, d, driver = state.defaultDriver) {
  const o = [...orderSeq(dir, driver)];
  if (k + d < 0 || k + d >= o.length) return;
  [o[k], o[k + d]] = [o[k + d], o[k]];
  if (!isMain(driver)) {
    attempt(() => adminSet((s) => { s.driverOrders = { ...(s.driverOrders || {}), [driver]: { ...(s.driverOrders?.[driver] || {}), order: o } }; },
      `Reihenfolge, wenn ${nameOf(driver)} fährt: ${o.map(nameOf).join(' → ')}`));
    return;
  }
  attempt(() => adminSet((s) => { if (dir === 'rueck') s.returnOrder = o; else s.order = o; }, `Reihenfolge auf der ${DIR[dir]}: ${o.map(nameOf).join(' → ')}`));
  refreshRoute();
}

function resetOrder(dir, driver = state.defaultDriver) {
  if (!isMain(driver)) {
    attempt(() => adminSet((s) => { s.driverOrders = { ...(s.driverOrders || {}), [driver]: { ...(s.driverOrders?.[driver] || {}), order: null } }; },
      `Reihenfolge, wenn ${nameOf(driver)} fährt: automatisch`));
    refreshDriverOrders();
    return;
  }
  attempt(() => adminSet((s) => { if (dir === 'hin') s.order = null; else s.returnOrder = null; }, `Reihenfolge auf der ${DIR[dir]}: automatisch`));
  refreshRoute(true);
}

const arrows = (dir, k, n, driver) => h('span', { class: 'row-inline' },
  h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Früher', disabled: k === 0, onclick: () => moveStop(dir, k, -1, driver) }, icon('arrow-up', { size: 22 })),
  h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Später', disabled: k === n - 1, onclick: () => moveStop(dir, k, 1, driver) }, icon('arrow-down', { size: 22 })));

/** „Ben hat keine Adresse eingetragen und steigt beim Fahrer ein.“ */
const noAddrText = (people) => `${joinNames(people.map((p) => p.name))} ${people.length > 1 ? 'haben' : 'hat'} keine Adresse eingetragen und ${people.length > 1 ? 'steigen' : 'steigt'} beim Fahrer ein.`;

/** Liste der Halte in Fahrtrichtung, wenn driverId fährt; mit Pfeilen, wenn editable. */
function stopList(dir, editable, driverId = state.defaultDriver) {
  const driver = personById(driverId);
  const seq = orderSeq(dir, driverId);
  const destRow = row({ lead: ring(44), title: shortLabel(state.destination?.label) || 'Ziel', sub: dir === 'rueck' ? 'Start' : 'Ziel' });
  const startRow = row({ lead: avatar(driver?.id, 44), title: driver?.name || 'Fahrer', sub: dir === 'rueck' ? 'Ende' : 'Start' });
  const rows = seq.map((pid, k) => row({
    lead: avatar(pid, 44),
    title: nameOf(pid), sub: shortLabel(personById(pid)?.address?.label),
    trail: editable ? arrows(dir, k, seq.length, driverId) : null,
  }));
  return h('div', { class: 'list stop-list' }, dir === 'rueck' ? destRow : startRow, ...rows, dir === 'rueck' ? startRow : destRow);
}

function stopsSection(dir, admin) {
  const persons = model().persons.filter(isActive);
  const driver = personById(state.defaultDriver);
  const noAddr = persons.filter((p) => p.id !== state.defaultDriver && !p.address?.lat);
  return section('Halte', h('div', { class: 'stack' },
    stopList(dir, admin && ui.edit),
    noAddr.length ? note(noAddrText(noAddr)) : null,
    admin && ui.edit ? h('div', { class: 'stack' },
      field('Ziel', addressInput({ value: state.destination, near: driver?.address, focusKey: 'route-dest', onSelect: (a) => a && attempt(() => adminSet((s) => { s.destination = a; }, `Ziel: ${a.label}`)) })),
      field(`Start (${driver?.name || 'Fahrer'})`, addressInput({ value: driver?.address, allowLocate: true, focusKey: 'route-start', onSelect: (a) => a && attempt(() => setAddress(state.defaultDriver, a)) })),
      orderManual(dir)
        ? btn(dir === 'hin' ? 'Beste Reihenfolge berechnen' : 'Umgekehrt wie auf der Hinfahrt', { kind: 'tinted', full: true, ic: 'sparkles', onClick: () => resetOrder(dir) }) : null) : null),
  { action: admin ? h('button', { type: 'button', class: 'link-btn', onclick: () => { ui.edit = !ui.edit; rerender(); } }, ui.edit ? 'Fertig' : 'Ändern') : null });
}

/** Länge der ganzen Strecke, wenn driver fährt und alle mitfahren (lädt im Hintergrund). */
function fullDistance(dir, driver) {
  if (isMain(driver)) return displayRoute(dir);
  const d = personById(driver);
  const pts = orderSeq('hin', driver).map((id) => personById(id)?.address).filter((a) => a?.lat != null);
  const stops = [d.address, ...pts, state.destination].map((a) => ({ lat: a.lat, lng: a.lng }));
  return routeGeometry(dir === 'rueck' ? [...stops].reverse() : stops);
}

/** Fenster „Abholreihenfolge“ (aus Gruppe → Fahrt und aus dem Tag-Fenster). driver: für wen (Vertretung). */
registerSheet('order', ({ dir: wanted, driver: wantedDriver } = {}) => {
  const admin = isAdmin();
  const main = state.defaultDriver;
  const subs = substitutes();
  const driver = subs.some((p) => p.id === wantedDriver) ? wantedDriver : main;
  const sub = driver !== main;
  const dirs = state.roundTrip !== false && !sub ? ['hin', 'rueck'] : ['hin'];
  const dir = dirs.includes(wanted) ? wanted : 'hin';
  const drv = personById(driver);
  const ready = personById(main)?.address?.lat && state.destination?.lat;
  const persons = model().persons.filter(isActive);
  const noAddr = persons.filter((p) => p.id !== driver && !p.address?.lat);
  const seq = orderSeq(dir, driver);
  const r = ready && seq.length > 1 ? fullDistance(dir, driver) : null;
  const from = placeName(drv?.address?.label);
  const status = orderManual(dir, driver) ? 'Von Hand festgelegt.'
    : !orderComputed(driver) ? (admin ? 'Die beste Reihenfolge wird gerade berechnet. Bis dahin gilt die normale.' : 'Die beste Reihenfolge ist noch nicht berechnet. Bis dahin gilt die normale.')
      : sub ? `Automatisch: kürzeste Strecke ab ${from || drv.name}.` : dir === 'hin' ? 'Automatisch: kürzeste Strecke.' : 'Automatisch: umgekehrt wie auf der Hinfahrt.';
  return sheet({
    title: dir === 'hin' ? 'Wer steigt wann ein?' : 'Wer steigt wann aus?',
    sub: sub ? `Gilt immer, wenn ${drv.name} einspringt, in dieser und allen kommenden Wochen.` : 'Gilt für diese und alle kommenden Wochen. Wer an einem Tag nicht mitfährt, wird übersprungen.',
    body: [
      subs.length ? list(row({
        title: 'Wenn diese Person fährt',
        trail: h('select', { class: 'mini-select', 'aria-label': 'Wer fährt', onchange: (e) => openSheet('order', { dir: 'hin', driver: e.target.value }) },
          [personById(main), ...subs].filter(Boolean).map((p) => h('option', { value: p.id, selected: p.id === driver }, p.id === main ? `${p.name} (normal)` : `${p.name} (Vertretung)`))),
      })) : null,
      dirs.length > 1 ? seg([['hin', 'Hinfahrt'], ['rueck', 'Rückfahrt']], dir, (v) => openSheet('order', { dir: v, driver })) : null,
      !ready ? note('Zuerst müssen das Ziel und die Startadresse unter „Strecke“ festgelegt werden.')
        : seq.length < 2 ? note(seq.length ? 'Es gibt nur einen Halt.' : 'Noch hat niemand eine Abholadresse eingetragen.')
          : stopList(dir, admin, driver),
      ready && seq.length > 1 ? note([status, r?.distance ? `Ganze Strecke, wenn alle mitfahren: ${fmtKm(r.distance / 1000)}, ${fmtDuration(r.duration)}.` : null].filter(Boolean).join(' ')) : null,
      sub && ready ? note('Auf der Rückfahrt steigen alle in umgekehrter Reihenfolge aus.') : null,
      admin && ready && seq.length > 1 && orderManual(dir, driver)
        ? btn(dir === 'hin' ? 'Beste Reihenfolge berechnen' : 'Umgekehrt wie auf der Hinfahrt', { kind: 'tinted', full: true, ic: 'sparkles', onClick: () => resetOrder(dir, driver) }) : null,
      noAddr.length ? note(noAddrText(noAddr)) : null,
      !admin ? note('Die Reihenfolge können nur Admins der Gruppe ändern. Das ist meistens der Fahrer.') : null,
    ],
  });
});

// ---------- Eigener Weg: Wegpunkte („Hier entlangfahren“) ----------

/** Wegpunkte dieser Richtung, die heute oder später gelten (einzelne Fahrten stehen im Tag-Fenster). */
const groupWaypoints = (dir) => (state.detours || []).filter((d) => d.kind === 'via' && d.use !== false && (d.dir === dir || d.dir === 'both')
  && (!d.until || d.until >= todayIso()) && !(d.from && d.from === d.until))
  .sort((a, b) => (a.from || '').localeCompare(b.from || ''));

/** Auf der Karte: Tippen setzt einen Wegpunkt (nur Admins, nur im Modus „Weg ändern“). */
export const pickingVia = () => ui.pickVia && isAdmin();

/** Allgemeiner Wegpunkt ab heute (bis auf Weiteres) für die gerade gezeigte Richtung. */
export async function addGroupWaypoint(latlng) {
  const dir = routeDir();
  const p = await snapPoint(latlng);
  attempt(() => { addWaypoint({ dir, lat: p.lat, lng: p.lng, place: p.place, from: todayIso() }); refreshRoute(); toast(`Die ${DIR[dir]} führt ab heute über ${p.place}.`, 'ok'); });
}

/** Wegpunkt auf der Karte verschoben. */
export async function moveGroupWaypoint(id, latlng) {
  const p = await snapPoint(latlng);
  attempt(() => { moveWaypoint(id, { lat: p.lat, lng: p.lng, place: p.place }); refreshRoute(); });
}

/** „Weg ändern“: Tippen auf die Karte setzt Punkte. */
function togglePick() {
  ui.pickVia = !ui.pickVia;
  rerender();
  if (ui.pickVia) window.scrollTo({ top: 0, behavior: 'smooth' }); // auf dem Handy liegt die Karte oben
}

function waypointsSection(dir, admin) {
  const wps = groupWaypoints(dir);
  if (!wps.length && !admin) return null;
  const when = (d) => (d.until ? `${d.from ? `${fmtDate(d.from)}–` : 'bis '}${fmtDate(d.until)}` : d.from && d.from > todayIso() ? `ab ${fmtDate(d.from)}` : d.from ? `seit ${fmtDate(d.from)}` : 'immer');
  return section('Eigener Weg', h('div', { class: 'stack' },
    ui.pickVia ? note(`Tippe auf der Karte auf die Straße, über die ihr fahren wollt, und dann auf „Hier entlangfahren“. Die Punkte kannst du verschieben. Das gilt ab heute für die ${DIR[dir]}. Einzelne Fahrten änderst du auf der Seite des jeweiligen Tages.`) : null,
    wps.length ? list(...wps.map((d) => row({
      lead: dot('map-pin', 44),
      title: `Über ${d.place}`, sub: when(d),
      trail: admin ? h('button', { type: 'button', class: 'icon-btn danger', 'aria-label': 'Wegpunkt löschen', onclick: () => {
        const past = d.from && d.from < todayIso();
        if (!past || confirm(`Wegpunkt über ${d.place} löschen? Er gilt dann auch für die bisherigen Fahrten nicht mehr. Sie werden neu berechnet.`)) attempt(() => { deleteDetour(d.id); refreshRoute(); });
      } }, icon('trash-2', { size: 22 })) : null,
    }))) : !ui.pickVia ? note('Die App nimmt den schnellsten Weg. Wenn ihr anders fahrt, zum Beispiel über eine Nebenstraße, kannst du das mit „Weg ändern“ auf der Karte festlegen.') : null),
  { action: admin && ui.pickVia ? h('button', { type: 'button', class: 'link-btn', onclick: togglePick }, 'Fertig') : null });
}

// ---------- Meldungen (Baustellen) ----------

function incidents(dir) {
  const t = getTraffic();
  if (!t.ready) return null;
  const items = (t[dir] || []).filter((it) => !isClosure(it));
  if (!items.length) return null;
  const show = ui.showAll ? items : items.slice(0, 3);
  return section('Baustellen', h('div', { class: 'stack' },
    list(...show.map((it) => row({
      lead: dot(it.kind === 'short' ? 'traffic-cone' : 'construction', 44, 'warn'),
      title: cleanTitle(it), sub: `${it.road}, ${statusText(it)}`, onClick: () => hooks.focusIncident(it), chevron: false,
    }))),
    items.length > 3 ? h('button', { type: 'button', class: 'link-btn', onclick: () => { ui.showAll = !ui.showAll; rerender(); } }, ui.showAll ? 'Weniger zeigen' : `Alle ${items.length} zeigen`) : null),
  { foot: 'Hier siehst du nur Baustellen auf Autobahnen (Quelle: Autobahn GmbH des Bundes).' });
}

/** Wie aktuell sind Sperrungen & Baustellen? Mit „Aktualisieren“ – und deutlich, wenn das Laden nicht geklappt hat. */
export function trafficStatus() {
  const t = getTraffic();
  const st = trafficStamp(t.at);
  const text = t.loading ? 'Sperrungen und Baustellen werden geladen …'
    : t.error ? `Sperrungen und Baustellen konnten nicht geprüft werden. ${t.error}${st ? ` Stand: ${st.text} Uhr.` : ''}`
      : st ? `Sperrungen und Baustellen: Stand ${st.text} Uhr${st.stale ? ', nicht mehr aktuell' : ''}`
        : 'Sperrungen und Baustellen sind noch nicht geladen.';
  return h('p', { class: `traffic-status${t.error ? ' bad' : st?.stale ? ' stale' : ''}` },
    icon(t.error ? 'circle-alert' : t.loading ? 'refresh-cw' : 'clock', { size: 20 }),
    h('span', { class: 'ts-text' }, text),
    t.loading ? null : h('button', { type: 'button', class: 'ts-btn', onclick: () => refreshTraffic() }, t.error ? 'Erneut versuchen' : 'Aktualisieren'));
}

// ---------- Seite ----------

const back = () => { ui.pickVia = false; update((s) => { s.ui.screen = 'group'; }); };
const hasRoute = () => !!personById(state.defaultDriver)?.address?.lat && !!state.destination?.lat;

/** Bedienung auf der Karte: Zurück, Richtung und (Admins) „Weg ändern“. */
export function routeTop() {
  if (!hasRoute()) return [];
  const dir = routeDir();
  return [
    h('div', { class: 'mt-row' }, roundBtn('arrow-left', 'Zurück zur Gruppe', back, { cls: 'back' }),
      state.roundTrip !== false ? h('div', { class: 'pills on-map', role: 'radiogroup', 'aria-label': 'Richtung' }, [['hin', 'Hin'], ['rueck', 'Zurück']].map(([v, label]) => h('button', {
        type: 'button', role: 'radio', class: v === dir ? 'on' : '', 'aria-checked': String(v === dir), onclick: () => { if (v === dir) return; update((s) => { s.ui.routeDir = v; }); setTimeout(() => hooks.fitRoute(), 60); },
      }, label))) : null),
    isAdmin() ? h('button', { type: 'button', class: `pill-btn way-btn ${ui.pickVia ? 'on' : ''}`, onclick: togglePick }, icon(ui.pickVia ? 'check' : 'map-pin', { size: 20 }), ui.pickVia ? 'Fertig' : 'Weg ändern') : null,
  ].filter(Boolean);
}

export function renderRoute(el) {
  const admin = isAdmin();
  const dir = routeDir();
  const driver = personById(state.defaultDriver);
  if (!hasRoute()) {
    el.append(h('section', { class: 'route is-empty' },
      h('div', { class: 'route-hero' }, landscape(), roundBtn('arrow-left', 'Zurück zur Gruppe', back, { cls: 'back glass' }), h('h1', {}, 'Welche Strecke fahrt ihr?')),
      h('div', { class: 'route-sheet' },
        note(`Es fehlt noch ${!state.destination?.lat ? 'das Ziel' : `die Startadresse von ${driver?.name || 'dem Fahrer'}`}.`),
        admin ? field('Start', addressInput({ value: driver?.address, allowLocate: true, focusKey: 'route-start', onSelect: (a) => a && attempt(() => setAddress(state.defaultDriver, a)) })) : null,
        admin ? field('Ziel', addressInput({ value: state.destination, focusKey: 'route-dest', onSelect: (a) => a && attempt(() => adminSet((s) => { s.destination = a; }, `Ziel: ${a.label}`)) })) : null,
        admin ? field('Bis dahin: Kilometer pro Fahrt', h('input', { type: 'number', min: 0, step: 0.1, inputmode: 'decimal', value: state.manualKm ?? '', onchange: (e) => attempt(() => adminSet((s) => { s.manualKm = e.target.value === '' ? null : Number(e.target.value); }, `km pro Fahrt: ${e.target.value}`)) })) : null)));
    return;
  }
  const r = displayRoute(dir);
  const info = routeInfo(dir);
  loadTraffic();
  const det = savedDetours(dir).find((d) => !d.from || d.from <= todayIso());
  el.append(h('section', { class: 'route' }, h('div', { class: 'route-sheet' },
    h('div', { class: 'route-sum' },
      h('h1', {}, r ? `${Math.round(r.distance / 1000)} km, ${fmtDuration(r.duration)}` : 'Strecke wird berechnet …'),
      h('p', {}, det ? `Mit Umleitung über ${det.place}${info?.baseDistance && r ? ` (${plus((r.distance - info.baseDistance) / 1000, 'km')})` : ''}` : `${DIR[dir]}, wenn alle mitfahren`)),
    ...relevantClosures(dir).map((x) => closureCard(dir, x, admin)),
    stopsSection(dir, admin),
    waypointsSection(dir, admin),
    incidents(dir),
    trafficStatus())));
}
