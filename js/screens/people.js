// Seiten rund um Personen: das eigene Profil, ein Mitfahrer (für Admins), das Auto, Einladen.
import { state, update, rerender, model, personById, persons, todayIso, priceForFuel } from '../state.js';
import { FUELS, addDays } from '../calc.js';
import { isActive, carOf, planFor } from '../model.js';
import { paypalUser } from '../pay.js';
import { inGroup, isAdmin, isLoggedIn, isGuest, groupName, claims, myName, inviteLink, inviteCode, renewInvite, accountData } from '../account.js';
import { me, setAddress, setPaypal, setMyName, setPlan, addPerson, removePerson, setPersonField, setDriverInfo } from '../actions.js';
import { addressInput } from '../address.js';
import { qrCode } from '../qr.js';
import { h, icon, section, list, row, switchRow, seg, btn, note, field, avatar, isPlaceholder, registerSheet, onLeave, openSheet, backSheet, sheet, attempt, toast, copyText, shareText } from '../kit.js';
import { landscape } from '../road.js';
import { shortLabel, absenceText } from '../plan.js';
import { fmtPrice, fmtEuro, pickedWeeks } from '../ui.js';
import { tripResult } from '../derived.js';
import { placeName } from '../dayroute.js';

const dec = (v, d = 1) => Number(v || 0).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
const lead = (ic) => icon(ic, { size: 24 });
const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const WD_LONG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

/** Spritpreis eines Autos: fester Preis des Besitzers, sonst automatisch für seinen Kraftstoff. */
const carPrice = (c) => (Number(c?.price) > 0 ? Number(c.price) : priceForFuel(c?.fuel || state.car.fuel));
/** Kosten je km in Cent: Sprit (l/100 km × €/l = ct/km) + Verschleiß. */
export const ctPerKm = (c, withExtra = true) => Number(c.consumption) * carPrice(c) + (withExtra ? Number(c.extraPerKm) || 0 : 0);
export const carName = (c, p) => c?.name || (p ? `Auto von ${p.name}` : 'Auto');
/** „6,5 l auf 100 km, Super E10“ */
export const carText = (c) => `${dec(c.consumption)} l auf 100 km, ${FUELS[c.fuel]?.label || 'Sprit'}`;

// ---------- Fahrtage (gemeinsam für „Du“ und Mitfahrer) ----------

/** Wochentage als große Knöpfe: Tippen gilt ab heute für Hin- und Rückfahrt. Feineres steht auf der Seite „Rhythmus“. */
function dayButtons(p, editable) {
  const v = planFor(p, todayIso());
  const both = state.roundTrip !== false;
  const flex = v.mode === 'flex' || !p.plan?.length;
  const at = (i) => (flex ? 0 : (v.hin[i] ? 1 : 0) + (both && v.rueck[i] ? 1 : 0));
  const full = both ? 2 : 1;
  const toggle = (i) => {
    const on = at(i) > 0;
    const hin = flex ? Array(7).fill(false) : [...v.hin];
    const rueck = flex ? Array(7).fill(false) : [...v.rueck];
    hin[i] = !on; rueck[i] = !on;
    const rhythm = v.mode === 'weeks' ? { mode: 'weeks', every: v.every, anchor: v.anchor, weeks: v.weeks } : {};
    attempt(() => setPlan(p.id, hin, rueck, rhythm));
  };
  return h('div', { class: 'day-pills', role: 'group', 'aria-label': 'Fahrtage' }, WD.map((x, i) => h('button', {
    type: 'button', class: at(i) === full ? 'on' : at(i) ? 'half' : '', 'aria-pressed': String(at(i) > 0), disabled: !editable, 'aria-label': `${WD_LONG[i]}${at(i) === full || !at(i) ? '' : v.hin[i] ? ', nur hin' : ', nur zurück'}`, onclick: () => toggle(i),
  }, x, at(i) && at(i) < full ? h('small', {}, v.hin[i] ? 'hin' : 'zurück') : null)));
}

function weekText(p) {
  const v = planFor(p, todayIso());
  if (!p.plan?.length) return ['Noch kein Plan', 'Möglich: jede Woche, jede zweite Woche oder nach Absprache'];
  if (v.mode === 'flex') return ['Nach Absprache', 'kein fester Plan'];
  if (v.mode === 'weeks') return [v.weeks?.length ? pickedWeeks(v.weeks.length) : `Jede ${v.every || 2}. Woche`, 'Auch möglich: jede Woche oder nach Absprache'];
  return ['Jede Woche', 'Auch möglich: jede zweite Woche oder nach Absprache'];
}

