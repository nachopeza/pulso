// GET o POST /api/boletin/baja?t=<token> → baja en un clic (el enlace de cada boletín).
import { asegurarBoletin } from '../../../servidor/boletin.js';
import { pagina, html } from '../../../servidor/paginas.js';

async function baja({ request, env }) {
  const t = new URL(request.url).searchParams.get('t') || '';
  const sitio = env.SITIO || 'https://pulso.com.es';
  let ok = false;
  if (/^[a-f0-9]{48}$/.test(t)) {
    await asegurarBoletin(env);
    const r = await env.DB.prepare('UPDATE boletin SET baja = ? WHERE token = ? AND baja IS NULL').bind(Date.now(), t).run();
    ok = !!r.meta?.changes || !!(await env.DB.prepare('SELECT 1 FROM boletin WHERE token = ? AND baja IS NOT NULL').bind(t).first());
  }
  const cuerpo = ok
    ? '<h1>Hecho: te has dado de baja</h1><p class="entradilla">Ya no te llegará «El pulso de la mañana». Si cambias de idea, puedes volver a apuntarte en la portada.</p><p><a class="btn" href="/">Ir a pulso</a></p>'
    : '<h1>Este enlace no funciona</h1><p class="entradilla">Puede que ya no sea válido. Escríbenos a hola@pulso.com.es y te damos de baja a mano.</p>';
  return html(pagina({ titulo: 'Baja del boletín | pulso', descripcion: 'Baja de «El pulso de la mañana».', canonica: `${sitio}/`, cuerpo, sitio, cabeza: '<meta name="robots" content="noindex">' }), 200, 'no-store');
}
export const onRequestGet = baja;
export const onRequestPost = baja;
