// Einstellungen der Gruppe (Zahnrad): Wer fährt, Uhrzeiten, freie Tage, Spritpreis, Autos, Aufteilung, Aussehen, Daten und Infos.
import { state, update, rerender, model, personById, persons, todayIso, effectivePrice } from '../state.js';
import { FUELS, mondayOf } from '../calc.js';
import { isActive, driverPlanAt, carOf, rotationFrom } from '../model.js';
import { inGroup, isAdmin, members } from '../account.js';
import { me, adminSet, setDriverInfo, setDriverPlan, addOffPeriod, removeOffPeriod, setFreeDays, checkedPrice } from '../actions.js';
import { applyPriceMode, sortedStations, liveFuel, loadStations, stationsLoading, stationSelected, bestFuelTime } from '../fuel.js';
import { data } from '../engine.js';
import { formatVersion, loadedVersion } from '../version.js';
import { legalPages } from '../legal.js';
import { theme, setTheme } from '../look.js';
import { h, icon, section, list, row, switchRow, seg, btn, note, field, avatar, lead, registerSheet, onLeave, openSheet, backSheet, closeSheet, sheet, attempt, toast } from '../kit.js';
import { nameOf, upcomingFree, span } from '../plan.js';
import { fmtPrice, joinNames, dec, comma, WD_LONG } from '../ui.js';
import { orderSeq, orderText } from './route.js';
import { phoneRows } from './phone.js';
import { carName, carText, ctPerKm, needsPrice } from './people.js';
import { STATES, stateName, withRegion } from '../holidays.js';
import { liveOn } from '../liveride.js';
import { liveNative } from '../platform.js';
import { consentText } from './live.js';
import { confirmLeave, confirmDelete } from './membership.js';

function driverText() {
  const v = driverPlanAt(state, todayIso());
  if (v?.mode === 'weekday') return 'Nach Wochentag';
  if (v?.mode === 'rotate') return `Abwechselnd ${joinNames(rotationFrom(v, mondayOf(todayIso())).map(nameOf))}`;
  return `Immer ${nameOf(v?.id || state.defaultDriver)}`;
}

function freeText() {
  const hol = state.holidays || {};
  const land = stateName(hol.region);
  const parts = [hol.enabled ? 'Schulferien' : null, hol.public?.enabled ? 'Feiertage' : null, (state.offPeriods || []).length ? 'eigene Tage' : null].filter(Boolean);
  return parts.length ? `${parts.join(', ')}${land && (hol.enabled || hol.public?.enabled) ? ` (${land})` : ''}` : 'Ihr fahrt auch in den Ferien und an Feiertagen';
}

const priceText = () => (state.price.mode === 'manual' ? `Fester Preis: ${fmtPrice(effectivePrice())} pro Liter` : state.price.current > 0 ? `Automatisch, gerade ${fmtPrice(state.price.current)} pro Liter` : 'Automatisch');

/** Den eigenen Standort teilt nur die App, und nur, wer fahren kann. */
const canGiveLive = (pid) => liveOn() && !!liveNative() && !!pid && model().canDrive(personById(pid));

