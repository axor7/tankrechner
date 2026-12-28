// Alle Änderungen an einer Stelle: prüft die Rechte, speichert im eigenen Profil (Mitfahrer)
// oder in den gemeinsamen Daten (Admin) und schreibt ins Änderungsprotokoll.
import { state, update, model, personById, todayIso, uid, weekSnap, onBeforeChange, COLORS } from './state.js';
import { inGroup, isAdmin, myPersonId, updateProfile, log, saveAccountData, accountData, claims, dataReady } from './account.js';
import { withPlanVersion, planFor, planOn, absenceOn, driverAt, mergePersons, paymentStates, withBefore } from './model.js';
import { mondayOf, addDays, isoWeek, DIRECTIONS } from './calc.js';
import { switched } from './holidays.js';
import { fmtDate } from './ui.js';
import { applyPriceMode } from './fuel.js';

const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const nameOf = (pid) => personById(pid)?.name || '?';
const dayText = (date) => fmtDate(date, { weekday: true }) + date.slice(0, 4);

/** Wer bin ich? In der Fahrgemeinschaft die beanspruchte Person, sonst die auf diesem Gerät gewählte. */
export function me() {
  const id = inGroup() ? myPersonId() : state.ui.me || state.defaultDriver;
  return id && personById(id) ? id : null;
}

const isMe = (pid) => inGroup() && pid === myPersonId();
const deny = () => { throw new Error('Das darf nur ein Admin ändern.'); };

/** Beginn dieser Woche (ms) – für Angaben, die sich merken, was in der Vorwoche galt. */
const weekStart = () => new Date(`${mondayOf(todayIso())}T00:00:00`).getTime();

/** Literpreis prüfen: Ein Tippfehler (175 statt 1,75) verfälscht sonst die Abrechnung der ganzen Gruppe. null: kein Preis. */
export function checkedPrice(value) {
  if (value == null || value === '') return null;
  const v = Number(value);
  if (!(v >= 0.5 && v <= 4)) throw new Error('Bitte den Preis pro Liter prüfen, z. B. 1,75 €.');
  return v;
}

/** Selbst angelegte Person eines Mitfahrers in die gemeinsamen Daten übernehmen (damit der Admin sie bearbeiten kann). */
function sharedPerson(s, pid) {
  let p = s.persons.find((x) => x.id === pid);
  if (!p) {
    const m = personById(pid);
    p = { id: pid, name: m?.name || 'Neu', color: m?.color || COLORS[5], plan: [] };
    s.persons.push(p);
  }
  return p;
}

// ---------- Tage ----------

/** An einem Tag an-/abmelden: patch = { hin?: bool, rueck?: bool } */
export function setDay(pid, date, patch) {
  const at = Date.now();
  const what = Object.entries(patch).map(([dir, v]) => `${dir === 'hin' ? 'Hin' : 'Zurück'}: ${v ? 'ja' : 'nein'}`).join(', ');
  if (isMe(pid)) {
    updateProfile((d) => { d.days ||= {}; d.days[date] = { ...(d.days[date] || {}), ...patch, at }; });
  } else if (isAdmin()) {
    update((s) => { const day = (s.days[date] ||= {}); day.people ||= {}; day.people[pid] = { ...(day.people[pid] || {}), ...patch, at }; });
  } else deny();
  log(`${nameOf(pid)} am ${dayText(date)}: ${what}`);
}

/** Admin: Tag frei (z. B. Feiertag) */
export function setDayOff(date, off) {
  if (!isAdmin()) deny();
  update((s) => { const day = (s.days[date] ||= {}); if (off) day.off = true; else delete day.off; });
  log(`${dayText(date)} ${off ? 'als freier Tag markiert (keine Fahrt)' : 'wieder als Fahrtag'}`);
}

/** Admin: anderer Fahrer an einem Tag. pid null: wieder wie im Fahrer-Plan. */
export function setDriver(date, dir, pid) {
  if (!isAdmin()) deny();
  update((s) => {
    const day = (s.days[date] ||= {});
    day.driver ||= {};
    if (pid && pid !== driverAt(s, date)) day.driver[dir] = pid; else delete day.driver[dir];
  });
  log(`Fahrer am ${dayText(date)} (${dir === 'hin' ? 'Hin' : 'Zurück'}): ${pid ? nameOf(pid) : 'wie geplant'}`);
}

// ---------- Regelplan ----------

