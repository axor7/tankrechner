// Nur für app/fahrt.html, vor allem anderen: Die unsichtbare Seite ändert nichts am Stand auf dem Gerät, sonst überschriebe sie, was
// jemand gerade in der App einträgt. Ausgenommen ist die Anmeldung, die sich unterwegs erneuert (AUTH_KEY in js/cloud.js).
for (const name of ['setItem', 'removeItem']) {
  const real = Storage.prototype[name];
  Storage.prototype[name] = function change(key, ...rest) { if (this !== localStorage || key.startsWith('tankrechner-auth')) real.call(this, key, ...rest); };
}
