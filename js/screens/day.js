// Seiten rund um einzelne Tage und den Plan: ein Tag im Detail (wer fährt mit, Karte, Ablauf),
// der Rhythmus einer Person und ihre Abwesenheiten.
import { state, rerender, model, personById, todayIso } from '../state.js';
import { addDays, mondayOf, weekDates, isoWeek, fmtTime } from '../calc.js';
import { absenceOn, isActive, planFor, weekInRhythm } from '../model.js';
import { dayTrip, usualTrip, placeName, snapPoint } from '../dayroute.js';
import { miniMap } from '../minimap.js';
import { isAdmin, inGroup } from '../account.js';
import { me, setDay, setDriver, setDayOff, volunteerDrive, stopDriving, setPlan, addAbsence, removeAbsence, addWaypoint, moveWaypoint, skipWaypointOn, deleteDetour } from '../actions.js';
import { dirsNow, dirsOn, tripResult } from '../derived.js';
import { h, icon, section, list, row, switchRow, seg, btn, note, field, avatar, dot, noApp, personColor, registerSheet, onLeave, openSheet, backSheet, sheet, attempt, toast } from '../kit.js';
import { ring } from '../road.js';
import { longDay, span, nameOf, absencesOf, REASONS, timedStops, personTime } from '../plan.js';
import { fmtDate, fmtEuro, joinNames } from '../ui.js';

const DIR = { hin: 'Hinfahrt', rueck: 'Rückfahrt' };

const dec = (v, d = 1) => Number(v || 0).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });

// ---------- Fenster: ein Tag ----------

/** „Jonas hat Urlaub“, „Jonas ist nicht da“, „Jonas fährt nicht“ */
function absentText(pid, date) {
  const abs = absenceOn(personById(pid), date);
  const n = nameOf(pid);
  if (abs?.reason === 'vacation') return `${n} hat Urlaub`;
  if (abs) return `${n} ist nicht da`;
  return `${n} fährt nicht`;
}

const who = (pids, mine) => pids.map((pid) => (pid === mine ? 'du' : nameOf(pid)));

