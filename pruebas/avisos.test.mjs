// Pruebas de las suscripciones y del envío de avisos (servidor/avisos.js).
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { crearD1 } from './d1.mjs';
import { suscribir, darDeBaja, avisar, enSilencio, terminarPendientes } from '../servidor/avisos.js';
import { horaMadrid } from '../servidor/comun.js';

const b64u = (b) => Buffer.from(b).toString('base64url');
const a = (hhmm, dia = '2026-12-02') => horaMadrid(dia, hhmm);

// Claves válidas de un "navegador" (se reutilizan: lo que cambia entre suscripciones es el endpoint)
const parNav = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
const KEYS = { p256dh: b64u(await crypto.subtle.exportKey('raw', parNav.publicKey)), auth: b64u(crypto.getRandomValues(new Uint8Array(16))) };
const parV = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
const VAPID = { VAPID_PUBLICA: b64u(await crypto.subtle.exportKey('raw', parV.publicKey)), VAPID_PRIVADA: (await crypto.subtle.exportKey('jwk', parV.privateKey)).d };

let env, entregados, muertos;
const ep = (n) => `https://web.push.apple.com/sub-${n}`;
beforeEach(() => {
  env = { DB: crearD1(), ...VAPID };
  entregados = [];
  muertos = new Set();
  mock.method(globalThis, 'fetch', async (url) => {
    if (muertos.has(url)) return new Response(null, { status: 410 });
    entregados.push(url);
    return new Response(null, { status: 201 });
  });
});
afterEach(() => mock.restoreAll());

const filas = (sql) => env.DB.db.prepare(sql).all();
const aviso = (n, tipo = 'importante') => ({ clave: `noticia:n${n}`, tipo, titulo: `Titular ${n}`, cuerpo: 'Entradilla', url: `/noticia/n${n}` });

test('suscribir dos veces el mismo endpoint deja una fila con el último nivel', async () => {
  await suscribir(env, { endpoint: ep(1), keys: KEYS }, 'importante');
  const r = await suscribir(env, { endpoint: ep(1), keys: KEYS }, 'ultimahora');
  assert.deepEqual(r, { ok: true, nivel: 'ultimahora' });
  const f = filas('SELECT endpoint, nivel FROM avisos_suscripciones');
  assert.equal(f.length, 1);
  assert.equal(f[0].nivel, 'ultimahora');
});

test('suscribir rechaza http:// y servicios que no son de push', async () => {
  await assert.rejects(suscribir(env, { endpoint: 'http://web.push.apple.com/x', keys: KEYS }, 'importante'));
  await assert.rejects(suscribir(env, { endpoint: 'https://malo.example.com/x', keys: KEYS }, 'importante'));
  await assert.rejects(suscribir(env, { endpoint: ep(2), keys: {} }, 'importante'));
  assert.equal(filas('SELECT * FROM avisos_suscripciones').length, 0);
});

test('suscribir acepta los servicios de Apple, Google, Mozilla y Microsoft', async () => {
  for (const u of ['https://web.push.apple.com/a', 'https://fcm.googleapis.com/fcm/send/b',
    'https://updates.push.services.mozilla.com/wpush/v2/c', 'https://wns2-par02p.notify.windows.com/w/?token=d']) {
    await suscribir(env, { endpoint: u, keys: KEYS }, 'importante');
  }
  assert.equal(filas('SELECT * FROM avisos_suscripciones').length, 4);
});

test('darDeBaja borra la suscripción', async () => {
  await suscribir(env, { endpoint: ep(1), keys: KEYS }, 'importante');
  await darDeBaja(env, ep(1));
  assert.equal(filas('SELECT * FROM avisos_suscripciones').length, 0);
});

test('importante llega solo a «importante»; última hora llega a todos', async () => {
  await suscribir(env, { endpoint: ep(1), keys: KEYS }, 'importante');
  await suscribir(env, { endpoint: ep(2), keys: KEYS }, 'ultimahora');
  const r = await avisar(env, aviso(1), a('12:00'));
  assert.equal(r.enviados, 1);
  assert.deepEqual(entregados, [ep(1)]);
  entregados = [];
  const u = await avisar(env, { clave: 'ultimahora:1', tipo: 'ultimahora', titulo: 'Última hora', cuerpo: 'x', url: '/' }, a('12:05'));
  assert.equal(u.enviados, 2);
  assert.deepEqual(entregados.sort(), [ep(1), ep(2)]);
});