/** Zeilen, die es bei mir und bei Mitfahrern gibt: Rhythmus, Abwesenheit, Fahren, Auto. */
function planRows(p) {
  const pid = p.id;
  const [title, sub] = weekText(p);
  const c = carOf(p, state);
  const can = model().canDrive(p);
  return [
    row({ lead: lead('repeat'), title, sub, onClick: () => openSheet('rhythm', { pid }) }),
    row({ lead: lead('palm-tree'), title: 'Länger weg', sub: absenceText(p) || 'Urlaub oder etwas anderes', onClick: () => openSheet('absence', { pid }) }),
    row({ lead: lead('car'), title: can || c ? carName(c, c ? null : p) : 'Selbst fahren', sub: c ? carText(c) : can ? 'Auto eintragen' : pid === me() ? 'Du kannst einspringen, wenn jemand ausfällt' : 'Kann einspringen, wenn jemand ausfällt', onClick: () => openSheet('car', { pid }) }),
  ];
}

// ---------- Du ----------

registerSheet('me', () => {
  const mine = me();
  const p = personById(mine);
  if (!p) return null;
  return sheet({
    tone: 'blue',
    hero: h('div', { class: 'me-hero' }, avatar(mine, 88, { cls: 'white-ring' }), h('div', {}, h('h1', { class: p.name.length > 11 ? 'long' : '' }, p.name), h('p', {}, p.address?.label ? shortLabel(p.address.label) : 'Adresse fehlt noch'))),
    body: [
      section('An welchen Tagen fährst du?', dayButtons(p, true)),
      list(
        ...planRows(p),
        row({ lead: lead('wallet'), title: 'PayPal', sub: p.paypal || 'Damit andere dich schnell bezahlen können', onClick: () => openSheet('paypal') }),
        row({ lead: lead('house'), title: 'Adresse', sub: shortLabel(p.address?.label) || 'fehlt noch', tone: p.address?.label ? null : 'warn', onClick: () => openSheet('address', { pid: mine }) }),
        row({ lead: lead('pencil'), title: 'Name', sub: p.name, onClick: () => openSheet('name') }),
        row({ lead: lead('circle-user'), title: isLoggedIn() ? 'Konto' : 'Anmelden', sub: isGuest() ? 'Noch keins, jetzt anlegen' : isLoggedIn() ? myName() : 'Gruppe gemeinsam nutzen', onClick: () => (isLoggedIn() ? openSheet('account') : update((s) => { s.ui.flow = 'login'; })) })),
    ],
  });
});

registerSheet('name', () => {
  const p = personById(me());
  if (!p) return null;
  let text = p.name;
  const save = () => attempt(() => setMyName(text.trim() || p.name)).then((ok) => ok && backSheet());
  return sheet({
    title: 'Wie heißt du?',
    body: h('form', { onsubmit: (e) => { e.preventDefault(); save(); } }, field('Name', h('input', { type: 'text', value: p.name, autocomplete: 'given-name', disabled: !(p.self || isAdmin()), 'data-autofocus': '', oninput: (e) => { text = e.target.value; } }))),
    foot: btn('Speichern', { kind: 'primary', full: true, onClick: save }),
  });
});

registerSheet('paypal', () => {
  const p = personById(me());
  if (!p) return null;
  let text = p.paypal || '';
  const save = () => attempt(() => setPaypal(p.id, paypalUser(text) || text.trim())).then((ok) => ok && backSheet());
  return sheet({
    title: 'Dein PayPal', sub: 'Damit können andere dich direkt aus der App bezahlen.',
    body: h('form', { onsubmit: (e) => { e.preventDefault(); save(); } }, field('PayPal.me-Name', h('input', { type: 'text', value: text, placeholder: 'z. B. maxmuster', autocapitalize: 'off', autocomplete: 'off', spellcheck: false, 'data-autofocus': '', oninput: (e) => { text = e.target.value; } }), 'Du findest ihn in der PayPal-App unter „PayPal.me“. Du kannst auch den ganzen Link einfügen.')),
    foot: btn('Speichern', { kind: 'primary', full: true, onClick: save }),
  });
});

