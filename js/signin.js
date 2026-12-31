// Anmelden mit Google (nur Logik, ohne Oberfläche und ohne Server – wird getestet).
//
// Die App schickt zur Anmeldeseite von Google. Zurück kommt in der Adresse (#id_token=…) ein von Google unterschriebener
// Ausweis, den Supabase prüft. So wird kein Skript von Google geladen, es gibt kein Geheimnis in der App, und Google
// nennt beim Anmelden die Adresse der App statt der von Supabase.
// Der Ausweis gilt nur zusammen mit einer Zufallszahl (nonce), die dieses Gerät nie verlässt: Supabase vergleicht sie mit
// der Prüfsumme im Ausweis. Ein abgefangener oder untergeschobener Link nützt deshalb nichts.

/** Kennung der App bei Google (kein Geheimnis). */
const GOOGLE_CLIENT_ID = '323751278255-4b23fjopdgpngg6ffd4mmgq851mumbrn.apps.googleusercontent.com';

const KEY = 'tankrechner:google';
const MAX_AGE = 15 * 60_000;
const FAILED = 'Die Anmeldung mit Google hat nicht geklappt. Bitte versuche es noch einmal.';

const random = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (text) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), (b) => b.toString(16).padStart(2, '0')).join('');

/** Adresse der Anmeldeseite; merkt sich auf dem Gerät, was beim Zurückkommen passen muss. */
export async function googleStart({ clientId = GOOGLE_CLIENT_ID, page = location, storage = localStorage, now = Date.now() } = {}) {
  const nonce = random();
  const state = random();
  storage.setItem(KEY, JSON.stringify({ nonce, state, at: now }));
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${page.origin}${page.pathname.replace(/index\.html$/, '')}`,
    response_type: 'id_token',
    scope: 'openid email profile',
    prompt: 'select_account',
    state,
    nonce: await sha256(nonce),
  })}`;
}

/** In der Android-App: Das Handy zeigt seine Google-Konten selbst (native = googleNative()). → { token, nonce, firstName } oder null (abgebrochen) */
export async function googleInApp(native, clientId = GOOGLE_CLIENT_ID) {
  const nonce = random();
  const { token } = await native.signIn({ clientId, nonce: await sha256(nonce) });
  return token ? { token, nonce, firstName: firstName(token) } : null;
}

/** Vorname aus dem Ausweis (geprüft wird er von Supabase, hier geht es nur um die Anrede). */
function firstName(token) {
  try {
    const bytes = Uint8Array.from(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const c = JSON.parse(new TextDecoder().decode(bytes));
    return c.given_name || c.name || '';
  } catch { return ''; }
}

/**
 * Kommt man gerade von Google zurück? → { token, nonce, firstName }, { error }, { cancelled: true } oder null (nein).
 * Gilt nur einmal und nur, wenn die Anmeldung auf diesem Gerät begonnen hat.
 */
export function googleReturn(hash, { storage = localStorage, now = Date.now() } = {}) {
  const q = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  if (!q.get('state') || !(q.get('id_token') || q.get('error'))) return null;
  let started = null;
  try { started = JSON.parse(storage.getItem(KEY)); storage.removeItem(KEY); } catch { /* unlesbar: gilt als nicht begonnen */ }
  if (!started || started.state !== q.get('state') || now - started.at > MAX_AGE) return { error: FAILED };
  if (q.get('error')) return q.get('error') === 'access_denied' ? { cancelled: true } : { error: FAILED };
  return { token: q.get('id_token'), nonce: started.nonce, firstName: firstName(q.get('id_token')) };
}
