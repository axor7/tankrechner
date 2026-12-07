// Bildschirm „Gruppe“: du selbst, die Mitfahrer und alles, was man selten einstellt – als eine flache Liste.
// Jede Zeile öffnet genau ein Fenster; Mitfahrer ohne Admin-Rechte sehen die Werte nur.
import { state, update, model, personById, persons, todayIso, effectivePrice, priceForFuel } from '../state.js';
import { FUELS, extraPerKmFromYear } from '../calc.js';
import { isActive, driverPlanAt, carOf } from '../model.js';
import { paypalUser } from '../pay.js';
import { inGroup, isAdmin, isLoggedIn, groupName, claims, members, myUserId, myName, myEmail, setRole, removeMember, loadLog, inviteLink, inviteCode, renewInvite, newClaims, ackClaim,
  leaveGroup, deleteGroup, leaveInfo, signOut, createGroup, allGroups, refreshGroups, accountData, saveAccountData, discardLocal } from '../account.js';
import { me, setAddress, setPaypal, setMyName, addPerson, removePerson, setPersonField, adminSet, setDriverInfo, setDriverPlan, addOffPeriod, removeOffPeriod, setFreeDays } from '../actions.js';
import { applyPriceMode, sortedStations, liveFuel, loadStations, stationsLoading, stationSelected, bestFuelTime } from '../fuel.js';
import { data } from '../engine.js';
import { addressInput } from '../address.js';
import { qrCode } from '../qr.js';
import { formatVersion, loadedVersion } from '../version.js';
import { h, icon, header, section, list, row, switchRow, seg, btn, note, banner, field, avatar, noApp, isPlaceholder, registerSheet, openSheet, closeSheet, sheet, attempt, toast, copyText, shareText } from '../kit.js';
import { rhythmEditor, absenceEditor } from './rides.js';
import { groupList, joinForm } from './start.js';
import { nameOf, shortLabel, rhythmText, absenceText, upcomingFree, span } from '../plan.js';
import { fmtPrice, fmtEuro } from '../ui.js';
import { tripResult } from '../derived.js';
import { placeName } from '../dayroute.js';
import { orderSeq, orderText } from './route.js';
import { addDays } from '../calc.js';

const rerender = () => update(() => {});
const carText = (c) => `${String(c.consumption).replace('.', ',')} l/100 km · ${FUELS[c.fuel]?.label || ''}`;
const dec = (v, d = 1) => Number(v || 0).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
/** Spritpreis eines Autos: fester Preis des Besitzers, sonst automatisch für seinen Kraftstoff. */
const carPrice = (c) => (Number(c?.price) > 0 ? Number(c.price) : priceForFuel(c?.fuel || state.car.fuel));
/** Kosten je km in Cent: Sprit (l/100 km × €/l = ct/km) + Verschleiß. */
const ctPerKm = (c, withExtra = true) => Number(c.consumption) * carPrice(c) + (withExtra ? Number(c.extraPerKm) || 0 : 0);
const carName = (c, p) => c?.name || (p ? `Auto von ${p.name}` : 'Auto');

const STATES = [['DE-BW', 'Baden-Württemberg'], ['DE-BY', 'Bayern'], ['DE-BE', 'Berlin'], ['DE-BB', 'Brandenburg'], ['DE-HB', 'Bremen'], ['DE-HH', 'Hamburg'],
  ['DE-HE', 'Hessen'], ['DE-MV', 'Mecklenburg-Vorpommern'], ['DE-NI', 'Niedersachsen'], ['DE-NW', 'Nordrhein-Westfalen'], ['DE-RP', 'Rheinland-Pfalz'],
  ['DE-SL', 'Saarland'], ['DE-SN', 'Sachsen'], ['DE-ST', 'Sachsen-Anhalt'], ['DE-SH', 'Schleswig-Holstein'], ['DE-TH', 'Thüringen']];
const stateName = (c) => STATES.find(([k]) => k === c)?.[1] || c;

function driverText() {
  const v = driverPlanAt(state, todayIso());
  if (v?.mode === 'weekday') return 'je Wochentag';
  if (v?.mode === 'rotate') return `abwechselnd: ${v.ids.map(nameOf).join(', ')}`;
  return nameOf(v?.id || state.defaultDriver);
}

function freeText() {
  const hol = state.holidays || {};
  const parts = [hol.enabled ? 'Schulferien' : null, hol.public?.enabled ? 'Feiertage' : null, (state.offPeriods || []).length ? 'eigene' : null].filter(Boolean);
  return parts.length ? parts.join(', ') : 'keine';
}

// ---------- Bildschirm ----------

function claimNotices() {
  return newClaims().map((c) => banner({
    tone: 'good', ic: 'user-plus',
    title: c.self ? `${nameOf(c.personId)} ist neu dabei` : `${nameOf(c.personId)} ist jetzt mit der App dabei`,
    text: `Konto: ${c.name}`,
    buttons: [
      btn('Passt', { kind: 'primary', small: true, onClick: () => ackClaim(c.userId) }),
      btn('Rückgängig', { kind: 'plain', small: true, onClick: () => { if (confirm(`${c.name} aus der Gruppe entfernen? Der Platz „${nameOf(c.personId)}“ ist dann wieder frei.`)) attempt(async () => { await removeMember(c.userId); ackClaim(c.userId); }); } }),
    ],
  }));
}