registerSheet('address', ({ pid }) => {
  const p = personById(pid);
  if (!p) return null;
  const mine = pid === me();
  const drives = pid === state.defaultDriver;
  return sheet({
    title: mine ? (drives ? 'Wo startest du?' : 'Wo wirst du abgeholt?') : drives ? `Wo startet ${p.name}?` : `Wo wird ${p.name} abgeholt?`,
    sub: 'Gib Straße und Hausnummer oder einen bekannten Ort ein. Für die Kosten zählt die Strecke ab hier.',
    body: addressInput({ value: p.address, allowLocate: mine, near: personById(state.defaultDriver)?.address, focusKey: `addr-${pid}`, onSelect: (a) => attempt(() => setAddress(pid, a)).then((ok) => ok && backSheet()) }),
  });
});

// ---------- Auto einer Person ----------

const carDraft = { pid: null };
onLeave(['car'], () => { carDraft.pid = null; });
/** Autogas und Erdgas haben keinen automatischen Preis, außer die Gruppe rechnet selbst damit. */
export const needsPrice = (fuel) => !FUELS[fuel]?.tk && fuel !== state.car.fuel;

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
export function carEditor(pid, { onSaved } = {}) {
  const d = loadCarDraft(pid);
  const p = personById(pid);
  const mine = pid === me();
  const editable = mine || isAdmin();
  const existing = carOf(p, state);
  const num = (key, step, ph, label) => h('input', {
    type: 'number', min: 0, step, inputmode: 'decimal', value: d[key], placeholder: ph, disabled: !editable, 'aria-label': label, 'data-focus-key': `car-${key}-${pid}`,
    // Neu zeichnen erst nach dem Feldwechsel – sonst landet die Eingabe im nächsten Feld im alten (ersetzten) Feld
    oninput: (e) => { d[key] = e.target.value; }, onchange: (e) => { d[key] = e.target.value; setTimeout(rerender, 0); },
  });
  // Immer aus dem aktuellen Entwurf lesen: wer tippt und gleich auf „Speichern“ tippt, hat das Feld noch nicht verlassen
  const read = () => {
    const n = (v) => Number(String(v ?? '').replace(',', '.')) || 0;
    return { consumption: n(d.consumption), fuel: d.fuel, extraPerKm: n(d.extraPerKm), price: d.priceMode === 'manual' || needsPrice(d.fuel) ? n(d.price) : 0 };
  };
  const car = read();
  const fixed = d.priceMode === 'manual' || needsPrice(d.fuel);
  const price = fixed && car.price > 0 ? car.price : carPrice(car);
  const withExtra = state.split?.includeExtra !== false;
  const fuelCt = car.consumption * price;
  const total = ctPerKm(car, withExtra);
  const sample = car.consumption > 0 ? sampleTrip(pid) : null;
  const live = d.fuel === state.car.fuel ? state.price.mode !== 'manual' && state.price.current > 0 : Number(state.price.byFuel?.[d.fuel]) > 0;
  const save = () => {
    const c = read();
    if (!(c.consumption > 0)) { toast('Bitte trage den Verbrauch ein.', 'error'); return; }
    if (fixed && !(c.price > 0)) { toast(`Bitte trage den Preis für ${FUELS[d.fuel].label} ein.`, 'error'); return; }
    attempt(() => setDriverInfo(pid, { car: { name: d.name, ...c, price: c.price || null } })).then((ok) => { if (ok) { carDraft.pid = null; toast('Gespeichert', 'ok'); onSaved?.(); } });
  };
  return h('div', { class: 'stack car-editor' },
    existing && !existing.own ? note(`Das ist bisher das Auto der Gruppe. Wenn du auf „Speichern“ tippst, wird es ${mine ? 'dein Auto' : `das Auto von ${p.name}`}.`) : null,
    field('Name', h('input', { type: 'text', value: d.name, placeholder: 'z. B. VW Golf', disabled: !editable, 'data-focus-key': `car-name-${pid}`, oninput: (e) => { d.name = e.target.value; } })),
    h('div', { class: 'two' },
      field('Kraftstoff', h('select', { disabled: !editable, onchange: (e) => { d.fuel = e.target.value; rerender(); } }, Object.entries(FUELS).map(([k, f]) => h('option', { value: k, selected: k === d.fuel }, f.label)))),
      field('Verbrauch (l/100 km)', num('consumption', 0.1, 'z. B. 6,5', 'Verbrauch in Litern pro 100 km'))),
    h('div', { class: 'field' },
      h('span', { class: 'field-label' }, 'Spritpreis'),
      needsPrice(d.fuel) ? h('span', { class: 'field-hint' }, `Für ${FUELS[d.fuel].label} gibt es keinen automatischen Preis.`)
        : seg([['auto', 'Automatisch'], ['manual', 'Fester Preis']], d.priceMode, (v) => { d.priceMode = v; rerender(); }, { disabled: !editable }),
      fixed
        ? num('price', 0.001, 'z. B. 1,749', 'Fester Spritpreis in Euro pro Liter')
        : h('span', { class: 'field-hint' }, `${FUELS[d.fuel]?.label || 'Sprit'} kostet gerade ${fmtPrice(price)} pro Liter (${live ? 'Tankstellen an eurer Strecke' : 'Preis der Gruppe'}).`)),
    field('Verschleiß (ct/km)', num('extraPerKm', 0.5, '0', 'Verschleiß in Cent pro Kilometer'), withExtra ? 'Für Reifen, Wartung und Wertverlust. Das Feld kann leer bleiben.' : 'Wird in dieser Gruppe nicht abgerechnet (siehe „Aufteilung“ in den Einstellungen).'),
    car.consumption > 0 ? h('div', { class: 'calc-box' },
      h('div', { class: 'calc-title' }, 'So wird gerechnet'),
      h('div', { class: 'calc-grid' },
        h('span', {}, `Sprit: ${dec(car.consumption)} l × ${fmtPrice(price)}/l ÷ 100`), h('strong', {}, `${dec(fuelCt)} ct/km`),
        withExtra ? [h('span', {}, 'Verschleiß'), h('strong', {}, `${dec(car.extraPerKm)} ct/km`)] : null,
        h('span', { class: 'calc-sum' }, 'Pro Kilometer'), h('strong', { class: 'calc-sum' }, `${dec(total)} ct`)),
      sample ? h('p', {}, `Eure Strecke ab ${sample.from}: ${dec(sample.km)} km, etwa ${fmtEuro((sample.km * total) / 100)} pro Fahrt.`) : null) : null,
    editable ? btn('Speichern', { kind: 'primary', full: true, onClick: save }) : null,
    editable && existing?.own && pid !== state.defaultDriver
      ? btn('Eigenes Auto entfernen', { kind: 'plain', full: true, onClick: () => attempt(() => setDriverInfo(pid, { car: null })).then((ok) => { if (ok) { carDraft.pid = null; onSaved?.(); } }) }) : null,
    note('Gilt für diese und alle kommenden Wochen, wenn mit diesem Auto gefahren wird. Abgeschlossene Wochen bleiben, wie sie abgerechnet wurden.'));
}

