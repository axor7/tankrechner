import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBackup, backupQuestion } from '../js/backup.js';

const good = { schema: 2, persons: [{ id: 'a', name: 'Anna', plan: [] }, { id: 'b', name: 'Ben' }], defaultDriver: 'a', days: {}, drivers: [] };

test('Nur echte Sicherungen werden angenommen', () => {
  assert.equal(parseBackup(JSON.stringify(good)).persons.length, 2);
  for (const bad of ['', 'kaputt', 'null', '[]', '{"hallo":"welt"}', { ...good, persons: [] }, { ...good, persons: [{ id: 'a' }] }, { ...good, defaultDriver: 'x' },
    { ...good, persons: [good.persons[0], good.persons[0]] }, { ...good, days: [] }, { ...good, drivers: {} }]) {
    assert.throws(() => parseBackup(typeof bad === 'string' ? bad : JSON.stringify(bad)), /nicht gelesen|keine Sicherung/);
  }
});

test('Rückfrage nennt, was ersetzt wird und wer seinen Platz verliert', () => {
  assert.match(backupQuestion(good), /Anna, Ben[^]*auf diesem Gerät/);
  const q = backupQuestion(good, { online: true, seats: { a: 'Anna', c: 'Clara', 'u:1': 'Neu' } });
  assert.match(q, /für alle/);
  assert.match(q, /Platz verlieren: Clara\./);
});
