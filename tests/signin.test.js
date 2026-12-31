import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { googleStart, googleReturn, googleInApp } from '../js/signin.js';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const page = { origin: 'https://example.org', pathname: '/app/index.html' };
const idToken = (claims) => `kopf.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.unterschrift`;

async function start(storage = memory()) {
  const url = new URL(await googleStart({ clientId: 'kennung', page, storage, now: 1000 }));
  return { storage, q: url.searchParams, state: url.searchParams.get('state') };
}

test('Google: Anmeldeseite mit fester Rücksprungadresse, nonce nur als Prüfsumme', async () => {
  const { storage, q, state } = await start();
  assert.equal(q.get('client_id'), 'kennung');
  assert.equal(q.get('redirect_uri'), 'https://example.org/app/');
  assert.equal(q.get('response_type'), 'id_token');
  const token = idToken({ given_name: 'Jörg', name: 'Jörg Muster' });
  const back = googleReturn(`#state=${state}&id_token=${token}&authuser=0`, { storage, now: 2000 });
  assert.equal(back.token, token);
  assert.equal(back.firstName, 'Jörg');
  assert.equal(createHash('sha256').update(back.nonce).digest('hex'), q.get('nonce'));
});

test('Google: gilt nur einmal, nur auf diesem Gerät und nicht ewig', async () => {
  const a = await start();
  const hash = `#state=${a.state}&id_token=${idToken({})}`;
  assert.ok(googleReturn(hash, { storage: memory(), now: 2000 }).error, 'anderes Gerät');
  assert.ok(googleReturn(hash, { storage: a.storage, now: 2000 }).token);
  assert.ok(googleReturn(hash, { storage: a.storage, now: 2000 }).error, 'zweites Mal');
  const b = await start();
  assert.ok(googleReturn(`#state=fremd&id_token=${idToken({})}`, { storage: b.storage, now: 2000 }).error, 'fremder Link');
  const c = await start();
  assert.ok(googleReturn(`#state=${c.state}&id_token=${idToken({})}`, { storage: c.storage, now: 1000 + 16 * 60_000 }).error, 'zu spät');
});

test('Google: Abbrechen ist kein Fehler, andere Adressen gehen es nichts an', async () => {
  const { storage, state } = await start();
  assert.deepEqual(googleReturn(`#error=access_denied&state=${state}`, { storage, now: 2000 }), { cancelled: true });
  for (const hash of ['', '#join=ABC234', '#access_token=x&refresh_token=y&type=recovery', '#error_code=otp_expired&error_description=x']) assert.equal(googleReturn(hash, { storage }), null);
});

test('Google in der App: das Handy bekommt nur die Prüfsumme der nonce, Abbrechen ist kein Fehler', async () => {
  let asked;
  const token = idToken({ given_name: 'Jörg' });
  const back = await googleInApp({ signIn: async (options) => { asked = options; return { token }; } }, 'kennung');
  assert.equal(asked.clientId, 'kennung');
  assert.deepEqual({ token: back.token, firstName: back.firstName }, { token, firstName: 'Jörg' });
  assert.equal(createHash('sha256').update(back.nonce).digest('hex'), asked.nonce);
  assert.equal(await googleInApp({ signIn: async () => ({}) }), null);
  await assert.rejects(googleInApp({ signIn: async () => { throw new Error('kein Google-Konto'); } }), /kein Google-Konto/);
});
