// Bausteine für die Anmeldung: Wege neben E-Mail und Passwort sowie die Zeilen unter „Konto“.
// Gezeigt wird nur, was in Supabase eingeschaltet ist.
import { update } from '../state.js';
import { signInWays as ways, isLoggedIn, isGuest, inGroup, hasPassword, hasGoogle, hasPendingJoin, continueAsGuest, goToGoogle, leaveSignIn, signOut } from '../account.js';
import { h, btn, list, row, section, attempt, openSheet, closeSheet } from '../kit.js';
import { googleMark } from '../ui.js';
import { deleteLabel } from './deleteaccount.js';

const openFlow = (flow) => { closeSheet(); update((s) => { s.ui.flow = flow; }); };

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
  if (isGuest() && inGroup() && !confirm('Du hast kein Konto. Nach dem Abmelden ist dein Platz frei, und du brauchst eine neue Einladung. Dein Name und deine Adresse bleiben in der Gruppe stehen. Sollen sie weg, tippe stattdessen auf „Meine Daten löschen“. Trotzdem abmelden?')) return;
  closeSheet();
  attempt(signOut);
}

/** Letzte Zeilen unter „Konto“. */
export function accountRows() {
  const signOutRow = row({ title: 'Abmelden', tone: 'bad', chevron: false, onClick: askSignOut });
  const deleteRow = row({ title: deleteLabel(), tone: 'bad', onClick: () => openSheet('delete-account') });
  if (isGuest()) {
    return section(null, list(row({ title: 'Konto anlegen', sub: 'Dein Platz und deine Einträge bleiben', onClick: () => openFlow('register') }), signOutRow, deleteRow),
      { foot: 'Du bist ohne Konto dabei. Dein Platz ist nur auf diesem Gerät gespeichert. Mit einem Konto kommst du auch von anderen Geräten hinein.' });
  }
  return list(
    ways()?.google && !hasGoogle() ? row({ title: 'Mit Google verbinden', sub: 'Danach meldest du dich ohne Passwort an', onClick: once(goToGoogle) }) : null,
    hasPassword() ? row({ title: 'Passwort ändern', onClick: () => openFlow('password') }) : null,
    signOutRow, deleteRow);
}