/** „Ben steigt ein“, „Ben und Anna steigen ein“, „du steigst mit Ben ein“ */
function boarding(pids, mine, how) {
  const others = pids.filter((p) => p !== mine).map(nameOf);
  if (pids.includes(mine)) return `du steigst${others.length ? ` mit ${joinNames(others)}` : ''} ${how}`;
  return `${joinNames(others)} ${others.length > 1 ? 'steigen' : 'steigt'} ${how}`;
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** Markierung eines Halts: Person (Kreis in ihrer Farbe), Ziel (gelber Ring) oder Umleitung. */
function stopPin(st) {
  if (st.kind === 'dest') return ring(40);
  if (st.kind === 'via') return dot(st.wp ? 'map-pin' : 'signpost', 40, 'via');
  return avatar(st.people[0], 40);
}

function stopSub(st, dt, mine) {
  const guests = st.people.filter((p) => p !== dt.driver);
  const drv = dt.driver === mine ? 'dir' : nameOf(dt.driver);
  switch (st.kind) {
    case 'start': return `Start bei ${drv}${guests.length ? `, ${boarding(guests, mine, 'ein')}` : ''}`;
    case 'end': return `Ende bei ${drv}`;
    case 'pickup': return cap(boarding(guests, mine, 'ein'));
    case 'drop': return cap(boarding(guests, mine, 'aus'));
    case 'dest': return dt.dir === 'rueck' ? 'Abfahrt am Ziel' : 'Ziel';
    default: return st.wp ? 'Eigener Wegpunkt' : 'Umleitung';
  }
}

// Weg einer Fahrt ändern (Admin): welche Fahrt gerade bearbeitet wird
const wayUi = { key: null };
const detourById = (id) => (state.detours || []).find((d) => d.id === id);
const singleDay = (d, date) => d && d.from === date && d.until === date;

/** Wegpunkt per Antippen: nur für diese Fahrt (Datum + Richtung), auch rückwirkend. */
async function addTripWaypoint(dt, latlng) {
  const p = await snapPoint(latlng);
  attempt(() => { addWaypoint({ dir: dt.dir, lat: p.lat, lng: p.lng, place: p.place, from: dt.date, until: dt.date }); toast(`Diese Fahrt führt jetzt über ${p.place}.`, 'ok'); });
}

async function moveTripWaypoint(id, latlng) {
  const p = await snapPoint(latlng);
  attempt(() => moveWaypoint(id, { lat: p.lat, lng: p.lng, place: p.place }));
}

/** Wegpunkte, über die diese Fahrt geht: nur für diese Fahrt (entfernen) oder allgemein (an diesem Tag aussetzen). */
function waypointList(dt, editing) {
  const wps = dt.stops.filter((st) => st.wp).map((st) => ({ st, d: detourById(st.detour) })).filter((x) => x.d);
  if (!wps.length) return null;
  return list(...wps.map(({ d }) => {
    const single = singleDay(d, dt.date);
    return row({
      lead: dot('map-pin', 40, 'via'),
      title: `Über ${d.place}`,
      sub: single ? 'Nur für diese Fahrt' : `Für alle Fahrten${d.from ? ` ab ${fmtDate(d.from)}` : ''}${d.until ? ` bis ${fmtDate(d.until)}` : ''}`,
      trail: editing ? (single
        ? h('button', { type: 'button', class: 'icon-btn danger', 'aria-label': 'Wegpunkt entfernen', onclick: () => attempt(() => deleteDetour(d.id)) }, icon('trash-2', { size: 22 }))
        : btn('Auslassen', { kind: 'plain', small: true, onClick: () => attempt(() => skipWaypointOn(d.id, dt.date)) })) : null,
    });
  }));
}

/** Karte + abgerechnete Strecke Halt für Halt (km je Stück, wer dort im Auto sitzt) + Vergleich mit der üblichen Route. */
function routeCard(dt, usual, mine) {
  const legs = dt.legs;
  const editKey = `${dt.date}|${dt.dir}`;
  const editing = isAdmin() && wayUi.key === editKey;
  const pinOf = (st) => (st.kind === 'dest' ? { cls: 'dest', text: '' }
    : st.wp ? { cls: 'wp', text: '', onMove: editing && singleDay(detourById(st.detour), dt.date) ? (ll) => moveTripWaypoint(st.detour, ll) : null }
      : st.kind === 'via' ? { cls: 'via', text: '' } : { color: personColor(st.people[0]), text: (nameOf(st.people[0])[0] || '?').toUpperCase() });
  const map = miniMap({
    key: [dt.dir, editing ? 'edit' : '', dt.stops.map((st) => `${st.lat},${st.lng}`).join(';'), dt.geom?.coords?.length || 0, usual?.geom?.coords?.length || 0].join('|'),
    viewKey: editKey,
    stops: dt.stops.map((st) => ({ lat: st.lat, lng: st.lng, ...pinOf(st) })),
    coords: dt.geom?.coords, usual: usual?.geom?.coords,
    onTap: editing ? (ll) => addTripWaypoint(dt, ll) : null,
    tapLabel: 'Hier entlangfahren (nur diese Fahrt)',
  });
  const timeline = [];
  dt.stops.forEach((st, i) => {
    timeline.push(h('div', { class: 'tl-stop' },
      h('span', { class: 'tl-time' }, st.time != null ? fmtTime(st.time) : ''),
      stopPin(st),
      h('span', { class: 'row-main' }, h('span', { class: 'tl-place' }, st.place), h('span', { class: 'row-sub' }, stopSub(st, dt, mine)))));
    const leg = legs[i];
    if (leg && i < dt.stops.length - 1) {
      const riders = leg.riders || [];
      const txt = riders.length === 1 ? `nur ${riders[0] === mine ? 'du' : nameOf(riders[0])}` : joinNames(who(riders, mine));
      timeline.push(h('div', { class: 'tl-leg' }, h('span'), h('span', { class: 'tl-bar' }), h('span', { class: 'row-sub' }, `${dec(leg.km)}\u00a0km, ${txt}`)));
    }
  });
  const diff = usual && usual.km ? dt.km - usual.km : null;
  const usualStart = usual ? usual.stops.find((x) => x.kind === 'start' || x.kind === 'end')?.town : null;
  return h('div', { class: 'stack' },
    h('div', { class: 'day-map-card' }, map,
      usual?.geom && !editing ? h('span', { class: 'map-legend' }, h('span', {}, h('i', { class: 'lg-now' }), 'heute'), h('span', {}, h('i', { class: 'lg-usual' }), 'sonst')) : null),
    isAdmin() ? h('div', { class: 'way-edit' },
      editing ? note('Tippe auf die Straße, über die ihr an diesem Tag fahrt, und dann auf „Hier entlangfahren“. Eigene Punkte kannst du verschieben. Das gilt nur für diese Fahrt. Die Kosten werden neu berechnet.') : null,
      btn(editing ? 'Fertig' : 'Weg für diese Fahrt ändern', { kind: editing ? 'primary' : 'tinted', small: true, ic: editing ? 'check' : 'map-pin', onClick: () => { wayUi.key = editing ? null : editKey; rerender(); } })) : null,
    waypointList(dt, editing),
    h('div', { class: 'route-card' },
      h('div', { class: 'sec-head' }, h('h2', {}, 'Ablauf'), h('span', { class: 'muted' }, `${dt.estimated ? 'etwa ' : ''}${dec(dt.km)} km${dt.minutes ? `, ${Math.round(dt.minutes)} min` : ''}`)),
      orderInfo(dt),
      h('div', { class: 'timeline' }, ...timeline),
      isAdmin() && dt.stops.filter((st) => st.kind === 'pickup' || st.kind === 'drop').length > 1
        ? h('button', { type: 'button', class: 'link-btn', onclick: () => openSheet('order', { dir: dt.dir, driver: dt.driver }) },
          dt.driver !== state.defaultDriver ? `Reihenfolge für ${nameOf(dt.driver)} ändern` : dt.dir === 'rueck' ? 'Reihenfolge beim Absetzen ändern' : 'Abholreihenfolge ändern') : null,
      usual && diff != null ? h('div', { class: 'route-foot' },
        Math.abs(diff) >= 0.5 ? h('span', { class: `pill ${diff > 0 ? 'warn' : 'good'}` }, `${diff > 0 ? '+' : '−'}${dec(Math.abs(diff))} km`) : null,
        h('span', { class: 'row-sub' }, `Normalerweise fährt ${nameOf(usual.driver)}${usualStart ? ` ab ${usualStart}` : ''}: ${dec(usual.km)} km für ${fmtEuro(usual.result.total)}`)) : null));
}

/** Vertretung: Welche Reihenfolge gilt? (beste ab ihrem Startort, von Hand oder noch die normale) */
function orderInfo(dt) {
  if (dt.driver === state.defaultDriver || !dt.week.orders?.[dt.driver]) return null;
  if (dt.stops.filter((st) => st.kind === 'pickup' || st.kind === 'drop').length < 2) return null;
  const own = state.driverOrders?.[dt.driver];
  const from = placeName(personById(dt.driver)?.address?.label);
  const [tone, text] = own?.order?.length ? ['gray', `Reihenfolge für ${nameOf(dt.driver)}, von Hand festgelegt`]
    : own?.best?.length ? ['good', `Beste Reihenfolge ab ${from || nameOf(dt.driver)}`]
      : ['gray', 'Normale Reihenfolge. Die beste für diese Vertretung wird noch berechnet.'];
  return h('div', { class: 'order-info' }, h('span', { class: `pill ${tone}` }, icon(tone === 'good' ? 'sparkles' : 'route', { size: 12 }), text));
}

registerSheet('day', ({ date, dir: wanted }) => {
  const m = model();
  const dirs = dirsOn(date);
  const info = m.dayInfo(date, dirs);
  const mine = me();
  const admin = isAdmin();
  const t0 = todayIso();
  const people = m.persons.filter((p) => isActive(p) || dirs.some((dir) => info.riders[dir]?.includes(p.id)));
  const myP = personById(mine);
  const canEdit = (pid) => admin || pid === mine;
  const dir = dirs.includes(wanted) ? wanted : dirs[0];
  const drvNow = info.driver[dir] || info.driver.hin || info.driver.rueck;
  const subbed = !info.off && drvNow && info.regular && drvNow !== info.regular ? `${absentText(info.regular, date)}, ${drvNow === mine ? 'du springst ein' : `${nameOf(drvNow)} springt ein`}` : null;
  const sub = info.off ? 'Freier Tag, niemand fährt.' : [subbed, info.free ? `${info.free.name}: Nach Plan fährt niemand` : null, date < t0 ? 'Dieser Tag ist schon vorbei. Änderungen wirken sich auf die Abrechnung aus' : null].filter(Boolean).map((x) => `${x}.`).join(' ') || null;

  const block = (dir) => {
    const ts = timedStops(date, dir);
    const drv = info.driver[dir];
    const riders = info.riders[dir] || [];
    const iCan = myP && m.canDrive(myP) && !absenceOn(myP, date) && info.regular !== mine;
    const driverLine = drv
      ? row({ lead: avatar(drv, 44), title: drv === mine ? 'Du fährst' : `${nameOf(drv)} fährt`, sub: info.substitute[dir] ? 'als Vertretung' : 'am Steuer',
        trail: admin && riders.length > 1 ? h('select', { class: 'mini-select', 'aria-label': 'Wer fährt?', onchange: (e) => attempt(() => setDriver(date, dir, e.target.value)) },
          riders.map((pid) => h('option', { value: pid, selected: pid === drv }, nameOf(pid)))) : icon('steering-wheel', { size: 26 }) })
      : riders.length ? row({ lead: h('span', { class: 'av nobody', style: { '--s': '44px', '--fs': '20px' } }, '?'), title: 'Noch kein Fahrer', sub: `${nameOf(info.regular)} fährt nicht`, tone: 'warn',
        trail: iCan && date >= t0 ? btn('Ich fahre', { kind: 'primary', small: true, onClick: () => attempt(() => volunteerDrive(mine, [date], true)) }) : null }) : null;
    return section('Wer fährt mit?', list(
      driverLine,
      drv === mine && info.regular !== mine && date >= t0 ? row({ title: h('span', { class: 'link' }, 'Doch nicht fahren'), chevron: false, onClick: () => attempt(() => stopDriving(mine, date)) }) : null,
      ...people.filter((p) => p.id !== drv).map((p) => {
        const on = riders.includes(p.id);
        const t = on ? personTime(ts, p.id) : null;
        const why = m.ridesWhy(p.id, date, dir).why;
        return h('label', { class: `row switch-row ${canEdit(p.id) && !info.off ? '' : 'is-disabled'}` },
          avatar(p.id, 44, { cls: on ? '' : 'off' }),
          h('span', { class: 'row-main' }, h('span', { class: 'row-title' }, p.id === mine ? 'Du' : p.name, ' ', noApp(p.id)),
            h('span', { class: 'row-sub' }, on ? (t != null ? (dir === 'hin' ? `${p.id === mine ? 'steigst' : 'steigt'} um ${fmtTime(t)} Uhr ein` : `um ${fmtTime(t)} Uhr zu Hause`) : 'dabei') : why === 'absent' ? 'abwesend' : 'nicht dabei')),
          h('input', { type: 'checkbox', class: 'switch', checked: on, disabled: !canEdit(p.id) || info.off, onchange: (e) => attempt(() => setDay(p.id, date, { [dir]: e.target.checked })) }));
      }),
    ));
  };

  const costs = dirs.map((d) => tripResult(date, d)).filter(Boolean);
  const myShare = costs.reduce((a, r) => a + (r.result.shares[mine] || 0), 0);
  const total = costs.reduce((a, r) => a + r.result.total, 0);
  const dt = info.off ? null : dayTrip(date, dir);
  const usual = dt ? usualTrip(date, dir) : null;
  return sheet({
    title: longDay(date), sub,
    body: [
      dirs.length > 1 && !info.off ? seg(dirs.map((d) => [d, DIR[d]]), dir, (v) => openSheet('day', { date, dir: v })) : null,
      info.off ? null : block(dir),
      costs.length ? list(row({ title: 'Wer zahlt was?', sub: `${fmtEuro(total)} an diesem Tag insgesamt`, value: myShare > 0.004 ? h('strong', { class: 'amount' }, fmtEuro(myShare)) : null, onClick: () => openSheet('costs', { date, dir }) })) : null,
      dt && dt.stops.length > 1 ? routeCard(dt, usual, mine) : null,
      admin ? list(switchRow({ title: 'Freier Tag', sub: 'Niemand fährt und niemand zahlt', checked: info.off, onChange: (v) => attempt(() => setDayOff(date, v)) })) : null,
    ],
  });
});

// ---------- Rhythmus ----------

const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const draft = { pid: null };
onLeave(['rhythm'], () => { draft.pid = null; });

function loadDraft(pid) {
  if (draft.pid === pid) return draft;
  const p = personById(pid);
  const v = planFor(p, todayIso());
  const has = v.hin.some(Boolean) || v.rueck.some(Boolean);
  const mofr = [true, true, true, true, true, false, false];
  Object.assign(draft, {
    pid, mode: p?.plan?.length ? v.mode : 'always',
    hin: has ? [...v.hin] : [...mofr], rueck: has ? [...v.rueck] : [...mofr],
    wopt: v.weeks?.length ? 'pick' : 'every', startNext: v.mode === 'weeks' && !v.weeks?.length && !weekInRhythm(v, mondayOf(todayIso())), weeks: new Set(v.weeks || []),
    weekend: (v.hin[5] || v.hin[6] || v.rueck[5] || v.rueck[6]) || false,
  });
  return draft;
}

/** Rhythmus bearbeiten (für Fenster und eingebettet). onSaved nach dem Speichern. */
export function rhythmEditor(pid, { onSaved, saveLabel = 'Speichern' } = {}) {
  const d = loadDraft(pid);
  const dirs = dirsNow();
  const n = d.weekend ? 7 : 5;
  const m = model();
  const thisWeek = mondayOf(todayIso());
  const save = () => {
    const rhythm = d.mode === 'weeks'
      ? (d.wopt === 'pick' ? { mode: 'weeks', weeks: [...d.weeks].filter((w) => w >= thisWeek) } : { mode: 'weeks', every: 2, anchor: d.startNext ? addDays(thisWeek, 7) : thisWeek })
      : { mode: d.mode };
    if (rhythm.weeks && !rhythm.weeks.length) { toast('Bitte wähle mindestens eine Woche aus.', 'error'); return; }
    const hin = d.weekend ? d.hin : [...d.hin.slice(0, 5), false, false];
    const rueck = d.weekend ? d.rueck : [...d.rueck.slice(0, 5), false, false];
    attempt(() => setPlan(pid, hin, rueck, rhythm)).then((ok) => { if (ok) { draft.pid = null; toast('Gespeichert. Gilt ab heute.', 'ok'); onSaved?.(); } });
  };
  const grid = h('div', { class: `days days-${n}` },
    h('span', {}), WD.slice(0, n).map((x) => h('span', { class: 'days-head' }, x)),
    dirs.map((dir) => [
      h('span', { class: 'days-label' }, dir === 'hin' ? 'Hin' : 'Zurück'),
      WD.slice(0, n).map((x, i) => h('button', {
        type: 'button', class: `day-btn ${d[dir][i] ? 'on' : ''}`, 'aria-pressed': String(d[dir][i]), 'aria-label': `${x} ${dir === 'hin' ? 'hin' : 'zurück'}`,
        onclick: () => { d[dir][i] = !d[dir][i]; rerender(); },
      }, d[dir][i] ? icon('check', { size: 20 }) : '')),
    ]));
  const weekPicker = () => h('div', { class: 'week-chips' }, Array.from({ length: 20 }, (_, k) => addDays(thisWeek, k * 7)).map((mon) => {
    const free = weekDates(mon).slice(0, 5).every((date) => m.holiday(date));
    const on = d.weeks.has(mon);
    return h('button', { type: 'button', class: `week-chip ${on ? 'on' : ''} ${free ? 'free' : ''}`, onclick: () => { on ? d.weeks.delete(mon) : d.weeks.add(mon); rerender(); } },
      h('strong', {}, `KW ${isoWeek(mon).week}`), h('small', {}, free ? 'frei' : fmtDate(mon)));
  }));
  return h('div', { class: 'stack' },
    seg([['always', 'Jede Woche'], ['weeks', 'Bestimmte Wochen'], ['flex', 'Nach Absprache']], d.mode, (v) => { d.mode = v; rerender(); }),
    d.mode === 'flex' ? note('Es gibt keinen festen Plan. Du trägst jede Fahrt einzeln unter „Woche“ ein.') : [
      d.mode === 'weeks' ? [
        seg([['every', 'Jede 2. Woche'], ['pick', 'Wochen wählen']], d.wopt, (v) => { d.wopt = v; rerender(); }),
        d.wopt === 'every'
          ? seg([['this', 'Ab dieser Woche'], ['next', 'Ab nächster Woche']], d.startNext ? 'next' : 'this', (v) => { d.startNext = v === 'next'; rerender(); })
          : weekPicker(),
      ] : null,
      grid,
      list(switchRow({ title: 'Auch am Wochenende', checked: d.weekend, onChange: (v) => { d.weekend = v; rerender(); } })),
    ],
    btn(saveLabel, { kind: 'primary', full: true, onClick: save }));
}

registerSheet('rhythm', ({ pid }) => {
  const p = personById(pid);
  if (!p) return null;
  return sheet({ title: pid === me() ? 'An welchen Tagen fährst du?' : `Wann fährt ${p.name}?`, sub: 'Gilt ab heute. In den Ferien und an Feiertagen fährt nach Plan niemand.', body: rhythmEditor(pid, { onSaved: backSheet }) });
});

// ---------- Abwesend ----------

const abs = { pid: null, reason: 'vacation', from: '', until: '' };
onLeave(['absence'], () => { abs.pid = null; });

/** Abwesenheiten ansehen und eintragen (für Fenster und eingebettet). */
export function absenceEditor(pid, { onSaved } = {}) {
  if (abs.pid !== pid) Object.assign(abs, { pid, reason: 'vacation', from: todayIso(), until: '' });
  const p = personById(pid);
  const mine = pid === me();
  const existing = absencesOf(p);
  const isDriver = model().dayInfo(abs.from || todayIso()).regular === pid;
  return h('div', { class: 'stack' },
    existing.length ? list(...existing.map((a) => row({
      title: REASONS[a.reason] || 'Abwesend', sub: span(a.from, a.until),
      trail: (a.src === 'profile' && mine && inGroup()) || (a.src !== 'profile' && isAdmin())
        ? h('button', { type: 'button', class: 'icon-btn danger', 'aria-label': 'Löschen', onclick: () => attempt(() => removeAbsence(pid, a.id)) }, icon('trash-2', { size: 22 })) : null,
    }))) : null,
    seg([['vacation', 'Urlaub'], ['other', 'Anderer Grund']], abs.reason, (v) => { abs.reason = v; rerender(); }),
    h('div', { class: 'two' },
      field('Von', h('input', { type: 'date', value: abs.from, onchange: (e) => { abs.from = e.target.value; if (abs.until && abs.until < abs.from) abs.until = abs.from; rerender(); } })),
      field('Bis', h('input', { type: 'date', value: abs.until, min: abs.from, onchange: (e) => { abs.until = e.target.value; rerender(); } }))),
    note(isDriver ? 'An diesen Tagen fehlt der Fahrer. Wer fahren kann, wird in der App gefragt.' : `An diesen Tagen ${mine ? 'wirst du' : `wird ${p?.name}`} nicht abgeholt und ${mine ? 'zahlst' : 'zahlt'} nichts.`),
    btn('Eintragen', { kind: 'primary', full: true, onClick: () => attempt(() => addAbsence(pid, { from: abs.from, until: abs.until || abs.from, reason: abs.reason })).then((ok) => { if (ok) { abs.pid = null; toast('Eingetragen', 'ok'); onSaved?.(); } }) }));
}

registerSheet('absence', ({ pid }) => {
  const p = personById(pid);
  if (!p) return null;
  return sheet({ title: pid === me() ? 'Wie lange bist du weg?' : `Wie lange ist ${p.name} weg?`, body: absenceEditor(pid, { onSaved: backSheet }) });
});

