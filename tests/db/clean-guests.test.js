// Verlassene Anmeldungen ohne Konto löschen (clean_guests in supabase/setup.sql): Wer noch mitfährt, die App benutzt oder ein Konto hat, bleibt.
// Braucht dieselbe lokale Testdatenbank wie delete-account.test.js.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const URL = process.env.DATABASE_URL || '';
const psql = (sql) => execFileSync('psql', [URL, '-AtqX', '-v', 'ON_ERROR_STOP=1'], { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();

before(() => {
  assert.match(URL, /@(localhost|127\.0\.0\.1)[:/]/, 'DATABASE_URL muss auf eine lokale Testdatenbank zeigen');
  psql("set client_min_messages = warning; \\i supabase/setup.sql");
});

/** Anmeldung, die vor so vielen Tagen angelegt und zuletzt benutzt wurde. */
function user({ guest = true, created = 90, used = created, session = null }) {
  const id = randomUUID();
  psql(`insert into auth.users (id, email, is_anonymous, created_at, updated_at, last_sign_in_at, raw_user_meta_data)
    values ('${id}', ${guest ? 'null' : `'${id}@example.com'`}, ${guest}, now() - interval '${created} days', now() - interval '${used} days', now() - interval '${created} days', '{}')`);
  if (session != null) psql(`insert into auth.sessions (id, user_id, created_at, updated_at) values (gen_random_uuid(), '${id}', now() - interval '${created} days', now() - interval '${session} days')`);
  return id;
}
const there = (id) => psql(`select count(*) from auth.users where id = '${id}'`) === '1';

test('gelöscht wird nur, wer ohne Konto, ohne Gruppe und 30 Tage weg ist', () => {
  const driver = user({ guest: false });
  const gid = randomUUID();
  const gone = user({});
  const persons = JSON.stringify([{ id: 'd', name: 'Daniel' }, { id: 'm', name: 'Max', address: { label: 'Rosenweg 7', lat: 50.684125, lng: 10.911335 } }]);
  psql(`insert into groups (id, name, data, created_by) values ('${gid}', 'Test', jsonb_build_object('persons', '${persons}'::jsonb), '${driver}');
    insert into group_members (group_id, user_id, display_name, person_id, role) values ('${gid}', '${driver}', 'Daniel', 'd', 'admin');
    insert into member_profiles (group_id, user_id, data) values ('${gid}', '${gone}', '{"name": "Max", "left": {"at": 1, "person": "m"}}')`);
  const riding = user({}); // fährt mit, hat die App aber lange nicht geöffnet
  psql(`insert into group_members (group_id, user_id, display_name, person_id) values ('${gid}', '${riding}', 'Nele', 'n')`);
  const fresh = user({ created: 29 });
  const justLeft = user({ used: 5 }); // Abmelden leert die Angaben, das zählt als benutzt
  const active = user({ session: 2 });
  const stale = user({ session: 60 });
  const account = user({ guest: false });

  assert.equal(psql('select public.clean_guests()'), '2');
  assert.deepEqual([gone, stale].map(there), [false, false]);
  assert.deepEqual([driver, riding, fresh, justLeft, active, account].map(there), Array(6).fill(true));
  const data = psql(`select data from groups where id = '${gid}'`);
  assert.doesNotMatch(data, /Max|Rosenweg/);
  assert.match(data, /Gelöschtes Konto/);
  assert.equal(psql('select public.clean_guests()'), '0');
});

test('aufrufen darf es niemand über die App', () => {
  for (const role of ['anon', 'authenticated']) assert.equal(psql(`select has_function_privilege('${role}', 'public.clean_guests()', 'execute')`), 'f');
});
