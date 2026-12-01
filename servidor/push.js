// Avisos push (Web Push estándar), sin librerías: solo WebCrypto, que tienen Cloudflare y los navegadores.
//
// Para mandar un aviso a un móvil hacen falta dos cosas:
// 1. Cifrar el mensaje con las claves que nos dio ese móvil al suscribirse (RFC 8291, formato aes128gcm).
//    Así el servicio de Apple/Google que lo entrega no puede leerlo.
// 2. Firmar la petición con nuestra clave VAPID (RFC 8292), para que el servicio sepa que somos pulso.
//
// Claves (se generan una vez con scripts/claves-push.mjs):
// - VAPID_PUBLICA (variable en wrangler.toml): la conocen los navegadores.
// - VAPID_PRIVADA (secreto en Cloudflare): el número privado "d" de la clave, en base64url.

const sub = crypto.subtle;
const CONTACTO = 'mailto:hola@pulso.com.es';
const RS = 4096; // tamaño de registro: los avisos caben en uno

const b64u = (bytes) => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const deB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const txt = (s) => new TextEncoder().encode(s);
const junta = (...partes) => {
  const t = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of partes) { t.set(p, i); i += p.length; }
  return t;
};

async function hkdf(salt, ikm, info, bits) {
  const k = await sub.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await sub.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, bits));
}

// Cifra el texto para un móvil. p256dh y auth vienen de su suscripción (base64url).
export async function cifrar(p256dh, auth, texto) {
  const uaPub = deB64u(p256dh);
  const authBytes = deB64u(auth);
  // Claves de un solo uso para este mensaje
  const par = await sub.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await sub.exportKey('raw', par.publicKey));
  const uaKey = await sub.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await sub.deriveBits({ name: 'ECDH', public: uaKey }, par.privateKey, 256));
  const ikm = await hkdf(authBytes, ecdh, junta(txt('WebPush: info\0'), uaPub, asPub), 256);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, txt('Content-Encoding: aes128gcm\0'), 128);
  const nonce = await hkdf(salt, ikm, txt('Content-Encoding: nonce\0'), 96);
  const k = await sub.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  // Un único registro: el texto y el delimitador 0x02 de "último registro"
  const claro = junta(txt(texto), new Uint8Array([2]));
  if (claro.length + 16 > RS) throw new Error('El aviso es demasiado largo.');
  const cifrado = new Uint8Array(await sub.encrypt({ name: 'AES-GCM', iv: nonce }, k, claro));
  // Cabecera: salt (16) | rs (4) | idlen (1) | clave pública de un solo uso (65)
  const cab = new Uint8Array(21);
  cab.set(salt, 0);
  new DataView(cab.buffer).setUint32(16, RS);
  cab[20] = asPub.length;
  return junta(cab, asPub, cifrado);
}

// La clave privada VAPID se reconstruye a partir de la pública (x, y) y el secreto (d)
let claveCache = null;
async function clavePrivada(env) {
  if (claveCache && claveCache.d === env.VAPID_PRIVADA && claveCache.pub === env.VAPID_PUBLICA) return claveCache.k;
  const pub = deB64u(env.VAPID_PUBLICA);
  const jwk = { kty: 'EC', crv: 'P-256', x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d: env.VAPID_PRIVADA, ext: true };
  const k = await sub.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  claveCache = { d: env.VAPID_PRIVADA, pub: env.VAPID_PUBLICA, k };
  return k;
}

// Cabecera Authorization para el servicio push de ese endpoint (válida 12 horas)
export async function firmaVapid(env, endpoint) {
  if (!env.VAPID_PUBLICA || !env.VAPID_PRIVADA) throw new Error('Faltan VAPID_PUBLICA o VAPID_PRIVADA.');
  const cab = b64u(txt(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const carga = b64u(txt(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: CONTACTO })));
  const firma = new Uint8Array(await sub.sign({ name: 'ECDSA', hash: 'SHA-256' }, await clavePrivada(env), txt(`${cab}.${carga}`)));
  return `vapid t=${cab}.${carga}.${b64u(firma)}, k=${env.VAPID_PUBLICA}`;
}

// Manda un aviso a una suscripción { endpoint, p256dh, auth }. "datos" va como JSON.
// Devuelve { ok, estado }: 404/410 significa que ese móvil ya no existe (hay que borrar la suscripción).
export async function enviarPush(env, s, datos, { ttl = 3600, urgencia = 'normal' } = {}) {
  const cuerpo = await cifrar(s.p256dh, s.auth, JSON.stringify(datos));
  const r = await fetch(s.endpoint, {
    method: 'POST',
    headers: {
      TTL: String(ttl),
      Urgency: urgencia,
      'Content-Type': 'application/octet-stream',
      'Content-Encoding': 'aes128gcm',
      Authorization: await firmaVapid(env, s.endpoint)
    },
    body: cuerpo
  });
  return { ok: r.status >= 200 && r.status < 300, estado: r.status };
}
