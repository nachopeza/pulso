# «Lo que se habla»: tendencias de redes explicadas y comprobadas

**Por qué.** Nacho quiere que pulso gire en torno a lo social: estar encima de lo que se mueve en redes, buscar
el origen, comprobarlo y explicarlo, para que la gente esté al día sin tragarse bulos.

**Enfoques considerados.** (1) Bloque «Lo que se habla» con veredicto y página propia, (2) tendencias solo como
pista para elegir noticias, (3) verificador completo con ficha por bulo. Nacho eligió la 1 (que incluye la 2).
Después vendrá el perfil de lector (seguir una tendencia, avisos).

**Diseño.**
- Fuente: getdaytrends.com/spain (tendencias de X en España, sin la API de pago de X), completada con
  WebSearch y Google Trends si va con retraso. Sin tendencias recientes, no se publica.
- El agente lo hace en las rondas de hora impar (9:10 a 23:10): no hay tarea programada nueva.
- 3 a 8 tendencias por ronda, cada una con tema (tal cual en la red), título, por qué se habla, veredicto
  (confirmado, sin-confirmar, bulo, debate), sección, volumen y fuentes. Siempre al menos una fuente que no sea
  una red social. Los insultos y el acoso no se publican (el servidor rechaza los más evidentes).
- Servidor: tabla `tendencias` (una fila por ronda), POST /api/agente/tendencias, la última ronda de menos de
  8 h va en /api/noticias, página /tendencias con las rondas del día.
- Web: tarjeta de tinta en Flash (después de la 6.ª noticia, 3-4 tendencias) y bloque en modo lista.

**Fuera de alcance por ahora.** Perfil de lector, seguir tendencias, avisos por tendencia, TikTok.
