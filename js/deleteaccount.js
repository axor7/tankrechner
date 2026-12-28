// Konto löschen: Texte und Ablauf für das Fenster in der App (screens/deleteaccount.js) und die Webseite (konto-loeschen.html).
// Was genau verschwindet und was unter „Gelöschtes Konto“ stehen bleibt, regelt der Server: supabase/setup.sql, „Konto löschen“.
import { signIn, signOut, storedUser, deleteOwnAccount } from './cloud.js';

export const DELETE_TEXTS = [
  ['Das wird gelöscht', 'Dein Konto mit E-Mail und Passwort, dein Name, deine Adresse, dein PayPal-Name und der Name deines Autos. Gruppen, in denen du allein bist, verschwinden ganz.'],
  ['Das bleibt in deinen Gruppen', 'Deine Fahrten und Zahlungen, damit die Abrechnung der anderen weiter stimmt. Dort steht dann „Gelöschtes Konto“, und statt deiner Adresse nur noch die ungefähre Gegend. Bist du der einzige Admin, übernimmt jemand anderes.'],
];
export const DELETE_WARNING = 'Das geht sofort und lässt sich nicht rückgängig machen. Kläre offene Beträge am besten vorher.';

/**
 * Konto endgültig löschen und dieses Gerät abmelden. Das Passwort ist nötig, weil der Server eine frische Anmeldung verlangt
 * (ohne: gerade über den Link aus der „Passwort vergessen“-Mail gekommen). leave: so meldet sich die App ab.
 */
export async function deleteAccount({ email, password, leave = signOut }) {
  if (password) await signIn(email, password);
  const uid = storedUser()?.id;
  await deleteOwnAccount();
  await leave();
  forgetDevice(uid);
}

/** Was auf diesem Gerät zu dem Konto gehört. Die Gruppe „Auf diesem Gerät“ bleibt, sie braucht kein Konto. */
function forgetDevice(uid) {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key === 'tankrechner:account' || key.startsWith('tankrechner:seen-claims:') || (uid && key.startsWith('tankrechner:draft:') && key.includes(uid))) localStorage.removeItem(key);
    }
  } catch { /* Speicher gesperrt */ }
}
