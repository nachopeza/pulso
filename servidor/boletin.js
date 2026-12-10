// «El pulso de la mañana»: el boletín por email (como Morning Brew o Le Brief, pero en corto).
// Cada día, en cuanto sale la edición de la mañana (hacia las 7:00), el reloj de 5 minutos lo manda
// a quien se ha apuntado: las claves del momento «mañana», las 5 noticias más importantes y el
// último A fondo. Con doble confirmación (te apuntas → te llega un email → confirmas) y baja en un clic.
//
// La tabla se crea sola (CREATE TABLE IF NOT EXISTS): no hace falta lanzar ninguna migración.
// Brevo, en su plan gratis, manda hasta 300 emails al día: el envío avisa si se acerca al tope.
import { VISIBLE, diaMadrid, horaMadrid } from './comun.js';

export const TABLA_BOLETIN = `CREATE TABLE IF NOT EXISTS boletin (
  email TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  alta INTEGER NOT NULL,
  confirmado INTEGER,
  baja INTEGER,
  ultimo TEXT
)`;
// Una vez por base de datos (en cada servidor de Cloudflare, la primera petición la crea si falta)
const hechas = new WeakSet();
export async function asegurarBoletin(env) {
  if (hechas.has(env.DB)) return;
  await env.DB.prepare(TABLA_BOLETIN).run();
  hechas.add(env.DB);
}

