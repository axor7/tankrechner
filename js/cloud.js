// Supabase: Anmeldung, Fahrgemeinschaften, Speichern und Live-Updates.
// Die Bibliothek wird erst geladen, wenn sie gebraucht wird – ohne Anmeldung bleibt alles lokal.

import { publicUrl } from './platform.js';

// Öffentliche Projektdaten (der "publishable" Key ist dafür gedacht, im Browser zu stehen;
// geschützt wird über die Zugriffsregeln in supabase/setup.sql).
export const SUPABASE_URL = 'https://xuiexfvmirbnvfffbunn.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_8U2Y7mJwip7oaoqfniU2GA_lOUmP98-';
const LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.117.2/+esm';

const AUTH_KEY = 'tankrechner-auth';
export const NO_NET = 'Keine Verbindung zum Server.';

/** Beim Schließen der App lässt der Browser nur Anfragen mit keepalive zu Ende laufen (höchstens 64 KB). */
const appFetch = (url, options = {}) => fetch(url, document.hidden && String(options.body || '').length < 60_000 ? { ...options, keepalive: true } : options);

let clientPromise = null;
let loadTries = 0;
/** Verbindung zu Supabase. Ohne Netz gleich ein Fehler – die Bibliothek würde es sonst fast eine halbe Minute versuchen. */
export async function client({ offlineOk = false } = {}) {
  if (!offlineOk && navigator.onLine === false) throw new Error(NO_NET);
  if (!clientPromise) {
    // Nach einem Fehlschlag mit neuer Adresse laden: Browser merken sich fehlgeschlagene Module
    clientPromise = import(loadTries++ ? `${LIB}?r=${loadTries}` : LIB).then(({ createClient }) => createClient(SUPABASE_URL, SUPABASE_KEY, {
      // implicit: der Link aus der „Passwort vergessen“-Mail funktioniert so auch auf einem anderen Gerät
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: 'implicit', storageKey: AUTH_KEY },
      global: { fetch: appFetch },
      realtime: { disconnectOnEmptyChannelsAfterMs: 1_000 }, // ohne Live-Updates auch keine Verbindung offen halten
    }));
    clientPromise.catch(() => { clientPromise = null; });
  }
  return clientPromise;
}

/** Hat dieses Gerät schon einmal eine Anmeldung gespeichert? (ohne die Bibliothek zu laden) */
export function hasStoredSession() {
  try { return !!localStorage.getItem(AUTH_KEY); } catch { return false; }
}

/** Angemeldeter Nutzer aus der Anmeldung auf diesem Gerät – auch ohne Netz und wenn sie gerade erneuert werden muss. */
export function storedUser() {
  try { return JSON.parse(localStorage.getItem(AUTH_KEY))?.user || null; } catch { return null; }
}