export function renderGroup(el) {
  const admin = isAdmin();
  const mine = me();
  const myP = personById(mine);
  const others = persons().filter((p) => isActive(p) && p.id !== mine);
  const canInvite = admin && inGroup();
  el.append(
    header({ title: groupName() || (isLoggedIn() ? 'Auf diesem Gerät' : 'Gruppe'), sub: inGroup() ? `${others.length + 1} Personen` : 'Nur auf diesem Gerät',
      onTitle: () => { refreshGroups(); openSheet('groups'); },
      action: canInvite ? btn('Einladen', { kind: 'primary', small: true, ic: 'user-plus', onClick: () => openSheet('invite') }) : null }),
    ...claimNotices(),
    myP ? list(row({ lead: avatar(mine, 'l'), title: myP.name, sub: myP.address?.label ? shortLabel(myP.address.label) : 'Adresse fehlt', cls: 'me-row', onClick: () => openSheet('me') })) : h('span'),
    section('Mitfahrer', list(
      ...others.map((p) => row({
        lead: avatar(p.id, 'm'), title: h('span', {}, p.name, ' ', noApp(p.id)),
        sub: [p.id === state.defaultDriver ? 'Fahrer' : null, absenceText(p) || rhythmText(p)].filter(Boolean).join(' · '),
        onClick: admin ? () => openSheet('person', { pid: p.id }) : null,
      })),
      admin ? addPersonRow() : null,
      !others.length && !admin ? row({ title: 'Noch niemand' }) : null,
    ), { foot: !inGroup() && admin ? 'Mitfahrer ohne App: du trägst für sie ein und hakst Zahlungen ab. Zum Einladen unten ein Konto anlegen.' : null }),
    section('Fahrt', list(
      row({ title: 'Strecke', value: state.destination ? shortLabel(state.destination.label) : 'festlegen', onClick: () => update((s) => { s.ui.screen = 'route'; }) }),
      orderSeq('hin').length > 1 ? row({ title: 'Abholreihenfolge', value: orderText('hin'), onClick: () => openSheet('order', { dir: 'hin' }) }) : null,
      row({ title: 'Uhrzeiten', value: state.times?.arrive ? `an ${state.times.arrive}${state.roundTrip !== false && state.times.leave ? ` · zurück ${state.times.leave}` : ''}` : 'festlegen', onClick: admin ? () => openSheet('times') : null }),
      row({ title: 'Wer fährt', value: driverText(), onClick: () => openSheet('drivers') }),
      row({ title: 'Fahrfrei', value: freeText(), onClick: () => openSheet('free') }),
    )),
    vehicles(),
    section('Kosten', list(
      row({ title: 'Spritpreise', value: state.price.mode === 'manual' ? `fest · ${fmtPrice(effectivePrice())}` : `automatisch${state.price.current > 0 ? ` · ${fmtPrice(state.price.current)}` : ''}`, onClick: admin ? () => openSheet('fuel') : null }),
      row({ title: 'Aufteilung', value: state.split.mode === 'segment' ? 'nach Strecke' : 'gleich pro Fahrt', onClick: admin ? () => openSheet('split') : null }),
    )),
    !inGroup() && isLoggedIn() ? section(null, list(row({ lead: h('span', { class: 'av av-m grp' }, icon('upload', { size: 17 })), title: 'Gemeinsam nutzen', sub: 'Diese Gruppe hochladen und Mitfahrer einladen', onClick: () => openSheet('upload') }))) : null,
    section(null, list(
      row({ title: isLoggedIn() ? 'Konto' : 'Anmelden', value: isLoggedIn() ? myName() : 'gemeinsam nutzen', onClick: () => (isLoggedIn() ? openSheet('account') : update((s) => { s.ui.flow = 'login'; })) }),
      inGroup() && admin ? row({ title: 'Mitglieder & Rechte', onClick: () => openSheet('members') }) : null,
      admin ? row({ title: 'Verlauf', sub: 'Wer hat was geändert', onClick: () => openSheet('log') }) : null,
      row({ title: 'Daten & Infos', onClick: () => openSheet('about') }),
    )),
    inGroup() ? section(null, list(
      row({ title: 'Gruppe verlassen', tone: 'bad', chevron: false, onClick: () => confirmLeave() }),
      admin ? row({ title: 'Gruppe löschen', sub: 'Für alle – mit allen Fahrten und Zahlungen', tone: 'bad', chevron: false, onClick: () => confirmDelete() }) : null,
    )) : null,
  );
}

function addPersonRow() {
  return row({ lead: h('span', { class: 'av av-m add' }, icon('plus', { size: 16 })), title: h('span', { class: 'link' }, 'Mitfahrer hinzufügen'), chevron: false, onClick: () => openSheet('add-person') });
}

const add = { name: '' };
registerSheet('add-person', () => {
  const save = () => {
    const name = add.name.trim();
    if (!name) return;
    attempt(() => { const pid = addPerson(name); add.name = ''; openSheet('person', { pid }); });
  };
  return sheet({
    title: 'Mitfahrer hinzufügen',
    body: [
      h('form', { onsubmit: (e) => { e.preventDefault(); save(); } },
        field('Name', h('input', { type: 'text', value: add.name, placeholder: 'z. B. Max', autocomplete: 'off', 'data-focus-key': 'add-name', 'data-autofocus': '', oninput: (e) => { add.name = e.target.value; } }))),
      note('Die Person braucht keine App. Du trägst für sie ein – und kannst sie später einladen, damit sie ihren Platz selbst übernimmt.'),
    ],
    foot: btn('Hinzufügen', { kind: 'primary', full: true, onClick: save }),
  });
});

// ---------- Ich ----------

registerSheet('me', () => {
  const mine = me();
  const p = personById(mine);
  if (!p) return null;
  const m = model();
  const main = mine === state.defaultDriver;
  const can = m.canDrive(p);
  return sheet({
    title: 'Ich',
    body: [
      field('Name', h('input', { type: 'text', value: p.name, disabled: !(p.self || isAdmin()), 'data-focus-key': 'my-name', onchange: (e) => attempt(() => setMyName(e.target.value.trim() || p.name)) })),
      field(main ? 'Startadresse' : 'Abholadresse', addressInput({ value: p.address, allowLocate: true, focusKey: 'my-addr', onSelect: (a) => attempt(() => setAddress(mine, a)) })),
      field('PayPal.me-Name', h('input', { type: 'text', value: p.paypal || '', placeholder: 'z. B. maxmuster', autocapitalize: 'off', spellcheck: false, 'data-focus-key': 'my-pp',
        onchange: (e) => attempt(() => setPaypal(mine, paypalUser(e.target.value) || e.target.value.trim())) }), 'Damit man dir mit einem Tipp bezahlen kann'),
      section('Mein Auto', h('div', { class: 'stack' },
        main ? null : list(switchRow({ title: 'Ich kann fahren', sub: 'Fällt der Fahrer aus, fragt dich die App', checked: can, onChange: (v) => attempt(() => setDriverInfo(mine, { drives: v })) })),
        can ? carEditor(mine) : note('Wer fahren kann, trägt hier sein Auto ein – damit wird gerechnet, wenn er fährt.'))),
    ],
  });
});

// ---------- Auto einer Person ----------

const carDraft = { pid: null };

function loadCarDraft(pid) {
  if (carDraft.pid === pid) return carDraft;
  const p = personById(pid);
  let c = carOf(p, state);
  // Noch kein Auto in dieser Gruppe? Dann mit den Angaben aus dem Konto vorausfüllen (gespeichert wird erst mit „Speichern“)
  if (!c && pid === me() && Number(accountData().car?.consumption) > 0) c = accountData().car;
  Object.assign(carDraft, {
    pid,
    name: c?.name || '',
    consumption: c?.consumption ?? '',
    fuel: c?.fuel || state.car.fuel || 'e10',
    extraPerKm: Number(c?.extraPerKm) > 0 ? c.extraPerKm : '',
    priceMode: Number(c?.price) > 0 ? 'manual' : 'auto',
    price: Number(c?.price) > 0 ? c.price : '',
  });
  return carDraft;
}

