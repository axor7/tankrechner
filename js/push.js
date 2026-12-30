// „Max ist losgefahren“ und „Max ist in 10 Minuten da“ bei geschlossener App (nur Android). Wer das einschaltet, bekommt vom Handy
// eine zufällige Kennung bei Google und einen Schlüssel. Beides kennt auch unser Server, damit nur dieses Handy die Texte lesen kann.
import { setPush } from './cloud.js';
import { accountReady, isLoggedIn, myUserId } from './account.js';
import { pushNative } from './platform.js';
import { ON } from './drive.js';

let phone = { possible: false, on: false, allowed: true, fid: '', key: '' }; // Antwort von PushPlugin.state
let known = ''; // für welches Konto und welche Kennung es der Server schon weiß

export const pushState = () => phone;
/** Gibt es die Einstellung hier? Vorher ist „Standort beim Fahren“ ausgeschaltet, dann gäbe es nichts mitzuteilen. */
export const canPush = () => ON && phone.possible && isLoggedIn();

/** Einschalten oder ausschalten. true: hat geklappt, false: Das Handy erlaubt keine Mitteilungen. */
export async function switchPush(on) {
  if (on) {
    const next = await pushNative().on();
    if (!next.on) { phone = next; return false; }
    try { await setPush(next, true); } catch (e) { phone = await pushNative().off(); throw e; }
    phone = next;
    known = `${myUserId()}|${next.fid}`;
    return true;
  }
  const { fid } = phone;
  phone = await pushNative().off(); // zuerst auf dem Handy, das geht auch ohne Netz
  known = '';
  if (fid) await setPush({ fid }, false).catch(() => {}); // sonst merkt es der Server bei der nächsten Mitteilung
  return true;
}

/** Beim Start und nach dem Anmelden: Kennt der Server dieses Handy noch? Google vergibt manchmal eine neue Kennung. */
async function check() {
  if (!phone.on || !accountReady()) return;
  if (!isLoggedIn()) { await switchPush(false); return; } // woanders abgemeldet oder das Konto gelöscht: auch bei Google abmelden
  if (known === `${myUserId()}|${phone.fid}`) return;
  known = `${myUserId()}|${phone.fid}`;
  try { await setPush(phone, true); } catch { known = ''; }
}

export async function initPush(render) {
  if (!ON || !pushNative()) return;
  document.addEventListener('account-changed', check);
  document.addEventListener('signing-out', (e) => { if (phone.on) e.detail.push(switchPush(false)); }); // js/account.js wartet darauf
  phone = await pushNative().state();
  check();
  render();
}