// Fehlermeldungen von Supabase verständlich machen. Was in Supabase einzustellen ist, steht im README.
function explain(error) {
  const m = error?.message || String(error);
  if (/Invalid login credentials/i.test(m)) return 'Die E-Mail-Adresse oder das Passwort ist falsch.';
  if (/Unable to exchange|Unacceptable audience|Provider .*not enabled|nonce/i.test(m)) return 'Die Anmeldung mit Google klappt gerade nicht. Bitte nimm deine E-Mail-Adresse.';
  if (/Anonymous sign-ins are disabled/i.test(m)) return 'Das Mitfahren ohne Konto klappt gerade nicht. Bitte lege ein Konto an.';
  if (/Identity is already linked/i.test(m)) return 'Dieses Google-Konto gehört schon zu einem anderen Konto.';
  if (/Manual linking is disabled/i.test(m)) return 'Dein Google-Konto lässt sich gerade nicht verbinden.';
  if (/already (been )?registered/i.test(m)) return 'Zu dieser E-Mail-Adresse gibt es schon ein Konto. Bitte melde dich an.';
  if (/Password should be at least/i.test(m)) return 'Das Passwort muss mindestens 6 Zeichen haben.';
  if (/Email not confirmed/i.test(m)) return 'Deine E-Mail-Adresse ist noch nicht bestätigt. Bitte öffne den Link in der E-Mail, die wir dir geschickt haben.';
  if (/email rate limit/i.test(m)) return 'Gerade wurden zu viele E-Mails verschickt. Bitte versuche es später noch einmal.';
  if (/rate limit|only request this after/i.test(m)) return 'Das waren zu viele Versuche. Bitte warte kurz.';
  if (/should be different from the old/i.test(m)) return 'Das neue Passwort muss sich vom alten unterscheiden.';
  if (/Error sending recovery email|sending .*email/i.test(m)) return 'Die E-Mail konnte nicht verschickt werden. Bitte versuche es später noch einmal.';
  if (/Auth session missing/i.test(m)) return 'Der Link ist abgelaufen. Bitte tippe noch einmal auf „Passwort vergessen?“.';
  if (/relation .* does not exist|Could not find the (table|function)/i.test(m)) return 'Das klappt gerade nicht. Bitte versuche es später noch einmal.';
  if (/group_members_person_once/.test(m)) return 'Diesen Platz hat schon jemand anders.';
  if (/^Nicht angemeldet/.test(m)) return 'Bitte melde dich an.';
  if (/^Einladung ungültig/.test(m)) return 'Einladung ungültig. Bitte lass dir eine neue schicken.';
  if (/^Nur Admins( können das ändern)?$/.test(m)) return 'Das können nur Admins ändern.';
  if (/^(Nur Admins|Es muss mindestens)/.test(m)) return `${m}.`;
  if (/row-level security|permission denied/i.test(m)) return 'Das darfst du hier nicht ändern.';
  if (/Failed to fetch|NetworkError|Load failed|dynamically imported module/i.test(m)) return NO_NET;
  if (error?.code === 'P0001') return m; // eigene Meldung aus setup.sql, schon auf Deutsch
  console.warn('Server:', m);
  return 'Das klappt gerade nicht. Bitte versuche es später noch einmal.';
}

async function run(promise) {
  const { data, error, status } = await promise;
  if (error) {
    const e = new Error(explain(error));
    e.code = error.code;
    // Nicht erlaubt – erneut versuchen hilft nicht. (401 heißt nur: Anmeldung gerade abgelaufen und noch nicht erneuert.)
    e.denied = status === 403 || /^Nur Admins/.test(error.message || '');
    throw e;
  }
  return data;
}

// ---------- Anmeldung ----------

export async function getUser() {
  const sb = await client();
  const { data } = await sb.auth.getSession();
  // Ohne Netz lässt sich eine abgelaufene Anmeldung nicht erneuern. Sie gilt weiter, solange sie auf dem Gerät liegt.
  return data.session?.user || storedUser();
}

/** Kennung des angemeldeten Nutzers – Fehler, wenn die Anmeldung inzwischen nicht mehr gilt. */
async function userId() {
  const user = await getUser();
  if (!user) throw new Error('Bitte melde dich neu an.');
  return user.id;
}

/** Selbst gewählter Name, sonst der vom Anmeldedienst (Google überschreibt `name` bei jeder Anmeldung), sonst leer. */
export const chosenName = (user) => user?.user_metadata?.tr?.name || user?.user_metadata?.name || '';
export const userName = (user) => chosenName(user) || user?.email?.split('@')[0] || (user?.is_anonymous ? 'Mitfahrer' : 'Ich');

export async function onAuthChange(fn) {
  const sb = await client();
  sb.auth.onAuthStateChange((_event, session) => fn(session?.user || storedUser()));
}

export async function signUp(email, password, name) {
  const sb = await client();
  const data = await run(sb.auth.signUp({ email, password, options: { data: { name } } }));
  if (!data.session) throw new Error('Fast geschafft! Öffne den Link in der E-Mail, die wir dir geschickt haben. Danach kannst du dich anmelden.');
  return data.user;
}

export async function signIn(email, password) {
  const sb = await client();
  return (await run(sb.auth.signInWithPassword({ email, password }))).user;
}

/** Was ist in Supabase eingeschaltet? → { guest, google } */
export async function signInOptions() {
  const { external } = await (await fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_KEY } })).json();
  return { guest: !!external.anonymous_users, google: !!external.google };
}

/** Mitfahren ohne Konto: Der Server legt eine Anmeldung ohne E-Mail an, die nur auf diesem Gerät liegt. */
export async function signInAsGuest() {
  const sb = await client();
  return (await run(sb.auth.signInAnonymously())).user;
}

