// Offene Beträge: Ausgleichszahlungen je Woche und was davon schon bezahlt ist.
// Reine Funktionen ohne DOM – werden auch getestet.
import { aggregate, settle, tripPeople, DIRECTIONS } from './calc.js';

const cents = (v) => Math.round((Number(v) || 0) * 100);

/** Schlüssel einer Zahlung: Woche (Montag) + wer an wen. */
export const payKey = (week, from, to) => `${week}|${from}|${to}`;

/**
 * Ausgleichszahlungen pro Woche.
 * weeks: state.weeks, opts: Aufteilungsregeln, roundTrip: Rückfahrten mitzählen?, until: nur Fahrten bis zu diesem Tag
 * → [{ key, week, from, to, amount, trips, km, estimated }] – estimated: Kilometer einer Fahrt sind noch geschätzt
 */
export function weeklyDebts(weeks, opts = {}, roundTrip = true, until = '9999-12-31') {
  const dirs = roundTrip ? DIRECTIONS : ['hin'];
  const out = [];
  for (const [week, w] of Object.entries(weeks)) {
    const entries = [];
    for (const [date, d] of Object.entries(w.days)) {
      if (date > until) continue; // geplante Fahrten in der Zukunft sind noch nicht fällig
      for (const dir of dirs) if (d[dir]) entries.push({ trip: d[dir], snap: d[dir].snap || w.snap, date, direction: dir });
    }
    if (!entries.length) continue;
    const agg = aggregate(entries, opts);
    for (const t of settle(agg.persons)) {
      const x = agg.persons[t.from];
      const estimated = agg.trips.some((e) => e.result.estimated && tripPeople(e.trip).has(t.from));
      out.push({ key: payKey(week, t.from, t.to), week, from: t.from, to: t.to, amount: t.amount, trips: x?.trips || 0, km: x?.km || 0, estimated });
    }
  }
  return out.sort((a, b) => a.week.localeCompare(b.week));
}

/**
 * Stand einer Woche aus Sicht des Zahlers. own/other: seine Zahlungen und die in Gegenrichtung (Cent).
 * open: offener Rest – negativ heißt zu viel bezahlt · reported: gemeldet, noch nicht bestätigt · due: noch zu zahlen (ohne Gemeldetes)
 * settle: Summe, die für diese Woche als bezahlt eingetragen wird, wenn sie ausgeglichen ist
 */
function sideOf(d, own, other) {
  const open = cents(d.amount) - own.paid + other.paid;
  const due = open - own.reported;
  return {
    ...d, paid: (own.paid - other.paid) / 100, open: open / 100, reported: own.reported / 100, due: due / 100,
    settle: (cents(d.amount) + other.paid) / 100, paidAt: own.at,
    pending: own.reported ? own.state : null,                             // gemeldet, wartet auf Bestätigung
    rejected: due > 0 && own.state?.state === 'rejected' ? own.state : null, // Empfänger: nicht erhalten
  };
}

/**
 * Verknüpft Schulden mit Zahlungen (payments: bestätigte Summen { [key]: { amount, at } }, states: paymentStates).
 * Auch Zahlungen ohne passende Schuld kommen vor: Hat sich die Woche nach dem Bezahlen geändert, geht nichts verloren.
 * back: dieselbe Woche andersherum gesehen (wer zu viel gezahlt hat, bekommt es zurück).
 */
export function withPayments(debts, payments = {}, states = {}) {
  const rows = [...debts];
  const seen = new Set(debts.flatMap((d) => [d.key, payKey(d.week, d.to, d.from)]));
  for (const key of [...Object.keys(payments), ...Object.keys(states)]) {
    if (seen.has(key)) continue;
    const [week, from, to] = key.split('|');
    rows.push({ key, week, from, to, amount: 0, trips: 0, km: 0, estimated: false });
    seen.add(key).add(payKey(week, to, from));
  }
  const paidOn = (key) => {
    const paid = cents(payments[key]?.amount);
    const state = states[key];
    return { paid, state, at: payments[key]?.at || null, reported: state?.state === 'pending' ? cents(state.amount) - paid : 0 };
  };
  return rows.map((d) => {
    const turned = { ...d, key: payKey(d.week, d.to, d.from), from: d.to, to: d.from, amount: -d.amount };
    const own = paidOn(d.key);
    const other = paidOn(turned.key);
    return { ...sideOf(d, own, other), back: sideOf(turned, other, own) };
  }).sort((a, b) => a.week.localeCompare(b.week));
}

const SMALL = 1; // € – kleinere Guthaben zahlt niemand zurück, sie werden mit der nächsten Woche verrechnet
const sum = (items, field) => items.reduce((a, d) => a + cents(d[field]), 0) / 100;

/**
 * Nach Paaren gruppieren (wer → an wen), nur mit offenen Beträgen. Was jemand zu viel bezahlt hat, wird verrechnet;
 * überwiegt es, dreht sich das Paar um.
 * → [{ from, to, items, total, pendingTotal, due }] – due: noch zu zahlen (ohne Gemeldetes)
 */
export function openByPair(items) {
  const groups = new Map();
  for (const d of items) {
    const k = [d.from, d.to].sort().join('|');
    if (!groups.has(k)) groups.set(k, { from: d.from, list: [] });
    const g = groups.get(k);
    g.list.push(d.from === g.from ? d : { ...d.back, back: d });
  }
  const pairs = [];
  for (const { list } of groups.values()) {
    const total = sum(list, 'open');
    if (!total) continue;
    const shown = (total > 0 ? list : list.map((d) => d.back)).filter((d) => d.open || d.reported);
    const pendingTotal = sum(shown, 'reported');
    if (Math.abs(total) < SMALL && !pendingTotal && !shown.some((d) => d.amount > 0)) continue; // nur ein kleines Guthaben
    pairs.push({ from: shown[0].from, to: shown[0].to, items: shown, total: Math.abs(total), pendingTotal, due: (cents(total) * Math.sign(total) - cents(pendingTotal)) / 100 });
  }
  return pairs.sort((a, b) => b.total - a.total);
}

/** Als bezahlt markieren: Zahlungen-Objekt mit den vollen aktuellen Beträgen. */
export function markPaid(payments, items, at = Date.now()) {
  const next = { ...payments };
  for (const d of items) next[d.key] = { amount: d.settle ?? d.amount, at };
  return next;
}
