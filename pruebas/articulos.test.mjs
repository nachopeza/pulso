// Pruebas de «A fondo»: el agente publica un artículo, sale en la lista y en su página, y el panel lo retira.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { crearD1 } from './d1.mjs';
import { limpiarArticulo } from '../servidor/articulos.js';

let env;
beforeEach(() => { env = { DB: crearD1(), AGENTE_KEY: 'k', SITIO: 'https://pulso.com.es' }; });
const parrafo = (n) => ({ p: Array.from({ length: n }, (_, i) => `dato${i % 10}`).join(' ') + ' con [una fuente](https://www.ine.es/).' });
const articulo = (extra = {}) => ({
  id: 'alquiler-joven-explicado', titulo: 'Por qué alquilar te cuesta la mitad de tu sueldo',
  entradilla: 'El alquiler sube más rápido que los sueldos jóvenes. Te contamos por qué y qué ayudas existen.',
  tema: 'economia', claves: ['El alquiler medio ha subido', 'Hay un bono para menores de 35'],
  cuerpo: [{ h: 'Qué está pasando' }, parrafo(250), { dato: '47 %', texto: 'del sueldo se va en alquiler' }, { h: 'Qué puedes hacer' }, parrafo(250), { lista: ['Pide el bono', 'Compara zonas'] }],
  fuentes: [{ medio: 'INE', url: 'https://www.ine.es/' }, { medio: 'Banco de España', url: 'https://www.bde.es/' }],
  ...extra
});
const enviar = async (cuerpo) => {
  const { onRequestPost } = await import('../functions/api/agente/articulo.js');
  const r = await onRequestPost({ request: new Request('https://pulso.com.es/api/agente/articulo', {
    method: 'POST', headers: { Authorization: 'Bearer k' }, body: JSON.stringify(cuerpo) }), env });
  return { estado: r.status, d: await r.json() };
};

test('un artículo correcto se publica y aparece en la lista y en su página', async () => {
  const { estado, d } = await enviar(articulo());
  assert.equal(estado, 200, JSON.stringify(d));
  assert.equal(d.url, 'https://pulso.com.es/a-fondo/alquiler-joven-explicado');
  const { onRequestGet: lista } = await import('../functions/api/articulos/index.js');
  const l = await (await lista({ request: new Request('https://pulso.com.es/api/articulos'), env })).json();
  assert.equal(l.articulos.length, 1);
  assert.equal(l.articulos[0].titulo, articulo().titulo);
  const { onRequestGet: pag } = await import('../functions/a-fondo/[id].js');
  const html = await (await pag({ env, params: { id: 'alquiler-joven-explicado' } })).text();
  assert.match(html, /<h1>Por qué alquilar te cuesta la mitad de tu sueldo<\/h1>/);
  assert.match(html, /<a href="https:\/\/www.ine.es\/" rel="noopener" target="_blank">una fuente<\/a>/);
  assert.match(html, /class="af-dato"><b>47 %<\/b>/);
});

test('sin fuentes suficientes, corto o con HTML raro, se rechaza; el HTML nunca entra', async () => {
  assert.ok(limpiarArticulo(articulo({ fuentes: [{ medio: 'INE', url: 'https://www.ine.es/' }] })).errores.some((e) => /2 fuentes/.test(e)));
  assert.ok(limpiarArticulo(articulo({ cuerpo: [{ p: 'corto' }] })).errores.some((e) => /corto/.test(e)));
  const { estado } = await enviar(articulo({ cuerpo: [...articulo().cuerpo, { p: '<script>alert(1)</script> [x](javascript:alert(1))' }] }));
  assert.equal(estado, 400);
  const ok = await enviar(articulo({ cuerpo: [...articulo().cuerpo, { p: '<b>negrita</b> y nada más' }] }));
  assert.equal(ok.estado, 200);
  const { onRequestGet: pag } = await import('../functions/a-fondo/[id].js');
  const html = await (await pag({ env, params: { id: 'alquiler-joven-explicado' } })).text();
  assert.match(html, /&lt;b&gt;negrita&lt;\/b&gt;/);
});

test('un artículo retirado no se ve y no se puede volver a publicar con el mismo id', async () => {
  await enviar(articulo());
  env.DB.db.prepare('UPDATE articulos SET retirado = 1').run();
  const { onRequestGet: pag } = await import('../functions/a-fondo/[id].js');
  assert.equal((await pag({ env, params: { id: 'alquiler-joven-explicado' } })).status, 404);
  assert.equal((await enviar(articulo())).estado, 409);
});

test('sin la clave del agente no entra nada', async () => {
  const { onRequestPost } = await import('../functions/api/agente/articulo.js');
  const r = await onRequestPost({ request: new Request('https://pulso.com.es/x', { method: 'POST', body: '{}' }), env });
  assert.equal(r.status, 401);
});

test('misma historia: titulares que cuentan lo mismo, sí; temas distintos, no', async () => {
  const { mismaHistoria } = await import('../servidor/comun.js');
  assert.ok(mismaHistoria('PP y Vox negocian un Gobierno de Feijóo para enero', 'PP y Vox cierran la negociación del Gobierno de Feijóo en enero'));
  assert.ok(!mismaHistoria('La Fed sube los tipos de interés', 'El Madrid gana al Arsenal y está en octavos'));
});
