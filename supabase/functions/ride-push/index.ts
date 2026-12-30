// Schickt „Max ist losgefahren“ und „Max ist in 10 Minuten da“ an Mitfahrer, deren App gerade zu ist (Android, über Firebase).
// Aufgerufen vom Handy der Person am Steuer (pushRide in js/cloud.js): { group, notes: [{ to, title, text }] }
//
// Google soll nicht mitlesen können, wer wo abgeholt wird: Der Text geht verschlüsselt hinaus (AES-GCM). Den Schlüssel hat nur das
// Handy, das ihn erzeugt hat (PushPlugin.java), und unsere Datenbank (Tabelle push_devices in supabase/live.sql).
//
// Braucht das Secret FIREBASE_SERVICE_ACCOUNT: der Inhalt der Schlüsseldatei des Dienstkontos aus Firebase. Nie ins Repository.
import { withSupabase } from 'npm:@supabase/server@1';
import { importPKCS8, SignJWT } from 'npm:jose@6';

type Note = { to: string; title: string; text: string };
type Device = { person_id: string; fid: string; key: string };

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const account = JSON.parse(Deno.env.get('FIREBASE_SERVICE_ACCOUNT') ?? 'null');

let token = { value: '', until: 0 };
/** Zugang zu Firebase, gilt eine Stunde. */
async function access(): Promise<string> {
  if (Date.now() < token.until) return token.value;
  const assertion = await new SignJWT({ scope: 'https://www.googleapis.com/auth/firebase.messaging' })
    .setProtectedHeader({ alg: 'RS256' }).setIssuer(account.client_email).setAudience(TOKEN_URL).setIssuedAt().setExpirationTime('1h')
    .sign(await importPKCS8(account.private_key, 'RS256'));
  const res = await fetch(TOKEN_URL, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) });
  if (!res.ok) throw new Error(`Anmeldung bei Firebase: ${res.status}`);
  const { access_token, expires_in } = await res.json();
  token = { value: access_token, until: Date.now() + (expires_in - 300) * 1000 };
  return token.value;
}

/** Base64 aus 12 Byte Zufall und dem verschlüsselten Text (PushService.java liest es so). */
async function seal(key: string, note: Note): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aes = await crypto.subtle.importKey('raw', Uint8Array.from(atob(key), (c) => c.charCodeAt(0)), 'AES-GCM', false, ['encrypt']);
  const text = new TextEncoder().encode(JSON.stringify({ title: note.title, text: note.text }));
  const box = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, text));
  return btoa(String.fromCharCode(...iv, ...box));
}

/** Nach 10 Minuten ist die Nachricht überholt, dann soll sie nicht mehr ankommen. */
async function send({ fid, key }: Device, note: Note, bearer: string): Promise<Response> {
  return await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
    method: 'POST', headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: { fid, data: { box: await seal(key, note) }, android: { priority: 'HIGH', ttl: '600s' } } }),
  });
}

const short = (x: unknown, max: number) => typeof x === 'string' && x.length > 0 && x.length <= max;

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    const { group, notes } = (await req.json().catch(() => null)) ?? {};
    const fine = short(group, 36) && Array.isArray(notes) && notes.length > 0 && notes.length <= 8 && notes.every((n: Note) => short(n?.to, 80) && short(n.title, 80) && short(n.text, 160));
    if (!fine) return Response.json({ error: 'Anfrage unvollständig' }, { status: 400 });

    const bearer = await access(); // vor der Bremse, damit ein neuer Versuch möglich bleibt
    // Prüft, dass beide in der Gruppe sind, und bremst: höchstens alle 20 Sekunden eine Nachricht je Gerät
    const { data, error } = await ctx.supabaseAdmin.rpc('push_targets', { p_sender: ctx.userClaims!.id, p_group: group, p_people: notes.map((n: Note) => n.to) });
    if (error) throw error;
    const devices: Device[] = data;
    const results = await Promise.all(devices.map(async (d) => ({ fid: d.fid, status: (await send(d, notes.find((n: Note) => n.to === d.person_id), bearer)).status })));

    const gone = results.filter((r) => r.status === 404).map((r) => r.fid); // App gelöscht oder Mitteilungen ausgeschaltet
    if (gone.length) await ctx.supabaseAdmin.from('push_devices').delete().in('fid', gone);
    const failed = results.filter((r) => r.status !== 200 && r.status !== 404);
    if (failed.length) {
      console.error('Firebase', failed.map((r) => r.status)); // ohne Kennungen, die Protokolle sind kein Speicher für Personen
      await ctx.supabaseAdmin.from('push_devices').update({ pushed_at: null }).in('fid', failed.map((r) => r.fid)); // das Handy am Steuer versucht es gleich noch einmal
    }
    return Response.json({ sent: results.length - gone.length - failed.length }, { status: failed.length ? 502 : 200 });
  }),
};