const planText = (hin, rueck) => {
  const f = (a) => a.map((v, i) => (v ? WD[i] : null)).filter(Boolean).join(', ') || '–';
  return f(hin) === f(rueck) ? f(hin) : `hin ${f(hin)} · zurück ${f(rueck)}`;
};

const RHYTHM_TEXT = (r = {}) => (r.mode === 'flex' ? 'nach Absprache'
  : r.mode === 'weeks' ? (r.weeks?.length ? `${r.weeks.length} ausgewählte Wochen` : `jede ${r.every || 2}. Woche`) : 'jede Woche');

/** Regelplan (Rhythmus) ändern – gilt ab heute, frühere Tage bleiben unverändert. rhythm: { mode, every, anchor, weeks } */
export function setPlan(pid, hin, rueck, rhythm = {}) {
  const from = todayIso();
  const at = Date.now();
  if (isMe(pid)) {
    updateProfile((d) => { d.plan = withPlanVersion(d.plan, from, hin, rueck, at, rhythm); });
  } else if (isAdmin()) {
    update((s) => { const p = sharedPerson(s, pid); p.plan = withPlanVersion(p.plan, from, hin, rueck, at, rhythm); });
  } else deny();
  log(`Rhythmus von ${nameOf(pid)} ab ${fmtDate(from)}: ${RHYTHM_TEXT(rhythm)}${rhythm.mode === 'flex' ? '' : `, ${planText(hin, rueck)}`}`);
}

// ---------- Abwesenheit ----------

const ABS_TEXT = { vacation: 'Urlaub', other: 'abwesend' };
const span = (from, until) => (until && until !== from ? `${fmtDate(from)} – ${fmtDate(until)}${until.slice(0, 4)}` : `${fmtDate(from)}${from.slice(0, 4)}`);

/** Abwesenheit eintragen: an diesen Tagen fährt die Person nicht (zahlt nichts); ist sie Fahrer, fallen ihre Fahrten aus. */
export function addAbsence(pid, { from, until, reason = 'vacation' }) {
  if (!from) throw new Error('Bitte angeben, ab wann.');
  if (until && until < from) throw new Error('„Bis“ liegt vor „von“.');
  const a = { id: uid(), from, until: until || from, reason: ABS_TEXT[reason] ? reason : 'other', at: Date.now() };
  if (isMe(pid)) updateProfile((d) => { d.absences = [...(d.absences || []), a]; });
  else if (isAdmin()) update((s) => { const p = sharedPerson(s, pid); p.absences = [...(p.absences || []), a]; });
  else deny();
  log(`${nameOf(pid)}: ${ABS_TEXT[reason] || 'abwesend'} ${span(a.from, a.until)}`);
  return a;
}

/** Abwesenheit löschen (nur dort, wo sie eingetragen wurde). */
export function removeAbsence(pid, id) {
  const p = personById(pid);
  const a = (p?.absences || []).find((x) => x.id === id);
  if (!a) return;
  if (a.src === 'profile' && isMe(pid)) updateProfile((d) => { d.absences = (d.absences || []).filter((x) => x.id !== id); });
  else if (a.src !== 'profile' && isAdmin()) update((s) => { const sp = sharedPerson(s, pid); sp.absences = (sp.absences || []).filter((x) => x.id !== id); });
  else deny();
  log(`${nameOf(pid)}: Abwesenheit ${span(a.from, a.until)} gelöscht`);
}

// ---------- Vertretung: „Ich fahre“ ----------

/** Als Fahrer einspringen (oder zurückziehen): an diesen Tagen fahre ich (und fahre damit auch mit). */
export function volunteerDrive(pid, dates, on = true) {
  const at = Date.now();
  const dirs = model().dirs;
  if (isMe(pid)) {
    updateProfile((d) => {
      d.drive ||= {};
      for (const date of dates) {
        if (on) d.drive[date] = { ...Object.fromEntries(dirs.map((dir) => [dir, true])), at };
        else delete d.drive[date];
      }
    });
  } else if (isAdmin()) {
    update((s) => {
      for (const date of dates) {
        const day = (s.days[date] ||= {});
        day.driver ||= {};
        day.people ||= {};
        for (const dir of dirs) { if (on) day.driver[dir] = pid; else delete day.driver[dir]; }
        if (on) day.people[pid] = { ...(day.people[pid] || {}), ...Object.fromEntries(dirs.map((dir) => [dir, true])), at };
        else delete day.people[pid]; // wieder wie im Rhythmus
      }
    });
  } else deny();
  log(`${nameOf(pid)} ${on ? 'fährt' : 'fährt doch nicht'} als Fahrer: ${dates.map((d) => fmtDate(d)).join(', ')}`);
}

