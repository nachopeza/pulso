// Pruebas de «El pulso de la mañana»: alta con doble confirmación, baja en un clic y envío diario.
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { crearD1 } from './d1.mjs';
import { horaMadrid } from '../servidor/comun.js';
import { vueltaBoletin } from '../servidor/boletin.js';

const DIA = '2026-12-11';
const a = (h) => horaMadrid(DIA, h);
let env, enviados;
beforeEach(() => {
  env = { DB: crearD1(), BREVO_KEY: 'k', REMITENTE: 'hola@pulso.com.es', SITIO: 'https://pulso.com.es' };
  enviados = [];
  mock.method(globalThis, 'fetch', async (url, op) => { enviados.push({ url: String(url), cuerpo: JSON.parse(op.body) }); return new Response('{}', { status: 201 }); });
});
afterEach(() => mock.restoreAll());

const pedir = async (ruta, metodo, cuerpo) => {
  const m = await import(`../functions/api/boletin/${ruta}.js`);
  const fn = metodo === 'POST' ? m.onRequestPost : m.onRequestGet;
  const url = `https://pulso.com.es/api/boletin${ruta === 'index' ? '' : `/${ruta}`}`;
  return fn({ request: new Request(cuerpo?.q ? `${url}?${cuerpo.q}` : url, metodo === 'POST' && !cuerpo?.q ? { method: 'POST', body: JSON.stringify(cuerpo) } : { method: metodo }), env });
};
function edicion() {
  for (let i = 1; i <= 5; i++) {
    env.DB.db.prepare(`INSERT INTO noticias (id, estado, publicar_en, categoria, titular, datos, edicion, creada, actualizada, importancia)
      VALUES (?, 'publicada', ?, 'espana', ?, ?, ?, 0, 0, ?)`).run(`n${i}`, a('07:00'), `Titular ${i}`, JSON.stringify({ entradilla: `Entradilla ${i}` }), `${DIA} 1-manana`, 6 - i);
  }
  env.DB.db.prepare('INSERT INTO momentos (desde, datos, actualizado) VALUES (?, ?, 0)')
    .run(a('07:00'), JSON.stringify({ manana: { titulo: 'Para empezar', puntos: [{ id: 'n1', texto: 'Clave uno' }] } }));
}

test('alta: pide confirmación por email y hasta confirmar no recibe nada', async () => {
  const r = await pedir('index', 'POST', { email: 'Ana@Ejemplo.com', acepto: true });
  assert.equal(r.status, 200);
  assert.equal(enviados.length, 1);
  assert.deepEqual(enviados[0].cuerpo.to, [{ email: 'ana@ejemplo.com' }]);
  const { token } = env.DB.db.prepare('SELECT token FROM boletin').get();
  assert.match(enviados[0].cuerpo.htmlContent, new RegExp(`confirmar\\?t=${token}`));
  edicion();
  assert.deepEqual(await vueltaBoletin(env, a('07:10')), { enviados: 0 });
});

test('sin aceptar la casilla o con un email raro, no se apunta', async () => {
  assert.equal((await pedir('index', 'POST', { email: 'ana@ejemplo.com' })).status, 400);
  assert.equal((await pedir('index', 'POST', { email: 'no-es-email', acepto: true })).status, 400);
});

test('confirmado: recibe el boletín una sola vez al día, con su enlace de baja', async () => {
  await pedir('index', 'POST', { email: 'ana@ejemplo.com', acepto: true });
  const { token } = env.DB.db.prepare('SELECT token FROM boletin').get();
  const c = await pedir('confirmar', 'GET', { q: `t=${token}` });
  assert.equal(c.headers.get('Location'), 'https://pulso.com.es/?boletin=ok');
  enviados = [];
  assert.deepEqual(await vueltaBoletin(env, a('06:50')), { esperando: 'antes de las 7:00' });
  assert.deepEqual(await vueltaBoletin(env, a('07:05')), { esperando: 'la edición de la mañana' });
  edicion();
  const r = await vueltaBoletin(env, a('07:10'));
  assert.equal(r.enviados, 1);
  const b = enviados[0].cuerpo;
  assert.equal(b.subject, 'Clave uno');
  assert.deepEqual(b.messageVersions[0].params, { baja: `https://pulso.com.es/api/boletin/baja?t=${token}` });
  assert.match(b.htmlContent, /Titular 1/);
  assert.deepEqual(await vueltaBoletin(env, a('07:15')), { enviados: 0 });
});

test('baja en un clic: deja de recibirlo', async () => {
  await pedir('index', 'POST', { email: 'ana@ejemplo.com', acepto: true });
  const { token } = env.DB.db.prepare('SELECT token FROM boletin').get();
  await pedir('confirmar', 'GET', { q: `t=${token}` });
  const r = await pedir('baja', 'GET', { q: `t=${token}` });
  assert.match(await r.text(), /te has dado de baja/);
  edicion(); enviados = [];
  assert.deepEqual(await vueltaBoletin(env, a('07:10')), { enviados: 0 });
});

test('si Brevo falla, se vuelve a intentar en la siguiente vuelta', async () => {
  await pedir('index', 'POST', { email: 'ana@ejemplo.com', acepto: true });
  const { token } = env.DB.db.prepare('SELECT token FROM boletin').get();
  await pedir('confirmar', 'GET', { q: `t=${token}` });
  edicion();
  mock.restoreAll();
  mock.method(globalThis, 'fetch', async () => new Response('caído', { status: 500 }));
  assert.match((await vueltaBoletin(env, a('07:10'))).error, /Brevo: 500/);
  mock.restoreAll();
  mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 201 }));
  assert.equal((await vueltaBoletin(env, a('07:15'))).enviados, 1);
});
