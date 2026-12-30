// Konto löschen auf einer echten Datenbank (supabase/setup.sql): Es bleibt nichts Persönliches übrig, und die Beträge der anderen ändern sich nicht.
// Braucht eine leere Supabase-Datenbank und psql: DATABASE_URL=postgresql://… npm run test:db – nie die echte Datenbank angeben, es werden Konten angelegt und gelöscht.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { state, defaultState, sharedData, applyRemote, setProfiles, liveSnap, allRoutes, todayIso, personById } from '../../js/state.js';
import { debtItems, entries } from '../../js/derived.js';
import { resolveLegs, addDays, mondayOf } from '../../js/calc.js';

process.env.TZ = 'Europe/Berlin'; // „heute“ wie auf dem Server und den Handys, auch wenn der Rechner anders eingestellt ist
const URL = process.env.DATABASE_URL || '';
const psql = (sql) => execFileSync('psql', [URL, '-AtqX', '-v', 'ON_ERROR_STOP=1'], { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1e8 }).trim();
const rows = (sql) => JSON.parse(psql(`select coalesce(json_agg(t), '[]') from (${sql}) t`));
const lit = (v) => (v == null ? 'null' : `'${String(typeof v === 'object' ? JSON.stringify(v) : v).replaceAll("'", "''")}'`);

before(() => {
  assert.match(URL, /@(localhost|127\.0\.0\.1)[:/]/, 'DATABASE_URL muss auf eine lokale Testdatenbank zeigen');
  psql("set client_min_messages = warning; \\i supabase/setup.sql");
});

const today = todayIso();
const week = (n) => addDays(mondayOf(today), 7 * n);
const ALL = Array(7).fill(true);
const plan = [{ from: week(-3), hin: ALL, rueck: ALL, at: 1 }];
const at = (label, lat, lng, time = 1) => ({ label, lat, lng, at: time });

// Ein Wert mit sechs Nachkommastellen und einer 5 am Ende: Den rundet JavaScript anders als die Datenbank
const MAX_HOME = at('Rosenweg 7, 98693 Ilmenau', 50.684125, 10.911335, 2);
const MAX_OLD = at('Altgasse 3, 98693 Ilmenau', 50.691234, 10.922345);
const SECRETS = ['Max', 'Rosenweg', 'Altgasse', 'maxpay', 'Flitzer', 'krank', 'sick',
  // Ganze Werte und Strecken-Schlüssel (beide Rundungen): Ein paar Ziffern trifft der zufällige neue Ort auch von selbst
  '50.684125', '10.911335', '50.691234', '10.922345',
  ...['50.68412', '50.68413'].flatMap((lat) => ['10.91133', '10.91134'].map((lng) => `${lat},${lng}`)), '50.69123,10.92234', '50.69123,10.92235'];

const newUser = (name) => {
  const id = randomUUID();
  psql(`insert into auth.users (id, email, raw_user_meta_data) values ('${id}', '${name.toLowerCase()}-${id}@example.com', ${lit({ name, tr: { paypal: `${name}pay` } })})`);
  return id;
};
const join = (gid, uid, name, person, role = 'member', data = null, joined = 'now()') => psql(`
  insert into group_members (group_id, user_id, display_name, person_id, role, joined_at) values ('${gid}', '${uid}', ${lit(name)}, ${lit(person)}, '${role}', ${joined});
  ${data ? `insert into member_profiles (group_id, user_id, data) values ('${gid}', '${uid}', ${lit(data)});` : ''}`);
const jwt = (uid, age = 0) => lit({ sub: uid, role: 'authenticated', amr: [{ method: 'password', timestamp: Math.floor(Date.now() / 1000) - age }] });
const as = (uid, sql, age) => psql(`begin; set local role authenticated; set local request.jwt.claims = ${jwt(uid, age)}; ${sql}; commit;`);
const deleteAccount = (uid) => as(uid, 'select delete_account()');

/** Gruppe vom Server in die Rechenlogik der App laden (wie auf dem Gerät eines Mitglieds). */
function open(gid) {
  const [g] = rows(`select data from groups where id = '${gid}'`);
  applyRemote(g.data);
  setProfiles(rows(`select p.user_id as "userId", m.person_id as "personId", p.data from member_profiles p left join group_members m using (group_id, user_id) where p.group_id = '${gid}'`));
  state.localRoutes = {};
  return g.data;
}
const money = () => debtItems().map(({ key, amount, paid, open: rest, reported }) => ({ key, amount, paid, open: rest, reported }));
const estimated = () => debtItems().some((d) => d.estimated);