/** Wie teuer ist eine typische Fahrt mit diesem Auto? Nächste Fahrt, die diese Person fährt (14 Tage). */
function sampleTrip(pid) {
  const t0 = todayIso();
  for (let k = 0; k < 14; k++) {
    const date = addDays(t0, k);
    const r = tripResult(date, 'hin');
    if (r?.trip.driver === pid && r.result.km > 0) return { km: r.result.km, from: placeName(personById(pid)?.address?.label) || r.result.legs[0]?.from };
  }
  return null;
}

/** Auto bearbeiten: Name, Kraftstoff, Verbrauch, Spritpreis (automatisch/fest), Verschleiß + „So wird gerechnet“. */
function carEditor(pid) {
  const d = loadCarDraft(pid);
  const p = personById(pid);
  const mine = pid === me();
  const editable = mine || isAdmin();
  const existing = carOf(p, state);
  const redraw = () => rerender();
  const num = (key, step, ph, label) => h('input', {
    type: 'number', min: 0, step, inputmode: 'decimal', value: d[key], placeholder: ph, disabled: !editable, 'aria-label': label, 'data-focus-key': `car-${key}-${pid}`,
    // Neu zeichnen erst nach dem Feldwechsel – sonst landet die Eingabe im nächsten Feld im alten (ersetzten) Feld
    oninput: (e) => { d[key] = e.target.value; }, onchange: (e) => { d[key] = e.target.value; setTimeout(redraw, 0); },
  });
  // Immer aus dem aktuellen Entwurf lesen: wer tippt und gleich auf „Speichern“ tippt, hat das Feld noch nicht verlassen
  const read = () => {
    const n = (v) => Number(String(v ?? '').replace(',', '.')) || 0;
    return { consumption: n(d.consumption), fuel: d.fuel, extraPerKm: n(d.extraPerKm), price: d.priceMode === 'manual' ? n(d.price) : 0 };
  };
  const car = read();
  const price = carPrice(car);
  const withExtra = state.split?.includeExtra !== false;
  const fuelCt = car.consumption * price;
  const total = ctPerKm(car, withExtra);
  const sample = car.consumption > 0 ? sampleTrip(pid) : null;
  const live = d.fuel === state.car.fuel ? state.price.mode !== 'manual' && state.price.current > 0 : Number(state.price.byFuel?.[d.fuel]) > 0;
  const calcOpen = editable && loadCostDraft(pid).open;
  const save = () => {
    const c = read();
    if (!(c.consumption > 0)) { toast('Bitte den Verbrauch eintragen', 'error'); return; }
    if (d.priceMode === 'manual' && !(c.price > 0)) { toast('Bitte den festen Preis eintragen', 'error'); return; }
    attempt(() => setDriverInfo(pid, { car: { name: d.name, ...c, price: c.price || null } })).then((ok) => { if (ok) { carDraft.pid = null; toast('Gespeichert', 'ok'); } });
  };
  return h('div', { class: 'stack car-editor' },
    existing && !existing.own ? note('Bisher das Auto der Gruppe – mit „Speichern“ wird es dein eigenes.') : null,
    field('Auto', h('input', { type: 'text', value: d.name, placeholder: 'z. B. VW Golf', disabled: !editable, 'data-focus-key': `car-name-${pid}`, oninput: (e) => { d.name = e.target.value; } })),
    h('div', { class: 'two' },
      field('Kraftstoff', h('select', { disabled: !editable, onchange: (e) => { d.fuel = e.target.value; redraw(); } }, Object.entries(FUELS).map(([k, f]) => h('option', { value: k, selected: k === d.fuel }, f.label)))),
      field('Verbrauch (l/100 km)', num('consumption', 0.1, 'z. B. 6,5', 'Verbrauch in Liter pro 100 km'))),
    h('div', { class: 'field' },
      h('span', { class: 'field-label' }, 'Spritpreis'),
      seg([['auto', 'Automatisch'], ['manual', 'Fester Preis']], d.priceMode, (v) => { d.priceMode = v; redraw(); }, { disabled: !editable }),
      d.priceMode === 'manual'
        ? num('price', 0.001, 'z. B. 1,749', 'Fester Spritpreis in Euro pro Liter')
        : h('span', { class: 'field-hint' }, `${FUELS[d.fuel]?.label || ''} gerade ${fmtPrice(price)}/l · ${live ? 'Tankstellen an eurer Strecke' : 'Preis der Gruppe'}`)),
    // Kein <label>: der Knopf „Ausrechnen“ steht in der Beschriftung und würde sonst beim Antippen des Textes mit ausgelöst
    h('div', { class: 'field' },
      h('span', { class: 'field-label' }, 'Verschleiß & Nebenkosten (ct/km)',
        editable ? h('button', { type: 'button', class: 'label-link', 'aria-expanded': String(calcOpen), onclick: () => { costUi.open = !calcOpen; redraw(); } },
          icon(calcOpen ? 'chevron-down' : 'calculator', { size: 14 }), calcOpen ? 'Zuklappen' : 'Ausrechnen') : null),
      num('extraPerKm', 0.1, '0', 'Verschleiß und Nebenkosten in Cent pro Kilometer'),
      h('span', { class: 'field-hint' }, withExtra ? 'Reifen, Wartung, Wertverlust – optional' : 'Wird in dieser Gruppe nicht abgerechnet (Gruppe → Aufteilung)')),
    calcOpen ? costCalculator(pid, (ct) => {
      d.extraPerKm = String(ct);
      costUi.open = false;
      redraw();
      toast(`${dec(ct)} ct/km eingetragen – jetzt noch speichern`, 'ok');
    }) : null,
    car.consumption > 0 ? h('div', { class: 'calc-box' },
      h('div', { class: 'calc-title' }, 'So wird gerechnet'),
      h('div', { class: 'calc-grid' },
        h('span', {}, `Sprit: ${dec(car.consumption)} l × ${fmtPrice(price)}/l ÷ 100`), h('strong', {}, `${dec(fuelCt)} ct/km`),
        withExtra ? [h('span', {}, 'Verschleiß'), h('strong', {}, `${dec(car.extraPerKm)} ct/km`)] : null,
        h('span', { class: 'calc-sum' }, 'Je Kilometer'), h('strong', { class: 'calc-sum' }, `${dec(total)} ct`)),
      sample ? h('p', {}, `Eure Strecke ab ${sample.from}: ${dec(sample.km)} km ≈ ${fmtEuro((sample.km * total) / 100)} je Fahrt.`) : null) : null,
    editable ? btn('Speichern', { kind: 'primary', full: true, onClick: save }) : null,
    editable && existing?.own && pid !== state.defaultDriver
      ? btn('Kein eigenes Auto', { kind: 'plain', full: true, onClick: () => attempt(() => setDriverInfo(pid, { car: null })).then((ok) => { if (ok) carDraft.pid = null; }) }) : null,
    note('Gilt für diese und alle kommenden Wochen, wenn mit diesem Auto gefahren wird. Abgeschlossene Wochen bleiben, wie sie abgerechnet wurden.'));
}

