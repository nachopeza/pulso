// Pruebas de la escaleta que se aprueba sola (desde el 6 de diciembre de 2026, en la siguiente vuelta del reloj).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { crearD1 } from './d1.mjs';
import { aprobarVencidas } from '../servidor/buffer.js';

const DIA = '2026-12-02';
let env;
beforeEach(() => { env = { DB: crearD1(), AGENTE_KEY: 'k', SITIO: 'https://pulso.com.es' }; });
const filas = () => env.DB.db.prepare('SELECT id, tanda, estado, auto_en FROM piezas ORDER BY id').all().map((f) => ({ ...f }));
const editor = { usuario: { rol: 'editor', email: 'e@x' } };
const pieza = (hora, red = 'bluesky') => ({ hora, red, serie: 'Buenos días', texto: `Texto ${hora} ${red} https://pulso.com.es/` });

async function entregar(tanda, piezas) {
  const { onRequestPost } = await import('../functions/api/agente/escaleta.js');
  const r = await onRequestPost({ request: new Request('https://pulso.com.es/api/agente/escaleta', {
    method: 'POST', headers: { Authorization: 'Bearer k' }, body: JSON.stringify({ tanda, dia: DIA, piezas })
  }), env });
  return r.json();
}
const post = async (ruta, cuerpo) => {
  const m = await import(`../functions/api/admin/redes/${ruta}.js`);
  return (await m.onRequestPost({ request: new Request('https://pulso.com.es/x', { method: 'POST', body: JSON.stringify(cuerpo) }), env, data: editor })).json();
};

test('al llegar, cada pieza queda lista para aprobarse en la siguiente vuelta del reloj', async () => {
  const antes = Date.now();
  const r = await entregar('manana', [pieza('07:45'), pieza('07:45', 'x')]);
  const f = filas();
  assert.equal(f.length, 2);
  for (const p of f) {
    assert.equal(p.estado, 'revisar');
    assert.ok(p.auto_en >= antes && p.auto_en <= Date.now());
  }
  assert.equal(r.autoEn, f[0].auto_en);
  assert.equal(await aprobarVencidas(env, Date.now()), 2);
});
// En las demás pruebas el plazo se pone en el futuro para ver qué hace el panel antes de que venza
const plazoFuturo = () => env.DB.db.prepare('UPDATE piezas SET auto_en = ? WHERE auto_en IS NOT NULL').run(Date.now() + 600000);

test('aprobarVencidas aprueba solo lo que pasó su plazo y sigue «por revisar»', async () => {
  await entregar('manana', [pieza('07:45'), pieza('09:00'), pieza('10:00')]);
  plazoFuturo();
  const [a, b, c] = filas();
  env.DB.db.prepare('UPDATE piezas SET auto_en = 1 WHERE id IN (?, ?)').run(a.id, b.id);
  env.DB.db.prepare("UPDATE piezas SET estado = 'cambiar' WHERE id = ?").run(b.id);
  assert.equal(await aprobarVencidas(env, Date.now()), 1);
  assert.deepEqual(filas().map((p) => p.estado), ['aprobada', 'cambiar', 'revisar']);
  assert.equal(filas()[2].auto_en, c.auto_en);
});

test('«Parar» quita el automático solo de esa tanda', async () => {
  await entregar('manana', [pieza('07:45')]);
  await entregar('tarde', [pieza('15:00')]);
  const r = await post('pausar', { dia: DIA, tanda: 'manana' });
  assert.equal(r.paradas, 1);
  assert.deepEqual(filas().map((p) => [p.tanda, p.auto_en === null]), [['manana', true], ['tarde', false]]);
  assert.equal(await aprobarVencidas(env, Date.now() + 3600000), 1);
  assert.deepEqual(filas().map((p) => p.estado), ['revisar', 'aprobada']);
});

test('editar una pieza la saca del automático', async () => {
  await entregar('manana', [pieza('07:45'), pieza('09:00')]);
  const { onRequestPut } = await import('../functions/api/admin/redes/[id].js');
  const id = filas()[0].id;
  await onRequestPut({ request: new Request('https://pulso.com.es/x', { method: 'PUT', body: JSON.stringify({ texto: 'Otro texto https://pulso.com.es/' }) }), env, params: { id }, data: editor });
  assert.deepEqual(filas().map((p) => p.auto_en === null), [true, false]);
});

test('«Aceptar» de una tanda aprueba solo esa tanda', async () => {
  await entregar('manana', [pieza('07:45'), pieza('07:45', 'x')]);
  await entregar('tarde', [pieza('15:00')]);
  plazoFuturo();
  const r = await post('confirmar', { dia: DIA, tanda: 'manana' });
  assert.equal(r.aprobadas, 2);
  assert.deepEqual(filas().map((p) => p.estado), ['aprobada', 'aprobada', 'revisar']);
});
