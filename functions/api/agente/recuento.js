// POST /api/agente/recuento → el agente actualiza el bloque «Recuento» de la web (noche electoral).
// Necesita la cabecera "Authorization: Bearer <AGENTE_KEY>".
// Cuerpo (solo lo que cambia; lo demás se queda como estaba):
//   { fase: 'participacion'|'escrutinio'|'final', hora: "22:45", escrutado: 45.3,
//     participacion: [{ hora: "14:00", pct: 38.2, pct2023: 40.5 }, …],
//     partidos: [{ siglas, nombre, color: "#rrggbb", escanos, votos (% sobre válidos), escanos2023 }, …],
//     fuente: { nombre, url }, activo: true|false }
// Sale al instante: los lectores lo ven cambiar en un par de minutos sin recargar.
import { json, fallo, leerJSON, igualesSeguro, limpiarRecuento, buscarPartido29N } from '../../../servidor/comun.js';

export async function onRequestPost({ request, env }) {
  const clave = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!env.AGENTE_KEY || !clave || !(await igualesSeguro(clave, env.AGENTE_KEY))) return fallo('Clave del agente no válida.', 401);
  const c = await leerJSON(request);
  if (!c || typeof c !== 'object') return fallo('Falta el cuerpo (JSON).');
  const f = await env.DB.prepare("SELECT valor FROM ajustes WHERE clave = 'recuento'").first();
  const antes = f?.valor ? JSON.parse(f.valor) : {};
  // Si un partido viene sin color o sin escaños de 2023, se conservan los guardados (o los de PARTIDOS_29N)
  if (Array.isArray(c.partidos)) {
    const viejos = Object.fromEntries((antes.partidos || []).map((p) => [p.siglas, p]));
    c.partidos = c.partidos.map((p) => {
      const viejo = viejos[buscarPartido29N(p?.siglas)?.siglas || p?.siglas];
      return { ...p, escanos2023: p?.escanos2023 ?? viejo?.escanos2023, color: p?.color || viejo?.color };
    });
  }
  const { valor, errores } = limpiarRecuento({ ...antes, ...c }, f?.valor ? antes : null);
  if (errores.length) return json({ error: errores[0], errores }, 400);
  await env.DB.prepare(
    `INSERT INTO ajustes (clave, valor, autor, actualizado) VALUES ('recuento', ?, 'agente', ?)
     ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, autor = excluded.autor, actualizado = excluded.actualizado`
  ).bind(JSON.stringify(valor), Date.now()).run();
  return json({ ok: true, escanos: valor.partidos.reduce((s, p) => s + p.escanos, 0), escrutado: valor.escrutado });
}
