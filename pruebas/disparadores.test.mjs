// Pruebas de lo que dispara los avisos: rondas, última hora y el reloj.
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { crearD1 } from './d1.mjs';
import { avisarNoticias, vueltaAvisos, avisarUltimaHora } from '../servidor/avisos.js';
import { guardarUltimaHora, horaMadrid } from '../servidor/comun.js';

const b64u = (b) => Buffer.from(b).toString('base64url');
const parNav = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
const KEYS = { p256dh: b64u(await crypto.subtle.exportKey('raw', parNav.publicKey)), auth: b64u(crypto.getRandomValues(new Uint8Array(16))) };
const parV = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
const VAPID = { VAPID_PUBLICA: b64u(await crypto.subtle.exportKey('raw', parV.publicKey)), VAPID_PRIVADA: (await crypto.subtle.exportKey('jwk', parV.privateKey)).d };
const DIA = '2026-12-02';
const a = (hhmm) => horaMadrid(DIA, hhmm);

let env, entregas;
beforeEach(() => {
  env = { DB: crearD1(), ...VAPID };
  entregas = 0;
  mock.method(globalThis, 'fetch', async () => { entregas++; return new Response(null, { status: 201 }); });
  env.DB.db.prepare('INSERT INTO avisos_suscripciones (endpoint, p256dh, auth, nivel, creada, actualizada) VALUES (?, ?, ?, ?, 0, 0)')
    .run('https://web.push.apple.com/uno', KEYS.p256dh, KEYS.auth, 'importante');
});
afterEach(() => mock.restoreAll());

const claves = () => env.DB.db.prepare('SELECT clave, tipo, titulo, cuerpo FROM avisos_enviados ORDER BY clave').all().map((f) => ({ ...f }));
function noticia(id, { importancia = 3, publicar = a('07:00'), edicion = null, titular = `Titular ${id}` } = {}) {
  env.DB.db.prepare(`INSERT INTO noticias (id, estado, publicar_en, categoria, titular, datos, edicion, creada, actualizada, importancia)
    VALUES (?, 'publicada', ?, 'espana', ?, ?, ?, 0, 0, ?)`).run(id, publicar, titular, JSON.stringify({ titular, entradilla: `Entradilla de ${id}` }), edicion, importancia);
}

test('ronda: avisa la noticia de importancia 4 y no la de 3', async () => {
  await avisarNoticias(env, [
    { id: 'n4', importancia: 4, titular: 'Cuatro', entradilla: 'E4', categoria: 'mundo' },
    { id: 'n3', importancia: 3, titular: 'Tres', entradilla: 'E3', categoria: 'mundo' }
  ], a('12:00'));
  // En el iPhone el título se corta en una línea: va la sección, y el titular entero en el cuerpo
  assert.deepEqual(claves(), [{ clave: 'noticia:n4', tipo: 'importante', titulo: 'Mundo', cuerpo: 'Cuatro' }]);
  assert.equal(entregas, 1);
});

test('una actualización de una noticia ya avisada no vuelve a avisar', async () => {
  await avisarNoticias(env, [{ id: 'vieja', importancia: 5, titular: 'V', entradilla: '' }], a('12:00'));
  await avisarNoticias(env, [{ id: 'nueva', importancia: 5, titular: 'N', entradilla: '', sustituye: 'vieja' }], a('13:00'));
  assert.deepEqual(claves().map((c) => c.clave), ['noticia:vieja']);
});

test('una actualización de una noticia que no se avisó sí avisa', async () => {
  await avisarNoticias(env, [{ id: 'nueva', importancia: 4, titular: 'N', entradilla: '', sustituye: 'vieja' }], a('13:00'));
  assert.deepEqual(claves().map((c) => c.clave), ['noticia:nueva']);
});

test('guardarUltimaHora dice si es nueva (texto distinto) o una actualización', async () => {
  const r1 = await guardarUltimaHora(env, { texto: 'Dimite el presidente', detalle: ['a'] }, 'x');
  assert.equal(r1.nueva, true);
  assert.equal(r1.valor.texto, 'Dimite el presidente');
  const r2 = await guardarUltimaHora(env, { texto: 'Dimite el presidente', detalle: ['a', 'b'] }, 'x');
  assert.equal(r2.nueva, false);
  const r3 = await guardarUltimaHora(env, null, 'x');
  assert.equal(r3.nueva, false);
});

test('avisarUltimaHora: llega aunque sea de madrugada y enlaza la noticia', async () => {
  const r = await avisarUltimaHora(env, { texto: 'Terremoto', id: 'sismo', desde: 123 }, a('03:00'));
  assert.equal(r.ok, true);
  assert.deepEqual(claves().map((c) => [c.titulo, c.cuerpo]), [['Última hora', 'Terremoto']]);
  assert.deepEqual(env.DB.db.prepare('SELECT clave, tipo, url FROM avisos_enviados').all().map((f) => ({ ...f })),
    [{ clave: 'ultimahora:123', tipo: 'ultimahora', url: '/noticia/sismo' }]);
});