export const esEmail = (e) => typeof e === 'string' && e.length <= 200 && /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[a-z]{2,}$/i.test(e);
export function token() {
  const b = new Uint8Array(24); crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FECHA = (ms) => new Date(ms).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Madrid' });

// Lo que lleva el boletín de hoy (null si la edición de la mañana aún no ha salido)
export async function contenidoBoletin(env, ahora = Date.now()) {
  const dia = diaMadrid(ahora);
  const { results: noticias } = await env.DB.prepare(
    `SELECT id, titular, categoria, datos FROM noticias WHERE edicion = ?2 AND ${VISIBLE}
     ORDER BY importancia DESC, destacado DESC, publicar_en LIMIT 5`
  ).bind(ahora, `${dia} 1-manana`).all();
  if (noticias.length < 3) return null;
  const mom = await env.DB.prepare('SELECT datos FROM momentos WHERE desde <= ? ORDER BY desde DESC LIMIT 1').bind(ahora).first();
  let claves = [];
  try { claves = (JSON.parse(mom?.datos || '{}').manana?.puntos || []).map((p) => ({ id: p.id, texto: p.texto })).slice(0, 3); } catch (e) { claves = []; }
  let afondo = null;
  try {
    afondo = await env.DB.prepare('SELECT id, titulo, datos FROM articulos WHERE retirado IS NULL AND publicado >= ? ORDER BY publicado DESC LIMIT 1')
      .bind(ahora - 3 * 86400000).first();
  } catch (e) { afondo = null; }   // la tabla aún no existe: sin A fondo
  return {
    dia, fecha: FECHA(ahora), claves,
    noticias: noticias.map((f) => ({ id: f.id, titular: f.titular, entradilla: JSON.parse(f.datos || '{}').entradilla || '' })),
    afondo: afondo ? { id: afondo.id, titulo: afondo.titulo, entradilla: JSON.parse(afondo.datos || '{}').entradilla || '' } : null
  };
}

// HTML del email (tablas y estilos en línea: es lo único que entienden todos los gestores de correo).
// {{params.baja}} lo rellena Brevo con el enlace de baja de cada persona.
export function boletinHTML(c, sitio) {
  const enl = (id) => `${sitio}/n/${encodeURIComponent(id)}`;
  const claves = c.claves.length ? c.claves : c.noticias.slice(0, 3).map((n) => ({ id: n.id, texto: n.titular }));
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>El pulso de la mañana</title></head>
<body style="margin:0;background:#efefea;font-family:Arial,Helvetica,sans-serif;color:#141414">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#efefea"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden">
 <tr><td style="background:#141414;padding:22px 28px;color:#f3f3f0">
  <span style="font-size:30px;font-weight:900;letter-spacing:-1px">pulso<span style="color:#FFD400">.</span></span>
  <div style="font-size:14px;color:#a9aab0;margin-top:4px;text-transform:capitalize">${esc(c.fecha)}</div></td></tr>
 <tr><td style="background:#FFD400;padding:22px 28px">
  <div style="font-size:22px;font-weight:900;letter-spacing:-.5px;margin-bottom:10px">Lo que tienes que saber hoy</div>
  ${claves.map((k) => `<p style="margin:0 0 10px;font-size:16px;line-height:1.4">■&nbsp; <a href="${enl(k.id)}" style="color:#141414;text-decoration:none">${esc(k.texto)}</a></p>`).join('')}
 </td></tr>
 <tr><td style="padding:22px 28px 6px"><div style="font-size:13px;font-weight:700;color:#6b6b70">Las noticias de la mañana</div></td></tr>
 ${c.noticias.map((n) => `<tr><td style="padding:10px 28px;border-bottom:1px solid #ececea">
  <a href="${enl(n.id)}" style="color:#141414;text-decoration:none"><div style="font-size:18px;font-weight:800;line-height:1.25;margin-bottom:4px">${esc(n.titular)}</div>
  <div style="font-size:15px;line-height:1.45;color:#45464b">${esc(n.entradilla)}</div></a></td></tr>`).join('')}
 ${c.afondo ? `<tr><td style="padding:22px 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#141414;border-radius:14px"><tr><td style="padding:20px 22px;color:#f3f3f0">
  <div style="font-size:13px;font-weight:700;color:#FFD400">A fondo</div>
  <a href="${sitio}/a-fondo/${encodeURIComponent(c.afondo.id)}" style="color:#f3f3f0;text-decoration:none"><div style="font-size:19px;font-weight:800;line-height:1.25;margin:6px 0">${esc(c.afondo.titulo)}</div>
  <div style="font-size:14px;line-height:1.45;color:#c9cacf">${esc(c.afondo.entradilla)}</div></a></td></tr></table></td></tr>` : ''}
 <tr><td style="padding:16px 28px 26px" align="center">
  <a href="${sitio}/" style="display:inline-block;background:#141414;color:#f3f3f0;font-weight:800;font-size:16px;padding:14px 26px;border-radius:999px;text-decoration:none">Ver todo en pulso</a></td></tr>
 <tr><td style="padding:18px 28px;background:#f6f6f3;font-size:12px;line-height:1.5;color:#6b6b70">
  Te llega porque te apuntaste a «El pulso de la mañana» en pulso.com.es. Cada noticia enlaza a sus fuentes.<br>
  <a href="{{params.baja}}" style="color:#6b6b70">Darme de baja</a> · <a href="${sitio}/privacidad.html" style="color:#6b6b70">Privacidad</a></td></tr>
</table></td></tr></table></body></html>`;
}

export function boletinTexto(c, sitio) {
  const claves = c.claves.length ? c.claves : c.noticias.slice(0, 3).map((n) => ({ id: n.id, texto: n.titular }));
  return [`pulso · ${c.fecha}`, '', 'Lo que tienes que saber hoy:', ...claves.map((k) => `- ${k.texto} ${sitio}/n/${k.id}`), '',
    'Las noticias de la mañana:', ...c.noticias.map((n) => `- ${n.titular}\n  ${sitio}/n/${n.id}`),
    c.afondo ? `\nA fondo: ${c.afondo.titulo}\n${sitio}/a-fondo/${c.afondo.id}` : '', '', `Ver todo: ${sitio}/`, '',
    'Darte de baja: {{params.baja}}'].join('\n');
}

// Una vuelta del reloj: si ya ha salido la edición de la mañana y hoy no se ha mandado, se manda.
// Brevo recibe UNA petición con una «versión» por persona (cada una con su enlace de baja).
export async function vueltaBoletin(env, ahora = Date.now()) {
  const clave = (env.BREVO_KEY || '').trim();
  if (!clave) return { error: 'Falta BREVO_KEY' };
  const dia = diaMadrid(ahora);
  if (ahora < horaMadrid(dia, '07:00')) return { esperando: 'antes de las 7:00' };
  await asegurarBoletin(env);
  const { results: pendientes } = await env.DB.prepare(
    'SELECT email, token FROM boletin WHERE confirmado IS NOT NULL AND baja IS NULL AND (ultimo IS NULL OR ultimo != ?) LIMIT 500'
  ).bind(dia).all();
  if (!pendientes.length) return { enviados: 0 };
  const c = await contenidoBoletin(env, ahora);
  if (!c) return { esperando: 'la edición de la mañana' };
  const sitio = env.SITIO || 'https://pulso.com.es';
  // Se marcan antes de mandar: si Brevo tarda y el reloj vuelve a pasar, nadie lo recibe dos veces
  for (let i = 0; i < pendientes.length; i += 50) {
    const trozo = pendientes.slice(i, i + 50);
    await env.DB.prepare(`UPDATE boletin SET ultimo = ? WHERE email IN (${trozo.map(() => '?').join(',')})`).bind(dia, ...trozo.map((p) => p.email)).run();
  }
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': clave, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      sender: { name: 'pulso', email: env.REMITENTE },
      subject: `${c.claves[0]?.texto || c.noticias[0].titular}`.slice(0, 120),
      htmlContent: boletinHTML(c, sitio),
      textContent: boletinTexto(c, sitio),
      messageVersions: pendientes.map((p) => ({ to: [{ email: p.email }], params: { baja: `${sitio}/api/boletin/baja?t=${p.token}` } })),
      tags: ['boletin']
    })
  });
  if (!r.ok) {
    // No ha salido: se desmarcan para que lo intente la siguiente vuelta
    for (let i = 0; i < pendientes.length; i += 50) {
      const trozo = pendientes.slice(i, i + 50);
      await env.DB.prepare(`UPDATE boletin SET ultimo = NULL WHERE email IN (${trozo.map(() => '?').join(',')})`).bind(...trozo.map((p) => p.email)).run();
    }
    return { error: `Brevo: ${r.status} ${(await r.text()).slice(0, 200)}` };
  }
  return { enviados: pendientes.length, aviso: pendientes.length > 250 ? 'Cerca del tope gratis de Brevo (300 al día)' : undefined };
}