/** „Doch nicht fahren“: Zusage für diesen Tag zurücknehmen. Hat mich ein Admin eingetragen, kann ich als Mitfahrer nur ganz absagen. */
export function stopDriving(pid, date) {
  const info = model().dayInfo(date);
  const dirs = model().dirs.filter((dir) => info.driver[dir] === pid);
  if (!inGroup() || dirs.some((dir) => info.substitute[dir])) volunteerDrive(pid, [date], false);
  else if (isAdmin()) for (const dir of dirs) setDriver(date, dir, null);
  else setDay(pid, date, Object.fromEntries(dirs.map((dir) => [dir, false])));
}

/**
 * Kann fahren (für Vertretungen) + eigenes Auto.
 * car: { name, consumption, fuel, extraPerKm (ct/km), price (fester €/l oder null = automatisch) } oder null
 * Das Auto des Hauptfahrers ist zugleich das Auto der Gruppe (für alle ohne eigenes Auto und die Tankstellen-Preise).
 */
export function setDriverInfo(pid, { drives, car } = {}) {
  const at = Date.now();
  const clean = car && Number(car.consumption) > 0 ? {
    name: String(car.name || '').trim() || null,
    consumption: Number(car.consumption),
    fuel: car.fuel || state.car.fuel,
    extraPerKm: Number(car.extraPerKm) > 0 ? Number(car.extraPerKm) : 0,
    price: checkedPrice(car.price),
  } : null;
  const patch = (o) => {
    if (drives !== undefined) o.drives = { value: !!drives, at };
    if (car !== undefined) o.car = clean ? { ...clean, at } : { consumption: 0, at };
  };
  if (isMe(pid)) updateProfile((d) => { const old = d.car; patch(d); if (car !== undefined) d.car = withBefore(old, d.car, weekStart()); });
  else if (isAdmin()) update((s) => patch(sharedPerson(s, pid)));
  else deny();
  // Hauptfahrer: Auto der Gruppe mitziehen (Ersatz für Fahrer ohne eigenes Auto, Kraftstoff für die Tankstellen-Preise)
  if (clean && pid === state.defaultDriver && isAdmin()) {
    update((s) => {
      s.car = { ...s.car, consumption: clean.consumption, fuel: clean.fuel, extraPerKm: clean.extraPerKm };
      s.setupCar = true;
      applyPriceMode(s);
    });
  }
  if (pid === me() && clean) saveAccountData({ car: { ...accountData().car, ...clean } });
  if (drives !== undefined) log(`${nameOf(pid)} ${drives ? 'kann fahren' : 'fährt nicht selbst'}`);
  if (clean) log(`Auto von ${nameOf(pid)}: ${clean.name ? `${clean.name}, ` : ''}${String(clean.consumption).replace('.', ',')} l/100 km${clean.extraPerKm ? `, ${String(clean.extraPerKm).replace('.', ',')} ct/km` : ''}${clean.price ? `, ${clean.price.toFixed(3).replace('.', ',')} €/l` : ''}`);
}

/** Fahrer-Plan (wer fährt normalerweise) – gilt ab heute. plan: { id } | { mode: 'weekday', ids } | { mode: 'rotate', ids, anchor } */
export function setDriverPlan(plan) {
  if (!isAdmin()) deny();
  const today = todayIso();
  update((s) => {
    s.drivers ||= [];
    if (!s.drivers.length && s.defaultDriver) s.drivers.push({ from: '0000-01-01', id: s.defaultDriver, at: 0 });
    const v = { from: today, at: Date.now(), ...plan };
    if (plan.mode === 'rotate') v.anchor = plan.anchor || mondayOf(today);
    s.drivers = [...s.drivers.filter((x) => x.from !== today), v];
    if (plan.id) s.defaultDriver = plan.id;
    else if (plan.ids?.length && !plan.ids.includes(s.defaultDriver)) s.defaultDriver = plan.ids.find(Boolean);
  });
  const text = plan.mode === 'weekday' ? `je Wochentag (${plan.ids.map((id, i) => (id ? `${WD[i]} ${nameOf(id)}` : null)).filter(Boolean).join(', ')})`
    : plan.mode === 'rotate' ? `wochenweise abwechselnd: ${plan.ids.map(nameOf).join(' → ')}` : nameOf(plan.id);
  log(`Fahrer ab ${fmtDate(today)}: ${text}`);
}

// ---------- Fahrfreie Zeiten der Gruppe ----------

