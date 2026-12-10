// POST /api/boletin { email, acepto: true } → apuntarse a «El pulso de la mañana».
// Doble confirmación: llega un email con un enlace y hasta que no se pulsa no se manda nada.
// La respuesta es la misma exista o no el email (así nadie puede averiguar quién está apuntado).
import { json, fallo, leerJSON, enviarEmail } from '../../../servidor/comun.js';
import { asegurarBoletin, esEmail, token } from '../../../servidor/boletin.js';

export async function onRequestPost({ request, env }) {
  const origen = request.headers.get('Origin');
  if (origen && origen !== new URL(request.url).origin) return fallo('Petición no permitida.', 403);
  const c = await leerJSON(request);
  const email = String(c?.email || '').trim().toLowerCase();
  if (!esEmail(email)) return fallo('Ese email no parece correcto.');
  if (c?.acepto !== true) return fallo('Tienes que confirmar que tienes 14 años o más y aceptar la política de privacidad.');
  await asegurarBoletin(env);
  const ahora = Date.now();
  const f = await env.DB.prepare('SELECT token, confirmado, baja, alta FROM boletin WHERE email = ?').bind(email).first();
  const sitio = env.SITIO || 'https://pulso.com.es';
  if (f?.confirmado && !f.baja) return json({ ok: true, mensaje: 'Revisa tu correo para confirmar (si ya estabas apuntado, no hace falta hacer nada).' });
  // Como mucho un email de confirmación cada 10 minutos por dirección
  if (f && !f.confirmado && ahora - f.alta < 10 * 60000) return json({ ok: true, mensaje: 'Revisa tu correo para confirmar (si ya estabas apuntado, no hace falta hacer nada).' });
  const t = token();
  await env.DB.prepare(`INSERT INTO boletin (email, token, alta) VALUES (?, ?, ?)
    ON CONFLICT (email) DO UPDATE SET token = excluded.token, alta = excluded.alta, confirmado = NULL, baja = NULL`).bind(email, t, ahora).run();
  await enviarEmail(env, {
    para: [email], asunto: 'Confirma tu email para recibir «El pulso de la mañana»',
    boton: { texto: 'Sí, quiero recibirlo', url: `${sitio}/api/boletin/confirmar?t=${t}` },
    texto: ['Te has apuntado a «El pulso de la mañana»: cada día, hacia las 7:00, lo que tienes que saber, en corto y con fuentes.',
      'Pulsa el botón para confirmarlo. Si no has sido tú, ignora este email y no te llegará nada.', 'pulso'].join('\n\n')
  }).catch(() => false);
  return json({ ok: true, mensaje: 'Revisa tu correo para confirmar (si ya estabas apuntado, no hace falta hacer nada).' });
}
