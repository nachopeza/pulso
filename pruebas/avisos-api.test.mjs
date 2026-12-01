// Pruebas de la API pública de avisos (functions/api/avisos.js)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { crearD1 } from './d1.mjs';
import { onRequestGet, onRequestPost, onRequestDelete } from '../functions/api/avisos.js';

const b64u = (b) => Buffer.from(b).toString('base64url');
const par = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
const KEYS = { p256dh: b64u(await crypto.subtle.exportKey('raw', par.publicKey)), auth: b64u(crypto.getRandomValues(new Uint8Array(16))) };
const EP = 'https://web.push.apple.com/abc';

let env;
beforeEach(() => { env = { DB: crearD1(), VAPID_PUBLICA: 'BPUBLICA' }; });
const pedir = (metodo, cuerpo) => new Request('https://pulso.com.es/api/avisos', { method: metodo, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
const filas = () => env.DB.db.prepare('SELECT endpoint, nivel FROM avisos_suscripciones').all();

test('GET devuelve la clave pública', async () => {
  const r = await onRequestGet({ env });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { clave: 'BPUBLICA' });
});

test('POST válido guarda la suscripción', async () => {
  const r = await onRequestPost({ request: pedir('POST', { suscripcion: { endpoint: EP, keys: KEYS }, nivel: 'ultimahora' }), env });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, nivel: 'ultimahora' });
  assert.deepEqual(filas().map((f) => ({ ...f })), [{ endpoint: EP, nivel: 'ultimahora' }]);
});

test('POST sin claves → 400 con el motivo', async () => {
  const r = await onRequestPost({ request: pedir('POST', { suscripcion: { endpoint: EP } }), env });
  assert.equal(r.status, 400);
  assert.ok((await r.json()).error);
  assert.equal(filas().length, 0);
});

test('POST con nivel desconocido guarda «importante»', async () => {
  await onRequestPost({ request: pedir('POST', { suscripcion: { endpoint: EP, keys: KEYS }, nivel: 'todo' }), env });
  assert.equal(filas()[0].nivel, 'importante');
});

test('DELETE borra la suscripción', async () => {
  await onRequestPost({ request: pedir('POST', { suscripcion: { endpoint: EP, keys: KEYS } }), env });
  const r = await onRequestDelete({ request: pedir('DELETE', { endpoint: EP }), env });
  assert.equal(r.status, 200);
  assert.equal(filas().length, 0);
});
