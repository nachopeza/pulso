// Recuento de pulso: cada minuto avisa a la web para que lea los datos oficiales del Ministerio del
// Interior (resultados.29neleccionesgenerales.com) y actualice el bloque «Recuento 29N».
// Toda la lógica está en la web (functions/api/agente/ministerio.js); este Worker solo es el reloj.
// La clave va como secreto CLAVE del Worker (la misma AGENTE_KEY de la web).
export default {
  async scheduled(evento, env) {
    const r = await fetch('https://pulso.com.es/api/agente/ministerio', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.CLAVE}` }
    });
    const texto = await r.text();
    if (!r.ok) throw new Error(`La web respondió ${r.status}: ${texto.slice(0, 300)}`);
    console.log(texto.slice(0, 300));
  }
};