// ---------- Nebenkosten ausrechnen: was kostet das Auto im Jahr außer Sprit? ----------

/** Jahreskosten [Schlüssel, Bezeichnung] – Beträge in € pro Jahr. */
const YEAR_COSTS = [['steuer', 'Kfz-Steuer'], ['versicherung', 'Versicherung'], ['wartung', 'Wartung & Inspektion'], ['reifen', 'Reifen'],
  ['reparatur', 'Reparaturen & TÜV'], ['wertverlust', 'Wertverlust'], ['sonstiges', 'Sonstiges']];
// Eingaben je Person; sie bleiben nur auf diesem Gerät (state.ui wird nicht geteilt)
const costUi = { pid: null, open: false, v: {} };

function loadCostDraft(pid) {
  if (costUi.pid !== pid) Object.assign(costUi, { pid, open: false, v: { ...(state.ui.costCalc?.[pid] || {}) } });
  return costUi;
}

/**
 * Rechner unter „Verschleiß & Nebenkosten“: Jahreskosten und km/Jahr eintragen → so viele ct/km kann man eintragen.
 * Das Ergebnis rechnet beim Tippen mit (nur der Ergebnis-Kasten wird neu gezeichnet, die Felder bleiben stehen).
 */
function costCalculator(pid, onApply) {
  const c = loadCostDraft(pid);
  const persist = () => update((s) => { s.ui.costCalc = { ...(s.ui.costCalc || {}), [pid]: { ...c.v } }; }, { render: false });
  const out = h('div', { class: 'calc-box', 'aria-live': 'polite' });
  const euro = (v) => (Number.isInteger(v) ? `${v.toLocaleString('de-DE')} €` : fmtEuro(v)); // 1.200 € statt 1.200,00 €
  const paint = () => {
    const r = extraPerKmFromYear(c.v.km, Object.fromEntries(YEAR_COSTS.map(([k]) => [k, c.v[k]])));
    const km = Number(String(c.v.km ?? '').replace(',', '.')) || 0;
    if (!(r.perYear > 0)) { out.replaceChildren(h('p', {}, 'Trag ein, was dein Auto im Jahr kostet – dann steht hier, wie viel Cent pro Kilometer das sind.')); return; }
    if (!(km > 0)) { out.replaceChildren(h('p', {}, `Zusammen ${euro(r.perYear)} im Jahr. Jetzt noch die Kilometer im Jahr eintragen.`)); return; }
    const ct = Math.round(r.ctPerKm * 10) / 10;
    out.replaceChildren(
      h('div', { class: 'calc-title' }, 'Das kannst du eintragen'),
      h('div', { class: 'calc-grid' },
        ...YEAR_COSTS.filter(([k]) => r.parts[k] > 0).flatMap(([k, label]) => [h('span', {}, label), h('strong', {}, `${dec(r.parts[k])} ct/km`)]),
        h('span', { class: 'calc-sum' }, `${euro(r.perYear)} ÷ ${km.toLocaleString('de-DE')} km`), h('strong', { class: 'calc-sum' }, `${dec(ct)} ct/km`)),
      btn(`${dec(ct)} ct/km übernehmen`, { kind: 'primary', full: true, onClick: () => onApply(ct) }));
  };
  const input = (key, label, ph) => h('input', {
    type: 'number', min: 0, step: 'any', inputmode: 'decimal', value: c.v[key] ?? '', placeholder: ph, 'aria-label': label, 'data-focus-key': `cost-${key}-${pid}`,
    oninput: (e) => { c.v[key] = e.target.value; paint(); },
    onchange: (e) => { c.v[key] = e.target.value; persist(); },
  });
  const cost = ([key, label], hint) => field(label, input(key, `${label} in Euro pro Jahr`, '€ im Jahr'), hint);
  paint();
  return h('div', { class: 'card cost-calc' },
    h('div', { class: 'calc-title' }, 'Nebenkosten ausrechnen'),
    h('p', { class: 'note' }, 'Was kostet dein Auto im Jahr – außer Sprit? Leere Felder zählen nicht.'),
    field('Kilometer im Jahr', input('km', 'Kilometer im Jahr', 'z. B. 15000'), 'Alle Fahrten mit dem Auto, nicht nur die Fahrgemeinschaft'),
    h('div', { class: 'two' }, ...YEAR_COSTS.slice(0, 6).map((x) => cost(x))),
    cost(YEAR_COSTS[6], 'z. B. ADAC, Parken, Autowäsche'),
    note('Monatsbeiträge × 12. Wertverlust: (Kaufpreis − späterer Verkaufspreis) ÷ Jahre. Steuer und Versicherung zahlst du auch, wenn das Auto steht – ob sie mitzählen, sprecht ihr am besten ab.'),
    out,
    note('Die Beträge bleiben nur auf diesem Gerät – in der Gruppe steht nur der Wert in ct/km.'));
}

registerSheet('car', ({ pid }) => {
  const p = personById(pid);
  if (!p) return null;
  const mine = pid === me();
  return sheet({ title: mine ? 'Mein Auto' : `Auto von ${p.name}`, sub: mine ? null : isAdmin() ? 'Du trägst für diese Person ein' : null, body: carEditor(pid) });
});

/** Gruppe → Fahrzeuge: wer fahren kann, mit seinem Auto und den Kosten je km. */
function vehicles() {
  const m = model();
  const mine = me();
  const admin = isAdmin();
  const active = persons().filter(isActive);
  const drivers = active.filter((p) => m.canDrive(p) || carOf(p, state));
  const riders = active.filter((p) => !drivers.includes(p));
  const withExtra = state.split?.includeExtra !== false;
  const rows = drivers.map((p) => {
    const c = carOf(p, state);
    const open = p.id === mine || admin ? () => openSheet('car', { pid: p.id }) : null;
    if (!c) {
      return row({ lead: h('span', { class: 'car-ic', style: { '--pc': p.color } }, icon('car', { size: 19 })), title: p.name, sub: `kein Auto eingetragen · gerechnet wird mit ${carOf(personById(state.defaultDriver), state)?.name || 'dem Auto der Gruppe'}`, tone: 'warn', onClick: open });
    }
    return row({
      lead: h('span', { class: 'car-ic', style: { '--pc': p.color } }, icon('car', { size: 19 })),
      title: carName(c, p),
      sub: [p.id === mine ? 'Dein Auto' : p.name, c.own ? null : 'bisher Auto der Gruppe', FUELS[c.fuel]?.label, `${dec(c.consumption)}\u00a0l`, withExtra && Number(c.extraPerKm) > 0 ? `${dec(c.extraPerKm)}\u00a0ct/km` : null, Number(c.price) > 0 ? `fest ${fmtPrice(Number(c.price))}` : null].filter(Boolean).join(' · '),
      value: `${dec(ctPerKm(c, withExtra))}\u00a0ct/km`,
      onClick: open,
    });
  });
  if (riders.length) rows.push(row({ lead: h('span', { class: 'car-ic none' }, icon('users', { size: 18 })), title: riders.map((p) => p.name).join(', '), sub: riders.length > 1 ? 'kein Auto · fahren nur mit' : 'kein Auto · fährt nur mit' }));
  return section('Fahrzeuge', list(...rows), { foot: 'Jeder trägt sein Auto unter „Ich“ selbst ein. Gerechnet wird mit dem Auto, das an dem Tag fährt.' });
}

