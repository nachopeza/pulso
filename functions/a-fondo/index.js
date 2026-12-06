// GET /a-fondo → la lista de artículos «A fondo», del más reciente al más antiguo.
import { esc, pagina, html, CATS, fechaLarga } from '../../servidor/paginas.js';
import { asegurarArticulos, minutosLectura } from '../../servidor/articulos.js';

export async function onRequestGet({ env }) {
  const sitio = env.SITIO || 'https://pulso.com.es';
  await asegurarArticulos(env);
  const { results } = await env.DB.prepare('SELECT * FROM articulos WHERE retirado IS NULL ORDER BY publicado DESC LIMIT 100').all();
  const items = results.map((f) => {
    const d = JSON.parse(f.datos || '{}');
    return `<li><span class="mini">${esc(CATS[f.tema] || '')}. ${esc(fechaLarga(f.publicado))}. ${minutosLectura(d)} min</span>
      <a href="/a-fondo/${esc(f.id)}">${esc(f.titulo)}</a><p>${esc(d.entradilla || '')}</p></li>`;
  }).join('');
  const cuerpo = `<h1>A fondo</h1>
    <p class="entradilla">Los temas que te afectan, explicados con calma y con fuentes: vivienda, trabajo, dinero, tecnología, ciencia…</p>
    ${items ? `<ul class="hem-lista af-lista">${items}</ul>` : '<p>Pronto, el primer artículo.</p>'}`;
  return html(pagina({ titulo: 'A fondo | pulso', descripcion: 'Artículos de pulso que explican con calma los temas que importan a los jóvenes.', canonica: `${sitio}/a-fondo`, cuerpo, sitio }));
}
