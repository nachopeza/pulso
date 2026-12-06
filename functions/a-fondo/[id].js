// GET /a-fondo/<id> → un artículo «A fondo» en su propia página (la que se comparte y ve Google).
import { diaMadrid, isoMadrid } from '../../servidor/comun.js';
import { esc, url, pagina, html, noExiste, publiHTML, bloqueAdsense, rutaFoto, fechaHora, CATS } from '../../servidor/paginas.js';
import { asegurarArticulos, minutosLectura } from '../../servidor/articulos.js';

// Párrafo con [enlaces](https://…): se escapa todo y luego se rehacen solo los enlaces válidos
const conEnlaces = (t) => esc(t).replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
  (_, txt, u) => `<a href="${u}" rel="noopener" target="_blank">${txt}</a>`);

export async function onRequestGet({ env, params }) {
  const sitio = env.SITIO || 'https://pulso.com.es';
  const id = String(params.id || '');
  if (!/^[a-z0-9-]{3,70}$/.test(id)) return noExiste(sitio);
  await asegurarArticulos(env);
  const [f, otros, bloque] = await Promise.all([
    env.DB.prepare('SELECT * FROM articulos WHERE id = ? AND retirado IS NULL').bind(id).first(),
    env.DB.prepare('SELECT id, titulo, tema FROM articulos WHERE id != ? AND retirado IS NULL ORDER BY publicado DESC LIMIT 4').bind(id).all(),
    bloqueAdsense(env)
  ]);
  if (!f) return noExiste(sitio, 'Este artículo no existe o se ha retirado.');
  const d = JSON.parse(f.datos || '{}');
  const c = CATS[f.tema] ? f.tema : 'sociedad';
  const canonica = `${sitio}/a-fondo/${f.id}`;
  const foto = d.imagen?.src ? rutaFoto(d.imagen.src, sitio) : '';
  const credito = d.imagen ? [esc(d.imagen.credito), esc(d.imagen.licencia)].filter(Boolean).join(' · ') : '';
  const figura = foto ? `<figure class="art-foto">
      <img src="${esc(foto)}" alt="${esc(d.imagen.alt)}" width="1200" height="675">
      ${credito ? `<figcaption>${url(d.imagen.enlace) ? `<a href="${url(d.imagen.enlace)}" rel="noopener" target="_blank">${credito}</a>` : credito}</figcaption>` : ''}
    </figure>` : '';
  const cuerpoArt = (d.cuerpo || []).map((b) => b.h ? `<h2>${esc(b.h)}</h2>`
    : b.p ? `<p>${conEnlaces(b.p)}</p>`
    : b.lista ? `<ul class="puntos">${b.lista.map((x) => `<li>${conEnlaces(x)}</li>`).join('')}</ul>`
    : b.dato ? `<p class="af-dato"><b>${esc(b.dato)}</b><span>${esc(b.texto)}</span></p>` : '').join('\n');
  const claves = (d.claves || []).map((x) => `<li>${esc(x)}</li>`).join('');
  const fuentes = (d.fuentes || []).map((x) => `<li>${url(x.url) ? `<a href="${url(x.url)}" rel="noopener" target="_blank">${esc(x.medio)}</a>` : esc(x.medio)}</li>`).join('');
  const lista = otros.results.map((o) => `<li><span class="mini">${esc(CATS[o.tema] || '')}</span> <a href="/a-fondo/${esc(o.id)}">${esc(o.titulo)}</a></li>`).join('');

  const ld = {
    '@context': 'https://schema.org', '@type': 'Article',
    headline: f.titulo, description: d.entradilla || '', inLanguage: 'es-ES',
    datePublished: isoMadrid(f.publicado), dateModified: isoMadrid(f.actualizado),
    mainEntityOfPage: canonica, articleSection: CATS[c], url: canonica,
    image: foto ? [foto] : [`${sitio}/img/compartir.png`],
    author: { '@type': 'Organization', name: 'pulso', url: sitio },
    publisher: { '@type': 'Organization', name: 'pulso', url: sitio, logo: { '@type': 'ImageObject', url: `${sitio}/apple-touch-icon.png` } },
    isBasedOn: (d.fuentes || []).map((x) => x.url).filter(Boolean), isAccessibleForFree: true
  };
  const cuerpo = `<article class="art af" data-cat="${c}">
    <p class="art-etq" data-cat="${c}"><a href="/a-fondo">A fondo</a> <span>${esc(CATS[c])}</span></p>
    <h1>${esc(f.titulo)}</h1>
    <p class="fecha"><time datetime="${isoMadrid(f.publicado)}">${esc(fechaHora(f.publicado))}</time>. ${minutosLectura(d)} min de lectura</p>
    ${d.entradilla ? `<p class="entradilla">${esc(d.entradilla)}</p>` : ''}
    ${figura}
    ${claves ? `<section class="af-corto"><h2>En corto</h2><ul class="puntos">${claves}</ul></section>` : ''}
    ${cuerpoArt}
    ${fuentes ? `<h2>Fuentes</h2><ul class="puntos fuentes-lista">${fuentes}</ul>` : ''}
    <p class="firma">Escrito por pulso a partir de las fuentes citadas. <a href="/aviso-legal.html">Cómo trabajamos</a>.</p>
    <p class="art-acciones"><a class="btn" href="/">Ver las noticias de hoy</a></p>
  </article>
  ${publiHTML(bloque)}
  ${lista ? `<section class="art-mas"><h2>Más A fondo</h2><ul class="hem-lista">${lista}</ul><p><a href="/a-fondo">Todos los artículos</a></p></section>` : ''}`;
  const cabeza = `<meta property="og:type" content="article">
<meta property="og:site_name" content="pulso">
<meta property="og:locale" content="es_ES">
<meta property="og:title" content="${esc(f.titulo)}">
<meta property="og:description" content="${esc(d.entradilla || '')}">
<meta property="og:url" content="${esc(canonica)}">
<meta property="og:image" content="${esc(foto || `${sitio}/img/compartir.png`)}">
<meta property="article:published_time" content="${isoMadrid(f.publicado)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:site" content="@pulsomedio">
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`;
  return html(pagina({ titulo: `${f.titulo} | pulso`, descripcion: d.entradilla || f.titulo, canonica, cabeza, cuerpo, sitio }));
}
