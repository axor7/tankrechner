import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSync } from '../js/sync.js';

/** Server im Speicher, verhält sich wie save_group (Versionsprüfung). */
function fakeServer(data = {}) {
  const row = { data: structuredClone(data), version: 0 };
  return {
    row,
    saves: 0,
    async load() { return { data: structuredClone(row.data), version: row.version }; },
    async save(id, d, v) {
      this.saves++;
      if (v !== row.version) return -1;
      row.data = structuredClone(d);
      row.version += 1;
      return row.version;
    },
  };
}

/** Ein Gerät mit eigenem Zustand. */
function device(server) {
  const dev = { state: {} };
  dev.sync = createSync({
    backend: server,
    getShared: () => dev.state,
    applyRemote: (data, fns) => { dev.state = structuredClone(data); for (const fn of fns) fn(dev.state); },
    delay: 1,
    retryMs: 1,
  });
  dev.update = (fn) => { fn(dev.state); dev.sync.noteLocalChange(fn); };
  return dev;
}

const settle = () => new Promise((r) => setTimeout(r, 30));

test('Änderung wird gespeichert und von anderen geladen', async () => {
  const server = fakeServer({ persons: ['Ich'] });
  const a = device(server);
  const b = device(server);
  await a.sync.start('g');
  await b.sync.start('g');
  a.update((s) => { s.persons.push('Anna'); });
  await settle();
  assert.deepEqual(server.row.data.persons, ['Ich', 'Anna']);
  assert.equal(a.sync.status, 'synced');
  await b.sync.remoteChanged(server.row.version);
  assert.deepEqual(b.state.persons, ['Ich', 'Anna']);
});

test('Gleichzeitige Änderungen gehen nicht verloren', async () => {
  const server = fakeServer({ payments: {} });
  const a = device(server);
  const b = device(server);
  await a.sync.start('g');
  await b.sync.start('g');
  // Beide haken gleichzeitig etwas ab, ohne vom anderen zu wissen
  a.update((s) => { s.payments.w1 = 'Anna bezahlt'; });
  b.update((s) => { s.payments.w2 = 'Ben bezahlt'; });
  await settle();
  assert.deepEqual(server.row.data.payments, { w1: 'Anna bezahlt', w2: 'Ben bezahlt' });
  await a.sync.remoteChanged(server.row.version);
  assert.deepEqual(a.state.payments, server.row.data.payments);
  assert.deepEqual(b.state.payments, server.row.data.payments);
});

test('Reine Anzeige-Änderungen erzeugen keine Speicherung', async () => {
  const server = fakeServer({ x: 1 });
  const a = device(server);
  await a.sync.start('g');
  a.update(() => {}); // z. B. Tab gewechselt
  await settle();
  assert.equal(server.saves, 0);
  assert.equal(a.sync.status, 'synced');
});

test('Offline: wird später erneut versucht', async () => {
  const server = fakeServer({ n: 0 });
  let down = true;
  const flaky = { load: () => server.load(), save: (...args) => (down ? Promise.reject(new Error('offline')) : server.save(...args)) };
  const statuses = [];
  const dev = { state: {} };
  const sync = createSync({
    backend: flaky, getShared: () => dev.state, delay: 1, retryMs: 5,
    applyRemote: (d, fns) => { dev.state = structuredClone(d); fns.forEach((f) => f(dev.state)); },
    onStatus: (s) => statuses.push(s),
  });
  await sync.start('g');
  dev.state.n = 1;
  sync.noteLocalChange((s) => { s.n = 1; });
  await settle();
  assert.ok(statuses.includes('offline'));
  down = false;
  await settle();
  assert.equal(server.row.data.n, 1);
  assert.equal(sync.status, 'synced');
});

test('Gruppenwechsel: Änderungen während des Ladens landen nicht in der neuen Gruppe', async () => {
  const g1 = fakeServer({ name: 'Arbeit', persons: ['Daniel', 'Anna'] });
  const g2 = fakeServer({ name: 'Schule', persons: ['Daniel'] });
  let slow = null;
  const backend = {
    load: (id) => (id === 'g2' ? new Promise((r) => { slow = () => r(g2.load()); }) : g1.load()),
    save: (id, d, v) => (id === 'g2' ? g2.save(id, d, v) : g1.save(id, d, v)),
  };
  const dev = { state: {} };
  const sync = createSync({ backend, getShared: () => dev.state, delay: 1, retryMs: 1,
    applyRemote: (d, fns) => { dev.state = structuredClone(d); fns.forEach((f) => f(dev.state)); } });
  await sync.start('g1');
  const switching = sync.start('g2');
  // Eine Hintergrundarbeit der alten Gruppe schreibt noch etwas, während die neue lädt
  dev.state.persons.push('Max');
  sync.noteLocalChange((s) => { s.persons.push('Max'); });
  await settle();
  slow();
  await switching;
  await settle();
  assert.deepEqual(g2.row.data, { name: 'Schule', persons: ['Daniel'] });
  assert.equal(g2.saves, 0);
  assert.deepEqual(dev.state.persons, ['Daniel']);
  assert.deepEqual(g1.row.data.persons, ['Daniel', 'Anna']);
});

test('Gruppenwechsel: ein überholter Ladevorgang wird verworfen', async () => {
  const g1 = fakeServer({ name: 'A' });
  const g2 = fakeServer({ name: 'B' });
  let release = null;
  const backend = {
    load: (id) => (id === 'g1' ? new Promise((r) => { release = () => r(g1.load()); }) : g2.load()),
    save: (id, d, v) => (id === 'g1' ? g1.save(id, d, v) : g2.save(id, d, v)),
  };
  const dev = { state: {} };
  const sync = createSync({ backend, getShared: () => dev.state, delay: 1, retryMs: 1, applyRemote: (d) => { dev.state = structuredClone(d); } });
  const first = sync.start('g1');
  await sync.start('g2');
  release();
  assert.equal(await first, false);
  assert.equal(dev.state.name, 'B');
  assert.equal(sync.groupId, 'g2');
});