export function addOffPeriod({ from, until, name }) {
  if (!isAdmin()) deny();
  if (!from) throw new Error('Bitte angeben, ab wann.');
  if (until && until < from) throw new Error('„Bis“ liegt vor „von“.');
  const x = { id: uid(), from, until: until || from, name: name?.trim() || 'Fahrfrei', at: Date.now() };
  update((s) => { s.offPeriods = [...(s.offPeriods || []), x]; });
  log(`Fahrfrei: ${x.name} ${span(x.from, x.until)}`);
}

export function removeOffPeriod(id) {
  if (!isAdmin()) deny();
  const x = (state.offPeriods || []).find((p) => p.id === id);
  update((s) => { s.offPeriods = (s.offPeriods || []).filter((p) => p.id !== id); });
  if (x) log(`Fahrfrei gelöscht: ${x.name} ${span(x.from, x.until)}`);
}

/** Schulferien bzw. Feiertage ein-/ausschalten – gilt ab heute (nicht rückwirkend). kind: 'school' | 'public' */
export function setFreeDays(kind, enabled) {
  if (!isAdmin()) deny();
  const today = todayIso();
  update((s) => {
    const hol = s.holidays || {};
    s.holidays = kind === 'public' ? { ...hol, public: switched(hol.public, enabled, today) } : switched(hol, enabled, today);
  });
  log(`${kind === 'public' ? 'Feiertage' : 'Schulferien'} ${enabled ? 'fahrfrei' : 'wieder normale Fahrtage'}`);
}

// ---------- Profil-Angaben ----------

export function setAddress(pid, addr) {
  const value = addr ? { label: addr.label, lat: addr.lat, lng: addr.lng, at: Date.now() } : { label: '', lat: null, lng: null, at: Date.now() };
  if (isMe(pid)) updateProfile((d) => { d.address = withBefore(d.address, value, weekStart()); });
  else if (isAdmin()) update((s) => { sharedPerson(s, pid).address = value; });
  else deny();
  if (pid === me() && addr?.lat != null) saveAccountData({ address: addr }); // geht in jede neue Gruppe mit
  log(`Adresse von ${nameOf(pid)}: ${addr?.label || 'entfernt'}`);
}

export function setPaypal(pid, name) {
  const at = Date.now();
  if (isMe(pid)) updateProfile((d) => { d.paypal = { name, at }; });
  else if (isAdmin()) update((s) => { const p = sharedPerson(s, pid); p.paypal = name; p.paypalAt = at; });
  else deny();
  if (pid === me()) saveAccountData({ paypal: name || null });
  log(`PayPal von ${nameOf(pid)} ${name ? 'hinterlegt' : 'entfernt'}`);
}

export function setMyName(name) {
  const pid = me();
  if (isMe(pid) && pid.startsWith('u:')) updateProfile((d) => { d.name = name; });
  else if (isAdmin()) update(() => { const p = state.persons.find((x) => x.id === pid); if (p) p.name = name; });
  saveAccountData({ name });
}

/** Auto der Gruppe (Admin) – merkt sich Verbrauch, Kraftstoff und Preis auch im Konto (für neue Gruppen). */
export function setGroupCar({ consumption, fuel, price: entered }) {
  if (!isAdmin()) deny();
  const price = checkedPrice(entered);
  update((s) => {
    if (consumption != null) s.car.consumption = consumption;
    if (fuel) s.car.fuel = fuel;
    if (price != null) s.price.manual = price;
    s.setupCar = true;
  });
  log(`Auto: ${String(state.car.consumption).replace('.', ',')} l/100 km`);
  if (me() === state.defaultDriver) saveAccountData({ car: { ...accountData().car, consumption: Number(state.car.consumption), fuel: state.car.fuel, ...(price != null ? { price } : {}) } });
}

/**
 * Nach dem Beitreten: meine Angaben aus dem Konto übernehmen, wo in der Gruppe noch nichts steht
 * (Abholadresse, PayPal) – so muss man sie nicht in jeder Gruppe neu eintragen.
 */
export function applyAccountDefaults() {
  const pid = me();
  const p = personById(pid);
  if (!p) return;
  const acc = accountData();
  if (acc.address?.lat != null && !p.address?.lat) setAddress(pid, acc.address);
  if (acc.paypal && !p.paypal) setPaypal(pid, acc.paypal);
}

// ---------- Zahlungen ----------