registerSheet('settings', () => {
  const admin = isAdmin();
  const mine = me();
  const t = state.times || {};
  const drivers = persons().filter((p) => isActive(p) && carOf(p, state));
  const admins = members().filter((m) => m.role === 'admin').map((m) => m.display_name);
  return sheet({
    title: 'Einstellungen', sub: admin ? null : 'Die Einstellungen der Gruppe können nur Admins ändern.',
    body: [
      list(
        row({ lead: lead('steering-wheel'), title: 'Wer fährt?', sub: driverText(), onClick: () => openSheet('drivers') }),
        row({ lead: lead('clock'), title: 'Uhrzeiten', sub: t.arrive ? `Ankunft ${t.arrive}${state.roundTrip !== false && t.leave ? `, Rückfahrt ${t.leave}` : ''}` : 'Noch nicht festgelegt', onClick: admin ? () => openSheet('times') : null }),
        orderSeq('hin').length > 1 ? row({ lead: lead('route'), title: 'Abholreihenfolge', sub: orderText('hin'), onClick: () => openSheet('order', { dir: 'hin' }) }) : null,
        row({ lead: lead('palm-tree'), title: 'Ferien und Feiertage', sub: freeText(), onClick: () => openSheet('free') }),
        row({ lead: lead('fuel'), title: 'Spritpreis', sub: priceText(), onClick: admin ? () => openSheet('fuel') : null }),
        row({ lead: lead('car'), title: 'Autos', sub: drivers.map((p) => carName(carOf(p, state), p)).join(', ') || 'Noch keins eingetragen', onClick: () => openSheet('cars') }),
        row({ lead: lead('hand-coins'), title: 'Aufteilung', sub: state.split.mode === 'segment' ? 'Jeder zahlt seine Strecke' : 'Alle zahlen gleich viel', onClick: admin ? () => openSheet('split') : null }),
        inGroup() && admin ? row({ lead: lead('users'), title: 'Rechte', sub: `${joinNames(admins) || 'Admins'} ${admins.length === 1 ? 'darf' : 'dürfen'} alles ändern`, onClick: () => openSheet('members') }) : null,
        admin && inGroup() ? row({ lead: lead('clock'), title: 'Verlauf', sub: 'Wer was geändert hat', onClick: () => openSheet('log') }) : null,
        canGiveLive(mine) ? row({ lead: lead('navigation'), title: 'Standort beim Fahren', sub: consentText(), onClick: () => openSheet('live-consent') }) : null,
        ...phoneRows(),
        row({ lead: lead('moon'), title: 'Aussehen', sub: THEMES.find(([k]) => k === theme())[1], onClick: () => openSheet('look') }),
        row({ lead: lead('download'), title: 'Daten und Infos', sub: 'Sichern, laden, Quellen', onClick: () => openSheet('about') })),
      inGroup() ? list(
        row({ lead: lead('log-out'), title: 'Gruppe verlassen', tone: 'bad', chevron: false, onClick: () => confirmLeave() }),
        admin ? row({ lead: lead('trash-2'), title: 'Gruppe löschen', sub: 'Für alle, mit allen Fahrten und Zahlungen', tone: 'bad', chevron: false, onClick: () => confirmDelete() }) : null) : null,
    ],
  });
});

/** Hell oder dunkel, gilt nur auf diesem Gerät. */
const THEMES = [['auto', 'Wie das Gerät'], ['light', 'Hell'], ['dark', 'Dunkel']];
registerSheet('look', () => sheet({
  title: 'Aussehen', sub: 'Gilt nur auf diesem Gerät.',
  body: seg(THEMES, theme(), setTheme),
}));

/** Autos der Gruppe: wer fahren kann, mit Verbrauch und Kosten je km. */
registerSheet('cars', () => {
  const m = model();
  const mine = me();
  const admin = isAdmin();
  const active = persons().filter(isActive);
  const drivers = active.filter((p) => m.canDrive(p) || carOf(p, state));
  const riders = active.filter((p) => !drivers.includes(p));
  const withExtra = state.split?.includeExtra !== false;
  const usual = carOf(personById(state.defaultDriver), state)?.name;
  return sheet({
    title: 'Autos', sub: 'Gerechnet wird immer mit dem Auto, das an diesem Tag fährt.',
    body: [
      list(...drivers.map((p) => {
        const c = carOf(p, state);
        const open = p.id === mine || admin ? () => openSheet('car', { pid: p.id }) : null;
        if (!c) return row({ lead: avatar(p.id, 44), title: p.id === mine ? 'Du' : p.name, sub: `Kein Auto eingetragen. Gerechnet wird mit ${usual ? `„${usual}“` : 'dem Auto der Gruppe'}.`, tone: 'warn', onClick: open });
        const noPrice = !(Number(c.price) > 0) && needsPrice(c.fuel || state.car.fuel);
        return row({ lead: avatar(p.id, 44), title: carName(c, p), tone: noPrice ? 'warn' : null, sub: noPrice ? `Preis für ${FUELS[c.fuel].label} fehlt` : `${carText(c)}${Number(c.price) > 0 ? `, fester Preis ${fmtPrice(Number(c.price))}` : ''}`, value: `${dec(ctPerKm(c, withExtra))}\u00a0ct/km`, onClick: open });
      })),
      riders.length ? note(`${joinNames(riders.map((p) => p.name))} ${riders.length > 1 ? 'fahren' : 'fährt'} nur mit.`) : null,
    ],
  });
});

