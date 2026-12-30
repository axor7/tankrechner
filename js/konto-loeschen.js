// Webseite „Konto löschen“ (konto-loeschen.html): ohne die App, mit E-Mail und Passwort oder mit Google.
import { handleAuthRedirect, requestPasswordReset, signInOptions, signInWithGoogle, storedUser } from './cloud.js';
import { deleteTexts, DELETE_WARNING, needsPassword, reallyDelete, deleteAccount } from './deleteaccount.js';
import { GOOGLE_CLIENT_ID, googleStart, googleReturn } from './signin.js';
import { legalPages } from './legal.js';
import { h, googleMark, toast } from './ui.js';

const root = document.getElementById('page');
const title = root.querySelector('h1');
const legal = legalPages().map(([name, url]) => h('a', { class: 'link-btn', href: url }, name));
const show = (...children) => root.replaceChildren(title, ...children.flat(), ...legal);
const text = (t) => h('p', { class: 'flow-text' }, t);
const input = (label, props) => h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), h('input', { required: true, ...props }));
const link = (label, onclick) => h('button', { type: 'button', class: 'link-btn', onclick }, label);

/** Knopf sperren, solange etwas läuft; Fehler als Hinweis zeigen. */
async function busy(button, label, fn) {
  const before = [...button.childNodes];
  button.disabled = true;
  button.textContent = label;
  try { await fn(); } catch (e) { toast(e.message, 'error'); } finally { button.disabled = false; button.replaceChildren(...before); }
}

const texts = (user) => deleteTexts(user).map(([head, t]) => h('section', { class: 'sec' }, h('h2', {}, head), h('p', {}, t)));

function form(user, fields, credentials) {
  const submit = h('button', { type: 'submit', class: 'btn danger full' }, user?.is_anonymous ? 'Alles endgültig löschen' : 'Konto endgültig löschen');
  return h('form', { class: 'stack', onsubmit: (e) => {
    e.preventDefault();
    if (!fields.length && !reallyDelete()) return;
    busy(submit, 'Wird gelöscht …', async () => {
      await deleteAccount(credentials());
      show(text(`${user?.is_anonymous ? 'Deine Daten sind' : 'Dein Konto ist'} gelöscht. Du musst nichts weiter tun.`));
      document.getElementById('toast')?.remove(); // ein früheres „Passwort falsch“
    });
  } }, fields, h('p', { class: 'note' }, DELETE_WARNING), submit);
}

/** Schon angemeldet und kein Passwort nötig: über Google, über den Link aus der Mail oder ohne Konto auf diesem Gerät. */
function signedIn(user) {
  show(
    text(user.is_anonymous ? 'Du fährst auf diesem Gerät ohne Konto mit und kannst hier alle deine Daten löschen.' : `Du bist als ${user.email} angemeldet und kannst dein Konto jetzt löschen.`),
    texts(user), form(user, [], () => ({})), link('Ein anderes Konto löschen', signIn),
  );
}

function signIn() {
  const user = storedUser();
  const email = input('E-Mail', { type: 'email', autocomplete: 'email', value: user?.email || '' });
  const password = input('Passwort', { type: 'password', autocomplete: 'current-password' });
  const value = (el) => el.querySelector('input').value;
  const fields = form({}, [email, password], () => ({ email: value(email).trim(), password: value(password) }));
  show(
    text('Melde dich hier mit deinem Spritfair-Konto an, um es zu löschen. Die App brauchst du dafür nicht.'),
    texts({}), fields,
    link('Passwort vergessen?', ({ currentTarget: button }) => {
      if (!email.querySelector('input').reportValidity()) return;
      busy(button, 'Einen Moment …', async () => {
        await requestPasswordReset(value(email).trim());
        show(text(`Falls es ein Konto für ${value(email).trim()} gibt, kommt gleich eine E-Mail mit einem Link. Damit kannst du ein neues Passwort festlegen oder dein Konto löschen.`));
      });
    }),
  );
  if (GOOGLE_CLIENT_ID) signInOptions().then(({ google }) => google && fields.prepend(
    h('button', { type: 'button', class: 'btn google full', onclick: ({ currentTarget: button }) => busy(button, 'Einen Moment …', async () => location.assign(await googleStart())) }, googleMark(), 'Weiter mit Google'))).catch(() => {}); // ohne Netz geht hier ohnehin nichts
}

/** Zurück von Google. Gab es zu dem Google-Konto noch keins, hat die Anmeldung gerade ein leeres angelegt: gleich wieder weg damit. */
async function backFromGoogle({ token, nonce, error }) {
  if (error) throw new Error(error);
  if (!token) return null; // abgebrochen
  const user = await signInWithGoogle({ token, nonce });
  if (Math.abs(Date.now() - Date.parse(user.created_at)) > 60_000) return user;
  await deleteAccount();
  throw new Error(`Zu ${user.email} gibt es kein Spritfair-Konto.`);
}

const hash = location.hash;
if (hash) history.replaceState(null, '', location.pathname);
const google = googleReturn(hash);
let user = null;
try {
  if (google) user = await backFromGoogle(google);
  else {
    const redirect = await handleAuthRedirect(hash);
    if (redirect?.error) throw new Error(redirect.error);
    if (redirect === 'recovery' || (storedUser() && !needsPassword())) user = storedUser();
  }
} catch (e) { toast(e.message, 'error'); }
if (user) signedIn(user); else signIn();