/** Wer bestätigt eine Zahlung, die ein Admin für sich selbst meldet? Ohne Fahrgemeinschaft oder ohne Konto des Empfängers niemand: Sie gilt sofort. */
const needsConfirm = (d) => inGroup() && (!isAdmin() || claims().has(d.to));
const euro = (v) => v.toFixed(2).replace('.', ',');

/**
 * Als bezahlt melden bzw. zurücknehmen. items: [{ key, from, to, week, amount, due?, settle?, reported? }] (aus withPayments)
 * Eingetragen wird die Summe für die Woche (settle), nicht nur der letzte Rest.
 */
export function markPaid(items, paid = true, via = null) {
  const at = Date.now();
  const mine = me();
  const states = paymentStates(state.payments, state.profiles);
  const entry = (d) => {
    const own = d.from === mine && needsConfirm(d);
    return {
      ...(paid ? { amount: d.settle ?? d.amount, ...(via ? { via } : {}) } : { revoked: true }), at, by: nameOf(mine),
      ...(d.from !== mine || own ? { pid: mine } : {}),
      ...(own && isAdmin() ? { confirmed: states[d.key]?.confirmed || 0 } : {}), // sein Eintrag ersetzt den der Bestätigung
    };
  };
  if (isAdmin()) {
    const entries = items.map((d) => [d.key, entry(d)]);
    update((s) => { for (const [key, e] of entries) s.payments[key] = e; });
  } else if (items.every((d) => d.from === mine || d.to === mine)) {
    updateProfile((p) => { p.paid ||= {}; for (const d of items) p.paid[d.key] = entry(d); });
  } else deny();
  const sum = euro(items.reduce((a, d) => a + ((paid ? d.due : d.reported) ?? d.amount), 0));
  const who = [...new Set(items.map((d) => nameOf(d.from)))].join(', ');
  const reported = paid && items.every((d) => d.from === mine && needsConfirm(d));
  const VIA = { cash: 'bar', paypal: 'PayPal', bank: 'Überweisung' };
  log(paid ? `${who}: ${sum} € ${reported ? 'als bezahlt gemeldet' : 'als bezahlt markiert'}${via ? ` (${VIA[via] || via})` : ''} (${items.length} ${items.length === 1 ? 'Woche' : 'Wochen'})` : `${who}: „bezahlt“ zurückgenommen (${sum} €)`);
  return reported; // true: wartet noch auf Bestätigung
}

/** Darf ich diese bestätigte Zahlung zurücknehmen? Der Empfänger immer, ein Admin nicht bei seiner eigenen (außer der Empfänger hat kein Konto). */
export const canUndo = (d) => d.to === me() || (isAdmin() && (d.from !== me() || !needsConfirm(d)));

/** Empfänger (oder Admin für jemand ohne Konto): gemeldete Zahlung bestätigen oder ablehnen. items aus toConfirm – es zählt der gemeldete Betrag. */
export function confirmPayment(items, ok) {
  const at = Date.now();
  const mine = me();
  const entry = (d) => ({
    ...(ok ? { amount: d.pending.amount, ...(d.pending.via ? { via: d.pending.via } : {}) } : { rejected: true, confirmed: d.pending.confirmed || 0 }),
    at, by: nameOf(mine), ...(d.from !== mine ? { pid: mine } : {}),
  });
  if (items.every((d) => d.to === mine) && !isAdmin()) {
    updateProfile((p) => { p.paid ||= {}; for (const d of items) p.paid[d.key] = entry(d); });
  } else if (isAdmin()) {
    update((s) => { for (const d of items) s.payments[d.key] = entry(d); });
  } else deny();
  const sum = euro(items.reduce((a, d) => a + d.amount, 0));
  log(`${nameOf(items[0].from)} → ${nameOf(items[0].to)}: ${sum} € ${ok ? 'Zahlung bestätigt' : 'Zahlung nicht erhalten'}`);
}

// ---------- Admin: Mitfahrer & Einstellungen ----------

/** Neuen Platz anlegen. Rhythmus wie der Fahrer (sonst Mo–Fr), gilt ab heute – ändern geht jederzeit. */
export function addPerson(name) {
  if (!isAdmin()) deny();
  const today = todayIso();
  const drv = planFor(personById(state.defaultDriver), today);
  const has = drv.hin.some(Boolean) || drv.rueck.some(Boolean);
  const week = (arr) => (has ? [...arr] : [true, true, true, true, true, false, false]);
  const id = uid();
  update((s) => {
    const used = new Set(model().persons.map((p) => p.color));
    s.persons.push({ id, name, color: COLORS.find((c) => !used.has(c)) || COLORS[s.persons.length % COLORS.length], plan: withPlanVersion([], today, week(drv.hin), week(drv.rueck)) });
  });
  log(`Platz „${name}“ angelegt`);
  return id;
}