// ---------- Uhrzeiten ----------

const times = { open: false, arrive: '', leave: '' };
onLeave(['times'], () => { times.open = false; });
registerSheet('times', () => {
  const d = times;
  if (!d.open) Object.assign(d, { open: true, arrive: state.times?.arrive || '', leave: state.times?.leave || '' });
  const save = () => attempt(() => adminSet((s) => { s.times = { arrive: d.arrive, leave: d.leave }; }, `Uhrzeiten: Ankunft ${d.arrive || '–'}, Rückfahrt ${d.leave || '–'}`)).then((ok) => ok && backSheet());
  return sheet({
    title: 'Wann seid ihr da?', sub: 'Daraus berechnet die App für jeden die Abholzeit.',
    body: [
      h('div', { class: 'two' },
        field('Ankunft am Ziel', h('input', { type: 'time', value: d.arrive, 'data-focus-key': 'time-arrive', oninput: (e) => { d.arrive = e.target.value; } })),
        state.roundTrip !== false ? field('Rückfahrt ab', h('input', { type: 'time', value: d.leave, 'data-focus-key': 'time-leave', oninput: (e) => { d.leave = e.target.value; } })) : h('span')),
      list(switchRow({ title: 'Mit Rückfahrt', checked: state.roundTrip !== false, onChange: (v) => attempt(() => adminSet((s) => { s.roundTrip = v; }, `Rückfahrt ${v ? 'eingeschaltet' : 'ausgeschaltet'}`)) })),
    ],
    foot: btn('Speichern', { kind: 'primary', full: true, onClick: save }),
  });
});

// ---------- Wer fährt ----------

