// =====================================================================
//  pulso — cookies.js: el aviso de cookies propio.
//  Lo normal es que el aviso lo ponga Google (AdSense → Privacidad y mensajes). Mientras Google
//  no tenga un mensaje activo para pulso, sale este. Si un día el de Google funciona, este no sale.
//
//  Qué guarda: «pulso-cookies» en el navegador = 'si' (acepta) o 'no' (solo anuncios sin personalizar).
//  Hasta que eliges, Google no pide anuncios (pauseAdRequests, lo pone el <head> de cada página).
//  Rechazar es igual de fácil que aceptar: así lo pide la AEPD.
// =====================================================================
(() => {
  const CLAVE = 'pulso-cookies';
  const leer = () => { try { return localStorage.getItem(CLAVE); } catch (e) { return null; } };
  const guardar = (v) => { try { localStorage.setItem(CLAVE, v); } catch (e) { /* modo privado estricto */ } };
  const ads = (window.adsbygoogle = window.adsbygoogle || []);
  let googleActivo = false;

  // Aplica lo elegido y deja que Google pida anuncios
  function aplicar(v) {
    ads.requestNonPersonalizedAds = v === 'si' ? 0 : 1;
    ads.pauseAdRequests = 0;
  }

  const estilos = `
  .pc-fondo { position: fixed; inset: 0; z-index: 2147483000; background: rgb(0 0 0 / 0.45); display: grid; align-items: end; justify-items: center; padding: 16px; padding-bottom: max(16px, env(safe-area-inset-bottom)); animation: pc-aparece 0.25s ease-out; }
  .pc-caja { width: min(100%, 560px); background: #141414; color: #f3f3f0; border: 3px solid #ffd400; border-radius: 22px; padding: 24px; display: grid; gap: 14px; box-shadow: 0 18px 50px rgb(0 0 0 / 0.35); font-family: inherit; animation: pc-sube 0.4s cubic-bezier(.3, 1.35, .5, 1); }
  .pc-etq { justify-self: start; background: #ffd400; color: #141414; font-weight: 800; font-size: 13px; letter-spacing: 0.06em; text-transform: uppercase; padding: 5px 10px; border-radius: 6px; }
  .pc-tit { margin: 0; font-size: clamp(22px, 5vw, 28px); line-height: 1.1; font-weight: 800; font-stretch: 115%; }
  .pc-txt { margin: 0; font-size: 15.5px; line-height: 1.5; color: rgb(243 243 240 / 0.85); }
  .pc-txt a { color: #ffd400; }
  .pc-botones { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 4px; }
  .pc-botones button { font: inherit; font-weight: 800; font-size: 16px; min-height: 52px; border-radius: 999px; cursor: pointer; border: 2px solid #ffd400; }
  .pc-si { background: #ffd400; color: #141414; }
  .pc-no { background: transparent; color: #f3f3f0; }
  .pc-botones button:focus-visible { outline: 3px solid #f3f3f0; outline-offset: 3px; }
  @keyframes pc-aparece { from { opacity: 0; } }
  @keyframes pc-sube { from { transform: translateY(40px); opacity: 0; } }
  @media (max-width: 420px) { .pc-botones { grid-template-columns: 1fr; } }
  @media (prefers-reduced-motion: reduce) { .pc-fondo, .pc-caja { animation: none; } }`;

  function mostrar() {
    if (document.querySelector('.pc-fondo')) return;
    if (!document.getElementById('pc-estilos')) {
      const s = document.createElement('style');
      s.id = 'pc-estilos';
      s.textContent = estilos;
      document.head.append(s);
    }
    const fondo = document.createElement('div');
    fondo.className = 'pc-fondo';
    fondo.innerHTML = `<div class="pc-caja" role="dialog" aria-modal="true" aria-labelledby="pc-tit" aria-describedby="pc-txt">
        <span class="pc-etq">Cookies</span>
        <h2 class="pc-tit" id="pc-tit">pulso es gratis gracias a la publicidad</h2>
        <p class="pc-txt" id="pc-txt">Usamos Google AdSense para enseñar anuncios. Si aceptas, Google puede usar cookies para que los anuncios vayan más contigo. Si no, verás anuncios igual, pero sin personalizar. Puedes cambiarlo cuando quieras en «Configurar cookies», al pie. <a href="/cookies.html">Más información</a>.</p>
        <div class="pc-botones">
          <button type="button" class="pc-no" data-pc="no">Rechazar</button>
          <button type="button" class="pc-si" data-pc="si">Aceptar</button>
        </div>
      </div>`;
    // Mientras está abierto, el resto de la página no se puede tocar ni recorrer con el teclado
    const resto = [...document.body.children];
    resto.forEach((el) => { el.inert = true; });
    fondo.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pc]');
      if (!b) return;
      guardar(b.dataset.pc);
      aplicar(b.dataset.pc);
      resto.forEach((el) => { el.inert = false; });
      fondo.remove();
    });
    document.body.append(fondo);
    fondo.querySelector('.pc-si').focus({ preventScroll: true });
  }

  // «Configurar cookies» (al pie de todas las páginas): si el aviso de Google no está activo, abre este
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-config-cookies]');
    if (!a || googleActivo) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    mostrar();
  }, true);

  // ¿Está funcionando el aviso de Google? Google deja una señal: un marco llamado «googlefcInactive»
  // si no tiene mensaje para esta web. Si su aviso aparece, o ya respondiste a él, manda el suyo.
  const elegido = leer();
  if (elegido) aplicar(elegido);
  const inicio = Date.now();
  let escuchando = false;
  (function mirar() {
    if (googleActivo) { ads.pauseAdRequests = 0; return; }
    // Si ya respondiste al de Google otra vez, su sistema tiene tu respuesta guardada
    if (!escuchando && typeof window.__tcfapi === 'function') {
      escuchando = true;
      try { window.__tcfapi('addEventListener', 2, (tc, ok) => { if (ok && tc?.tcString) googleActivo = true; }); } catch (e) { /* nada */ }
    }
    const inactivo = !!window.frames.googlefcInactive;
    const suyo = document.querySelector('.fc-consent-root, .fc-dialog-container');
    if (suyo) { googleActivo = true; ads.pauseAdRequests = 0; return; }
    if (inactivo || Date.now() - inicio > 6000) { if (!elegido) mostrar(); return; }
    setTimeout(mirar, 300);
  })();
})();
