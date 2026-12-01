# Avisos push para lectores: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que los lectores con pulso instalada reciban avisos push de lo importante, la Última hora y el resumen de la mañana.

**Architecture:** Web Push estándar (VAPID + aes128gcm) hecho con WebCrypto en `servidor/push.js`; la lógica de qué se avisa, a quién y con qué topes en `servidor/avisos.js`; suscripciones y registro en D1. Disparan los avisos la ronda (al publicar), `guardarUltimaHora` y un reloj (Worker `pulso-reloj`, cron cada 5 min → `/api/agente/reloj`). En el navegador, `/sw.js` muestra el aviso y `js/app.js` ofrece activarlo.

**Tech Stack:** Cloudflare Pages Functions + D1, Worker con cron, JS sin npm ni build. Pruebas con `node --test` (Node 22+, `node:sqlite` simula D1).

**Spec:** `docs/superpowers/specs/2026-12-01-avisos-push-design.md`

## Global Constraints

- Sin dependencias npm ni servicios de terceros; código y comentarios en español, como el resto del repo.
- Niveles: `importante` (por defecto) y `ultimahora`.
- «Importante» = noticia publicada con `importancia >= 4`.
- Tope: 6 avisos de tipo `importante` por día de Madrid (el resumen de la mañana y la Última hora no cuentan).
- Silencio 23:30–07:00 (Madrid) para todo salvo `ultimahora`; lo que cae en silencio no se manda después.
- Una misma `clave` (p. ej. `noticia:<id>`, `ultimahora:<desde>`, `manana:<dia>`) se avisa una sola vez.
- Suscripción que responde 404 o 410 → se borra.
- Claves: `VAPID_PUBLICA` (var en wrangler.toml), `VAPID_PRIVADA` (secreto, JWK d en base64url), sujeto `mailto:hola@pulso.com.es`.
- Invitación a activar: una sola vez, a partir de la 3.ª visita, solo con la app instalada.

## Review Focus

- Un mismo iPhone que se suscribe dos veces (reinstala la app) → no recibe avisos duplicados: `endpoint` es la clave primaria y se actualiza. Test en Task 2.
- El reloj corre dos veces a la vez (o la ronda y el reloj ven la misma noticia) → la noticia se avisa una vez: reserva atómica de `clave` en `avisos_enviados`. Test en Task 2.
- Una noticia importante sustituye a otra (`sustituye`) → se avisa la nueva solo si la sustituida no se avisó ya. Test en Task 4.
- Una Última hora que solo se actualiza (mismo texto, más detalle) → no vuelve a avisar. Test en Task 4.
- Muchos suscriptores: el envío no debe pasarse del límite de subpeticiones de una Function (1000 en plan gratis) → envío por lotes de 50 en paralelo y como mucho 900 por aviso; si hay más, el resto lo termina el reloj (`pendientes`). Test en Task 2.

---

### Task 1: Cifrado y firma Web Push (`servidor/push.js`)

**Files:**
- Create: `servidor/push.js`
- Create: `scripts/claves-push.mjs` (genera el par VAPID e imprime `VAPID_PUBLICA=` y escribe la privada en un archivo fuera del repo)
- Test: `pruebas/push.test.mjs`

**Interfaces:**
- Produces: `export async function enviarPush(env, sub, datos, { ttl = 3600, urgencia = 'normal' } = {}) → { ok: boolean, estado: number }` donde `sub = { endpoint, p256dh, auth }` (base64url) y `datos` es un objeto que se manda como JSON. También `export async function firmaVapid(env, endpoint) → string` (cabecera `Authorization: vapid t=…, k=…`) y `export async function cifrar(p256dh, auth, texto) → Uint8Array` (cuerpo aes128gcm, rs 4096, un solo registro).

