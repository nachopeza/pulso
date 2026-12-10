// GET /tendencias → «Lo que se habla»: las tendencias de redes de ahora, explicadas y comprobadas,
// y las rondas anteriores de hoy (para ver cómo ha cambiado la conversación).
import { esc, url, pagina, html, CATS, hora, fechaLarga } from '../../servidor/paginas.js';
import { asegurarTendencias, ESTADOS, VIGENCIA_H } from '../../servidor/tendencias.js';

const itemHTML = (t) => `<li class="td-item" data-estado="${esc(t.estado)}">
    <div class="td-cab"><b class="td-tema">${esc(t.tema)}</b><span class="td-estado">${esc(ESTADOS[t.estado] || '')}</span></div>
    <h2>${esc(t.titulo)}</h2>
    <p>${esc(t.texto)}</p>
    <p class="mini">${esc(CATS[t.seccion] || '')}${t.volumen ? `. ${esc(t.volumen)} publicaciones` : ''}.
      Fuentes: ${t.fuentes.map((f) => (url(f.url) ? `<a href="${url(f.url)}" rel="noopener nofollow" target="_blank">${esc(f.medio)}</a>` : esc(f.medio))).join(', ')}${t.noticia ? `. <a href="/n/${esc(t.noticia)}">La noticia en pulso</a>` : ''}.</p>
  </li>`;

export async function onRequestGet({ env }) {
  const sitio = env.SITIO || 'https://pulso.com.es';
  await asegurarTendencias(env);
  const ahora = Date.now();
  const { results } = await env.DB.prepare('SELECT hora, datos FROM tendencias WHERE hora >= ? ORDER BY hora DESC LIMIT 6')
    .bind(ahora - 24 * 3600e3).all();
  const rondas = results.map((f) => ({ hora: f.hora, lista: JSON.parse(f.datos || '[]') }));
  const [ultima, ...antes] = rondas;
  const vigente = ultima && ultima.hora >= ahora - VIGENCIA_H * 3600e3;
  const cuerpo = `<h1>Lo que se habla</h1>
    <p class="entradilla">Lo que es tendencia en redes en España, explicado en una frase y comprobado con fuentes que no son la propia red. Las etiquetas dicen si es verdad, si nadie lo ha confirmado aún, si es un bulo o si es solo debate.</p>
    ${ultima ? `<p class="mini">${vigente ? 'Actualizado' : 'Última revisión'}: ${esc(fechaLarga(ultima.hora))}, a las ${esc(hora(ultima.hora))}.</p>
      <ul class="td-lista">${ultima.lista.map(itemHTML).join('')}</ul>` : '<p>Pronto, la primera revisión de lo que se habla.</p>'}
    ${antes.length ? `<h2 class="td-antes">Antes, hoy</h2>${antes.map((r) => `<details class="td-ronda"><summary>A las ${esc(hora(r.hora))}: ${r.lista.map((t) => esc(t.tema)).join(', ')}</summary><ul class="td-lista">${r.lista.map(itemHTML).join('')}</ul></details>`).join('')}` : ''}
    <p class="mini td-como">Cómo lo hacemos: miramos las tendencias de X en España, nos quedamos con las que importan, buscamos el origen y lo contrastamos con medios, fuentes oficiales y verificadores. Las tendencias que son insultos o acoso no se publican.</p>`;
  return html(pagina({ titulo: 'Lo que se habla | pulso', descripcion: 'Las tendencias de redes en España, explicadas y comprobadas: qué es verdad, qué no y por qué se habla de ello.', canonica: `${sitio}/tendencias`, cuerpo, sitio }));
}