registerSheet('car', ({ pid }) => {
  const p = personById(pid);
  if (!p) return null;
  const mine = pid === me();
  const main = pid === state.defaultDriver;
  const can = model().canDrive(p);
  return sheet({
    title: mine ? 'Dein Auto' : `Auto von ${p.name}`,
    body: [
      main ? null : list(switchRow({ title: mine ? 'Ich kann fahren' : 'Kann auch fahren', sub: 'Fällt der Fahrer aus, fragt die App nach', checked: can, disabled: !(mine || isAdmin()), onChange: (v) => attempt(() => setDriverInfo(pid, { drives: v })) })),
      can || carOf(p, state) ? carEditor(pid, { onSaved: backSheet }) : note(`Wenn ${mine ? 'du fahren kannst, trägst du hier dein Auto ein' : `${p.name} fahren kann, trägst du hier das Auto ein`}. Damit rechnet die App, sobald ${mine ? 'du fährst' : `${p.name} fährt`}.`),
    ],
  });
});

// ---------- Mitfahrer (Admin) ----------

registerSheet('person', ({ pid }) => {
  const p = personById(pid);
  if (!p) return null;
  const claim = claims().get(pid);
  let name = p.name;
  return sheet({
    tone: 'blue',
    hero: h('div', { class: 'me-hero' }, avatar(pid, 88, { cls: 'white-ring' }), h('div', {}, h('h1', { class: p.name.length > 11 ? 'long' : '' }, p.name), h('p', {}, claim ? 'hat die App' : inGroup() ? 'ohne App, du trägst alles ein' : shortLabel(p.address?.label) || 'Adresse fehlt noch'))),
    body: [
      section(`An welchen Tagen fährt ${p.name}?`, dayButtons(p, true)),
      inGroup() && !claim ? btn(`${p.name} einladen`, { kind: 'primary', full: true, ic: 'share', onClick: () => openSheet('invite-one', { pid }) }) : null,
      list(
        ...planRows(p),
        row({ lead: lead('house'), title: 'Adresse', sub: shortLabel(p.address?.label) || 'fehlt noch', tone: p.address?.label ? null : 'warn', onClick: () => openSheet('address', { pid }) })),
      section('Name und Farbe', h('div', { class: 'name-color' },
        h('input', { type: 'color', value: p.color, 'aria-label': 'Farbe', onchange: (e) => attempt(() => setPersonField(pid, 'color', e.target.value)) }),
        h('input', { type: 'text', value: p.name, 'aria-label': 'Name', 'data-focus-key': `pn-${pid}`, oninput: (e) => { name = e.target.value; }, onchange: () => name.trim() !== p.name && attempt(() => setPersonField(pid, 'name', name.trim() || p.name, `Name: ${p.name} → ${name.trim()}`)) }))),
      pid !== state.defaultDriver ? btn('Aus der Gruppe entfernen', {
        kind: 'danger', full: true, ic: 'trash-2',
        onClick: () => { if (confirm(`${p.name} entfernen? Vergangene Fahrten bleiben in der Abrechnung, ab heute fährt ${p.name} nicht mehr mit.`)) attempt(() => { removePerson(pid); backSheet(); }); },
      }) : null,
    ],
  });
});

