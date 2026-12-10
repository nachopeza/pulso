// GET /api/boletin/confirmar?t=<token> → confirma el alta y vuelve a la web con un aviso.
import { asegurarBoletin } from '../../../servidor/boletin.js';

export async function onRequestGet({ request, env }) {
  const t = new URL(request.url).searchParams.get('t') || '';
  const sitio = env.SITIO || 'https://pulso.com.es';
  if (!/^[a-f0-9]{48}$/.test(t)) return Response.redirect(`${sitio}/?boletin=error`, 302);
  await asegurarBoletin(env);
  const r = await env.DB.prepare('UPDATE boletin SET confirmado = ?, baja = NULL WHERE token = ?').bind(Date.now(), t).run();
  return Response.redirect(`${sitio}/?boletin=${r.meta?.changes ? 'ok' : 'error'}`, 302);
}