const drv = { open: false };
onLeave(['drivers'], () => { drv.open = false; });
registerSheet('drivers', () => {
  const admin = isAdmin();
  const m = model();
  const people = persons().filter(isActive);
  if (!drv.open) {
    const v = driverPlanAt(state, todayIso());
    const mode = v?.mode === 'weekday' ? 'weekday' : v?.mode === 'rotate' ? 'rotate' : 'fixed';
    Object.assign(drv, { open: true, mode, id: v?.id || state.defaultDriver, ids: mode === 'weekday' ? [...v.ids] : Array(7).fill(null).map((_, i) => (i < 5 ? state.defaultDriver : null)), rot: mode === 'rotate' ? rotationFrom(v, mondayOf(todayIso())) : [state.defaultDriver] });
  }
  const pick = (value, onChange, none) => h('select', { class: 'mini-select', disabled: !admin, onchange: (e) => { onChange(e.target.value || null); rerender(); } },
    none ? h('option', { value: '' }, '–') : null, people.map((p) => h('option', { value: p.id, selected: p.id === value }, p.name)));
  const save = () => {
    const plan = drv.mode === 'weekday' ? { mode: 'weekday', ids: drv.ids } : drv.mode === 'rotate' ? { mode: 'rotate', ids: drv.rot.filter(Boolean) } : { id: drv.id };
    if (plan.mode === 'rotate' && plan.ids.length < 2) { toast('Zum Abwechseln braucht ihr mindestens zwei Fahrer.', 'error'); return; }
    attempt(() => setDriverPlan(plan)).then((ok) => { if (ok) { drv.open = false; toast('Gespeichert. Gilt ab heute.', 'ok'); backSheet(); } });
  };
  const cur = driverPlanAt(state, todayIso());
  const fixed = (id) => id === state.defaultDriver || cur?.id === id || (cur?.ids || []).includes(id);
  return sheet({
    title: 'Wer fährt?', sub: admin ? 'Gilt ab heute.' : null,
    body: [
      seg([['fixed', 'Immer gleich'], ['weekday', 'Nach Wochentag'], ['rotate', 'Abwechselnd']], drv.mode, (v) => { drv.mode = v; rerender(); }, { disabled: !admin }),
      drv.mode === 'fixed' ? list(row({ title: 'Fahrer', trail: pick(drv.id, (v) => { drv.id = v; }) }))
        : drv.mode === 'weekday' ? list(...WD_LONG.slice(0, 5).map((d, i) => row({ title: d, trail: pick(drv.ids[i], (v) => { drv.ids[i] = v; }, true) })))
          : list(...drv.rot.map((id, k) => row({ title: k === 0 ? 'Diese Woche' : k === 1 ? 'Nächste Woche' : `In ${k} Wochen`, trail: h('span', { class: 'row-inline' }, pick(id, (v) => { drv.rot[k] = v; }),
            drv.rot.length > 1 && admin ? h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Entfernen', onclick: () => { drv.rot.splice(k, 1); rerender(); } }, icon('x', { size: 22 })) : null) })),
          admin ? h('button', { type: 'button', class: 'row add-row', onclick: () => { drv.rot.push(people.find((p) => !drv.rot.includes(p.id))?.id || people[0].id); rerender(); } }, h('span', { class: 'row-main' }, h('span', { class: 'row-title link' }, 'Fahrer hinzufügen'))) : null),
      admin ? btn('Speichern', { kind: 'primary', full: true, onClick: save }) : null,
      section('Wer kann einspringen?', list(...people.filter((p) => !fixed(p.id)).map((p) => switchRow({
        title: p.name, sub: p.car && Number(p.car.consumption) > 0 ? carText(p.car) : null,
        checked: m.canDrive(p), disabled: !(admin || p.id === me()), onChange: (v) => attempt(() => setDriverInfo(p.id, { drives: v })),
      }))), { foot: 'Fällt der Fahrer aus, fragt die App diese Personen.' }),
    ],
  });
});

// ---------- Ferien und Feiertage ----------

const off = { name: '', from: '', until: '' };
registerSheet('free', () => {
  const admin = isAdmin();
  const hol = state.holidays || {};
  const next = upcomingFree(6);
  return sheet({
    title: 'Wann fahrt ihr nicht?', sub: 'An diesen Tagen ist keine Fahrt geplant. Wer trotzdem fährt, trägt den Tag einzeln ein.',
    body: [
      list(
        switchRow({ title: 'Schulferien', sub: stateName(hol.region) || null, checked: !!hol.enabled, disabled: !admin, onChange: (v) => attempt(() => setFreeDays('school', v)) }),
        switchRow({ title: 'Feiertage', sub: stateName(hol.region) || null, checked: !!hol.public?.enabled, disabled: !admin, onChange: (v) => attempt(() => setFreeDays('public', v)) }),
        admin ? row({ title: 'Bundesland', sub: hol.region && hol.regionFor && !hol.regionManual ? 'Automatisch' : null, trail: h('select', { class: 'mini-select', 'aria-label': 'Bundesland', onchange: (e) => { const code = e.target.value; attempt(() => adminSet((s) => { s.holidays = withRegion(s.holidays, code, todayIso(), { regionManual: true }); }, `Bundesland: ${stateName(code)}`)); } },
          hol.region ? null : h('option', { value: '', selected: true, disabled: true }, 'Bitte wählen'),
          STATES.map(([c, n]) => h('option', { value: c, selected: c === hol.region }, n))) }) : null),
      section('Als Nächstes', next.length ? list(...next.map((p) => row({
        title: p.name, sub: span(p.start, p.end),
        trail: p.kind === 'custom' && admin ? h('button', { type: 'button', class: 'icon-btn danger', 'aria-label': 'Löschen', onclick: () => attempt(() => removeOffPeriod(p.id)) }, icon('trash-2', { size: 22 })) : null,
      }))) : note('Es sind keine freien Tage eingetragen.')),
      admin ? section('Eigener Zeitraum', h('div', { class: 'stack' },
        h('input', { type: 'text', placeholder: 'z. B. Betriebsferien', value: off.name, 'data-focus-key': 'off-name', oninput: (e) => { off.name = e.target.value; } }),
        h('div', { class: 'two' },
          field('Von', h('input', { type: 'date', value: off.from, onchange: (e) => { off.from = e.target.value; rerender(); } })),
          field('Bis', h('input', { type: 'date', value: off.until, min: off.from, onchange: (e) => { off.until = e.target.value; } }))),
        btn('Hinzufügen', { kind: 'tinted', full: true, onClick: () => attempt(() => addOffPeriod({ ...off, until: off.until || off.from })).then((ok) => ok && Object.assign(off, { name: '', from: '', until: '' })) }))) : null,
    ],
  });
});

// ---------- Spritpreise ----------

registerSheet('fuel', () => {
  const fuel = liveFuel();
  const stations = fuel ? sortedStations(fuel).slice(0, 3) : [];
  const best = bestFuelTime();
  const set = (fn, text) => attempt(() => adminSet(fn, text));
  const auto = state.price.mode !== 'manual';
  const byFuel = state.price.byFuel || {};
  return sheet({
    title: 'Spritpreis', sub: 'Gilt für alle Autos ohne eigenen festen Preis.',
    body: [
      seg([['manual', 'Fester Preis'], ['cheapest', 'Automatisch']], auto ? 'cheapest' : 'manual', (v) => set((s) => { s.price.mode = v; applyPriceMode(s); }, v === 'manual' ? 'Spritpreis: fest' : 'Spritpreis: automatisch')),
      !auto || !(state.price.current > 0) ? field(auto ? 'Ersatzpreis in Euro pro Liter' : 'Euro pro Liter', h('input', { type: 'number', min: 0, step: 0.001, inputmode: 'decimal', value: state.price.manual, 'data-focus-key': 'fuel-price',
        onchange: (e) => attempt(() => { const v = checkedPrice(e.target.value || 0); adminSet((s) => { s.price.manual = v; }, `Spritpreis: ${comma(v)} €/l`); }).then((ok) => ok || rerender()) })) : null,
      auto ? [
        !fuel ? note(`Für ${FUELS[state.car.fuel]?.label} gibt es keine Live-Preise.`) : null,
        fuel ? field('Tankerkönig-Schlüssel', h('input', { type: 'text', value: state.apiKey, placeholder: 'kostenlos bei tankerkoenig.de', spellcheck: false, autocapitalize: 'off', onchange: (e) => update((s) => { s.apiKey = e.target.value.trim(); }) }), 'Bleibt nur auf diesem Gerät') : null,
        fuel && state.apiKey ? btn(stationsLoading() ? 'Lädt …' : 'Preise an der Strecke laden', { kind: 'tinted', full: true, ic: 'refresh-cw', disabled: stationsLoading(), onClick: loadStations }) : null,
        Object.keys(byFuel).length ? list(...['e10', 'e5', 'diesel'].filter((f) => byFuel[f] > 0).map((f) => row({ title: FUELS[f].label, value: fmtPrice(f === state.car.fuel && state.price.current > 0 ? state.price.current : byFuel[f]) }))) : null,
        stations.length ? section(`Tankstellen für ${FUELS[state.car.fuel]?.label}`, list(...stations.map((st) => row({
          title: st.brand || st.name, sub: `${st.address}${st.isOpen ? '' : ', geschlossen'}`, value: fmtPrice(st[fuel]),
          trail: st.id === state.price.stationId ? icon('check', { size: 24 }) : null, chevron: false, onClick: () => stationSelected(st.id),
        })))) : null,
        stations.length ? note(`${best.measured
          ? `Nach den bisher geladenen Preisen ist es meist zwischen ${best.start} und ${best.end} Uhr am günstigsten.`
          : `Früher war es meist zwischen ${best.start} und ${best.end} Uhr am günstigsten. Ob das mit den neuen Regeln ab Januar 2027 wieder so ist, zeigt sich erst.`} Preise: tankerkoenig.de (CC BY 4.0)`) : null,
      ] : null,
    ],
  });
});

// ---------- Aufteilung ----------

registerSheet('split', () => {
  const set = (fn, text) => attempt(() => adminSet(fn, text));
  return sheet({
    title: 'Wer zahlt wie viel?',
    body: [
      seg([['segment', 'Nach Strecke'], ['equal', 'Gleichmäßig']], state.split.mode, (v) => set((s) => { s.split.mode = v; }, `Aufteilung: ${v === 'segment' ? 'nach Strecke' : 'gleichmäßig'}`)),
      note(state.split.mode === 'segment' ? 'Jedes Stück der Strecke zahlen alle gemeinsam, die dort im Auto sitzen. Wer später einsteigt, zahlt weniger.' : 'Die Kosten jeder Fahrt werden gleichmäßig auf alle verteilt, die dabei sind.'),
      list(
        switchRow({ title: 'Der Fahrer zahlt mit', checked: state.split.driverPays, onChange: (v) => set((s) => { s.split.driverPays = v; }, `Fahrer zahlt ${v ? 'mit' : 'nicht mit'}`) }),
        switchRow({ title: 'Verschleiß abrechnen', checked: state.split.includeExtra !== false, onChange: (v) => set((s) => { s.split.includeExtra = v; }, `Verschleiß wird ${v ? 'abgerechnet' : 'nicht mehr abgerechnet'}`) })),
    ],
  });
});

// ---------- Daten und Infos ----------

registerSheet('about', () => sheet({
  title: 'Daten und Infos',
  body: [
    isAdmin() ? list(
      row({ title: 'Daten sichern', sub: 'Als Datei herunterladen', onClick: data.exportData }),
      row({ title: 'Daten laden', sub: 'Aus einer Datei', onClick: data.importData }),
      row({ title: 'Beispiel laden', onClick: data.example }),
      row({ title: 'Einrichtung erneut starten', onClick: () => { closeSheet(); adminSet((s) => { s.setupDone = false; s.ui.setupStep = 0; }); } }),
      row({ title: 'Alles löschen', tone: 'bad', onClick: data.reset })) : null,
    legalPages().length ? list(...legalPages().map(([title, url]) => row({ title, onClick: () => window.open(url, '_blank', 'noopener') }))) : null,
    note(formatVersion(loadedVersion())),
    note('Gemeinsame Gruppen liegen auf dem Server, auch wenn du ohne Konto mitfährst. Alles andere bleibt auf diesem Gerät. Karte: OpenFreeMap, © OpenMapTiles, © OpenStreetMap-Mitwirkende. Strecken und Adresssuche: © openrouteservice.org by HeiGIT, Daten von OpenStreetMap. Spritpreise: tankerkoenig.de (CC BY 4.0). Verkehrsmeldungen: Autobahn GmbH des Bundes. Ferien und Feiertage: OpenHolidays. QR-Code: qrcode-generator (MIT). Symbole: Lucide (ISC). Schrift: Barlow (OFL).'),
  ],
}));