const add = { name: '' };
registerSheet('add-person', () => {
  const save = () => {
    const name = add.name.trim();
    if (!name) { toast('Bitte trage einen Namen ein.', 'error'); return; }
    attempt(() => { addPerson(name); add.name = ''; toast(`${name} ist dabei.`, 'ok'); backSheet(); });
  };
  return sheet({
    title: 'Wer fährt noch mit?', sub: 'Die Person braucht keine App. Du trägst alles für sie ein und kannst sie später einladen.',
    body: h('form', { onsubmit: (e) => { e.preventDefault(); save(); } },
      field('Name', h('input', { type: 'text', value: add.name, placeholder: 'z. B. Tom', autocomplete: 'off', 'data-focus-key': 'add-name', 'data-autofocus': '', oninput: (e) => { add.name = e.target.value; } }))),
    foot: btn('Hinzufügen', { kind: 'primary', full: true, onClick: save }),
  });
});
onLeave(['add-person'], () => { add.name = ''; });

// ---------- Einladen ----------

registerSheet('invite', () => {
  const link = inviteLink();
  const code = inviteCode();
  const open = persons().filter((p) => isActive(p) && isPlaceholder(p.id));
  return sheet({
    tone: 'blue', title: 'Steig ein!', sub: groupName(),
    hero: [landscape({ trees: false }), h('div', { class: 'invite' },
      qrCode(link, { onReady: rerender }),
      h('button', { type: 'button', class: 'code', 'aria-label': `Code ${code || ''} kopieren`, onclick: () => code && copyText(code, 'Code kopiert') }, code || '…'),
      h('p', {}, 'Einfach den QR-Code scannen oder den Code in der App eingeben.'),
      btn('Link schicken', { kind: 'yellow', full: true, ic: 'share', disabled: !link, onClick: () => shareText({ title: 'Spritfair', text: `Komm in unsere Fahrgemeinschaft „${groupName()}“! Dein Code: ${code}`, url: link }) }))],
    body: [
      open.length ? section('Persönlich einladen', list(...open.map((p) => row({ lead: avatar(p.id, 44, { markApp: true }), title: p.name, sub: 'noch ohne App', onClick: () => openSheet('invite-one', { pid: p.id }) })))) : null,
      list(row({ lead: lead('user-plus'), title: 'Jemand hat keine App?', sub: 'Trage die Person einfach selbst ein', onClick: () => openSheet('add-person') })),
      btn('Neuen Code erstellen', { kind: 'plain', full: true, onClick: () => { if (confirm('Neuen Link und Code erstellen? Die alten funktionieren dann nicht mehr.')) attempt(renewInvite); } }),
    ],
  });
});

registerSheet('invite-one', ({ pid }) => {
  const p = personById(pid);
  if (!p || claims().get(pid)) return null;
  const link = inviteLink(pid);
  return sheet({
    tone: 'blue', title: `${p.name}, steig ein!`, sub: groupName(),
    hero: [landscape({ trees: false }), h('div', { class: 'invite' },
      qrCode(link, { onReady: rerender }),
      h('p', {}, `Dieser Link ist nur für ${p.name}. Nach dem Öffnen reicht eine kurze Bestätigung.`),
      btn('Link schicken', { kind: 'yellow', full: true, ic: 'share', disabled: !link, onClick: () => shareText({ title: 'Spritfair', text: `Hi ${p.name}, hier ist dein Platz in „${groupName()}“:`, url: link }) }),
      btn('Link kopieren', { kind: 'glass', full: true, ic: 'copy', disabled: !link, onClick: () => copyText(link, 'Link kopiert') }))],
  });
});