export function setPersonField(pid, field, value, text) {
  if (!isAdmin()) deny();
  update((s) => { sharedPerson(s, pid)[field] = value; });
  if (text) log(text);
}

/** Löschen: Wer schon mitgefahren ist, wird nur archiviert (ab heute keine Fahrten mehr), damit alte Wochen gleich bleiben. */
export function removePerson(pid) {
  if (!isAdmin()) deny();
  const name = nameOf(pid);
  const m = model();
  const start = m.startDate();
  const today = todayIso();
  let rodeBefore = false;
  if (start) for (let d = start; d < today && !rodeBefore; d = addDays(d, 1)) rodeBefore = DIRECTIONS.some((dir) => m.rides(pid, d, dir));
  update((s) => {
    if (rodeBefore) {
      const p = sharedPerson(s, pid);
      p.archived = true;
      p.archivedFrom = today;
      p.plan = withPlanVersion(p.plan, today, Array(7).fill(false), Array(7).fill(false));
      // künftige Einzel-Anmeldungen entfernen
      for (const [date, day] of Object.entries(s.days)) if (date >= today && day.people) delete day.people[pid];
    } else {
      s.persons = s.persons.filter((x) => x.id !== pid);
      for (const day of Object.values(s.days)) {
        if (day.people) delete day.people[pid];
        for (const dir of DIRECTIONS) if (day.driver?.[dir] === pid) delete day.driver[dir];
      }
    }
    // Wer schon mitgefahren ist, behält seinen Platz in der Reihenfolge: sonst änderte sich die Route der laufenden Woche rückwirkend
    if (!rodeBefore) {
      s.order = (s.order || []).filter((x) => x !== pid);
      s.optimizedOrder = (s.optimizedOrder || []).filter((x) => x !== pid);
    }
  });
  log(rodeBefore ? `Mitfahrer „${name}“ entfernt (vergangene Fahrten bleiben in der Abrechnung)` : `Mitfahrer „${name}“ gelöscht`);
}

/** Fahrer (Auto) wechseln – gilt ab heute, vergangene Fahrten behalten ihren Fahrer. */
export function setDefaultDriver(pid) {
  if (!isAdmin()) deny();
  const today = todayIso();
  update((s) => {
    s.drivers ||= [];
    if (!s.drivers.length && s.defaultDriver) s.drivers.push({ from: '0000-01-01', id: s.defaultDriver, at: 0 });
    s.drivers = [...s.drivers.filter((v) => v.from !== today), { from: today, id: pid, at: Date.now() }];
    s.defaultDriver = pid;
  });
  log(`Fahrer ist ab ${fmtDate(today)} ${nameOf(pid)}`);
}

/**
 * Ganze Woche auf einmal: mode = 'plan' (wie im Regelplan), 'all' (an allen Fahrtagen), 'none' (gar nicht).
 * Admin für alle, Mitfahrer nur für sich.
 */
/** Wer fährt in dieser Woche an welchem Tag – je nach Modus 'plan' | 'all' | 'none'. */
export function weekPattern(pid, monday, mode) {
  const m = model();
  const out = {};
  for (let k = 0; k < 7; k++) {
    const date = addDays(monday, k);
    const plan = planOn(personById(pid), date);
    const patch = {};
    for (const dir of m.dirs) {
      if (mode === 'none') patch[dir] = false;
      else if (mode === 'plan') patch[dir] = !!plan[dir][k] && !m.holiday(date) && !absenceOn(personById(pid), date); // fahrfrei oder abwesend: keine Fahrt
      else if (pid === state.defaultDriver) patch[dir] = k < 5 || !!plan[dir][k];
      // „ganze Woche“: an allen Tagen, an denen gefahren wird (Mo–Fr bzw. wenn der Fahrer fährt)
      else patch[dir] = (k < 5 && !m.dayInfo(date).off) || !!m.dayInfo(date).driver[dir];
    }
    out[date] = patch;
  }
  return out;
}

