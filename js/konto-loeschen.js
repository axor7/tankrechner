// Webseite „Konto löschen“ (konto-loeschen.html): ohne die App, nur mit E-Mail und Passwort.
import { handleAuthRedirect, requestPasswordReset, storedUser } from './cloud.js';
import { DELETE_TEXTS, DELETE_WARNING, deleteAccount } from './deleteaccount.js';
import { h, toast } from './ui.js';

const root = document.getElementById('page');
const title = root.querySelector('h1');
const show = (...children) => root.replaceChildren(title, ...children.flat());
const text = (t) => h('p', { class: 'flow-text' }, t);
const input = (label, props) => h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), h('input', { required: true, ...props }));

/** Knopf sperren, solange etwas läuft; Fehler als Hinweis zeigen. */
async function busy(button, label, fn) {
  const before = button.textContent;
  button.disabled = true;
  button.textContent = label;
  try { await fn(); } catch (e) { toast(e.message, 'error'); } finally { button.disabled = false; button.textContent = before; }
}

/** recovery: über den Link aus der Mail gekommen und damit schon angemeldet – dann ohne Passwort. */
function start({ recovery = false } = {}) {
  const email = input('E-Mail', { type: 'email', autocomplete: 'email', value: storedUser()?.email || '' });
  const password = input('Passwort', { type: 'password', autocomplete: 'current-password' });
  const submit = h('button', { type: 'submit', class: 'btn danger full' }, 'Konto endgültig löschen');
  const forgot = h('button', { type: 'button', class: 'link-btn' }, 'Passwort vergessen?');
  const value = (el) => el.querySelector('input').value;
  forgot.addEventListener('click', () => {
    if (!email.querySelector('input').reportValidity()) return;
    busy(forgot, 'Einen Moment …', async () => {
      await requestPasswordReset(value(email).trim());
      show(text(`Falls es ein Konto für ${value(email).trim()} gibt, kommt gleich eine E-Mail mit einem Link. Damit kannst du ein neues Passwort festlegen oder dein Konto löschen.`));
    });
  });
  show(
    text(recovery ? `Du bist als ${storedUser()?.email} angemeldet und kannst dein Konto jetzt löschen.` : 'Melde dich hier mit deinem Spritfair-Konto an, um es zu löschen. Die App brauchst du dafür nicht.'),
    DELETE_TEXTS.map(([head, t]) => h('section', { class: 'sec' }, h('h2', {}, head), h('p', {}, t))),
    h('form', { class: 'stack', onsubmit: (e) => {
      e.preventDefault();
      busy(submit, 'Wird gelöscht …', async () => {
        await deleteAccount(recovery ? {} : { email: value(email).trim(), password: value(password) });
        show(text('Dein Konto ist gelöscht. Du musst nichts weiter tun.'));
        toast('Dein Konto ist gelöscht.', 'ok');
      });
    } }, recovery ? null : [email, password], h('p', { class: 'note' }, DELETE_WARNING), submit),
    recovery ? [] : forgot,
  );
}

const hash = location.hash;
if (hash) history.replaceState(null, '', location.pathname);
const redirect = await handleAuthRedirect(hash).catch((e) => ({ error: e.message }));
start({ recovery: redirect === 'recovery' });
if (redirect?.error) toast(redirect.error, 'error');
