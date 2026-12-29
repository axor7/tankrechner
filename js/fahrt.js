// Die unsichtbare Seite der App (app/fahrt.html), die eine Fahrt begleitet. Der Dienst (LocationShareService.java) öffnet sie, wenn
// die Person am Steuer zu Hause wegfährt oder auf „Losfahren“ tippt, auch bei geschlossener App. Android hält sie nie an, anders als
// die sichtbare Seite, die nach 5 Minuten im Hintergrund stillsteht. Den Stand auf dem Gerät liest sie nur (siehe js/lesend.js).
import { initAccount, groupId, claims } from './account.js';
import { sendRide, pushRide } from './cloud.js';
import { createDrive, rideOf, ON } from './drive.js';
import { eventText } from './live.js';

const host = window.SpritfairDrive; // show(json), end(grund)
const params = new URLSearchParams(location.search);
const TEST = document.documentElement.dataset.test === 'true'; // mit LIVE=1 gebaut: alles wie in echt, nur geht nichts hinaus
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Reihe nach verschicken. Im Funkloch kommt der nächste Stand ohnehin gleich, nur „losgefahren“ und „gleich da“ werden nachgeholt. */
function outlet(send) {
  const missed = new Map(); // Person → Ereignis
  let last = Promise.resolve();
  return (list) => {
    last = last.then(async () => {
      const seats = claims(); // leer: noch nie Netz gehabt
      const out = list.filter((x) => !seats.size || seats.has(x.to)).map((x) => ({ ...x, event: x.event || missed.get(x.to) || null }));
      if (!out.length) return;
      try {
        if (!seats.size) throw new Error('noch keine Mitglieder');
        await send(out);
        for (const x of out) missed.delete(x.to);
      } catch { for (const x of out) if (x.event) missed.set(x.to, x.event); }
    });
    return last;
  };
}

async function start() {
  await Promise.race([initAccount(), wait(8000)]); // neuester Stand der Gruppe, ohne Netz der letzte auf dem Gerät
  const load = () => (ON || TEST ? rideOf(params.get('tag'), TEST ? Date.now() : null) : null);
  for (let i = 0; load()?.exact === false && i < 30; i++) await wait(300); // der erste Aufruf holt die Strecke, falls sie noch fehlt
  const ride = load();
  if (!ride) { host.end('nobody'); return; }
  const live = outlet((list) => sendRide(groupId(), ride.driver, list));
  const push = outlet(async (list) => { // für alle, deren App gerade zu ist
    const notes = list.filter((x) => x.event).map((x) => ({ to: x.to, ...eventText(x.event, x.state) }));
    if (notes.length) await pushRide(groupId(), notes);
  });
  let sending = Promise.resolve();
  const drive = createDrive(ride, {
    deliver: (list) => { if (ON) sending = Promise.all([live(list), push(list)]); },
    show: (x) => host.show(JSON.stringify(x)),
    end: (reason) => { Promise.race([sending, wait(5000)]).then(() => host.end(reason)); },
  });
  drive.step();
  setInterval(() => drive.step(), 1000);
  window.drive = drive; // ab jetzt ruft der Dienst drive.step({ lat, lng, accuracy, speed, at }) und drive.stop()
  const { queued } = window;
  if (queued) drive[queued.stop ? 'stop' : 'step'](queued);
}
start();