/** Aus „ohne Konto“ wird ein Konto – dieselbe Kennung, also bleiben Platz und Einträge. */
export async function guestToAccount(email, password) {
  const sb = await client();
  return (await run(sb.auth.updateUser({ email, password }))).user;
}

/** Mit dem Ausweis von Google anmelden. Gibt es zu der E-Mail schon ein Konto, ist es dasselbe. */
export async function signInWithGoogle({ token, nonce }) {
  const sb = await client();
  return (await run(sb.auth.signInWithIdToken({ provider: 'google', token, nonce }))).user;
}

/** Google mit dem angemeldeten Konto verbinden (bzw. „ohne Konto“ zu einem Konto machen). */
export async function linkGoogle({ token, nonce }) {
  const sb = await client();
  return (await run(sb.auth.linkIdentity({ provider: 'google', token, nonce }))).user;
}

/** Mail mit Link zum Zurücksetzen schicken. Der Link führt auf die Website (auch aus der App). */
export async function requestPasswordReset(email) {
  const sb = await client();
  await run(sb.auth.resetPasswordForEmail(email, { redirectTo: publicUrl() }));
}

/**
 * Kommt man über den Link aus der Mail? Dann steht die Anmeldung im #-Teil der Adresse.
 * → 'recovery' (angemeldet, neues Passwort festlegen), { error } (Link ungültig/abgelaufen) oder null
 */
export async function handleAuthRedirect(hash) {
  const q = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  if (q.get('error_description') || q.get('error_code')) {
    const expired = /expired|invalid/i.test(`${q.get('error_code')} ${q.get('error_description')}`);
    return { error: expired ? 'Der Link ist abgelaufen oder wurde schon benutzt. Bitte tippe noch einmal auf „Passwort vergessen?“.' : q.get('error_description') };
  }
  if (q.get('type') !== 'recovery' || !q.get('access_token') || !q.get('refresh_token')) return null;
  const sb = await client();
  await run(sb.auth.setSession({ access_token: q.get('access_token'), refresh_token: q.get('refresh_token') }));
  return 'recovery';
}

export async function updatePassword(password) {
  const sb = await client();
  await run(sb.auth.updateUser({ password }));
}

/** Eigene Angaben im Konto speichern (Name + Daten, die in jede Gruppe mitgehen). Gibt den aktualisierten Nutzer zurück. */
export async function updateAccount(name, data) {
  const sb = await client();
  return (await run(sb.auth.updateUser({ data: name ? { name, tr: { ...data, name } } : { tr: data } }))).user;
}

/** Eigene Angaben (Name, Adresse, PayPal, Auto) aus der Anmeldung entfernen. */
export async function clearAccount() {
  const sb = await client();
  await run(sb.auth.updateUser({ data: { name: null, tr: null } })); // null löscht das Feld auf dem Server
}

export async function signOut() {
  const sb = await client({ offlineOk: true });
  await sb.auth.signOut();
  try { localStorage.removeItem(AUTH_KEY); } catch { /* egal */ } // auch ohne Netz auf diesem Gerät abmelden
}

/** Eigenes Konto endgültig löschen. Der Server verlangt eine Anmeldung in den letzten zehn Minuten. */
export async function deleteOwnAccount() {
  const sb = await client();
  await run(sb.rpc('delete_account'));
}

// ---------- Fahrgemeinschaften ----------