// ---------- Mitfahrer (Admin) ----------

const personUi = { pid: null, part: null };

registerSheet('person', ({ pid }) => {
  const p = personById(pid);
  if (!p) return null;
  if (personUi.pid !== pid) Object.assign(personUi, { pid, part: null });
  const claim = claims().get(pid);
  const m = model();
  const toggle = (part) => { personUi.part = personUi.part === part ? null : part; rerender(); };
  const part = personUi.part;
  return sheet({
    title: p.name, sub: claim ? `hat die App · ${claim.name}` : inGroup() ? 'ohne App – du trägst für diese Person ein' : null,
    body: [
      h('div', { class: 'name-color' },
        h('input', { type: 'color', value: p.color, 'aria-label': 'Farbe', onchange: (e) => attempt(() => setPersonField(pid, 'color', e.target.value)) }),
        h('input', { type: 'text', value: p.name, 'aria-label': 'Name', 'data-focus-key': `pn-${pid}`, onchange: (e) => attempt(() => setPersonField(pid, 'name', e.target.value.trim() || p.name, `Name: ${p.name} → ${e.target.value.trim()}`)) })),
      field(pid === state.defaultDriver ? 'Startadresse' : 'Abholadresse', addressInput({ value: p.address, focusKey: `pa-${pid}`, onSelect: (a) => attempt(() => setAddress(pid, a)) })),
      list(
        row({ title: 'Rhythmus', value: rhythmText(p), onClick: () => toggle('rhythm'), chevron: false, trail: icon(part === 'rhythm' ? 'chevron-down' : 'chevron-right', { size: 17 }) }),
        part === 'rhythm' ? h('div', { class: 'inset' }, rhythmEditor(pid, { onSaved: () => toggle('rhythm') })) : null,
        row({ title: 'Abwesend', value: absenceText(p) || 'eintragen', onClick: () => toggle('absence'), chevron: false, trail: icon(part === 'absence' ? 'chevron-down' : 'chevron-right', { size: 17 }) }),
        part === 'absence' ? h('div', { class: 'inset' }, absenceEditor(pid, { onSaved: () => toggle('absence') })) : null,
        pid === state.defaultDriver ? null : switchRow({ title: 'Kann auch fahren', checked: m.canDrive(p), onChange: (v) => attempt(() => setDriverInfo(pid, { drives: v })) }),
      ),
      m.canDrive(p) ? list(
        row({ title: 'Auto', value: carOf(p, state) ? carName(carOf(p, state), p) : 'eintragen', onClick: () => toggle('car'), chevron: false, trail: icon(part === 'car' ? 'chevron-down' : 'chevron-right', { size: 17 }) }),
        part === 'car' ? h('div', { class: 'inset' }, carEditor(pid)) : null) : null,
      inGroup() && !claim ? section('Einladen', invitePersonal(pid)) : null,
      pid !== state.defaultDriver ? btn('Entfernen', {
        kind: 'danger', full: true, ic: 'trash-2',
        onClick: () => { if (confirm(`${p.name} entfernen? Vergangene Fahrten bleiben in der Abrechnung, ab heute fährt ${p.name} nicht mehr mit.`)) attempt(() => { removePerson(pid); closeSheet(); }); },
      }) : null,
    ],
  });
});

function invitePersonal(pid) {
  const p = personById(pid);
  const link = inviteLink(pid);
  return h('div', { class: 'invite' },
    qrCode(link, { onReady: rerender }),
    note(`Dieser Link gehört nur zum Platz „${p.name}“ – wer ihn öffnet, bestätigt nur noch.`),
    h('div', { class: 'two' },
      btn('Link teilen', { kind: 'primary', full: true, ic: 'share', disabled: !link, onClick: () => shareText({ title: 'Tankrechner', text: `Hi ${p.name}, hier ist dein Platz in „${groupName()}“:`, url: link }) }),
      btn('Kopieren', { kind: 'tinted', full: true, ic: 'copy', disabled: !link, onClick: () => copyText(link, 'Link kopiert') })));
}

// ---------- Einladen ----------

registerSheet('invite', () => {
  const link = inviteLink();
  const code = inviteCode();
  const open = persons().filter((p) => isActive(p) && isPlaceholder(p.id));
  return sheet({
    title: 'Einladen', sub: 'Wer den Link öffnet, den QR-Code scannt oder den Code eingibt, sucht sich seinen Namen aus.',
    body: [
      h('div', { class: 'invite' },
        qrCode(link, { onReady: rerender }),
        h('div', { class: 'code' }, code || '…'),
        h('div', { class: 'two' },
          btn('Link teilen', { kind: 'primary', full: true, ic: 'share', disabled: !link, onClick: () => shareText({ title: 'Tankrechner', text: `Komm in unsere Fahrgemeinschaft „${groupName()}“ – Code ${code}`, url: link }) }),
          btn('Code kopieren', { kind: 'tinted', full: true, ic: 'copy', disabled: !code, onClick: () => copyText(code, 'Code kopiert') }))),
      open.length ? section('Persönlich einladen', list(...open.map((p) => row({ lead: avatar(p.id, 'm'), title: p.name, sub: 'ohne App', onClick: () => openSheet('person', { pid: p.id }) })))) : null,
      btn('Neuen Code erstellen', { kind: 'plain', full: true, onClick: () => { if (confirm('Neuen Link und Code erstellen? Die alten funktionieren dann nicht mehr.')) attempt(renewInvite); } }),
    ],
  });
});

// ---------- Uhrzeiten ----------

registerSheet('times', () => {
  const d = { arrive: state.times?.arrive || '', leave: state.times?.leave || '' };
  const save = () => attempt(() => adminSet((s) => { s.times = { arrive: d.arrive, leave: d.leave }; }, `Uhrzeiten: an ${d.arrive || '–'}, zurück ab ${d.leave || '–'}`)).then((ok) => ok && closeSheet());
  return sheet({
    title: 'Uhrzeiten', sub: 'Daraus rechnet die App für jeden die Abholzeit.',
    body: [
      h('div', { class: 'two' },
        field('Ankunft am Ziel', h('input', { type: 'time', value: d.arrive, onchange: (e) => { d.arrive = e.target.value; } })),
        state.roundTrip !== false ? field('Rückfahrt ab', h('input', { type: 'time', value: d.leave, onchange: (e) => { d.leave = e.target.value; } })) : h('span')),
      list(switchRow({ title: 'Mit Rückfahrt', checked: state.roundTrip !== false, onChange: (v) => attempt(() => adminSet((s) => { s.roundTrip = v; }, `Rückfahrt ${v ? 'an' : 'aus'}`)) })),
    ],
    foot: btn('Speichern', { kind: 'primary', full: true, onClick: save }),
  });
});

