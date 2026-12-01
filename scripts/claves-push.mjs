// Genera el par de claves VAPID de los avisos push. Se usa UNA vez (cambiarlas deja sin avisos
// a todos los que ya los tenían activados).
//   node scripts/claves-push.mjs
// Imprime la pública (va en wrangler.toml como VAPID_PUBLICA) y guarda la privada en
// ~/.pulso-vapid-privada, fuera del repositorio. Después:
//   npx wrangler pages secret put VAPID_PRIVADA --project-name pulso < ~/.pulso-vapid-privada
import { writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const destino = join(homedir(), '.pulso-vapid-privada');
if (existsSync(destino)) {
  console.error(`Ya existe ${destino}: no se sobrescribe (cambiar las claves dejaría sin avisos a todos).`);
  process.exit(1);
}
const par = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const jwk = await crypto.subtle.exportKey('jwk', par.privateKey);
const publica = Buffer.from(await crypto.subtle.exportKey('raw', par.publicKey)).toString('base64url');
writeFileSync(destino, jwk.d, { mode: 0o600 });
console.log(`VAPID_PUBLICA = "${publica}"`);
console.log(`Privada guardada en ${destino}`);
