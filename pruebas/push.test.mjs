// Pruebas del cifrado y la firma de los avisos push (servidor/push.js).
// Ejecutar: node --test pruebas/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cifrar, firmaVapid, enviarPush } from '../servidor/push.js';

const b64u = (b) => Buffer.from(b).toString('base64url');
const deB64u = (s) => new Uint8Array(Buffer.from(s, 'base64url'));
const sub = crypto.subtle;

// Un "navegador": par de claves P-256 y secreto de 16 bytes, como los que da pushManager.subscribe()
async function navegador() {
  const par = await sub.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const publica = new Uint8Array(await sub.exportKey('raw', par.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { par, p256dh: b64u(publica), auth: b64u(auth), publica, authBytes: auth };
}

// Un par VAPID como el que genera scripts/claves-push.mjs
async function vapid() {
  const par = await sub.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await sub.exportKey('jwk', par.privateKey);
  const publica = new Uint8Array(await sub.exportKey('raw', par.publicKey));
  return { env: { VAPID_PUBLICA: b64u(publica), VAPID_PRIVADA: jwk.d }, publicKey: par.publicKey };
}

async function hkdf(salt, ikm, info, bits) {
  const k = await sub.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await sub.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, bits));
}
const junta = (...partes) => { const t = new Uint8Array(partes.reduce((n, p) => n + p.length, 0)); let i = 0; for (const p of partes) { t.set(p, i); i += p.length; } return t; };
const txt = (s) => new TextEncoder().encode(s);

// Descifrado según RFC 8291 (lo que hace el móvil al recibir el aviso)
async function descifrar(nav, cuerpo) {
  const salt = cuerpo.slice(0, 16);
  const rs = new DataView(cuerpo.buffer, cuerpo.byteOffset + 16, 4).getUint32(0);
  const idlen = cuerpo[20];
  const asPub = cuerpo.slice(21, 21 + idlen);
  const cifrado = cuerpo.slice(21 + idlen);
  const asKey = await sub.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await sub.deriveBits({ name: 'ECDH', public: asKey }, nav.par.privateKey, 256));
  const ikm = await hkdf(nav.authBytes, ecdh, junta(txt('WebPush: info\0'), nav.publica, asPub), 256);
  const cek = await hkdf(salt, ikm, txt('Content-Encoding: aes128gcm\0'), 128);
  const nonce = await hkdf(salt, ikm, txt('Content-Encoding: nonce\0'), 96);
  const k = await sub.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const claro = new Uint8Array(await sub.decrypt({ name: 'AES-GCM', iv: nonce }, k, cifrado));
  let fin = claro.length - 1;
  while (claro[fin] === 0) fin--;
  assert.equal(claro[fin], 2, 'el último registro termina en 0x02');
  return { texto: new TextDecoder().decode(claro.slice(0, fin)), rs, idlen };
}

test('cifrar: el móvil lo descifra y obtiene el mismo texto', async () => {
  const nav = await navegador();
  const mensaje = JSON.stringify({ titulo: 'Última hora', cuerpo: 'Ñandú: acentos y emojis 🗳️' });
  const cuerpo = await cifrar(nav.p256dh, nav.auth, mensaje);
  const r = await descifrar(nav, cuerpo);
  assert.equal(r.texto, mensaje);
  assert.equal(r.rs, 4096);
  assert.equal(r.idlen, 65);
});

test('firmaVapid: JWT ES256 válido para el origen del endpoint', async () => {
  const v = await vapid();
  const cab = await firmaVapid(v.env, 'https://web.push.apple.com/QWERTY/abc');
  const m = cab.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.ok(m, cab);
  assert.equal(m[2], v.env.VAPID_PUBLICA);
  const [h, p, f] = m[1].split('.');
  assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url')), { typ: 'JWT', alg: 'ES256' });
  const carga = JSON.parse(Buffer.from(p, 'base64url'));
  assert.equal(carga.aud, 'https://web.push.apple.com');
  assert.equal(carga.sub, 'mailto:hola@pulso.com.es');
  const ahora = Math.floor(Date.now() / 1000);
  assert.ok(carga.exp > ahora && carga.exp <= ahora + 12 * 3600);
  const ok = await sub.verify({ name: 'ECDSA', hash: 'SHA-256' }, v.publicKey, deB64u(f), txt(`${h}.${p}`));
  assert.ok(ok, 'la firma verifica con la clave pública');
});

test('enviarPush: POST con las cabeceras del estándar y respuesta 410 = ok false', async (t) => {
  const v = await vapid();
  const nav = await navegador();
  let pedido;
  t.mock.method(globalThis, 'fetch', async (url, opciones) => { pedido = { url, opciones }; return new Response(null, { status: 410 }); });
  const r = await enviarPush(v.env, { endpoint: 'https://fcm.googleapis.com/fcm/send/xyz', p256dh: nav.p256dh, auth: nav.auth },
    { titulo: 'Hola' }, { ttl: 600, urgencia: 'high' });
  assert.deepEqual(r, { ok: false, estado: 410 });
  assert.equal(pedido.url, 'https://fcm.googleapis.com/fcm/send/xyz');
  assert.equal(pedido.opciones.method, 'POST');
  const c = pedido.opciones.headers;
  assert.equal(c.TTL, '600');
  assert.equal(c.Urgency, 'high');
  assert.equal(c['Content-Encoding'], 'aes128gcm');
  assert.match(c.Authorization, /^vapid t=/);
  const texto = (await descifrar(nav, new Uint8Array(pedido.opciones.body))).texto;
  assert.deepEqual(JSON.parse(texto), { titulo: 'Hola' });
});

test('enviarPush: 201 = ok true', async (t) => {
  const v = await vapid();
  const nav = await navegador();
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 201 }));
  const r = await enviarPush(v.env, { endpoint: 'https://web.push.apple.com/x', p256dh: nav.p256dh, auth: nav.auth }, { a: 1 });
  assert.deepEqual(r, { ok: true, estado: 201 });
});