- [ ] **Step 1: Test** `cifrar` produce un cuerpo que el propio test descifra con la clave privada del «navegador» (generada con `crypto.subtle` P-256 + 16 bytes de auth), siguiendo RFC 8291: el texto descifrado es igual al original; la cabecera tiene `rs = 4096` y `idlen = 65`.
- [ ] **Step 2: Test** `firmaVapid` devuelve `vapid t=<jwt>, k=<VAPID_PUBLICA>`; el JWT verifica con la clave pública (ES256), `aud` = origen del endpoint, `sub = mailto:hola@pulso.com.es`, `exp` ≤ 12 h.
- [ ] **Step 3: Test** `enviarPush` con `fetch` simulado: POST al endpoint con cabeceras `TTL`, `Urgency`, `Content-Encoding: aes128gcm`, `Authorization` vapid; devuelve `{ ok:false, estado:410 }` si el servicio responde 410.
- [ ] **Step 4:** Ejecutar `node --test pruebas/push.test.mjs` → fallan.
- [ ] **Step 5:** Implementar con WebCrypto (ECDH P-256, HKDF SHA-256, AES-128-GCM, ECDSA P-256/SHA-256 con firma en formato raw r‖s). La privada VAPID se importa como JWK `{kty:'EC',crv:'P-256',x,y,d}` con x,y sacados de `VAPID_PUBLICA` (65 bytes sin comprimir).
- [ ] **Step 6:** `node --test pruebas/push.test.mjs` → pasan.
- [ ] **Step 7:** `scripts/claves-push.mjs`: genera el par, imprime la pública y guarda la privada en `~/.pulso-vapid-privada` (permisos 600). Commit.

### Task 2: Suscripciones, envío con topes y registro (`servidor/avisos.js`)

**Files:**
- Create: `migraciones/0008_avisos.sql`
- Create: `servidor/avisos.js`
- Create: `pruebas/d1.mjs` (D1 simulada sobre `node:sqlite` que carga las migraciones; la reutilizan las pruebas)
- Test: `pruebas/avisos.test.mjs`

**Interfaces:**
- Consumes: `enviarPush` (Task 1); `diaMadrid`, `horaMadrid` de `comun.js`.
- Produces:
  - Tablas: `avisos_suscripciones(endpoint TEXT PK, p256dh, auth, nivel TEXT CHECK IN ('importante','ultimahora'), creada, actualizada, ultimo_ok, fallos INTEGER DEFAULT 0)` y `avisos_enviados(clave TEXT PK, tipo TEXT CHECK IN ('importante','ultimahora','manana','manual'), titulo, url, dia, creado, enviados INTEGER DEFAULT 0, fallidos INTEGER DEFAULT 0, pendientes INTEGER DEFAULT 0, autor)`.
  - `export async function suscribir(env, { endpoint, keys: { p256dh, auth } }, nivel) → { ok, nivel }` (valida que el endpoint sea https y de un servicio push conocido: `*.push.apple.com`, `fcm.googleapis.com`, `*.notify.windows.com`, `updates.push.services.mozilla.com`).
  - `export async function darDeBaja(env, endpoint) → void`.
  - `export function enSilencio(ms) → boolean` (23:30–07:00 Madrid).
  - `export async function avisar(env, { clave, tipo, titulo, cuerpo, url, autor = 'sistema' }, ahora = Date.now()) → { ok, motivo?, enviados, fallidos, pendientes }`. Reglas: `tipo` `importante` respeta silencio y tope diario; `manana` respeta silencio; `ultimahora` y `manual` siempre; destinatarios: `ultimahora` → todos los niveles, el resto → solo `importante`. Reserva la clave con `INSERT … ON CONFLICT DO NOTHING` antes de enviar; si ya existía, devuelve `{ ok:false, motivo:'ya avisado' }`.
  - `export async function terminarPendientes(env) → number` (sigue los avisos con `pendientes > 0`; lo llama el reloj).
- Payload enviado: `{ titulo, cuerpo, url, etiqueta: clave }`.

- [ ] **Step 1: Tests** (con `fetch` simulado que responde 201, salvo endpoints marcados para 410):
  - `suscribir` dos veces el mismo endpoint deja una fila y el segundo nivel.
  - `suscribir` rechaza `http://` y dominios que no son de push.
  - `avisar` importante a las 12:00 llega a los `importante` y no a los `ultimahora`; `ultimahora` llega a todos.
  - la misma `clave` dos veces (también dos llamadas a la vez con `Promise.all`) → un solo envío.
  - 7.º aviso `importante` del día → `{ ok:false, motivo:'tope' }`.
  - `importante` a las 23:45 y a las 06:30 → `motivo:'silencio'`; `ultimahora` a las 02:00 sí sale.
  - endpoint que responde 410 → la suscripción desaparece.
  - con 1000 suscriptores, un `avisar` hace como mucho 900 envíos y deja `pendientes = 100`; `terminarPendientes` los manda.