test('Fortsetzen (offline): dieselbe Gruppe bleibt aktiv, Änderungen werden später gespeichert', async () => {
  const server = fakeServer({ n: 0 });
  let down = true;
  const backend = { load: () => (down ? Promise.reject(new Error('offline')) : server.load()), save: (...a) => (down ? Promise.reject(new Error('offline')) : server.save(...a)) };
  const dev = { state: { n: 0 } };
  const sync = createSync({ backend, getShared: () => dev.state, delay: 1, retryMs: 5, applyRemote: (d, fns) => { dev.state = structuredClone(d); fns.forEach((f) => f(dev.state)); } });
  await assert.rejects(sync.start('g', { resume: true }));
  assert.equal(sync.groupId, 'g');
  assert.equal(sync.status, 'offline');
  dev.state.n = 5;
  sync.noteLocalChange((s) => { s.n = 5; });
  down = false;
  await settle(); await settle();
  assert.equal(server.row.data.n, 5);
});

/** Speicher für Entwürfe (wie localStorage). */
function draftStore() {
  const map = new Map();
  return { map, load: (id) => structuredClone(map.get(id) ?? null), save: (id, d) => map.set(id, structuredClone(d)), clear: (id) => map.delete(id) };
}

/** Gerät mit gespeicherten Entwürfen; state überlebt wie im echten Leben das Beenden der App. */
function phone(backend, drafts, state = {}) {
  const dev = { state };
  dev.sync = createSync({ backend, drafts, delay: 1, retryMs: 1, getShared: () => dev.state, applyRemote: (d, fns) => { dev.state = structuredClone(d); fns.forEach((f) => f(dev.state)); } });
  dev.update = (fn) => { fn(dev.state); dev.sync.noteLocalChange(fn); };
  return dev;
}
const offline = () => Promise.reject(new Error('offline'));
const persons = (server) => server.row.data.persons.map((p) => p.id);

test('App beendet, bevor gespeichert wurde: der nächste Start holt es nach, fremde Änderungen bleiben', async () => {
  const server = fakeServer({ days: {}, times: { arrive: '07:45' } });
  const drafts = draftStore();
  const before = phone({ load: () => server.load(), save: offline }, drafts);
  await before.sync.start('g');
  before.update((s) => { s.days.di = { hin: false, at: 1 }; });
  const left = structuredClone(before.state); // die App wird beendet, ohne dass noch Code läuft
  server.row.data.times = { arrive: '08:00' }; // inzwischen ändert jemand anderes etwas
  server.row.version += 1;
  const after = phone(server, drafts, left);
  await after.sync.start('g', { resume: true });
  await settle();
  assert.deepEqual(server.row.data, { days: { di: { hin: false, at: 1 } }, times: { arrive: '08:00' } });
  assert.deepEqual(after.state, server.row.data);
  assert.equal(drafts.map.has('g'), false);
  before.sync.stop();
});

test('Gruppe ohne Netz verlassen: offene Änderungen werden beim nächsten Öffnen nachgetragen', async () => {
  const server = fakeServer({ persons: [{ id: 'a' }] });
  const drafts = draftStore();
  let down = true;
  const dev = phone({ load: () => server.load(), save: (...x) => (down ? offline() : server.save(...x)) }, drafts);
  await dev.sync.start('g');
  dev.update((s) => { s.persons.push({ id: 'b' }); });
  dev.sync.stop();
  dev.state = { persons: [{ id: 'andere Gruppe' }] };
  down = false;
  await dev.sync.start('g');
  await settle();
  assert.deepEqual(persons(server), ['a', 'b']);
});

test('Gespeichert, aber die Antwort ging verloren: nichts wird doppelt eingetragen', async () => {
  const server = fakeServer({ persons: [{ id: 'a' }] });
  let lose = true;
  const dev = phone({ load: () => server.load(), save: async (...x) => { const v = await server.save(...x); if (lose) { lose = false; throw new Error('Verbindung weg'); } return v; } }, null);
  await dev.sync.start('g');
  dev.update((s) => { s.persons.push({ id: 'b' }); });
  dev.update((s) => { s.persons.push({ id: 'c' }); });
  await settle();
  assert.deepEqual(persons(server), ['a', 'b', 'c']);
  assert.equal(dev.sync.status, 'synced');
});

test('Nicht erlaubt: Änderung wird verworfen, kein Endlosversuch', async () => {
  const server = fakeServer({ n: 1 });
  let tries = 0;
  const dev = phone({ load: () => server.load(), save: () => { tries++; return Promise.reject(Object.assign(new Error('Nur Admins können das ändern'), { denied: true })); } }, null);
  await dev.sync.start('g');
  dev.update((s) => { s.n = 2; });
  await settle();
  assert.equal(tries, 1);
  assert.equal(dev.state.n, 1);
  assert.equal(dev.sync.pendingCount, 0);
});

test('Nachschauen holt nur die Versionsnummer, solange sich nichts geändert hat', async () => {
  const server = fakeServer({ n: 1 });
  let loads = 0;
  const dev = phone({ load: () => { loads++; return server.load(); }, save: (...x) => server.save(...x), version: async () => server.row.version }, null);
  await dev.sync.start('g');
  await dev.sync.remoteChanged(Infinity);
  assert.equal(loads, 1);
  server.row.data.n = 2;
  server.row.version += 1;
  await dev.sync.remoteChanged(Infinity);
  assert.equal(loads, 2);
  assert.equal(dev.state.n, 2);
});
