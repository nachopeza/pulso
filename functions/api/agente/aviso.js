// POST /api/agente/aviso → cuando un agente necesita que Nacho decida algo importante, escribe aquí
// y le llega un email. Es lo ÚNICO que debe llegarle (junto a la Última hora): todo lo demás sale solo.
// Cabecera "Authorization: Bearer <AGENTE_KEY>". Cuerpo: { asunto, texto, enlace? }
// Para que no se convierta en ruido: como mucho 3 avisos al día (el resto se rechaza).
import { json, fallo, leerJSON, igualesSeguro, enviarEmail, diaMadrid } from '../../../servidor/comun.js';

const MAX_DIA = 3;

export async function onRequestPost({ request, env }) {
  const clave = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!env.AGENTE_KEY || !clave || !(await igualesSeguro(clave, env.AGENTE_KEY))) return fallo('Clave del agente no válida.', 401);
  const c = await leerJSON(request);
  const asunto = typeof c?.asunto === 'string' ? c.asunto.trim().slice(0, 120) : '';
  const texto = typeof c?.texto === 'string' ? c.texto.trim().slice(0, 4000) : '';
  const enlace = typeof c?.enlace === 'string' && /^https:\/\/\S+$/.test(c.enlace) ? c.enlace : '';
  if (!asunto || !texto) return fallo('El aviso necesita "asunto" y "texto".');

  const k = `avisos-agente-${diaMadrid(Date.now())}`;
  const fila = await env.DB.prepare('SELECT valor FROM ajustes WHERE clave = ?').bind(k).first();
  const hoy = Number(fila?.valor || 0);
  if (hoy >= MAX_DIA) return fallo(`Hoy ya se han mandado ${MAX_DIA} avisos. Si no es urgente de verdad, espera a mañana.`, 429);
  await env.DB.prepare(`INSERT INTO ajustes (clave, valor, autor, actualizado) VALUES (?, ?, 'agente', ?)
     ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, actualizado = excluded.actualizado`).bind(k, String(hoy + 1), Date.now()).run();

  const { results: equipo } = await env.DB.prepare("SELECT email FROM usuarios WHERE activo = 1 AND rol = 'admin'").all();
  const ok = equipo.length ? await enviarEmail(env, {
    para: equipo.map((u) => u.email),
    asunto: `pulso necesita que decidas: ${asunto}`,
    boton: enlace ? { texto: 'Ver', url: enlace } : { texto: 'Abrir el panel', url: `${env.SITIO || 'https://pulso.com.es'}/admin/` },
    texto: [texto, 'Todo lo demás sigue funcionando solo.', 'pulso'].join('\n\n')
  }).catch(() => false) : false;
  return json({ ok: true, email: ok, avisosHoy: hoy + 1 });
}