- [ ] **Step 2:** `node --test pruebas/` → fallan.
- [ ] **Step 3:** Implementar migración y módulo (lotes de 50 con `Promise.all`). Para los pendientes, guardar en `avisos_enviados` el `creado` del aviso y mandar a las suscripciones con `creada <= creado` ordenadas por endpoint, desde el último endpoint servido (columna `cursor TEXT`).
- [ ] **Step 4:** `node --test pruebas/` → pasan. Commit.

### Task 3: API pública de avisos, service worker y manifest

**Files:**
- Create: `functions/api/avisos.js` (GET → `{ clave: VAPID_PUBLICA }`; POST `{ suscripcion, nivel }` → `suscribir`; DELETE `{ endpoint }` → `darDeBaja`)
- Create: `sw.js` (raíz del sitio)
- Modify: `scripts/preparar.sh` (copiar `sw.js` a `web/`), `_headers` (`/sw.js` con `Cache-Control: no-cache` y `Service-Worker-Allowed: /`), `_routes.json` si excluye `/api/avisos` (comprobar que `/api/*` entra en Functions), `manifest.webmanifest` (añadir `"id": "/"` e icono PNG 192 y 512 en `img/`).
- Test: `pruebas/avisos-api.test.mjs`

**Interfaces:**
- Consumes: `suscribir`, `darDeBaja` (Task 2).
- Produces: `POST /api/avisos` → 200 `{ ok:true, nivel }` / 400 `{ error }`. `sw.js` escucha `push` (muestra `titulo`, `cuerpo`, icono `/img/aviso-192.png`, `badge` monocromo, `tag = etiqueta`, `data.url`) y `notificationclick` (enfoca una ventana abierta de pulso y navega a `url`, o abre una nueva).

- [ ] **Step 1: Tests:** POST válido → 200 y fila creada; POST sin `keys` → 400; nivel desconocido → se guarda `importante`; DELETE → fila borrada; GET devuelve la clave pública.
- [ ] **Step 2:** fallan → implementar → pasan.
- [ ] **Step 3:** `sh scripts/preparar.sh && ls web/sw.js` → existe. Commit.

### Task 4: Disparadores (ronda, Última hora, reloj, panel)

**Files:**
- Create: `functions/api/agente/reloj.js` (POST con `RELOJ_KEY` o `AGENTE_KEY`; hace `redesAlDia`, el resumen de la mañana, las importantes programadas que ya son visibles y `terminarPendientes`)
- Create: `functions/api/admin/avisos.js` (GET registro de los últimos 30 avisos y nº de suscripciones por nivel; POST `{ noticia }` → aviso `manual`, solo `puede.publicar`)
- Modify: `functions/api/agente/edicion.js` (tras el batch, si es ronda, `waitUntil` de `avisarNoticias(env, preparadas publicadas)`), `servidor/comun.js` (`guardarUltimaHora` devuelve `{ nueva: boolean, valor }`; nueva = texto distinto del anterior), `functions/api/agente/ultimahora.js` y `functions/api/admin/portada.js` (si `nueva`, `avisar` tipo `ultimahora` con `clave: ultimahora:<desde>`, url de la noticia enlazada o `/`), `reloj/reloj.js` y `reloj/wrangler.toml` (llamar a `/api/agente/reloj`; comentario actualizado)
- Modify: `servidor/avisos.js` (añadir `avisarNoticias`)
- Test: `pruebas/disparadores.test.mjs`

**Interfaces:**
- Consumes: `avisar`, `terminarPendientes` (Task 2); `redesAlDia` (`servidor/buffer.js`); `leerUltimaHora`, `VISIBLE`/`PUBLICADA` de `comun.js`.
- Produces: `export async function avisarNoticias(env, noticias, ahora) → void` en `avisos.js`: para cada noticia visible con `importancia >= 4` → `avisar({ clave:'noticia:'+id, tipo:'importante', titulo: titular, cuerpo: entradilla recortada a 140, url:'/noticia/'+id })`; si `sustituye` y existe `noticia:<sustituye>` en el registro, no avisa. Resumen de la mañana en `reloj.js`: si hoy ya es visible alguna noticia de la edición `<dia> 1-manana` y no existe `manana:<dia>`, avisa `tipo:'manana'`, titulo `Lo que importa hoy`, cuerpo `<titular de más importancia> y N más`, url `/`.

