// Zahlungen: gemeldet, bestätigt, abgelehnt, zu viel bezahlt – der Weg eines Betrags durch die Kasse.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weeklyDebts, withPayments, openByPair, payKey } from '../js/debts.js';
import { paymentStates, effectivePayments } from '../js/model.js';

const W1 = '2026-09-14';
const W2 = '2026-09-21';
const debt = (week, amount, from = 'anna', to = 'max') => ({ key: payKey(week, from, to), week, from, to, amount, trips: 5, km: 100, estimated: false });
/** Paare aus Schulden, Zahlungen der Admins und Meldungen aus Profilen. */
const pairs = (debts, admin = {}, profiles = []) => openByPair(withPayments(debts, effectivePayments(admin, profiles), paymentStates(admin, profiles)));
const anna = (paid) => ({ userId: 'u1', personId: 'anna', data: { paid } });
const max = (paid) => ({ userId: 'u2', personId: 'max', data: { paid } });
const K1 = payKey(W1, 'anna', 'max');
const K2 = payKey(W2, 'anna', 'max');

test('Gemeldet wird ein fester Betrag: Ändert sich die Woche danach, bleibt nur der Unterschied zu zahlen', () => {
  const [p] = pairs([debt(W1, 12)], {}, [anna({ [K1]: { amount: 10, at: 1 } })]);
  assert.deepEqual([p.total, p.pendingTotal, p.due], [12, 10, 2]);
  assert.equal(p.items[0].settle, 12); // wer den Rest zahlt, meldet die Summe für die Woche
  const [q] = pairs([debt(W1, 12)], {}, [anna({ [K1]: { amount: 10, at: 1 } }), max({ [K1]: { amount: 10, at: 2 } })]);
  assert.deepEqual([q.total, q.pendingTotal, q.due, q.items[0].paid], [2, 0, 2, 10]);
});

test('Nachzahlung gemeldet oder abgelehnt: Der früher bestätigte Teil bleibt bezahlt', () => {
  const first = max({ [K1]: { amount: 10, at: 2 } });
  const [p] = pairs([debt(W1, 12)], {}, [anna({ [K1]: { amount: 12, at: 3 } }), first]);
  assert.deepEqual([p.total, p.pendingTotal, p.due], [2, 2, 0]);
  const [q] = pairs([debt(W1, 12)], {}, [anna({ [K1]: { amount: 12, at: 3 } }), max({ [K1]: { rejected: true, confirmed: 10, at: 4 } })]);
  assert.deepEqual([q.total, q.pendingTotal, q.due], [2, 0, 2]);
  assert.ok(q.items[0].rejected);
});

test('Zahler kann sich nichts selbst bestätigen und Bestätigtes nicht zurücknehmen', () => {
  const st = paymentStates({}, [anna({ [K1]: { amount: 10, confirmed: 10, at: 1 } })]);
  assert.deepEqual([st[K1].state, st[K1].confirmed], ['pending', 0]);
  const back = paymentStates({}, [max({ [K1]: { amount: 10, at: 1 } }), anna({ [K1]: { revoked: true, at: 2 } })]);
  assert.deepEqual([back[K1].state, back[K1].amount], ['paid', 10]);
});

test('Zahlender Admin: Seine Meldung ersetzt den Eintrag, der bestätigte Teil bleibt trotzdem stehen', () => {
  const reported = { [K1]: { amount: 12, confirmed: 10, pid: 'anna', at: 3 } };
  const [p] = pairs([debt(W1, 12)], reported);
  assert.deepEqual([p.total, p.pendingTotal], [2, 2]);
  const [q] = pairs([debt(W1, 12)], { [K1]: { revoked: true, confirmed: 10, pid: 'anna', at: 4 } });
  assert.deepEqual([q.total, q.pendingTotal, q.due], [2, 0, 2]);
});

test('Zu viel bezahlt: wird mit den nächsten Wochen verrechnet', () => {
  const paid = { [K1]: { amount: 15, at: 1 } };
  const [p] = pairs([debt(W1, 10), debt(W2, 8)], paid);
  assert.deepEqual([p.from, p.total, p.due], ['anna', 3, 3]);
  assert.deepEqual(p.items.map((d) => d.due), [-5, 8]);
  // Beide Wochen als bezahlt gemeldet: zusammen genau die 3 €, danach ist alles ausgeglichen
  const report = Object.fromEntries(p.items.map((d) => [d.key, { amount: d.settle, at: 5 }]));
  const [q] = pairs([debt(W1, 10), debt(W2, 8)], paid, [anna(report)]);
  assert.deepEqual([q.total, q.pendingTotal, q.due], [3, 3, 0]);
  assert.equal(pairs([debt(W1, 10), debt(W2, 8)], paid, [anna(report), max(Object.fromEntries(p.items.map((d) => [d.key, { amount: d.settle, at: 6 }])))]).length, 0);
});

test('Mehr bezahlt als offen: Das Paar dreht sich um, und die Rückzahlung gleicht es aus', () => {
  const paid = { [K1]: { amount: 25, at: 1 } };
  const debts = [debt(W1, 10), debt(W2, 8)];
  const [p] = pairs(debts, paid);
  assert.deepEqual([p.from, p.to, p.total, p.due], ['max', 'anna', 7, 7]);
  const report = Object.fromEntries(p.items.map((d) => [d.key, { amount: d.settle, at: 5 }]));
  const [q] = pairs(debts, paid, [max(report)]);
  assert.deepEqual([q.from, q.total, q.pendingTotal, q.due], ['max', 7, 7, 0]);
  assert.equal(pairs(debts, paid, [max(report), anna(Object.fromEntries(p.items.map((d) => [d.key, { amount: d.settle, at: 6 }])))]).length, 0);
});

test('Bezahlte Woche ganz ohne Schuld (z. B. Fahrer nachträglich geändert): Das Geld geht nicht verloren', () => {
  const [p] = pairs([debt(W1, 6, 'max', 'anna')], { [K1]: { amount: 10, at: 1 } });
  assert.deepEqual([p.from, p.to, p.total], ['max', 'anna', 16]); // 6 € Schuld + 10 € zurück
  const [q] = pairs([], { [K1]: { amount: 10, at: 1 } });
  assert.deepEqual([q.from, q.to, q.total], ['max', 'anna', 10]);
});

test('Kleines Guthaben wird nicht zurückgefordert, aber verrechnet', () => {
  const paid = { [K1]: { amount: 10.4, at: 1 } };
  assert.equal(pairs([debt(W1, 10)], paid).length, 0);
  assert.equal(pairs([debt(W1, 10), debt(W2, 8)], paid)[0].total, 7.6);
});

test('Geschätzte Kilometer werden am Betrag vermerkt', () => {
  const stop = (id, lat, owners = []) => ({ id, name: id, lat, lng: 8, owners });
  const snap = (routes) => ({ consumption: 10, price: 2, stops: [stop('p:max', 49, ['max']), stop('p:anna', 49.1, ['anna']), stop('dest', 49.2)], routes });
  const week = (routes) => ({ [W1]: { days: { [W1]: { hin: { driver: 'max', legs: [['max', 'anna']], snap: snap(routes) } } } } });
  assert.equal(weeklyDebts(week({}))[0].estimated, true);
  const key = '49.00000,8.00000;49.10000,8.00000;49.20000,8.00000';
  assert.equal(weeklyDebts(week({ [key]: [{ km: 11 }, { km: 11 }] }))[0].estimated, false);
});