test('reloj a las 7:05: un resumen de la mañana, sin avisos sueltos de sus noticias, y no se repite', async () => {
  noticia('m1', { importancia: 5, edicion: `${DIA} 1-manana`, titular: 'Lo gordo' });
  noticia('m2', { importancia: 4, edicion: `${DIA} 1-manana` });
  noticia('m3', { importancia: 3, edicion: `${DIA} 1-manana` });
  await vueltaAvisos(env, a('07:05'));
  assert.deepEqual(claves(), [{ clave: `manana:${DIA}`, tipo: 'manana', titulo: 'Lo que importa hoy', cuerpo: '· Lo gordo\n· Titular m2\n· Titular m3' }]);
  await vueltaAvisos(env, a('07:10'));
  assert.equal(claves().length, 1);
  assert.equal(entregas, 1);
});

test('reloj antes de las 7:00: la edición de la mañana aún no se ve y no hay resumen', async () => {
  noticia('m1', { importancia: 5, edicion: `${DIA} 1-manana` });
  await vueltaAvisos(env, a('06:55'));
  assert.equal(claves().length, 0);
});

test('un titular largo cabe entero en el cuerpo (hasta 180) y el título nunca pasa de la sección', async () => {
  const largo = 'Al menos 50 muertos y decenas de desaparecidos en el naufragio de un cayuco con unas 300 personas frente a la costa de Mauritania';
  await avisarNoticias(env, [{ id: 'l', importancia: 5, titular: largo, entradilla: '', categoria: 'zzz' }], a('12:00'));
  assert.deepEqual(claves().map((c) => [c.titulo, c.cuerpo]), [['pulso', largo]]);
});

test('reloj: avisa una importante programada que salió hace 3 min, no una de hace 3 h', async () => {
  noticia('reciente', { importancia: 4, publicar: a('12:57') });
  noticia('antigua', { importancia: 5, publicar: a('10:00') });
  noticia('futura', { importancia: 5, publicar: a('15:00') });
  await vueltaAvisos(env, a('13:00'));
  assert.deepEqual(claves().map((c) => c.clave), ['noticia:reciente']);
});

test('panel: «Enviar aviso» manda la noticia una vez, solo a editores', async () => {
  const { onRequestPost, onRequestGet } = await import('../functions/api/admin/avisos.js');
  noticia('gorda', { importancia: 3, publicar: Date.now() - 3600 * 1000, titular: 'Algo que contar' });
  const pedir = () => new Request('https://pulso.com.es/api/admin/avisos', { method: 'POST', body: JSON.stringify({ noticia: 'gorda' }) });
  const redactor = await onRequestPost({ request: pedir(), env, data: { usuario: { rol: 'redactor', email: 'r' } } });
  assert.equal(redactor.status, 403);
  const r = await onRequestPost({ request: pedir(), env, data: { usuario: { rol: 'editor', email: 'e@x' } } });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).enviados, 1);
  const otra = await (await onRequestPost({ request: pedir(), env, data: { usuario: { rol: 'editor', email: 'e@x' } } })).json();
  assert.equal(otra.motivo, 'ya avisado');
  const g = await (await onRequestGet({ env })).json();
  assert.deepEqual(g.suscripciones, { importante: 1, ultimahora: 0 });
  assert.equal(g.avisos[0].clave, 'manual:gorda');
  assert.deepEqual([g.avisos[0].titulo, g.avisos[0].cuerpo], ['España', 'Algo que contar']);
  assert.equal(g.avisos[0].autor, 'e@x');
});

test('una noticia avisada a mano no la vuelve a avisar el reloj, y al revés', async () => {
  const { onRequestPost } = await import('../functions/api/admin/avisos.js');
  const editor = { usuario: { rol: 'editor', email: 'e@x' } };
  const pedir = (id) => new Request('https://pulso.com.es/api/admin/avisos', { method: 'POST', body: JSON.stringify({ noticia: id }) });
  // Mediodía de ayer: ya publicado y fuera del silencio nocturno, sea la hora que sea al pasar el test
  const ayer = new Date(Date.now() - 86400000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
  const mediodia = horaMadrid(ayer, '12:00');
  // A mano primero; luego el reloj la ve salir
  noticia('mano', { importancia: 5, publicar: mediodia - 60 * 1000 });
  await onRequestPost({ request: pedir('mano'), env, data: editor });
  await vueltaAvisos(env, mediodia);
  // El reloj primero; luego alguien pulsa «Enviar aviso»
  noticia('auto', { importancia: 5, publicar: mediodia - 60 * 1000 });
  await avisarNoticias(env, [{ id: 'auto', importancia: 5, titular: 'A', entradilla: '' }], mediodia);
  const r = await (await onRequestPost({ request: pedir('auto'), env, data: editor })).json();
  assert.equal(r.motivo, 'ya avisado');
  assert.deepEqual(claves().map((c) => c.clave).sort(), ['manual:mano', 'noticia:auto']);
});
