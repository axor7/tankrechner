// Fenster „Konto löschen“ (openSheet('delete-account')).
import { update } from '../state.js';
import { myEmail, signOut, localHasData } from '../account.js';
import { DELETE_TEXTS, DELETE_WARNING, deleteAccount } from '../deleteaccount.js';
import { h, section, btn, note, field, registerSheet, sheet, closeSheet, attempt, toast } from '../kit.js';

const form = { password: '', busy: false };
const rerender = () => update(() => {});

function submit() {
  if (!form.password || form.busy) return;
  form.busy = true; rerender();
  attempt(async () => {
    await deleteAccount({ email: myEmail(), password: form.password, leave: signOut });
    closeSheet();
    update((s) => { s.localRoutes = {}; Object.assign(s.ui, { flow: null, screen: 'rides', welcomeDone: localHasData() }); });
    toast('Dein Konto ist gelöscht.', 'ok');
  }).finally(() => { form.busy = false; form.password = ''; rerender(); });
}

registerSheet('delete-account', () => sheet({
  title: 'Konto löschen', sub: myEmail(),
  body: [
    ...DELETE_TEXTS.map(([title, text]) => section(title, h('p', {}, text))),
    note(DELETE_WARNING),
    h('form', { id: 'delete-account', onsubmit: (e) => { e.preventDefault(); submit(); } },
      field('Dein Passwort', h('input', { type: 'password', autocomplete: 'current-password', value: form.password, disabled: form.busy, 'data-focus-key': 'del-pw', oninput: (e) => { form.password = e.target.value; } }), 'Zur Sicherheit, damit niemand anderes dein Konto löscht.')),
  ],
  foot: btn(form.busy ? 'Wird gelöscht …' : 'Konto endgültig löschen', { kind: 'danger', full: true, disabled: form.busy, onClick: () => { if (form.password) submit(); else document.querySelector('#delete-account input')?.focus(); } }),
}));
document.addEventListener('sheet-closed', () => { form.password = ''; });