// ---------- Wer fährt ----------

const drv = { open: false };
registerSheet('drivers', () => {
  const admin = isAdmin();
  const m = model();
  const people = persons().filter(isActive);
  if (!drv.open) {
    const v = driverPlanAt(state, todayIso());
    const mode = v?.mode === 'weekday' ? 'weekday' : v?.mode === 'rotate' ? 'rotate' : 'fixed';
    Object.assign(drv, { open: true, mode, id: v?.id || state.defaultDriver, ids: mode === 'weekday' ? [...v.ids] : Array(7).fill(null).map((_, i) => (i < 5 ? state.defaultDriver : null)), rot: mode === 'rotate' ? [...v.ids] : [state.defaultDriver] });
  }
  const pick = (value, onChange, none) => h('select', { class: 'mini-select', disabled: !admin, onchange: (e) => { onChange(e.target.value || null); rerender(); } },
    none ? h('option', { value: '' }, '–') : null, people.map((p) => h('option', { value: p.id, selected: p.id === value }, p.name)));
  const WD = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag'];
  const save = () => {
    const plan = drv.mode === 'weekday' ? { mode: 'weekday', ids: drv.ids } : drv.mode === 'rotate' ? { mode: 'rotate', ids: drv.rot.filter(Boolean) } : { id: drv.id };
    if (plan.mode === 'rotate' && plan.ids.length < 2) { toast('Für „abwechselnd“ mindestens zwei Fahrer', 'error'); return; }
    attempt(() => setDriverPlan(plan)).then((ok) => { if (ok) { drv.open = false; toast('Gilt ab heute', 'ok'); closeSheet(); } });
  };
  const cur = driverPlanAt(state, todayIso());
  const fixed = (id) => id === state.defaultDriver || cur?.id === id || (cur?.ids || []).includes(id);
  return sheet({
    title: 'Wer fährt', sub: admin ? 'Gilt ab heute' : null,
    body: [
      seg([['fixed', 'Immer gleich'], ['weekday', 'Je Wochentag'], ['rotate', 'Abwechselnd']], drv.mode, (v) => { drv.mode = v; rerender(); }, { disabled: !admin }),
      drv.mode === 'fixed' ? list(row({ title: 'Fahrer', trail: pick(drv.id, (v) => { drv.id = v; }) }))
        : drv.mode === 'weekday' ? list(...WD.map((d, i) => row({ title: d, trail: pick(drv.ids[i], (v) => { drv.ids[i] = v; }, true) })))
          : list(...drv.rot.map((id, k) => row({ title: k === 0 ? 'Diese Woche' : k === 1 ? 'Nächste Woche' : `In ${k} Wochen`, trail: h('span', { class: 'row-inline' }, pick(id, (v) => { drv.rot[k] = v; }),
            drv.rot.length > 1 && admin ? h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Entfernen', onclick: () => { drv.rot.splice(k, 1); rerender(); } }, icon('x', { size: 15 })) : null) })),
          admin ? h('button', { type: 'button', class: 'row add-row', onclick: () => { drv.rot.push(people.find((p) => !drv.rot.includes(p.id))?.id || people[0].id); rerender(); } }, h('span', { class: 'row-main' }, h('span', { class: 'row-title link' }, '+ weiterer Fahrer'))) : null),
      admin ? btn('Speichern', { kind: 'primary', full: true, onClick: save }) : null,
      section('Kann einspringen', list(...people.map((p) => switchRow({
        title: p.name, sub: p.car && Number(p.car.consumption) > 0 ? `eigenes Auto · ${carText(p.car)}` : null,
        checked: m.canDrive(p), disabled: !(admin || p.id === me()) || fixed(p.id), onChange: (v) => attempt(() => setDriverInfo(p.id, { drives: v })),
      }))), { foot: 'Fällt der Fahrer aus, fragt die App diese Personen.' }),
    ],
  });
});

// ---------- Fahrfrei ----------

const off = { name: '', from: '', until: '' };
registerSheet('free', () => {
  const admin = isAdmin();
  const hol = state.holidays || {};
  const next = upcomingFree(6);
  return sheet({
    title: 'Fahrfrei', sub: 'An diesen Tagen fährt nach Plan niemand. Wer trotzdem fährt, trägt den Tag ein.',
    body: [
      list(
        switchRow({ title: 'Schulferien', sub: stateName(hol.region), checked: !!hol.enabled, disabled: !admin, onChange: (v) => attempt(() => setFreeDays('school', v)) }),
        switchRow({ title: 'Feiertage', sub: stateName(hol.region), checked: !!hol.public?.enabled, disabled: !admin, onChange: (v) => attempt(() => setFreeDays('public', v)) }),
        admin ? row({ title: 'Bundesland', trail: h('select', { class: 'mini-select', onchange: (e) => attempt(() => adminSet((s) => { s.holidays = { ...s.holidays, region: e.target.value, periods: [], fetchedAt: 0, public: { ...(s.holidays.public || {}), periods: [], fetchedAt: 0 } }; }, `Bundesland: ${stateName(e.target.value)}`)) },
          STATES.map(([c, n]) => h('option', { value: c, selected: c === hol.region }, n))) }) : null),
      section('Als Nächstes', next.length ? list(...next.map((p) => row({
        title: p.name, sub: span(p.start, p.end),
        trail: p.kind === 'custom' && admin ? h('button', { type: 'button', class: 'icon-btn danger', 'aria-label': 'Löschen', onclick: () => attempt(() => removeOffPeriod(p.id)) }, icon('trash-2', { size: 16 })) : null,
      }))) : note('Keine.')),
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
    title: 'Spritpreise', sub: 'Gilt für alle Autos ohne festen Preis. Verbrauch und Verschleiß trägt jeder unter „Ich → Mein Auto“ ein.',
    body: [
      seg([['manual', 'Fester Preis'], ['cheapest', 'Automatisch']], auto ? 'cheapest' : 'manual', (v) => set((s) => { s.price.mode = v; applyPriceMode(s); }, v === 'manual' ? 'Spritpreis: fest' : 'Spritpreis: automatisch')),
      !auto || !(state.price.current > 0) ? field(auto ? 'Ersatzpreis (€/l)' : 'Preis (€/l)', h('input', { type: 'number', min: 0, step: 0.001, inputmode: 'decimal', value: state.price.manual, onchange: (e) => set((s) => { s.price.manual = Number(e.target.value); }, `Spritpreis: ${e.target.value} €/l`) })) : null,
      auto ? [
        !fuel ? note(`Für ${FUELS[state.car.fuel]?.label} gibt es keine Live-Preise.`) : null,
        fuel ? field('Tankerkönig-Schlüssel', h('input', { type: 'text', value: state.apiKey, placeholder: 'kostenlos bei tankerkoenig.de', spellcheck: false, autocapitalize: 'off', onchange: (e) => update((s) => { s.apiKey = e.target.value.trim(); }) }), 'Bleibt nur auf diesem Gerät') : null,
        fuel && state.apiKey ? btn(stationsLoading() ? 'Lädt …' : 'Preise an der Strecke laden', { kind: 'tinted', full: true, ic: 'refresh-cw', disabled: stationsLoading(), onClick: loadStations }) : null,
        Object.keys(byFuel).length ? list(...['e10', 'e5', 'diesel'].filter((f) => byFuel[f] > 0).map((f) => row({ title: FUELS[f].label, value: fmtPrice(f === state.car.fuel && state.price.current > 0 ? state.price.current : byFuel[f]) }))) : null,
        stations.length ? section(`Tankstellen · ${FUELS[state.car.fuel]?.label}`, list(...stations.map((st) => row({
          title: st.brand || st.name, sub: `${st.address}${st.isOpen ? '' : ' · geschlossen'}`, value: fmtPrice(st[fuel]),
          trail: st.id === state.price.stationId ? icon('check', { size: 16 }) : null, chevron: false, onClick: () => stationSelected(st.id),
        })))) : null,
        stations.length ? note(`Meist am günstigsten ${best.start}–${best.end} Uhr. Preise: tankerkoenig.de (CC BY 4.0)`) : null,
      ] : null,
    ],
  });
});

registerSheet('split', () => {
  const set = (fn, text) => attempt(() => adminSet(fn, text));
  return sheet({
    title: 'Aufteilung',
    body: [
      seg([['segment', 'Nach Strecke'], ['equal', 'Gleich pro Fahrt']], state.split.mode, (v) => set((s) => { s.split.mode = v; }, `Aufteilung: ${v === 'segment' ? 'nach Strecke' : 'gleich'}`)),
      note(state.split.mode === 'segment' ? 'Jedes Stück wird unter denen geteilt, die dort im Auto sitzen – wer später einsteigt, zahlt weniger.' : 'Jede Fahrt wird gleichmäßig auf alle verteilt, die dabei sind.'),
      list(
        switchRow({ title: 'Fahrer zahlt seinen Anteil mit', checked: state.split.driverPays, onChange: (v) => set((s) => { s.split.driverPays = v; }, `Fahrer zahlt ${v ? 'mit' : 'nicht mit'}`) }),
        switchRow({ title: 'Verschleiß abrechnen', checked: state.split.includeExtra !== false, onChange: (v) => set((s) => { s.split.includeExtra = v; }, `Verschleiß ${v ? 'an' : 'aus'}`) })),
    ],
  });
});

// ---------- Konto ----------

// ---------- Deine Gruppen: wechseln, neu, beitreten, verlassen, löschen ----------

/** Verlassen mit passender Rückfrage (allein → löschen anbieten, letzter Admin → Nachfolger nennen). */
function confirmLeave(g = { id: null, name: groupName() }) {
  attempt(async () => {
    const info = await leaveInfo(g.id || undefined);
    if (info.alone) {
      if (confirm(`Du bist allein in „${g.name}“ – die Gruppe wird beim Verlassen gelöscht. Fortfahren?`)) {
        // Darf man nicht löschen (nicht selbst erstellt), wenigstens verlassen
        try { await deleteGroup(g.id || undefined); } catch { await leaveGroup(g.id || undefined); }
        toast(`„${g.name}“ ist weg`, 'ok');
      }
      return;
    }
    const text = info.handOver
      ? `„${g.name}“ verlassen? ${info.handOver} wird dann Admin. Bisherige Fahrten und Zahlungen bleiben in der Gruppe.`
      : `„${g.name}“ verlassen? Bisherige Fahrten und Zahlungen bleiben in der Gruppe.`;
    if (confirm(text)) {
      await leaveGroup(g.id || undefined);
      toast(`Du hast „${g.name}“ verlassen`, 'ok');
    }
  });
}

function confirmDelete(g = { id: null, name: groupName() }) {
  if (!confirm(`„${g.name}“ für alle löschen? Alle Fahrten, Zahlungen und Mitglieder dieser Gruppe sind dann weg.`)) return;
  attempt(async () => {
    await deleteGroup(g.id || undefined);
    toast(`„${g.name}“ gelöscht`, 'ok');
  });
}

const gs = { code: '', edit: false };
registerSheet('groups', () => {
  const items = allGroups();
  const online = items.filter((g) => !g.local);
  const manage = gs.edit && isLoggedIn();
  const manageRows = () => list(...items.map((g) => row({
    lead: h('span', { class: `av av-m grp ${g.local ? 'local' : ''}` }, icon(g.local ? 'smartphone' : 'users', { size: 17 })),
    title: g.name, sub: g.current ? 'gerade offen' : g.local ? 'ohne Konto, nur hier' : g.role === 'admin' ? 'Admin' : 'Mitfahrer', chevron: false,
    trail: h('span', { class: 'row-inline' },
      g.local
        ? btn('Löschen', { kind: 'danger', small: true, onClick: () => { if (confirm('Die Gruppe „Auf diesem Gerät“ mit allen Daten löschen?')) { discardLocal(); toast('Gelöscht', 'ok'); } } })
        : [
          btn('Verlassen', { kind: 'plain', small: true, onClick: () => confirmLeave(g) }),
          g.role === 'admin' ? btn('Löschen', { kind: 'danger', small: true, onClick: () => confirmDelete(g) }) : null,
        ]),
  })));
  return sheet({
    title: 'Deine Gruppen',
    sub: isLoggedIn() ? `Angemeldet als ${myName()}` : 'Ohne Konto gibt es nur die Gruppe auf diesem Gerät.',
    body: [
      items.length ? section(null, manage ? manageRows() : groupList(items, { onPicked: closeSheet }),
        { action: isLoggedIn() && online.length ? h('button', { type: 'button', class: 'link-btn', onclick: () => { gs.edit = !gs.edit; rerender(); } }, gs.edit ? 'Fertig' : 'Bearbeiten') : null })
        : null,
      isLoggedIn()
        ? btn('Neue Gruppe', { kind: 'primary', full: true, ic: 'plus', onClick: () => { closeSheet(); update((s) => { s.ui.flow = 'newgroup'; }); } })
        : btn('Anmelden', { kind: 'primary', full: true, onClick: () => { closeSheet(); update((s) => { s.ui.flow = 'login'; }); } }),
      isLoggedIn() ? section('Mit Code beitreten', joinForm(gs)) : null,
      isLoggedIn() ? note('Neue Gruppen starten leer – Name, Adresse, Auto und PayPal kommen aus deinem Konto.') : null,
    ],
  });
});

// ---------- Konto: meine Angaben ----------

registerSheet('account', () => {
  const a = accountData();
  const car = a.car || {};
  const saveCar = (patch) => { saveAccountData({ car: { ...car, ...patch } }); rerender(); };
  return sheet({
    title: 'Konto', sub: myEmail(),
    body: [
      section('Meine Angaben', h('div', { class: 'stack' },
        field('Name', h('input', { type: 'text', value: a.name || '', autocomplete: 'name', 'data-focus-key': 'acc-name',
          onchange: (e) => { const v = e.target.value.trim(); if (v) attempt(() => { if (me()) setMyName(v); else saveAccountData({ name: v }); rerender(); }); } })),
        field('Adresse', addressInput({ value: a.address, allowLocate: true, focusKey: 'acc-addr', onSelect: (x) => { if (x) { saveAccountData({ address: x }); rerender(); } } }), 'Start bzw. Abholung'),
        field('PayPal.me-Name', h('input', { type: 'text', value: a.paypal || '', placeholder: 'z. B. maxmuster', autocapitalize: 'off', spellcheck: false, 'data-focus-key': 'acc-pp',
          onchange: (e) => { saveAccountData({ paypal: paypalUser(e.target.value) || e.target.value.trim() || null }); rerender(); } })),
        h('div', { class: 'two' },
          field('Verbrauch (l/100 km)', h('input', { type: 'number', min: 0, step: 0.1, inputmode: 'decimal', value: car.consumption ?? '', placeholder: '6,5', onchange: (e) => saveCar({ consumption: Number(e.target.value) || null }) })),
          field('Kraftstoff', h('select', { onchange: (e) => saveCar({ fuel: e.target.value }) },
            Object.entries(FUELS).map(([k, f]) => h('option', { value: k, selected: k === (car.fuel || 'e10') }, f.label)))))),
      { foot: 'Kommt automatisch in jede neue Gruppe und in Gruppen, denen du beitrittst. Was in einer Gruppe steht, änderst du dort unter „Ich“.' }),
      list(
        row({ title: 'Passwort ändern', onClick: () => { closeSheet(); update((s) => { s.ui.flow = 'password'; }); } }),
        row({ title: 'Abmelden', tone: 'bad', chevron: false, onClick: () => attempt(async () => { closeSheet(); await signOut(); }) })),
    ],
  });
});

// ---------- Gemeinsam nutzen: Daten von diesem Gerät hochladen ----------

const up = { name: '', busy: false };
registerSheet('upload', () => {
  const go = () => {
    if (!up.name.trim() || up.busy) return;
    up.busy = true; rerender();
    attempt(async () => { await createGroup(up.name, { fromLocal: true }); toast(`„${up.name.trim()}“ ist jetzt online – lade deine Mitfahrer ein`, 'ok'); up.name = ''; })
      .finally(() => { up.busy = false; rerender(); });
  };
  return sheet({
    title: 'Gemeinsam nutzen',
    sub: 'Deine Daten von diesem Gerät werden zu einer Online-Gruppe. Danach kannst du Mitfahrer einladen.',
    body: h('form', { onsubmit: (e) => { e.preventDefault(); go(); } },
      field('Name der Gruppe', h('input', { type: 'text', value: up.name, placeholder: 'z. B. Berufsschule Erfurt', maxlength: 80, 'data-focus-key': 'up-name', 'data-autofocus': '', oninput: (e) => { up.name = e.target.value; } }))),
    foot: btn(up.busy ? 'Wird hochgeladen …' : 'Hochladen', { kind: 'primary', full: true, ic: 'upload', disabled: up.busy, onClick: go }),
  });
});

registerSheet('members', () => sheet({
  title: 'Mitglieder & Rechte', sub: 'Admins (meist die Fahrer) ändern die Gruppe und die Fahrten aller.',
  body: list(...members().map((m) => row({
    lead: m.person_id && personById(m.person_id) ? avatar(m.person_id, 'm') : h('span', { class: 'av av-m' }, '?'),
    title: h('span', {}, m.display_name || 'Unbekannt', m.user_id === myUserId() ? ' (du)' : ''),
    sub: m.person_id ? `Platz: ${nameOf(m.person_id)}` : 'noch kein Platz',
    trail: h('span', { class: 'row-inline' },
      h('label', { class: 'mini-switch' }, 'Admin', h('input', { type: 'checkbox', class: 'switch', checked: m.role === 'admin', onchange: (e) => attempt(() => setRole(m.user_id, e.target.checked ? 'admin' : 'member')) })),
      m.user_id !== myUserId() ? h('button', { type: 'button', class: 'icon-btn danger', 'aria-label': 'Entfernen', onclick: () => { if (confirm(`${m.display_name} aus der Gruppe entfernen? Der Platz bleibt erhalten.`)) attempt(() => removeMember(m.user_id)); } }, icon('x', { size: 16 })) : null),
  }))),
}));

let logRows = null;
registerSheet('log', () => {
  if (!logRows) { logRows = []; loadLog().then((r) => { logRows = r; rerender(); }).catch((e) => toast(e.message, 'error')); }
  return sheet({
    title: 'Verlauf', sub: 'Wer hat was geändert',
    body: logRows.length ? list(...logRows.slice(0, 100).map((r) => row({ title: h('span', {}, h('strong', {}, r.actor || '?'), ' ', r.action), sub: new Date(r.at).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) })))
      : note('Lädt …'),
  });
});
document.addEventListener('sheet-closed', () => { logRows = null; drv.open = false; add.name = ''; costUi.pid = null; });

registerSheet('about', () => sheet({
  title: 'Daten & Infos',
  body: [
    isAdmin() ? list(
      row({ title: 'Daten sichern', sub: 'Als Datei herunterladen', onClick: data.exportData }),
      row({ title: 'Daten laden', sub: 'Aus einer Datei', onClick: data.importData }),
      row({ title: 'Beispiel laden', onClick: data.example }),
      row({ title: 'Einrichtung erneut starten', onClick: () => { closeSheet(); adminSet((s) => { s.setupDone = false; s.ui.setupStep = 0; }); } }),
      row({ title: 'Alles löschen', tone: 'bad', onClick: data.reset })) : null,
    note(formatVersion(loadedVersion())),
    note('Ohne Konto bleiben alle Daten auf diesem Gerät. Karte © OpenStreetMap-Mitwirkende · Routen OSRM & Valhalla (FOSSGIS) · Adresssuche Photon · Spritpreise tankerkoenig.de (CC BY 4.0) · Verkehrsmeldungen Autobahn GmbH des Bundes · Ferien & Feiertage OpenHolidays · QR-Code qrcode-generator (MIT) · Symbole Lucide (ISC)'),
  ],
}));