/**
 * Daniel (Admin, fährt), Max (Platz „m“, umgezogen, springt als Fahrer ein), Nele (eigener Platz), Ole (ohne App).
 * Zwei Wochen sind festgehalten, die laufende nicht. Alle Strecken sind berechnet.
 */
function carpool({ neleHome = at('Am Markt 1, 98693 Ilmenau', 50.67, 10.93) } = {}) {
  const [daniel, max, nele] = ['Daniel', 'Max', 'Nele'].map(newUser);
  const gid = randomUUID();
  const d = defaultState();
  Object.assign(d, {
    setupDone: true, defaultDriver: 'd', destination: at('Schule, 99084 Erfurt', 50.98, 11.03), holidays: { enabled: false, public: { enabled: false } },
    persons: [
      { id: 'd', name: 'Daniel', color: '#007aff', plan, address: at('Weg 1, 98704 Langewiesen', 50.66, 10.97), car: { name: 'Kombi', consumption: 6, fuel: 'e10', at: 1 } },
      { id: 'm', name: 'Max', color: '#ff2d55', plan, address: MAX_OLD, paypal: 'maxpay', paypalAt: 1, absences: [{ id: 'x', from: week(-3), until: week(-3), reason: 'sick', at: 1 }] },
      { id: 'o', name: 'Ole', color: '#34c759', plan, address: at('Ring 5, 99310 Arnstadt', 50.83, 10.95) },
    ],
    days: { [week(-1)]: { driver: { hin: 'm', rueck: 'm' }, people: {} }, [addDays(today, 3)]: { people: { m: { hin: true, at: 5 } } } },
    detours: [{ id: 'u', dir: 'hin', lat: 50.9, lng: 11, place: 'Plaue', from: week(-3), until: week(-3), use: true, by: 'Max' }],
  });
  const profiles = [
    { userId: max, personId: 'm', data: { address: { ...MAX_HOME, before: MAX_OLD }, paypal: { name: 'maxpay', at: 2 }, car: { name: 'Flitzer', consumption: 9, fuel: 'diesel', at: 1, before: { name: 'Flitzer', consumption: 8 } },
      absences: [{ id: 'y', from: addDays(week(-2), 1), until: addDays(week(-2), 1), reason: 'sick', at: 1 }], onboarded: true, email: 'max@example.com' } },
    { userId: nele, personId: `u:${nele}`, data: { name: 'Nele', color: '#ff9500', plan, address: neleHome } },
  ];
  applyRemote(d);
  setProfiles(profiles);
  // Max hat für Woche -3 bezahlt, für Woche -2 nur gemeldet; Daniel hat eine Zahlung von Ole eingetragen, Max die von Nele
  state.weeks = { [week(-3)]: { snap: { ...liveSnap(week(-3)), at: 1 } }, [week(-2)]: { snap: { ...liveSnap(week(-2)), at: 1 } } };
  state.weeks[week(-3)].snap.addresses.m = { label: MAX_OLD.label, lat: MAX_OLD.lat, lng: MAX_OLD.lng };
  const routeCache = {};
  for (const e of entries(week(-3), today)) {
    const r = resolveLegs(e.trip, e.snap, e.direction);
    routeCache[r.key] ||= r.legs.map((_, i) => ({ km: 7.3 + i * 3.1 + (Object.keys(routeCache).length % 5), min: 9 }));
  }
  state.routeCache = routeCache;
  state.optimizedFor = `start@50.66000,10.97000;ziel@50.98000,11.03000;m@${MAX_HOME.lat.toFixed(5)},${MAX_HOME.lng.toFixed(5)}`;
  state.route = { key: 'x', coords: [[MAX_HOME.lat, MAX_HOME.lng]] };
  const owed = (w, from) => debtItems().find((x) => x.week === w && x.from === from);
  const [a, b, c] = [owed(week(-3), 'm'), owed(week(-2), 'm'), owed(week(-3), 'o')];
  profiles[0].data.paid = { [a.key]: { amount: a.amount, at: 5, by: 'Max', pid: 'm' }, [b.key]: { amount: b.amount, at: 5, by: 'Max', pid: 'm' } };
  state.payments = { [a.key]: { amount: a.amount, at: 6, by: 'Daniel', pid: 'd' }, [c.key]: { amount: 5, at: 6, by: 'Max', pid: 'm' } };
  psql(`insert into groups (id, name, data, created_by) values ('${gid}', 'Schule', ${lit(sharedData(state))}, '${daniel}')`);
  join(gid, daniel, 'Daniel', 'd', 'admin', {}, "now() - interval '3 days'");
  join(gid, max, 'Max', 'm', 'member', profiles[0].data, "now() - interval '2 days'");
  join(gid, nele, 'Nele', `u:${nele}`, 'member', profiles[1].data, "now() - interval '1 day'");
  as(max, `insert into group_log (group_id, action) values ('${gid}', 'Adresse von Max: Rosenweg 7')`);
  as(daniel, ['Adresse von Max: Altgasse 3', 'Auto von Max: Flitzer, 9 l/100 km', 'Max: krank 01.12.', 'Beste Abholreihenfolge: Ole → Max → Nele', 'Platz „Maxim“ angelegt']
    .map((x) => `insert into group_log (group_id, action) values ('${gid}', ${lit(x)})`).join(';'));
  return { gid, daniel, max, nele };
}