test('la misma clave se avisa una sola vez, también si llegan dos a la vez', async () => {
  await suscribir(env, { endpoint: ep(1), keys: KEYS }, 'importante');
  const [r1, r2] = await Promise.all([avisar(env, aviso(1), a('12:00')), avisar(env, aviso(1), a('12:00'))]);
  assert.equal(entregados.length, 1);
  assert.equal([r1, r2].filter((r) => r.motivo === 'ya avisado').length, 1);
  const r3 = await avisar(env, aviso(1), a('13:00'));
  assert.equal(r3.motivo, 'ya avisado');
  assert.equal(entregados.length, 1);
});

test('el 7.º aviso importante del día no sale (tope de 6)', async () => {
  await suscribir(env, { endpoint: ep(1), keys: KEYS }, 'importante');
  for (let i = 1; i <= 6; i++) assert.equal((await avisar(env, aviso(i), a('10:00'))).ok, true);
  const r = await avisar(env, aviso(7), a('18:00'));
  assert.deepEqual([r.ok, r.motivo], [false, 'tope']);
  assert.equal(entregados.length, 6);
  // El resumen de la mañana y la última hora no cuentan para el tope
  assert.equal((await avisar(env, { clave: 'ultimahora:9', tipo: 'ultimahora', titulo: 'U', url: '/' }, a('18:01'))).ok, true);
  // Al día siguiente vuelve a haber hueco
  assert.equal((await avisar(env, aviso(8), a('10:00', '2026-12-03'))).ok, true);
});

test('silencio de 23:30 a 7:00, salvo la última hora', async () => {
  await suscribir(env, { endpoint: ep(1), keys: KEYS }, 'importante');
  assert.equal(enSilencio(a('23:29')), false);
  assert.equal(enSilencio(a('23:45')), true);
  assert.equal(enSilencio(a('06:30')), true);
  assert.equal(enSilencio(a('07:00')), false);
  assert.equal((await avisar(env, aviso(1), a('23:45'))).motivo, 'silencio');
  assert.equal((await avisar(env, { ...aviso(2), tipo: 'manana' }, a('06:30'))).motivo, 'silencio');
  assert.equal((await avisar(env, { clave: 'ultimahora:2', tipo: 'ultimahora', titulo: 'U', url: '/' }, a('02:00'))).ok, true);
  // Lo que cae en silencio no queda reservado: si se vuelve a intentar de día, sale
  assert.equal((await avisar(env, aviso(1), a('08:00'))).ok, true);
});

test('una suscripción que responde 410 se borra', async () => {
  await suscribir(env, { endpoint: ep(1), keys: KEYS }, 'importante');
  await suscribir(env, { endpoint: ep(2), keys: KEYS }, 'importante');
  muertos.add(ep(2));
  const r = await avisar(env, aviso(1), a('12:00'));
  assert.deepEqual([r.enviados, r.fallidos], [1, 1]);
  assert.deepEqual(filas('SELECT endpoint FROM avisos_suscripciones').map((f) => f.endpoint), [ep(1)]);
});

test('con 1000 suscripciones manda 900 y deja 100 pendientes que termina el reloj', async () => {
  const st = env.DB.db.prepare('INSERT INTO avisos_suscripciones (endpoint, p256dh, auth, nivel, creada, actualizada) VALUES (?, ?, ?, ?, 0, 0)');
  for (let i = 0; i < 1000; i++) st.run(ep(String(i).padStart(4, '0')), KEYS.p256dh, KEYS.auth, 'importante');
  const r = await avisar(env, aviso(1), a('12:00'));
  assert.deepEqual([r.enviados, r.pendientes], [900, 100]);
  const n = await terminarPendientes(env);
  assert.equal(n, 100);
  assert.equal(new Set(entregados).size, 1000);
  assert.equal(entregados.length, 1000);
  assert.equal(filas('SELECT pendientes FROM avisos_enviados')[0].pendientes, 0);
});