export async function myGroups() {
  const sb = await client();
  const user = await getUser();
  if (!user) return [];
  const rows = await run(sb.from('group_members').select('group_id, person_id, role, display_name, groups(id, name, updated_at)').eq('user_id', user.id));
  return rows.filter((r) => r.groups).map((r) => ({ id: r.groups.id, name: r.groups.name, updatedAt: r.groups.updated_at, personId: r.person_id, role: r.role, displayName: r.display_name }))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export async function members(groupId) {
  const sb = await client();
  return run(sb.from('group_members').select('user_id, display_name, person_id, role, joined_at').eq('group_id', groupId).order('joined_at'));
}

export async function groupInfo(groupId) {
  const sb = await client();
  return run(sb.from('groups').select('id, name, invite_code, created_by').eq('id', groupId).single());
}

export async function createGroup(name, data, displayName, personId) {
  const sb = await client();
  return run(sb.rpc('create_group', { p_name: name, p_data: data, p_display_name: displayName, p_person_id: personId || null }));
}

export async function joinGroup(code, displayName) {
  const sb = await client();
  return run(sb.rpc('join_group', { p_code: code, p_display_name: displayName }));
}

export async function setMyPerson(groupId, personId) {
  const sb = await client();
  await run(sb.from('group_members').update({ person_id: personId }).eq('group_id', groupId).eq('user_id', await userId()));
}

export async function setDisplayName(groupId, name) {
  const sb = await client();
  await run(sb.from('group_members').update({ display_name: name }).eq('group_id', groupId).eq('user_id', await userId()));
}

/** Gruppe für alle löschen. Gibt false zurück, wenn der Server es nicht erlaubt hat (z. B. nicht Ersteller). */
export async function deleteGroup(groupId) {
  const sb = await client();
  const rows = await run(sb.from('groups').delete().eq('id', groupId).select('id'));
  return rows.length > 0;
}

export async function leaveGroup(groupId) {
  const sb = await client();
  await run(sb.from('group_members').delete().eq('group_id', groupId).eq('user_id', await userId()));
}

/** Backend für sync.js */
export const backend = {
  async version(groupId) {
    const sb = await client();
    return (await run(sb.from('groups').select('version').eq('id', groupId).single())).version;
  },
  async load(groupId) {
    const sb = await client();
    const row = await run(sb.from('groups').select('data, version').eq('id', groupId).single());
    return { data: row.data || {}, version: row.version };
  },
  async save(groupId, data, version) {
    const sb = await client();
    return run(sb.rpc('save_group', { p_id: groupId, p_data: data, p_version: version }));
  },
};

let channelNo = 0; // eigener Name je Kanal: Einer, der gerade noch geschlossen wird, würde sonst wiederverwendet und bliebe stumm

/**
 * Live-Updates: ruft fn(neueVersion) auf, wenn jemand anderes speichert; onLive(true/false) meldet, ob die Verbindung steht. Gibt eine Abmelde-Funktion zurück.
 * select: nur die Versionsnummer schicken lassen, nicht jedes Mal alle Daten der Gruppe.
 */
export async function watchGroup(groupId, fn, onLive = () => {}) {
  const sb = await client();
  const channel = sb.channel(`group-${groupId}-${++channelNo}`)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'groups', filter: `id=eq.${groupId}`, select: ['id', 'version'] }, (p) => fn(p.new?.version ?? Infinity))
    .subscribe((status) => onLive(status === 'SUBSCRIBED'));
  return () => sb.removeChannel(channel);
}

// ---------- Standort beim Fahren (js/liveride.js) ----------
// Geht als kurze Nachricht direkt weiter und wird nirgends gespeichert. Je Mitfahrer ein eigener, geschlossener Kanal:
// Hinein schreibt nur, wer fährt, lesen kann nur die eine Person (Regeln in supabase/live.sql).

const rideTopic = (groupId, driver, rider) => `ride/${groupId}/${driver}/${rider}`;

/** Nachrichten an die Mitfahrer: list: [{ to, event, state, pos }]. Fehler, wenn sie nicht hinausgehen. */
export async function sendRide(groupId, driver, list) {
  const messages = list.map(({ to, ...payload }) => ({ topic: rideTopic(groupId, driver, to), event: 'ride', payload, private: true }));
  await postAsMe('/realtime/v1/api/broadcast', { messages });
}

/** Mitteilungen an Mitfahrer, deren App zu ist (supabase/functions/ride-push): notes: [{ to, title, text }] */
export const pushRide = (groupId, notes) => postAsMe('/functions/v1/ride-push', { group: groupId, notes });

/** Dieses Handy für Mitteilungen anmelden oder abmelden (js/push.js). */
export async function setPush({ fid, key }, on) {
  const sb = await client();
  await run(on ? sb.rpc('push_on', { p_fid: fid, p_key: key }) : sb.rpc('push_off', { p_fid: fid }));
}

