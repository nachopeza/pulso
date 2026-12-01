# Avisos push para lectores (diseño, 1 dic 2026)

Aprobado por Nacho el 1 dic 2026 («adelante, hazlo así»).

## Para qué
Que quien tiene pulso instalada en el móvil (sobre todo iPhone, pantalla de inicio) se entere de lo importante sin abrir la app. Es para **lectores**, no un aviso de control del equipo.

## Qué recibe el lector (opción B)
- **Lo importante:** cada noticia publicada con importancia 4–5, y cada Última hora.
- **Resumen de la mañana:** un aviso cuando sale la edición de la mañana: «Lo que importa hoy: <titular principal> y N más».
- **Topes:** como mucho 6 avisos «importante» al día por lector. Silencio entre 23:30 y 7:00, salvo Última hora.
- **Niveles** (lo elige cada lector y lo cambia cuando quiera): «Lo importante» (todo lo anterior, por defecto) o «Solo última hora».
- **Sin cuenta:** basta instalar la app y pulsar «Activar avisos».

## Dónde se activa
- App instalada: botón «Activar avisos» (y elegir nivel / desactivar) en el menú lateral; una invitación discreta, una sola vez, tras unas cuantas visitas.
- iPhone en Safari sin instalar: explicación de cómo añadirla a la pantalla de inicio (sin eso iOS no da avisos).
- Android y ordenador: igual, sin instrucciones de instalación.

## No-objetivos
- Sin servicios de terceros (OneSignal, Firebase…), sin librerías npm: la web no tiene build.
- Sin avisos personalizados por sección (más adelante, quizá).
- Sin avisos al equipo (eso va por email).

## Cómo (decisiones)
- **Web Push estándar** con VAPID y cifrado aes128gcm (RFC 8291/8188/8292), escrito con WebCrypto en `servidor/push.js`.
- **Service worker** `/sw.js` en la raíz: muestra el aviso y abre la noticia al tocarlo. No cachea nada (no es offline).
- **Suscripciones** en D1 (`avisos_suscripciones`: endpoint, claves, nivel, fechas, fallos). Se borran cuando el servicio push responde 404/410.
- **Registro** en D1 (`avisos_enviados`: qué se avisó, cuándo, a cuántos, cuántos fallaron); una noticia nunca se avisa dos veces.
- **Disparadores:**
  - Ronda con noticia de importancia ≥4 → aviso al momento (desde `/api/agente/edicion`).
  - Última hora activada (panel o agente) → aviso al momento a todos los niveles.
  - Edición de la mañana (se hace visible a su hora, sin evento) → la detecta un **reloj**: Worker de Cloudflare `pulso-reloj` (carpeta `reloj/`) con cron cada 5 min que llama a `/api/agente/reloj`. Ese reloj también pone al día las redes (Buffer).
  - Noticias importantes programadas (no ronda) → también las detecta el reloj al hacerse visibles.
  - Botón «Enviar aviso» en el panel, en cada noticia publicada (editor/admin).
- **Topes** aplicados en el servidor al enviar: se cuentan los avisos «importante» del día (Madrid); silencio 23:30–7:00 salvo Última hora (lo que cae en silencio no se manda luego; el resumen de la mañana ya lo recoge).
- Claves: `VAPID_PUBLICA` (variable en wrangler.toml) y `VAPID_PRIVADA` (secreto). `RELOJ_KEY` para el Worker (o la AGENTE_KEY).
- **Privacidad:** se actualiza privacidad.html (qué se guarda, para qué, cómo borrarlo).

## Lo que queda al constructor
Textos exactos de la UI, iconos del aviso, cuántas visitas antes de invitar (propuesta: 3), y el formato del registro en el panel.
