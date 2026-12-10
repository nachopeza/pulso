// Pruebas de «Lo que se habla»: el agente publica las tendencias, salen en la API y en /tendencias.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { crearD1 } from './d1.mjs';

let env;
beforeEach(() => { env = { DB: crearD1(), AGENTE_KEY: 'k', SITIO: 'https://pulso.com.es' }; });
const t = (tema, extra = {}) => ({
  tema, titulo: `Por qué se habla de ${tema}`, estado: 'confirmado', seccion: 'deportes', volumen: '602 mil',
  texto: 'El Arsenal ganó anoche al Madrid en la Champions y medio X está comentando el partido.',
  fuentes: [{ medio: 'Marca', url: 'https://www.marca.com/x' }, { medio: 'Post original', url: 'https://x.com/a/status/1' }], ...extra
});
const enviar = async (cuerpo) => {
  const { onRequestPost } = await import('../functions/api/agente/tendencias.js');
  const r = await onRequestPost({ request: new Request('https://pulso.com.es/api/agente/tendencias', {
    method: 'POST', headers: { Authorization: 'Bearer k' }, body: JSON.stringify(cuerpo) }), env });
  return { estado: r.status, d: await r.json() };
};

test('una ronda correcta se publica, sale en la API y en /tendencias', async () => {
  const { estado, d } = await enviar({ tendencias: [t('Arsenal'), t('#AsambleaLaGranja', { estado: 'debate', seccion: 'espana' }), t('Bulo del apagón', { estado: 'bulo', seccion: 'sociedad', fuentes: [{ medio: 'Maldita', url: 'https://maldita.es/b' }] })] });
  assert.equal(estado, 200, JSON.stringify(d));
  assert.equal(d.publicadas, 3);
  const { onRequestGet: api } = await import('../functions/api/noticias/index.js');
  const n = await (await api({ request: new Request('https://pulso.com.es/api/noticias'), env })).json();
  assert.equal(n.tendencias.lista.length, 3);
  assert.equal(n.tendencias.lista[2].estado, 'bulo');
  const { onRequestGet: pag } = await import('../functions/tendencias/index.js');
  const html = await (await pag({ env })).text();
  assert.match(html, /<h1>Lo que se habla<\/h1>/);
  assert.match(html, /#AsambleaLaGranja/);
  assert.match(html, /data-estado="bulo"/);
});

test('se rechaza: pocas, insultos, sin fuente fiable, estado o sección raros', async () => {
  const { estado, d } = await enviar({ tendencias: [
    t('#AyusoPutisima'), t('Solo X', { fuentes: [{ medio: 'X', url: 'https://twitter.com/a' }] }), t('Raro', { estado: 'quizas', seccion: 'cotilleo' })
  ] });
  assert.equal(estado, 400);
  const e = d.errores.join(' | ');
  assert.match(e, /insulto/);
  assert.match(e, /no sea una red social/);
  assert.match(e, /"estado" tiene que ser/);
  assert.match(e, /"seccion" tiene que ser/);
  assert.equal((await enviar({ tendencias: [t('Arsenal')] })).estado, 400);
});

test('sin ronda reciente, la API no manda tendencias', async () => {
  const { onRequestGet: api } = await import('../functions/api/noticias/index.js');
  const n = await (await api({ request: new Request('https://pulso.com.es/api/noticias'), env })).json();
  assert.equal(n.tendencias, null);
});
