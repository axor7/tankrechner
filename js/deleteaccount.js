// Konto löschen: Texte und Ablauf für das Fenster in der App (screens/deleteaccount.js) und die Webseite (konto-loeschen.html).
// Was genau verschwindet und was unter „Gelöschtes Konto“ stehen bleibt, regelt der Server: supabase/setup.sql, „Konto löschen“.
import { signIn, signOut, storedUser, deleteOwnAccount } from './cloud.js';
import { forgetRoutes } from './api.js';

export const deleteTexts = (user = storedUser()) => [
  ['Das wird gelöscht', `${user?.is_anonymous ? 'Deine Anmeldung auf diesem Gerät' : 'Dein Konto mit deiner E-Mail-Adresse'}, dein Name, deine Adresse, dein PayPal-Name und der Name deines Autos. Gruppen, in denen du allein bist, verschwinden ganz.`],
  ['Das bleibt in deinen Gruppen', 'Deine Fahrten und Zahlungen, damit die Abrechnung der anderen weiter stimmt. Dort steht dann „Gelöschtes Konto“ und statt deiner Adresse nur noch die ungefähre Gegend. Wenn du der einzige Admin bist, übernimmt jemand anders diese Rolle.'],
];
export const DELETE_WARNING = 'Das geht sofort und lässt sich nicht rückgängig machen. Kläre offene Beträge am besten vorher.';

/** Mit Google oder ohne Konto gibt es kein Passwort, dann wird nur nachgefragt. (Dieselbe Regel hat der Server: delete_account) */
export const needsPassword = (user = storedUser()) => !user?.is_anonymous && (user?.app_metadata?.providers || ['email']).includes('email');
export const reallyDelete = () => confirm('Wirklich alles endgültig löschen?');

/** Konto endgültig löschen und dieses Gerät abmelden. leave: so meldet sich die App ab. */
export async function deleteAccount({ email, password, leave = signOut } = {}) {
  if (password) await signIn(email, password);
  const uid = storedUser()?.id;
  await deleteOwnAccount();
  await leave().catch(signOut); // das Konto ist schon weg, also auf jeden Fall abmelden
  forgetDevice(uid);
}

/** Was auf diesem Gerät zu dem Konto gehört. Die Gruppe „Auf diesem Gerät“ bleibt, sie braucht kein Konto. */
function forgetDevice(uid) {
  forgetRoutes();
  try {
    for (const key of Object.keys(localStorage)) {
      if (key === 'tankrechner:account' || key === 'tankrechner:standort' || key.startsWith('tankrechner:seen-claims:') || (uid && key.startsWith('tankrechner:draft:') && key.includes(uid))) localStorage.removeItem(key);
    }
  } catch { /* Speicher gesperrt */ }
}