/** Alles, was die Datenbank noch über diese Gruppe und dieses Konto weiß. */
const traces = (gid, uid) => psql(`select string_agg(x, ' ') from (
  select g::text x from groups g where id = '${gid}' union all select m::text from group_members m where group_id = '${gid}'
  union all select p::text from member_profiles p where group_id = '${gid}' union all select l::text from group_log l where group_id = '${gid}'
  union all select u::text from auth.users u where id = '${uid}') t`);
const assertGone = (text, secrets) => { for (const s of secrets) assert.ok(!new RegExp(`${s}(?!im)`).test(text), `„${s}“ steht noch da: …${text.slice(Math.max(0, text.search(new RegExp(`${s}(?!im)`)) - 60)).slice(0, 120)}`); };

test('Mitfahrer löscht sein Konto: nichts Persönliches bleibt, alle Beträge bleiben gleich', () => {
  const { gid, max, nele } = carpool();
  open(gid);
  const vorher = money();
  assert.ok(vorher.length > 5 && !estimated());
  assert.ok(vorher.some((d) => d.reported > 0) && vorher.some((d) => d.paid > 0));
  deleteAccount(max);
  const data = open(gid);
  assert.deepEqual(money(), vorher);
  assert.equal(estimated(), false);
  assertGone(traces(gid, max), SECRETS);
  assert.equal(personById('m').name, 'Gelöschtes Konto');
  assert.equal(personById('m').archivedFrom, addDays(today, 1));
  assert.equal(data.route, null);
  const log = rows(`select actor, action from group_log where group_id = '${gid}' order by id`).map((r) => `${r.actor}: ${r.action}`);
  assert.deepEqual(log.slice(0, 2), ['Daniel: Beste Abholreihenfolge: Ole → Gelöschtes Konto → Nele', 'Daniel: Platz „Maxim“ angelegt']);
  assert.equal(rows(`select 1 from group_members where group_id = '${gid}'`).length, 2);
  // Der Ort ist verschoben, aber höchstens rund einen Kilometer
  const [p] = rows(`select data from member_profiles where group_id = '${gid}' and user_id = '${max}'`);
  assert.ok(Math.abs(p.data.address.lat - MAX_HOME.lat) < 0.01 && Math.abs(p.data.address.lng - MAX_HOME.lng) < 0.01);
  // Danach geht auch der Rest: Nele hat ihren Platz selbst angelegt
  deleteAccount(nele);
  open(gid);
  assert.deepEqual(money(), vorher);
  assertGone(traces(gid, nele), ['Nele', 'Am Markt', '50.67,', '10.93,']);
});

test('Fahrer und einziger Admin löscht sein Konto: Die Gruppe bleibt, der Nächste wird Admin', () => {
  const { gid, daniel, max } = carpool();
  open(gid);
  const vorher = money();
  deleteAccount(daniel);
  open(gid);
  assert.deepEqual(money(), vorher);
  assert.deepEqual(rows(`select user_id from group_members where group_id = '${gid}' and role = 'admin'`), [{ user_id: max }]);
  assertGone(traces(gid, daniel), ['Daniel', 'Kombi', 'Weg 1']);
});

test('Dieselbe Adresse wie jemand anderes: Es bleibt ein gemeinsamer Halt', () => {
  const { gid, max } = carpool({ neleHome: { ...MAX_HOME } });
  open(gid);
  const vorher = money();
  deleteAccount(max);
  open(gid);
  assert.deepEqual(money(), vorher);
  assert.equal(estimated(), false);
});

