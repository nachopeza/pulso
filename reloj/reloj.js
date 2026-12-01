// Reloj de pulso: un Worker de Cloudflare que cada 5 minutos avisa a la web (/api/agente/reloj)
// para lo que depende de la hora: programar en Buffer las piezas de redes, el aviso del resumen
// de la mañana, los avisos de noticias importantes programadas y terminar los avisos a medias.
// Sustituye al workflow programado de GitHub, que se saltaba la mayoría de las vueltas.
// La clave va como secreto CLAVE del Worker (la misma AGENTE_KEY de la web).
export default {
  async scheduled(evento, env) {
    const r = await fetch('https://pulso.com.es/api/agente/reloj', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.CLAVE}` }
    });
    const texto = await r.text();
    if (!r.ok) throw new Error(`La web respondió ${r.status}: ${texto.slice(0, 200)}`);
    console.log(texto.slice(0, 500));
  }
};
