// POST /api/agente/ministerio → lee los datos oficiales del Ministerio del Interior y actualiza el
// bloque «Recuento 29N». Lo llama cada minuto el Worker pulso-recuento (carpeta recuento/).
// Necesita la cabecera "Authorization: Bearer <AGENTE_KEY>". Si el Ministerio no ha enviado nada nuevo
// (mismos números de envío), no toca nada. Si el recuento está apagado en el panel, tampoco.
import { json, fallo, igualesSeguro, leerMinisterio, limpiarRecuento } from '../../../servidor/comun.js';

export async function onRequestPost({ request, env }) {
  const clave = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!env.AGENTE_KEY || !clave || !(await igualesSeguro(clave, env.AGENTE_KEY))) return fallo('Clave del agente no válida.', 401);
  const f = await env.DB.prepare("SELECT valor FROM ajustes WHERE clave = 'recuento'").first();
  const antes = f?.valor ? JSON.parse(f.valor) : null;
  // Interruptor: si en el panel se pone «automatico: false», el Worker no pisa lo que se escriba a mano
  if (antes?.automatico === false) return json({ ok: true, nada: 'automático apagado en el panel' });
  let nuevo;
  try { nuevo = await leerMinisterio(); } catch (e) { return fallo(`No se ha podido leer el Ministerio: ${e.message}`, 502); }
  if (antes?.envios === nuevo.envios) return json({ ok: true, nada: 'sin datos nuevos', envios: nuevo.envios });
  const { valor, errores } = limpiarRecuento({ ...(antes || {}), ...nuevo }, antes);
  if (errores.length) return json({ error: errores[0], errores }, 400);
  await env.DB.prepare(
    `INSERT INTO ajustes (clave, valor, autor, actualizado) VALUES ('recuento', ?, 'ministerio', ?)
     ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, autor = excluded.autor, actualizado = excluded.actualizado`
  ).bind(JSON.stringify(valor), Date.now()).run();
  return json({ ok: true, envios: valor.envios, fase: valor.fase, escrutado: valor.escrutado, novedades: valor.novedades.slice(0, 3) });
}
