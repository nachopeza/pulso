// D1 simulada para las pruebas: SQLite en memoria (node:sqlite) con todas las migraciones aplicadas.
// Imita lo que usa pulso de D1: prepare().bind().run()/first()/all() y batch().
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';

const RAIZ = new URL('../', import.meta.url).pathname;

export function crearD1() {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(`${RAIZ}migraciones`).filter((x) => x.endsWith('.sql')).sort()) {
    db.exec(readFileSync(`${RAIZ}migraciones/${f}`, 'utf8'));
  }
  const prepare = (sql) => {
    const st = {
      args: [],
      bind(...a) { st.args = a; return st; },
      async run() { const r = db.prepare(sql).run(...st.args); return { meta: { changes: Number(r.changes) } }; },
      async first() { return db.prepare(sql).get(...st.args) ?? null; },
      async all() { return { results: db.prepare(sql).all(...st.args) }; }
    };
    return st;
  };
  return { prepare, batch: async (lista) => { const r = []; for (const s of lista) r.push(await s.run()); return r; }, db };
}