/** Eine ganze Woche für eine Person festlegen (Schalter an der KW im Kalender). */
export function setWeek(pid, monday, mode) {
  const at = Date.now();
  const entries = {};
  for (const [date, patch] of Object.entries(weekPattern(pid, monday, mode))) entries[date] = { ...patch, at };
  if (isMe(pid)) {
    updateProfile((d) => { d.days ||= {}; for (const [date, e] of Object.entries(entries)) d.days[date] = e; });
  } else if (isAdmin()) {
    update((s) => { for (const [date, e] of Object.entries(entries)) { const day = (s.days[date] ||= {}); day.people ||= {}; day.people[pid] = e; } });
  } else deny();
  const text = { plan: 'nach Regelplan', all: 'fährt die ganze Woche mit', none: 'fährt diese Woche nicht mit' }[mode];
  log(`${nameOf(pid)} in KW ${isoWeek(monday).week}: ${text}`);
}

// ---------- Umleitungen (Admin) ----------

const DIR_TEXT = { hin: 'Hinfahrt', rueck: 'Rückfahrt', both: 'Hin- und Rückfahrt' };
const shortDate = (iso) => fmtDate(iso) + iso.slice(0, 4);
const hitsDir = (d, dir) => d.dir === dir || d.dir === 'both' || dir === 'both';
const snapDetours = (list) => list.filter((d) => d?.lat != null && d.use !== false)
  .map(({ id, dir, lat, lng, bearing, place, from, until, kind }) => ({ id, dir, lat, lng, bearing, place, from, until, ...(kind ? { kind } : {}) }));
const isWaypoint = (d) => d?.kind === 'via';

/** Umleitungen gelten nach Datum – auch in abgeschlossenen Wochen (rückwirkend ist hier gewollt). */
function syncFrozen(s) {
  for (const w of Object.values(s.weeks || {})) if (w?.snap) w.snap.detours = snapDetours(s.detours || []);
}

function checkDates(from, until) {
  if (!from) throw new Error('Bitte „gilt ab“ angeben.');
  if (until && until < from) throw new Error('„Gilt bis“ liegt vor „gilt ab“.');
}

/**
 * Ausweichroute übernehmen: gilt von `from` (auch rückwirkend) bis `until` (null = ohne Enddatum).
 * Andere Umleitungen dieser Richtung im selben Zeitraum werden ersetzt (davor bleiben sie, wie sie waren).
 */
export function applyDetour({ dir = 'rueck', lat, lng, bearing = null, place, label, note = '', from, until = null, expectedUntil = null }) {
  if (!isAdmin()) deny();
  checkDates(from, until);
  const d = { id: uid(), dir, lat, lng, bearing, place: place || 'Umleitung', label: label || place || '', note, from, until: until || null, expectedUntil: expectedUntil || until || null, use: true, at: Date.now(), by: nameOf(me()) };
  update((s) => {
    const keep = [];
    for (const x of s.detours || []) {
      if (x.use === false) continue; // alte Varianten aufräumen
      if (isWaypoint(x)) { keep.push(x); continue; } // eigene Wegpunkte bleiben
      const overlaps = hitsDir(x, dir) && (!x.until || x.until >= from) && (!until || !x.from || x.from <= until);
      if (!overlaps) keep.push(x);
      else if (x.from && x.from < from) keep.push({ ...x, until: addDays(from, -1) });
    }
    s.detours = [...keep, d];
    syncFrozen(s);
  });
  log(`Umleitung ${DIR_TEXT[dir]} über ${d.place}: ab ${shortDate(from)}${until ? ` bis ${shortDate(until)}` : ' ohne Enddatum'}`);
  return d;
}

/** Zeitraum einer Umleitung ändern (auch rückwirkend); until = null: ohne Enddatum. */
export function setDetourDates(id, { from, until }) {
  if (!isAdmin()) deny();
  const d = (state.detours || []).find((x) => x.id === id);
  if (!d) return;
  checkDates(from, until);
  update((s) => { Object.assign(s.detours.find((x) => x.id === id), { from, until: until || null }, until ? { expectedUntil: until } : {}); syncFrozen(s); });
  log(`Umleitung über ${d.place}: ab ${shortDate(from)}${until ? ` bis ${shortDate(until)}` : ' ohne Enddatum'}`);
}

/** Umleitung bzw. Wegpunkt ganz löschen – auch für die Tage, an denen sie schon galt. */
export function deleteDetour(id) {
  if (!isAdmin()) deny();
  const d = (state.detours || []).find((x) => x.id === id);
  if (!d) return;
  update((s) => { s.detours = s.detours.filter((x) => x.id !== id); syncFrozen(s); });
  log(isWaypoint(d) ? `Wegpunkt ${DIR_TEXT[d.dir]} über ${d.place} gelöscht` : `Umleitung über ${d.place} gelöscht`);
}

// ---------- Eigener Weg: „hier lang fahren“ (Admin) ----------

