// Bausteine für die Anmeldung: Wege neben E-Mail und Passwort sowie die Zeilen unter „Konto“.
// Gezeigt wird nur, was in Supabase eingeschaltet ist.
import { update } from '../state.js';
import { signInWays as ways, isLoggedIn, isGuest, inGroup, hasPassword, hasGoogle, hasPendingJoin, continueAsGuest, goToGoogle, leaveSignIn, signOut } from '../account.js';
import { h, btn, list, row, section, attempt, closeSheet } from '../kit.js';

const openFlow = (flow) => { closeSheet(); update((s) => { s.ui.flow = flow; }); };

// Logo und Wortlaut nach den Vorgaben von Google (developers.google.com/identity/branding-guidelines)
const googleMark = () => h('span', { class: 'g-mark', 'aria-hidden': 'true', html: '<svg viewBox="0 0 48 48" width="20" height="20"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>' });

let busy = false;
const once = (fn) => () => {
  if (busy) return;
  busy = true;
  attempt(fn).finally(() => { busy = false; });
};

/** Über dem Formular für E-Mail und Passwort: „Ohne Konto mitfahren“ (mit Einladung) und „Weiter mit Google“. */
export function signInWays() {
  const w = ways() || {};
  const guest = w.guest && hasPendingJoin() && (!isLoggedIn() || isGuest());
  if (!guest && !w.google) return null;
  return h('div', { class: 'stack' },
    guest ? btn('Ohne Konto mitfahren', { kind: 'primary', full: true, onClick: once(async () => { await continueAsGuest(); leaveSignIn(); }) }) : null,
    guest ? h('p', { class: 'field-hint' }, 'Ein Konto kannst du später jederzeit anlegen. Dein Platz bleibt.') : null,
    w.google ? h('button', { type: 'button', class: 'btn google full', onclick: once(goToGoogle) }, googleMark(), 'Weiter mit Google') : null,
    h('p', { class: 'or' }, 'oder mit E-Mail'));
}

/** Abmelden – ohne Konto erst nach einer Warnung, weil der Platz danach frei ist. */
export function askSignOut() {
  if (isGuest() && inGroup() && !confirm('Du hast kein Konto. Nach dem Abmelden ist dein Platz frei, und du brauchst eine neue Einladung. Trotzdem abmelden?')) return;
  closeSheet();
  attempt(signOut);
}

/** Letzte Zeilen unter „Konto“. */
export function accountRows() {
  const signOutRow = row({ title: 'Abmelden', tone: 'bad', chevron: false, onClick: askSignOut });
  if (isGuest()) {
    return section(null, list(row({ title: 'Konto anlegen', sub: 'Dein Platz und deine Einträge bleiben', onClick: () => openFlow('register') }), signOutRow),
      { foot: 'Du bist ohne Konto dabei. Dein Platz ist nur auf diesem Gerät gespeichert. Mit einem Konto kommst du auch von anderen Geräten hinein.' });
  }
  return list(
    ways()?.google && !hasGoogle() ? row({ title: 'Mit Google verbinden', sub: 'Danach meldest du dich ohne Passwort an', onClick: once(goToGoogle) }) : null,
    hasPassword() ? row({ title: 'Passwort ändern', onClick: () => openFlow('password') }) : null,
    signOutRow);
}
