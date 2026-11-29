// GET /sitemap-news.xml → sitemap para Google News: solo las noticias de las últimas 48 horas
// (lo que pide Google), con su título y fecha. Es la puerta a «Noticias destacadas» y a Google News.
// Se da de alta una vez en Google Search Console (Sitemaps → sitemap-news.xml).
import { PUBLICADA, isoMadrid } from '../servidor/comun.js';

export async function onRequestGet({ env }) {
  const sitio = env.SITIO || 'https://pulso.com.es';
  const ahora = Date.now();
  const { results } = await env.DB.prepare(
    `SELECT id, titular, publicar_en, actualizada FROM noticias WHERE ${PUBLICADA} AND publicar_en >= ?2 ORDER BY publicar_en DESC LIMIT 1000`
  ).bind(ahora, ahora - 48 * 3600 * 1000).all();
  const x = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const urls = results.map((r) => `<url><loc>${x(`${sitio}/noticia/${r.id}`)}</loc>
  <news:news><news:publication><news:name>pulso</news:name><news:language>es</news:language></news:publication>
  <news:publication_date>${isoMadrid(r.publicar_en)}</news:publication_date><news:title>${x(r.titular)}</news:title></news:news>
  <lastmod>${isoMadrid(Math.min(Math.max(r.publicar_en, r.actualizada || 0), ahora))}</lastmod></url>`);
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${urls.join('\n')}
</urlset>`, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300' } });
}