- [ ] **Step 1: Tests:**
  - ronda con una noticia de importancia 4 y otra de 3 → un aviso (`noticia:<id>` de la 4);
  - noticia que sustituye a otra ya avisada → ningún aviso;
  - `guardarUltimaHora` con texto nuevo → `nueva:true`; mismo texto con otro detalle → `nueva:false`;
  - reloj a las 07:05 con la edición de la mañana visible → un aviso `manana:<dia>`; segunda llamada → ninguno más;
  - reloj con una noticia importante programada que se hizo visible hace 3 min y no avisada → la avisa; una de hace 3 h → no (ventana: últimos 30 min).
- [ ] **Step 2:** fallan → implementar → pasan.
- [ ] **Step 3:** botón «Enviar aviso» en el editor de noticias del panel (`admin/admin.js`, junto a las acciones de una noticia publicada) con `confirm` y aviso del resultado; bloque «Avisos» en Estadísticas con suscripciones por nivel y la tabla del registro (fecha, tipo, titular, enviados/fallidos). Comprobar a mano en local con `npx wrangler pages dev web` (tras `preparar.sh`).
- [ ] **Step 4:** Commit.

### Task 5: Activar avisos en la web del lector

**Files:**
- Modify: `js/app.js` (bloque «Avisos» en el menú, invitación, registro del SW), `css/` (estilos del bloque y la invitación, con las variables de color existentes), `index.html` si hace falta un contenedor.

**Interfaces:**
- Consumes: `GET/POST/DELETE /api/avisos` (Task 3), `/sw.js`.
- Produces: estado en `localStorage` `pulso-avisos` = `'importante' | 'ultimahora' | ''` e `pulso-avisos-invitado` = `'1'`.

Comportamiento (sin tests automáticos: verificación manual en el navegador):
- Al cargar, si hay `serviceWorker`, registrar `/sw.js` (scope `/`).
- Menú, sección «Avisos»:
  - Instalada (`matchMedia('(display-mode: standalone)')` o `navigator.standalone`) y con `PushManager`: si no está activo, botón «Activar avisos» → `Notification.requestPermission()` dentro del clic → `pushManager.subscribe({ userVisibleOnly:true, applicationServerKey })` → POST. Si está activo: selector «Lo importante / Solo última hora» (POST con el nuevo nivel) y «Desactivar» (unsubscribe + DELETE).
  - iPhone/iPad en Safari sin instalar: texto «Para recibir avisos, añade pulso a tu pantalla de inicio: pulsa Compartir y después “Añadir a pantalla de inicio”».
  - Permiso denegado: «Has bloqueado los avisos. Actívalos en Ajustes → Notificaciones → pulso».
  - Sin soporte: no se muestra la sección.
- Invitación: con la app instalada, sin avisos activos, desde la 3.ª visita y sin `pulso-avisos-invitado`: una tarjeta discreta bajo la cabecera con «Activar» y «Ahora no»; cualquiera de los dos marca `pulso-avisos-invitado`.

- [ ] **Step 1:** Implementar.
- [ ] **Step 2:** Probar en local (`wrangler pages dev`) en Chrome con la app «instalada» (DevTools → Application → Manifest) y en el simulador o un iPhone real tras desplegar: activar, recibir un aviso manual desde el panel, cambiar nivel, desactivar.
- [ ] **Step 3:** Capturas del menú y la invitación en móvil (390 px) y revisarlas. Commit.

### Task 6: Privacidad, documentación y puesta en marcha

**Files:**
- Modify: `privacidad.html` (qué se guarda: la dirección técnica de la suscripción y el nivel; para qué; que no se cruza con nada; cómo borrarla: «Desactivar» en el menú o quitar el permiso), `README.md` (sección Avisos), `AGENTE.md` (en «En cada ronda»: la importancia 4–5 manda un aviso a los lectores, úsala con cuidado), `wrangler.toml` (`VAPID_PUBLICA`).

- [ ] **Step 1:** Textos y docs. `node --test pruebas/` → todo pasa.
- [ ] **Step 2:** Commit.
- [ ] **Step 3 (con Nacho):** `CI=true npx wrangler d1 migrations apply pulso --remote`; secreto `VAPID_PRIVADA` (desde `~/.pulso-vapid-privada`); `git push`; `cd reloj && npx wrangler deploy` y su secreto `CLAVE`; comprobar `curl -X POST /api/agente/reloj` → 200; suscribir un iPhone real y mandar un aviso manual.
