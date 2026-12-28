// Fenster „Konto löschen“ (openSheet('delete-account')).
import { update } from '../state.js';
import { myEmail, isGuest, signOut, localHasData } from '../account.js';
import { deleteTexts, DELETE_WARNING, needsPassword, reallyDelete, deleteAccount } from '../deleteaccount.js';
import { h, section, btn, note, field, registerSheet, sheet, closeSheet, attempt, toast } from '../kit.js';

/** Wer ohne Konto mitfährt, hat keins, das man löschen könnte – wohl aber Daten. */
export const deleteLabel = () => (isGuest() ? 'Meine Daten löschen' : 'Konto löschen');

const form = { password: '', busy: false };
const rerender = () => update(() => {});

function submit() {
  if (form.busy) return;
  if (needsPassword()) {
    if (!form.password) { document.querySelector('#delete-account input')?.focus(); return; }
  } else if (!reallyDelete()) return;
  const done = isGuest() ? 'Deine Daten sind gelöscht.' : 'Dein Konto ist gelöscht.';
  form.busy = true; rerender();
  attempt(async () => {
    await deleteAccount({ email: myEmail(), password: form.password, leave: () => signOut({ deleted: true }) });
    closeSheet();
    update((s) => { s.localRoutes = {}; Object.assign(s.ui, { flow: null, screen: 'rides', welcomeDone: localHasData() }); });
    toast(done, 'ok');
  }).finally(() => { form.busy = false; form.password = ''; rerender(); });
}

registerSheet('delete-account', () => sheet({
  title: deleteLabel(), sub: myEmail() || null,
  body: [
    ...deleteTexts().map(([title, text]) => section(title, h('p', {}, text))),
    note(DELETE_WARNING),
    needsPassword() ? h('form', { id: 'delete-account', onsubmit: (e) => { e.preventDefault(); submit(); } },
      field('Dein Passwort', h('input', { type: 'password', autocomplete: 'current-password', value: form.password, disabled: form.busy, 'data-focus-key': 'del-pw', oninput: (e) => { form.password = e.target.value; } }), 'Zur Sicherheit, damit niemand anderes dein Konto löscht.')) : null,
  ],
  foot: btn(form.busy ? 'Wird gelöscht …' : isGuest() ? 'Alles endgültig löschen' : 'Konto endgültig löschen', { kind: 'danger', full: true, disabled: form.busy, onClick: submit }),
}));
document.addEventListener('sheet-closed', () => { form.password = ''; });