/** JSON als angemeldete Person an den Server. */
async function postAsMe(path, body) {
  const sb = await client();
  const { data } = await sb.auth.getSession();
  if (!data.session) throw new Error('Bitte melde dich neu an.');
  const headers = { apikey: SUPABASE_KEY, Authorization: `Bearer ${data.session.access_token}`, 'Content-Type': 'application/json' };
  const res = await fetch(SUPABASE_URL + path, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Nicht gesendet (${res.status})`);
}

/** Nachrichten zu meiner Abholung bekommen. Gibt eine Abmelde-Funktion zurück. */
export async function watchRide(groupId, driver, rider, fn) {
  const sb = await client();
  await sb.realtime.setAuth();
  const channel = sb.channel(rideTopic(groupId, driver, rider), { config: { private: true } }).on('broadcast', { event: 'ride' }, (m) => fn(m.payload)).subscribe();
  return () => sb.removeChannel(channel);
}

// ---------- Rollen, Profile, Protokoll ----------

export async function setRole(groupId, userId, role) {
  const sb = await client();
  await run(sb.rpc('set_member_role', { p_group: groupId, p_user: userId, p_role: role }));
}

export async function removeMember(groupId, userId) {
  const sb = await client();
  await run(sb.from('group_members').delete().eq('group_id', groupId).eq('user_id', userId));
}

export async function renewInvite(groupId) {
  const sb = await client();
  return run(sb.rpc('renew_invite', { p_group: groupId }));
}

/** Welche Profile gibt es, und wann wurden sie zuletzt gespeichert? → [{ userId, version }] */
export async function profileVersions(groupId) {
  const sb = await client();
  const rows = await run(sb.from('member_profiles').select('user_id, updated_at').eq('group_id', groupId));
  return rows.map((r) => ({ userId: r.user_id, version: r.updated_at }));
}

/** Profile dieser Mitglieder: [{ userId, data, version }] */
export async function loadProfiles(groupId, userIds) {
  const sb = await client();
  const rows = await run(sb.from('member_profiles').select('user_id, data, updated_at').eq('group_id', groupId).in('user_id', userIds));
  return rows.map((r) => ({ userId: r.user_id, data: r.data || {}, version: r.updated_at }));
}

/**
 * Eigenes Profil für sync.js. Als Version dient der Zeitpunkt der letzten Speicherung (null: noch kein Profil) –
 * so merkt ein Gerät, wenn ein anderes mit demselben Konto inzwischen gespeichert hat.
 */
export const profileBackend = {
  async load(groupId) {
    const sb = await client();
    const uid = await userId();
    const [row] = await run(sb.from('member_profiles').select('data, updated_at').eq('group_id', groupId).eq('user_id', uid));
    return { data: row?.data || {}, version: row?.updated_at ?? null };
  },
  async save(groupId, data, version) {
    const sb = await client();
    const uid = await userId();
    const values = { data, updated_at: new Date().toISOString() };
    if (version) {
      const [row] = await run(sb.from('member_profiles').update(values).eq('group_id', groupId).eq('user_id', uid).eq('updated_at', version).select('updated_at'));
      return row ? row.updated_at : -1;
    }
    try {
      const [row] = await run(sb.from('member_profiles').insert({ group_id: groupId, user_id: uid, ...values }).select('updated_at'));
      return row.updated_at;
    } catch (e) {
      if (e.code === '23505') return -1; // gibt es schon
      throw e;
    }
  },
};

export async function addLog(groupId, actor, action) {
  try {
    const sb = await client();
    await run(sb.from('group_log').insert({ group_id: groupId, actor, action }));
  } catch (e) { console.warn('Protokoll:', e.message); }
}

export async function loadLog(groupId, limit = 150) {
  const sb = await client();
  return run(sb.from('group_log').select('actor, action, at').eq('group_id', groupId).order('at', { ascending: false }).limit(limit));
}

/** Live-Updates der Profile. */
export async function watchProfiles(groupId, fn) {
  const sb = await client();
  const channel = sb.channel(`profiles-${groupId}-${++channelNo}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'member_profiles', filter: `group_id=eq.${groupId}`, select: ['group_id', 'user_id', 'updated_at'] }, () => fn())
    .subscribe();
  return () => sb.removeChannel(channel);
}