const wpWhen = (from, until) => (from && until && from === until ? `nur am ${shortDate(from)}` : `ab ${shortDate(from)}${until ? ` bis ${shortDate(until)}` : ''}`);

/**
 * Wegpunkt setzen: Die Route führt über diesen Punkt (z. B. Nebenstraße statt B 88).
 * Allgemein (from = heute, until = null) oder nur für eine Fahrt (from = until = Datum, auch rückwirkend).
 * Wird wie eine Umleitung zwischen die passenden Halte eingefügt und abgerechnet; mehrere Wegpunkte sind möglich.
 */
export function addWaypoint({ dir, lat, lng, bearing = null, place, from, until = null }) {
  if (!isAdmin()) deny();
  checkDates(from, until);
  const d = { id: uid(), kind: 'via', dir, lat, lng, bearing, place: place || 'Wegpunkt', from, until: until || null, use: true, at: Date.now(), by: nameOf(me()) };
  update((s) => { s.detours = [...(s.detours || []), d]; syncFrozen(s); });
  log(`${DIR_TEXT[dir]} über ${d.place}: ${wpWhen(from, until)}`);
  return d;
}

/** Wegpunkt verschieben (gilt für seinen ganzen Zeitraum). */
export function moveWaypoint(id, { lat, lng, place }) {
  if (!isAdmin()) deny();
  const d = (state.detours || []).find((x) => x.id === id);
  if (!d) return;
  update((s) => { Object.assign(s.detours.find((x) => x.id === id), { lat, lng, bearing: null, ...(place ? { place } : {}) }); syncFrozen(s); });
  log(`Wegpunkt ${DIR_TEXT[d.dir]} verschoben: über ${place || d.place}`);
}

/** Allgemeinen Wegpunkt an einem Tag aussetzen (der Zeitraum wird an diesem Tag geteilt). */
export function skipWaypointOn(id, date) {
  if (!isAdmin()) deny();
  const d = (state.detours || []).find((x) => x.id === id);
  if (!d) return;
  update((s) => {
    s.detours = s.detours.flatMap((x) => {
      if (x.id !== id) return [x];
      const parts = [];
      if (!x.from || x.from < date) parts.push({ ...x, until: addDays(date, -1) });
      if (!x.until || x.until > date) parts.push({ ...x, id: x.from && x.from < date ? uid() : x.id, from: addDays(date, 1) });
      return parts;
    });
    syncFrozen(s);
  });
  log(`${DIR_TEXT[d.dir]} über ${d.place}: am ${shortDate(date)} ausgesetzt`);
}

/** Ab heute wieder die normale Strecke (bisherige Tage behalten ihre Umleitung). */
export function normalRouteFromToday(dir) {
  if (!isAdmin()) deny();
  const today = todayIso();
  update((s) => {
    s.detours = (s.detours || []).flatMap((x) => {
      if (isWaypoint(x) || !hitsDir(x, dir) || x.use === false || (x.until && x.until < today)) return [x];
      if ((x.from || today) >= today) return []; // hätte erst ab heute gegolten
      return [{ ...x, until: addDays(today, -1) }];
    });
    syncFrozen(s);
  });
  log(`${DIR_TEXT[dir]}: ab heute wieder die normale Strecke`);
}

/** Admin-Einstellung ändern und protokollieren. */
export function adminSet(fn, text) {
  if (!isAdmin()) deny();
  update(fn);
  if (text) log(text);
}

// ---------- Wochen einfrieren ----------

let freezing = false;
/**
 * Abgeschlossene Wochen mit ihren Werten festhalten (nur Admin) – im Hintergrund und vor jeder Änderung, damit sie nie mehr
 * rückwirkend gilt. Gerechnet wird in der Änderung selbst: Kommt der Serverstand dazwischen, zählt der.
 */
export function freezePastWeeks() {
  if (freezing || !isAdmin() || !dataReady()) return;
  const start = model().startDate();
  if (!start) return;
  const open = (s) => {
    const out = [];
    for (let m = mondayOf(start), end = mondayOf(todayIso()); m < end; m = addDays(m, 7)) if (s.weeks[m]?.snap?.v !== 2) out.push(m);
    return out;
  };
  if (!open(state).length) return;
  freezing = true;
  try {
    update((s) => {
      const persons = mergePersons(s.persons, s.profiles);
      for (const m of open(s)) s.weeks[m] = { snap: weekSnap(s, persons, m) };
    }, { render: false });
  } finally { freezing = false; }
}
onBeforeChange(freezePastWeeks);