test('Löschen im Dashboard, allein in einer Gruppe, früher schon ausgetreten', () => {
  const { gid, max } = carpool();
  const alone = randomUUID();
  psql(`insert into groups (id, name, created_by) values ('${alone}', 'Nur ich', '${max}')`);
  join(alone, max, 'Max', 'p1', 'admin');
  // ausgetreten; den Platz hat jetzt Mia mit eigener Adresse
  as(max, `delete from group_members where group_id = '${gid}' and user_id = '${max}'`);
  const mia = newUser('Mia');
  psql(`update groups set data = jsonb_set(data, '{persons,1,name}', '"Mia"') where id = '${gid}'`);
  join(gid, mia, 'Mia', 'm', 'member', { address: at('Berg 9, 98693 Ilmenau', 50.7, 10.9, 9) });
  open(gid);
  const vorher = money();
  psql(`delete from auth.users where id = '${max}'`);
  const data = open(gid);
  assert.deepEqual(money(), vorher);
  assert.equal(data.persons[1].name, 'Mia');
  assert.equal(data.persons[1].archived, undefined);
  assert.equal(rows(`select 1 from groups where id = '${alone}'`).length, 0);
  assertGone(traces(gid, max), SECRETS);
});

test('Ausgetreten und später gelöscht: Auch der frei gewordene Platz verliert Namen und Adresse', () => {
  const { gid, max } = carpool();
  as(max, `delete from group_members where group_id = '${gid}' and user_id = '${max}'`);
  open(gid);
  const vorher = money();
  deleteAccount(max);
  open(gid);
  assert.deepEqual(money(), vorher);
  assertGone(traces(gid, max), SECRETS);
});

test('Nur das eigene Konto, nur kurz nach der Anmeldung, und nichts davon von außen', () => {
  const { max } = carpool();
  assert.throws(() => as(max, 'select delete_account()', 3600), /Passwort noch einmal/);
  assert.throws(() => psql('begin; set local role anon; select delete_account()'), /permission denied/);
  assert.throws(() => as(max, `select forget_member('${randomUUID()}', '${max}', 'm', '{}')`), /permission denied/);
  assert.throws(() => as(max, `delete from auth.users where id = '${max}'`), /permission denied/);
  assert.equal(rows(`select 1 from auth.users where id = '${max}'`).length, 1);
});

test('Ohne Passwort (Google oder ohne Konto) reicht die gültige Anmeldung', () => {
  const old = (uid) => as(uid, 'select delete_account()', 30 * 86400);
  const { gid, max } = carpool();
  psql(`update auth.users set raw_app_meta_data = '{"providers": ["email", "google"]}' where id = '${max}'`);
  assert.throws(() => old(max), /Passwort noch einmal/);
  // Google nennt den ganzen Namen, der selbst gewählte steht unter tr
  psql(`update auth.users set raw_app_meta_data = '{"provider": "google", "providers": ["google"]}', raw_user_meta_data = '{"name": "Maximilian Muster", "tr": {"name": "Maxl"}}' where id = '${max}';
    insert into group_log (group_id, actor, action) values ('${gid}', 'Daniel', 'Notiz über Maxl')`);
  old(max);
  assertGone(traces(gid, max), SECRETS);

  const other = carpool();
  psql(`update auth.users set is_anonymous = true, email = null, raw_app_meta_data = '{}', raw_user_meta_data = '{}' where id = '${other.max}';
    update group_members set display_name = 'Mitfahrer' where user_id = '${other.max}';
    insert into group_log (group_id, actor, action) values ('${other.gid}', 'Daniel', 'Mitfahrer eingeladen')`);
  old(other.max);
  assertGone(traces(other.gid, other.max), SECRETS);
  assert.equal(rows(`select 1 from group_log where group_id = '${other.gid}' and action = 'Mitfahrer eingeladen'`).length, 1); // ein Wort, kein Name
});

test('Kaputte Angaben anderer Mitglieder verhindern das Löschen nicht', () => {
  const { gid, max, nele } = carpool();
  psql(`update member_profiles set data = '{"address": {"lat": "x", "lng": [1]}, "paid": 3}' where user_id = '${nele}'`);
  psql(`update groups set data = data || '{"weeks": {"2026-01-05": 1, "2026-01-12": {"snap": null}}, "detours": 5, "payments": {"a|b|c": 1}}' where id = '${gid}'`);
  deleteAccount(max);
  assert.equal(rows(`select 1 from auth.users where id = '${max}'`).length, 0);
});
