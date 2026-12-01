// GET /videos/pieza-<id>-<azar>.mp4 → sirve el vídeo de una pieza de TikTok desde el almacén R2.
// Es pública porque Buffer (y TikTok) tienen que poder descargarla. Acepta "Range" (descarga por trozos),
// que es como suelen pedir los vídeos los navegadores y los servicios que los procesan.
export async function onRequest({ request, env, params }) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Método no permitido', { status: 405 });
  const nombre = (params.ruta || []).join('/');
  if (!/^pieza-\d+-[a-z0-9]+\.(mp4|mov)$/.test(nombre)) return new Response('No existe', { status: 404 });
  const clave = `videos/${nombre}`;
  const rango = request.headers.has('range') ? { range: request.headers } : {};
  const v = request.method === 'HEAD' ? await env.FOTOS.head(clave) : await env.FOTOS.get(clave, rango);
  if (!v) return new Response('No existe', { status: 404 });
  const h = new Headers({
    'Content-Type': v.httpMetadata?.contentType || 'video/mp4',
    'Cache-Control': 'public, max-age=31536000, immutable',
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff'
  });
  // Trozo pedido con Range → 206 y qué parte va
  if (v.range && request.method === 'GET' && rango.range) {
    const inicio = v.range.offset ?? (v.size - v.range.suffix);
    const largo = v.range.length ?? (v.size - inicio);
    h.set('Content-Range', `bytes ${inicio}-${inicio + largo - 1}/${v.size}`);
    h.set('Content-Length', String(largo));
    return new Response(v.body, { status: 206, headers: h });
  }
  h.set('Content-Length', String(v.size));
  return new Response(request.method === 'HEAD' ? null : v.body, { headers: h });
}
