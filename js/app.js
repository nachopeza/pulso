// =====================================================================
//  pulso — app.js
//  Lee las noticias de /api/noticias (o, si no hay servidor, de data/noticias.json)
//  y pinta la web en dos modos:
//    · Flash: una noticia por pantalla, deslizando (como stories).
//    · Lista: portada con última hora, la noticia destacada, lo último y la rejilla.
//  Las noticias se gestionan en el panel (/admin); este archivo no se toca.
// =====================================================================
{
  // ---------- 1. Configuración ----------

  // Nombre visible de cada sección. La clave es la que va en "categoria" del JSON.
  // El orden de esta lista es el orden de los chips y del menú.
  // La sección «elecciones» se llamó 29N hasta el domingo 6 de diciembre; desde el 7 es «Política»
  // (pactos, investidura, Gobierno). El recuento del 29N se queda dentro de ella.
  const POLITICA_DESDE = Date.parse('2026-12-07T00:00:00+01:00');
  const CATS = {
    elecciones: Date.now() >= POLITICA_DESDE ? 'Política' : '29N',
    espana: 'España',
    sociedad: 'Sociedad',
    mundo: 'Mundo',
    economia: 'Economía',
    ciencia: 'Ciencia y salud',
    tecnologia: 'Tecnología',
    clima: 'Clima',
    cultura: 'Cultura',
    deportes: 'Deportes'
  };
  const MOMENTOS = { manana: 'Mañana', tarde: 'Tarde', noche: 'Noche' };
  const ZONA = 'Europe/Madrid';
  const CADA_CUANTO = 5 * 60 * 1000;      // cada 5 minutos mira si hay noticias nuevas
  const PUBLI_CADA = 6;                   // en la lista, un espacio publicitario cada 6 noticias
  const PUBLI_FLASH = 8;                  // en el modo Flash, una tarjeta de publicidad cada 8 noticias
  const ADSENSE = 'ca-pub-1521987978164089';  // cuenta de Google AdSense de pulso (también en ads.txt)
  // Redes donde publicamos los titulares. Pon aquí la dirección de cada perfil cuando exista.
  const REDES = [
    { nombre: 'Bluesky', usuario: '@pulsomedio', url: 'https://bsky.app/profile/pulsomedio.bsky.social',
      icono: 'M12 10.8c-1.087-2.114-4.046-6.053-6.798-7.995C2.566.944 1.561 1.266.902 1.565.139 1.908 0 3.08 0 3.768c0 .69.378 5.65.624 6.479.815 2.736 3.713 3.66 6.383 3.364-3.912.58-7.387 2.005-2.83 7.078 5.013 5.19 6.87-1.113 7.823-4.308.953 3.195 2.05 9.271 7.733 4.308 4.267-4.308 1.172-6.498-2.74-7.078 2.67.297 5.568-.628 6.383-3.364.246-.828.624-5.79.624-6.478 0-.69-.139-1.861-.902-2.206-.659-.298-1.664-.62-4.3 1.24C16.046 4.748 13.087 8.687 12 10.8Z' },
    { nombre: 'X', usuario: '@pulsomedio', url: 'https://x.com/pulsomedio',
      icono: 'M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z' }
  ];
  // Páginas legales que todo medio en España debe tener (aviso legal, privacidad, cookies)
  // y una vía de contacto. Pon la dirección cuando existan; mientras estén vacías no se muestran.
  const LEGAL = [
    { nombre: 'Hemeroteca', url: '/hemeroteca' },
    { nombre: 'Aviso legal', url: 'aviso-legal.html' },
    { nombre: 'Privacidad', url: 'privacidad.html' },
    { nombre: 'Cookies', url: 'cookies.html' },
    { nombre: 'Contacto', url: 'mailto:hola@pulso.com.es' }
  ];

  // ---------- 2. Pequeñas herramientas ----------

  const $ = (sel) => document.querySelector(sel);
  const pocoMovimiento = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const suave = pocoMovimiento ? 'auto' : 'smooth';

  // localStorage puede fallar (modo privado, iframes): por eso va siempre dentro de try/catch
  const leer = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const escribir = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* sin memoria, no pasa nada */ } };
  // Lo mismo, pero solo mientras la pestaña esté abierta (sessionStorage)
  const leerSesion = (k) => { try { return sessionStorage.getItem(k); } catch (e) { return null; } };
  const escribirSesion = (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) { /* nada */ } };

  // Todo lo que viene del JSON se trata como TEXTO, nunca como HTML.
  // esc() convierte < > & " ' en entidades para que nadie pueda colar código en la web.
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Solo aceptamos enlaces http(s). Cualquier otra cosa (javascript:, data:…) se descarta.
  const enlace = (u) => (/^https?:\/\//i.test(u || '') ? esc(u) : '');
  // Enlaces de la propia web (páginas legales) y de correo: solo para lo que escribimos nosotros en LEGAL
  const enlacePropio = (u) => (/^(mailto:[^\s"<>]+|[\w-]+\.html|\/[a-z-]+)$/i.test(u || '') ? esc(u) : '');
  // Imágenes: enlace https o ruta propia tipo img/foto.jpg
  const rutaImg = (u) => (/^https:\/\//i.test(u || '') || /^[\w\-./]+$/.test(u || '') ? esc(u) : '');
  const cat = (n) => (CATS[n.categoria] ? n.categoria : 'espana');

  const hora = (iso) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: ZONA });
  // Cuándo es una noticia, sin el «hace 17 h» que la hace parecer vieja:
  // menos de 3 horas → "hace 20 min" o "hace 2 h"; de hoy → "7:00"; de ayer → "ayer, 21:00"; antes → "24 nov".
  // Si la fecha es futura, muestra la hora.
  function hace(iso) {
    const t = new Date(iso);
    const min = Math.round((Date.now() - t) / 60000);
    if (Number.isNaN(min)) return '';
    if (min < 0) return hora(iso);
    if (min < 1) return 'ahora';
    if (min < 60) return `hace ${min} min`;
    if (min < 180) return `hace ${Math.floor(min / 60)} h`;
    const dia = (d) => d.toLocaleDateString('en-CA', { timeZone: ZONA });
    if (dia(t) === dia(new Date())) return hora(iso);
    if (dia(t) === dia(new Date(Date.now() - 864e5))) return `ayer, ${hora(iso)}`;
    return t.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: ZONA });
  }
  // Lo que se enseña junto a la sección: la hora de publicación o la de la última actualización
  const cuando = (n) => (n.actualizada ? `actualizada ${hace(n.actualizada)}` : hace(n.fecha));
  const hoyISO = () => new Date().toLocaleDateString('en-CA', { timeZone: ZONA }); // "2026-11-24"
  // «Domingo,» y debajo «6 de diciembre» (portada Flash)
  const fechaPortadaHTML = () => {
    const d = new Date();
    const dia = d.toLocaleDateString('es-ES', { weekday: 'long', timeZone: ZONA });
    const resto = d.toLocaleDateString('es-ES', { day: 'numeric', month: 'long', timeZone: ZONA });
    return `<span class="fp-dia">${esc(dia.charAt(0).toUpperCase() + dia.slice(1))},</span><span class="fp-fecha">${esc(resto)}</span>`;
  };
  const fechaLarga = () => new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: ZONA }).replace(',', '');
  function momentoActual() {
    const h = Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: ZONA }));
    return h < 14 ? 'manana' : h < 20 ? 'tarde' : 'noche';
  }

  // Cuenta atrás de la cabecera ("cita"): se edita en el panel (Portada) y sirve para
  // unas elecciones, un partido o lo que toque. Sin cita, no aparece nada.
  //   num / txt: para el bloque amarillo (número grande + texto)
  //   fuerte / resto: para la cabecera, más corto ("5 días" + "para el 29N")
  function cuenta() {
    const ci = estado.datos?.cita;
    if (!ci?.fecha) return null;
    const dias = Math.round((Date.parse(ci.fecha) - Date.parse(hoyISO())) / 86400000);
    const base = { seccion: CATS[ci.seccion] ? ci.seccion : '', detalle: ci.detalle || '' };
    if (dias > 1) return { ...base, num: dias, txt: `días ${ci.antes}`, fuerte: `${dias} días`, resto: ci.antes };
    if (dias === 1) return { ...base, num: 1, txt: `día ${ci.antes}`, fuerte: '1 día', resto: ci.antes };
    if (dias === 0) return { ...base, num: 'Hoy', txt: ci.hoy || ci.titulo, fuerte: 'Hoy', resto: ci.hoy || ci.titulo };
    // Pasada la fecha, la cita se retira: la cabecera vuelve al pulso de la web (ver vivoHTML)
    return null;
  }
  // Cuándo entró la última noticia (o la última actualización). Desde diciembre se publica
  // poco a poco, cada 45 minutos, así que ya no hay «edición de la mañana/tarde/noche».
  function ultimaNoticia() {
    const n = recientes()[0];
    return n ? (n.actualizada || n.fecha) : null;
  }
  // «hace 12 min» si es reciente; si no, la hora («a las 10:45») o el día
  function haceCorto(iso) {
    const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (Number.isNaN(min)) return '';
    if (min < 1) return 'ahora';
    if (min < 60) return `hace ${min} min`;
    const h = hace(iso);
    return /^\d/.test(h) ? `a las ${h}` : h;
  }
  // La pastilla de la cabecera cuando no hay cuenta atrás: el pulso de la web.
  // El punto late; si ha entrado algo en la última media hora, late en amarillo más fuerte.
  function vivoHTML() {
    const t = ultimaNoticia();
    if (!t) return '';
    const fresca = Date.now() - Date.parse(t) < 30 * 60000;
    return `<span class="vivo ${fresca ? 'fresca' : ''}" aria-hidden="true"></span><span class="cuenta-larga">Actualizado </span><strong>${esc(haceCorto(t))}</strong>`;
  }
  // Noticias nuevas desde tu última visita (como en Flipboard): llevan la marca «Nuevo».
  // La visita anterior se guarda al salir de la página; en la primera visita no se marca nada.
  const VISTO_ANTES = Number(leer('pulso-visto')) || 0;
  const marcarVisita = () => escribir('pulso-visto', String(Date.now()));
  if (!VISTO_ANTES) marcarVisita();
  addEventListener('pagehide', marcarVisita);
  document.addEventListener('visibilitychange', () => { if (document.hidden) marcarVisita(); });
  const abiertas = new Set();   // las que abres en esta visita dejan de ser «nuevas»
  const esNueva = (n) => VISTO_ANTES > 0 && !abiertas.has(n.id) && Date.parse(n.actualizada || n.fecha) > VISTO_ANTES;
  // «Novedades»: ya la leíste, pero se ha actualizado después (o leíste la versión anterior de la historia)
  const nuevoHTML = (n) => (n.novedad ? '<span class="es-nuevo es-novedad">Novedades</span>' : esNueva(n) ? '<span class="es-nuevo">Nuevo</span>' : '');
  // Fecha con jerarquía: "Jueves 26" fuerte, "de noviembre" suave
  function fechaHTML() {
    const ahora = new Date();
    const dia = ahora.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', timeZone: ZONA }).replace(',', '');
    const mes = ahora.toLocaleDateString('es-ES', { month: 'long', timeZone: ZONA });
    return `<b>${esc(dia)}</b><span>de ${esc(mes)}</span>`;
  }

  // Iconos (SVG en línea: heredan el color del texto)
  const svg = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;
  const ICONO_ABAJO = svg('<path d="M6 9l6 6 6-6"/>');
  const ICONO_DERECHA = svg('<path d="M9 6l6 6-6 6"/>');
  const ICONO_X = svg('<path d="M6 6l12 12M18 6L6 18"/>');
  const ICONO_GUARDAR = svg('<path d="M6 3.5h12v17l-6-4.2-6 4.2z"/>');
  const ICONO_CUENTA = svg('<circle cx="12" cy="8.5" r="4"/><path d="M4.5 20.5c1.2-3.8 4.2-5.6 7.5-5.6s6.3 1.8 7.5 5.6"/>');
  const ICONO_COMENTAR = svg('<path d="M4 5.5h16v10.5h-9.5L6 20v-4H4z"/>');
  const ICONO_COMPARTIR = svg('<path d="M12 3v12M7 8l5-5 5 5M5 13v6.5h14V13"/>');
  // Historia: un móvil en vertical con una estrella (para subirla a Instagram, TikTok o WhatsApp)
  const ICONO_HISTORIA = svg('<rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M12 8.5l1.1 2.3 2.4.3-1.8 1.6.5 2.4-2.2-1.2-2.2 1.2.5-2.4-1.8-1.6 2.4-.3z"/>');
  const PUEDE_HABLAR = (() => { try { return 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window; } catch (e) { return false; } })();
  const ICONO_ESCUCHAR = svg('<path d="M4 9.5h4l5-4v13l-5-4H4z"/><path d="M16.5 9a4.5 4.5 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/>');
  const ICONO_FUENTES = svg('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>');
  const ICONO_COMPARA = svg('<path d="M4 6h16M4 12h10M4 18h13"/>');

  // ---------- 3. Estado de la página ----------

  const estado = {
    datos: null,
    sueltas: {}, // noticias antiguas abiertas desde un enlace compartido
    primero: new Set(), // las que han llegado al actualizar: salen las primeras
    cat: 'todo',
    // Cada visita empieza en el modo de su dispositivo: Flash en el móvil, Lista en el ordenador.
    // Si el lector lo cambia, se respeta hasta que cierre la pestaña.
    modo: leerSesion('pulso-modo') || (innerWidth < 900 ? 'flash' : 'lista'),
    momento: momentoActual(),
    guardadas: new Set((() => { try { return JSON.parse(leer('pulso-guardadas') || '[]'); } catch (e) { return []; } })()),
    // Cuenta de lector: mientras se comprueba, damos por buena la del último día (así no parpadea el límite)
    lector: leer('pulso-lector') ? { email: leer('pulso-lector') } : null
  };

  const main = $('#main');
  const top = $('#top');
  const chips = $('#chips');
  const ficha = $('#ficha');
  const fichaCuerpo = $('#ficha-cuerpo');
  // En el móvil la ficha es una hoja que sube desde abajo (el mismo corte que en estilos.css)
  const hojaMovil = matchMedia('(max-width: 600px)');
  const menu = $('#menu');
  const aviso = $('#aviso');

  // Todas las noticias en el orden que manda el servidor (él ya decide quién abre: la última hora,
  // tu orden a mano del panel o la destacada). Sin servidor (archivo local): la destacada y por fecha.
  // Al actualizar (tirar hacia abajo o «Actualizar»), lo que acaba de llegar va primero.
  const ordenadas = () => [...(estado.datos?.noticias || [])].sort((a, b) =>
    (estado.primero.has(b.id) ? 1 : 0) - (estado.primero.has(a.id) ? 1 : 0)
    || (a.orden ?? Infinity) - (b.orden ?? Infinity)
    || (b.destacado ? 1 : 0) - (a.destacado ? 1 : 0)
    || new Date(b.fecha) - new Date(a.fecha));
  // Las de la sección elegida
  function visibles() {
    const todas = ordenadas();
    estado.yaLeidas = [];
    if (estado.cat === 'guardadas') return [...estado.guardadas].reverse().map(buscar).filter(Boolean);
    const { lista, leidas } = algoritmo(estado.cat === 'todo' ? todas : todas.filter((n) => cat(n) === estado.cat));
    estado.yaLeidas = leidas;
    return estado.verLeidas ? [...lista, ...leidas] : lista;
  }

  // ==================== EL ALGORITMO PULSO ====================
  // Cada lector ve SU portada: lo que aún no ha leído, primero lo que le interesa y, si una historia
  // se ha actualizado, la versión nueva (nunca la vieja). Todo se calcula en el navegador:
  // los gustos y lo leído se guardan solo en este dispositivo (localStorage), no en nuestro servidor.
  //
  // · Leída: abriste la ficha, la escuchaste o estuviste ≥ 2,5 s en su tarjeta de Flash. Sale de la
  //   portada y espera al final, en «Ya leídas». Si después se actualiza, vuelve con «Novedades».
  // · Historias: si dos noticias son la misma historia (una sustituye a la otra, o sus titulares se
  //   parecen mucho, de la misma sección y del mismo día y medio), solo se ve la más reciente.
  // · Interés: cada sección suma puntos con lo que haces (abrir +2, quedarte leyendo +1, guardar o
  //   compartir +3, escuchar +1, comentar +2, pasar de largo en un segundo −0,15) y pierde un 4 % al día.
  //   Solo mide secciones, nunca ideas políticas: Política es una sección más, como Deportes.
  // · Lo importante va siempre arriba: la última hora, la destacada del día y las de importancia 5
  //   no dependen de tus gustos. Y nunca más de dos seguidas de la misma sección (sin burbuja).
  const PERFIL_K = 'pulso-perfil', LEIDAS_K = 'pulso-vistas', AJUSTE_K = 'pulso-algoritmo';
  const ajusteAlgoritmo = () => { try { return { orden: true, ocultar: true, ...JSON.parse(leer(AJUSTE_K) || '{}') }; } catch (e) { return { orden: true, ocultar: true }; } };
  const firma = (n) => Date.parse(n.actualizada || n.fecha) || 0;
  function perfil() {
    let p; try { p = JSON.parse(leer(PERFIL_K) || '{}'); } catch (e) { p = {}; }
    p.c = p.c || {}; p.t = p.t || Date.now();
    const dias = (Date.now() - p.t) / 864e5;
    if (dias >= 1) { for (const k in p.c) p.c[k] *= 0.96 ** dias; p.t = Date.now(); escribir(PERFIL_K, JSON.stringify(p)); }
    return p;
  }
  function sumarInteres(n, puntos) {
    if (!n) return;
    const p = perfil(), k = cat(n);
    p.c[k] = Math.max(0, Math.min(60, (p.c[k] || 0) + puntos));
    escribir(PERFIL_K, JSON.stringify(p));
  }
  function vistas() {
    let v; try { v = JSON.parse(leer(LEIDAS_K) || '{}'); } catch (e) { v = {}; }
    return v;
  }
  function marcarLeida(n) {
    if (!n) return;
    const v = vistas(), semana = Date.now() - 7 * 864e5;
    v[n.id] = firma(n);
    for (const id in v) if (v[id] < semana) delete v[id];   // basta con recordar una semana
    escribir(LEIDAS_K, JSON.stringify(v));
  }
  // Palabras con significado de un texto (para ver si dos titulares cuentan lo mismo)
  const VACIAS = new Set('para como pero porque cuando donde desde hasta sobre entre tras contra este esta estos estas otro otra otros otras sus del los las una unos unas que con por mas muy sin hoy ayer tiene tienen será sido han hay ser fue son'.split(' '));
  const palabras = (t) => new Set(String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9ñ]+/).filter((w) => w.length > 3 && !VACIAS.has(w)));
  function parecidas(a, b) {
    if (cat(a) !== cat(b) || Math.abs(firma(a) - firma(b)) > 36 * 36e5) return false;
    const x = palabras(a.titular), y = palabras(b.titular);
    if (x.size < 2 || y.size < 2) return false;
    let comun = 0; for (const w of x) if (y.has(w)) comun++;
    return comun / Math.min(x.size, y.size) >= 0.6 && comun >= 3;
  }
  function algoritmo(todas) {
    const aj = ajusteAlgoritmo(), v = vistas(), uh = estado.datos?.ultimaHora?.id;
    // 1. Historias: la versión más nueva se queda; las viejas se recuerdan en n.antes (la ficha las enseña)
    const porFirma = [...todas].sort((a, b) => firma(b) - firma(a));
    const fuera = new Set();
    for (const n of porFirma) {
      if (fuera.has(n.id)) continue;
      n.antes = [];
      for (const m of porFirma) {
        if (m === n || fuera.has(m.id) || firma(m) > firma(n)) continue;
        if (n.sustituye === m.id || parecidas(n, m)) { fuera.add(m.id); n.antes.push(m.id); }
      }
    }
    let lista = todas.filter((n) => !fuera.has(n.id));
    // 2. Lo leído: fuera (al final), salvo que se haya actualizado después. Novedades: leíste una versión anterior
    for (const n of lista) {
      const leiAntes = n.id in v && v[n.id] < firma(n) - 60000;
      n.novedad = leiAntes || (n.antes || []).some((id) => id in v) || (!!n.sustituye && n.sustituye in v);
      n.leida = n.id in v && !n.novedad;
    }
    const leidas = aj.ocultar ? lista.filter((n) => n.leida && n.id !== uh) : [];
    if (aj.ocultar) lista = lista.filter((n) => !n.leida || n.id === uh);
    // 3. Orden. En una sección, o si el editor ordenó la portada a mano, o con el ajuste apagado: el de pulso
    if (!aj.orden || estado.datos?.aMano || estado.cat !== 'todo') return { lista, leidas };
    const p = perfil();
    const total = Object.values(p.c).reduce((a, b) => a + b, 0);
    const max = Math.max(1, ...Object.values(p.c));
    const afin = (n) => (total >= 6 ? (p.c[cat(n)] || 0) / max : 0);   // hasta tener algo de historia, nada
    const ahora = Date.now();
    const puntos = (n) => (n.importancia || 3) * 0.5 ** (Math.max(0, ahora - firma(n)) / 36e5 / 9)
      * (1 + 0.9 * afin(n)) * (n.novedad ? 1.5 : 1) * (estado.primero.has(n.id) ? 2 : 1);
    const fijas = lista.filter((n) => n.id === uh || (n.destacado && !n.leida) || n.importancia >= 5)
      .sort((a, b) => (b.id === uh) - (a.id === uh) || (b.destacado ? 1 : 0) - (a.destacado ? 1 : 0) || puntos(b) - puntos(a));
    const resto = lista.filter((n) => !fijas.includes(n)).map((n) => ({ n, s: puntos(n) }));
    const final = [...fijas];
    // Elige siempre la mejor, pero penaliza repetir sección: nunca 3 seguidas de la misma
    while (resto.length) {
      const c1 = final.length ? cat(final[final.length - 1]) : null, c2 = final.length > 1 ? cat(final[final.length - 2]) : null;
      let mejor = 0, mejorS = -1;
      resto.forEach((r, i) => {
        const k = cat(r.n);
        const s = r.s * (k === c1 ? 0.55 : 1) * (k === c1 && k === c2 ? 0.01 : 1);
        if (s > mejorS) { mejorS = s; mejor = i; }
      });
      final.push(resto.splice(mejor, 1)[0].n);
    }
    return { lista: final, leidas };
  }
  // Secciones ordenadas por lo que te interesa (en la portada en lista)
  function seccionesPorInteres(claves) {
    const aj = ajusteAlgoritmo(), p = perfil();
    if (!aj.orden || Object.values(p.c).reduce((a, b) => a + b, 0) < 6) return claves;
    return [...claves].sort((a, b) => (p.c[b] || 0) - (p.c[a] || 0));
  }
  // Tiempo en cada tarjeta de Flash: ≥ 2,5 s cuenta como leída; < 1 s, pasaste de largo
  const enTarjeta = new Map();
  function tarjetaVista(id, visible) {
    if (visible) { enTarjeta.set(id, Date.now()); return; }
    const desde = enTarjeta.get(id); if (!desde) return;
    enTarjeta.delete(id);
    const ms = Date.now() - desde, n = buscar(id);
    if (ms >= 2500) { marcarLeida(n); sumarInteres(n, ms >= 8000 ? 1.6 : 0.6); }
    else if (ms < 1000) sumarInteres(n, -0.15);
  }
  addEventListener('pagehide', () => { for (const id of [...enTarjeta.keys()]) tarjetaVista(id, false); });

  // Solo por fecha (para "Última hora" y "Lo último")
  const ultimaVez = (n) => new Date(n.actualizada || n.fecha);
  const recientes = () => [...(estado.datos?.noticias || [])].sort((a, b) => ultimaVez(b) - ultimaVez(a));
  const buscar = (id) => (estado.datos?.noticias || []).find((n) => n.id === id) || estado.sueltas[id];
  const presentes = () => Object.keys(CATS).filter((k) => (estado.datos?.noticias || []).some((n) => cat(n) === k));

  // ---------- 4. Piezas de HTML ----------

  // Barra de secciones: Portada (con punto "en vivo"), una por sección con su color y, aparte,
  // Guardadas. Una pastilla suave, teñida del color de la sección, se desliza bajo la elegida.
  function chipsHTML() {
    const boton = (id, contenido, conColor, clase = '') =>
      `<button type="button" class="chip ${clase}" data-filtro="${id}" ${conColor ? `data-cat="${id}"` : ''} aria-pressed="${estado.cat === id}">${contenido}</button>`;
    return '<i class="indicador" aria-hidden="true"></i>'
      + boton('todo', '<span class="vivo" aria-hidden="true"></span>Portada', false)
      + presentes().map((k) => boton(k, CATS[k], true)).join('')
      + boton('guardadas', `${ICONO_GUARDAR}Guardadas`, false, 'chip-guardadas');
  }

  // Actualiza la barra sin reconstruirla (así la pastilla de color puede deslizarse).
  // Solo se reconstruye si cambian las secciones que hay.
  function pintarChips(animar = true) {
    const clave = presentes().join(',');
    if (chips.dataset.clave !== clave) {
      chips.innerHTML = chipsHTML();
      chips.dataset.clave = clave;
      animar = false;
    } else {
      chips.querySelectorAll('.chip').forEach((b) => b.setAttribute('aria-pressed', b.dataset.filtro === estado.cat));
    }
    moverIndicador(animar);
  }

  // Debajo de la fecha: la cuenta atrás si hay una cita por delante; si no, mientras el recuento
  // esté activo (se apaga en el panel), su resumen pequeño. Ese es su segundo plano: al tocarlo
  // se abre la página de resultados con todos los datos (#resultados-29n).
  function citaHTML() {
    if (cuenta()) return cuentaHTML();
    if (estado.datos?.recuento?.activo && estado.cat === 'todo') return miniRecuentoHTML();
    return '';
  }
  // ---------- El tiempo de hoy (portada) ----------
  // El lector elige: «Usar mi ubicación» (el navegador le pide permiso) o una ciudad de la lista.
  // Se guarda en su navegador (nunca en nuestro servidor) y /api/tiempo trae el pronóstico de
  // las próximas 12 horas (MET Norway). Con eso se dan consejos útiles: paraguas, abrigo, calor,
  // viento… y a qué hora anochece.
  const CIUDADES = [
    ['A Coruña', 43.362, -8.411], ['Albacete', 38.994, -1.858], ['Alicante', 38.345, -0.481], ['Almería', 36.834, -2.464],
    ['Ávila', 40.656, -4.700], ['Badajoz', 38.879, -6.970], ['Barcelona', 41.385, 2.173], ['Bilbao', 43.263, -2.935],
    ['Burgos', 42.344, -3.697], ['Cáceres', 39.475, -6.372], ['Cádiz', 36.527, -6.289], ['Castellón', 39.986, -0.051],
    ['Ceuta', 35.889, -5.321], ['Ciudad Real', 38.985, -3.927], ['Córdoba', 37.888, -4.779], ['Cuenca', 40.070, -2.137],
    ['Gijón', 43.532, -5.661], ['Girona', 41.979, 2.821], ['Granada', 37.177, -3.599], ['Guadalajara', 40.633, -3.167],
    ['Huelva', 37.261, -6.945], ['Huesca', 42.136, -0.409], ['Jaén', 37.779, -3.785], ['Las Palmas de Gran Canaria', 28.124, -15.430],
    ['León', 42.599, -5.567], ['Lleida', 41.618, 0.620], ['Logroño', 42.465, -2.445], ['Lugo', 43.012, -7.556],
    ['Madrid', 40.417, -3.704], ['Málaga', 36.721, -4.421], ['Melilla', 35.292, -2.938], ['Murcia', 37.992, -1.130],
    ['Ourense', 42.336, -7.864], ['Oviedo', 43.361, -5.849], ['Palencia', 42.010, -4.533], ['Palma', 39.570, 2.650],
    ['Pamplona', 42.812, -1.645], ['Pontevedra', 42.431, -8.644], ['Salamanca', 40.970, -5.663], ['San Sebastián', 43.318, -1.981],
    ['Santa Cruz de Tenerife', 28.464, -16.251], ['Santander', 43.462, -3.810], ['Segovia', 40.948, -4.118], ['Sevilla', 37.389, -5.984],
    ['Soria', 41.764, -2.465], ['Tarragona', 41.119, 1.245], ['Teruel', 40.344, -1.106], ['Toledo', 39.863, -4.027],
    ['Valencia', 39.470, -0.376], ['Valladolid', 41.652, -4.725], ['Vigo', 42.240, -8.720], ['Vitoria-Gasteiz', 42.847, -2.672],
    ['Zamora', 41.503, -5.745], ['Zaragoza', 41.649, -0.889]
  ];
  const tiempo = {
    lugar: (() => { try { return JSON.parse(leer('pulso-lugar')); } catch (e) { return null; } })(),
    datos: null, cuando: 0, estado: 'nada'          // nada | cargando | listo | error | sin-permiso
  };
  try {
    const t = JSON.parse(leer('pulso-tiempo'));
    if (t && tiempo.lugar && t.lat === tiempo.lugar.lat && t.lon === tiempo.lugar.lon)
      // Lo guardado de MET Norway se enseña, pero se pide otra vez enseguida por si ya hay AEMET
      Object.assign(tiempo, { datos: t.datos, cuando: t.datos?.fuente === 'AEMET' ? t.cuando : 0, estado: 'listo' });
  } catch (e) { /* sin tiempo guardado */ }

  // La ciudad de la lista más cercana a un punto (para poner nombre a «mi ubicación»)
  function cercana(lat, lon) {
    const km = ([, a, b]) => Math.hypot((a - lat) * 111, (b - lon) * 111 * Math.cos(lat * Math.PI / 180));
    const c = CIUDADES.reduce((m, x) => (km(x) < km(m) ? x : m));
    return km(c) < 45 ? c[0] : null;
  }
  function ponerLugar(l) {
    tiempo.lugar = l; escribir('pulso-lugar', JSON.stringify(l));
    tiempo.datos = null; tiempo.cuando = 0;
    pedirTiempo();
  }
  async function pedirTiempo() {
    const l = tiempo.lugar;
    if (!l) return;
    tiempo.estado = 'cargando'; repintarTiempo();
    try {
      const r = await fetch(`/api/tiempo?lat=${l.lat}&lon=${l.lon}&f=aemet`);
      const d = await r.json();
      if (!r.ok || d.error) throw new Error(d.error);
      Object.assign(tiempo, { datos: d, cuando: Date.now(), estado: 'listo' });
      escribir('pulso-tiempo', JSON.stringify({ lat: l.lat, lon: l.lon, datos: d, cuando: tiempo.cuando }));
    } catch (e) {
      tiempo.estado = tiempo.datos ? 'listo' : 'error';
    }
    repintarTiempo();
  }
  function usarUbicacion() {
    if (!navigator.geolocation) { tiempo.estado = 'sin-permiso'; repintarTiempo(); return; }
    tiempo.estado = 'cargando'; repintarTiempo();
    navigator.geolocation.getCurrentPosition((pos) => {
      // Solo con 1 decimal (unos 10 km): basta para el tiempo y no dice dónde vives
      const lat = Math.round(pos.coords.latitude * 10) / 10, lon = Math.round(pos.coords.longitude * 10) / 10;
      ponerLugar({ tipo: 'gps', nombre: cercana(lat, lon) || 'Tu zona', lat, lon });
    }, () => { tiempo.estado = 'sin-permiso'; repintarTiempo(); }, { timeout: 12000, maximumAge: 30 * 60 * 1000 });
  }
  function repintarTiempo() {
    document.querySelectorAll('[data-tiempo]').forEach((el) => { el.outerHTML = tiempoHTML(); });
    if (estado.modo === 'flash') ajustarCartas();
  }

  // Cielo (códigos de MET Norway; el servidor traduce los de AEMET a estos) → palabras, y el tono que da color al bloque (los mismos colores de las secciones)
  function cielo(code) {
    const c = String(code || '').replace(/_(day|night|polartwilight)$/, '');
    const noche = /_night$/.test(code || '');
    if (/thunder/.test(c)) return ['Tormentas', 'lluvia'];
    if (/snow/.test(c)) return ['Nieve', 'nieve'];
    if (/sleet/.test(c)) return ['Aguanieve', 'nieve'];
    if (/heavyrain/.test(c)) return ['Lluvia fuerte', 'lluvia'];
    if (/lightrain/.test(c)) return ['Lluvia débil', 'lluvia'];
    if (/rain/.test(c)) return [/showers/.test(c) ? 'Chubascos' : 'Lluvia', 'lluvia'];
    if (/fog/.test(c)) return ['Niebla', 'nubes'];
    if (c === 'cloudy') return ['Nublado', 'nubes'];
    if (c === 'partlycloudy') return ['Intervalos de nubes', noche ? 'noche' : 'nubes'];
    if (c === 'fair') return ['Poco nuboso', noche ? 'noche' : 'sol'];
    if (c === 'clearsky') return ['Despejado', noche ? 'noche' : 'sol'];
    return ['', 'nubes'];
  }
  // Salida y puesta del sol (ecuación clásica; error de un par de minutos, de sobra para esto)
  function sol(lat, lon, dia = new Date()) {
    const r = Math.PI / 180;
    const J = Math.floor(Date.UTC(dia.getUTCFullYear(), dia.getUTCMonth(), dia.getUTCDate()) / 864e5 + 2440587.5);
    const n = J - 2451545 + 0.0008;
    const Js = n - lon / 360;
    const M = (357.5291 + 0.98560028 * Js) % 360;
    const C = 1.9148 * Math.sin(M * r) + 0.02 * Math.sin(2 * M * r) + 0.0003 * Math.sin(3 * M * r);
    const L = (M + C + 180 + 102.9372) % 360;
    const Jt = 2451545 + Js + 0.0053 * Math.sin(M * r) - 0.0069 * Math.sin(2 * L * r);
    const dec = Math.asin(Math.sin(L * r) * Math.sin(23.4397 * r));
    const w = Math.acos((Math.sin(-0.833 * r) - Math.sin(lat * r) * Math.sin(dec)) / (Math.cos(lat * r) * Math.cos(dec))) / r;
    const aFecha = (j) => new Date((j - 2440587.5) * 864e5);
    return { sale: aFecha(Jt - w / 360), pone: aFecha(Jt + w / 360) };
  }
  // Los consejos del día: lo que de verdad cambia lo que haces (dos como mucho) y la luz que queda
  function consejos(d, l) {
    const c = [];
    if (d.lluvia?.ya) c.push(d.lluvia.tormenta ? 'Hay tormenta ahora. Mejor a cubierto.' : 'Está lloviendo. Paraguas a mano.');
    else if (d.lluvia) c.push(d.lluvia.tormenta ? `Tormentas hacia las ${d.lluvia.desde}. Atento al cielo.` : `Lloverá hacia las ${d.lluvia.desde}. Coge paraguas.`);
    if (d.nieve) c.push('Puede nevar. Cuidado si vas en coche.');
    if (d.min <= 2) c.push(`Bajará a ${d.min}°. Abrígate bien.`);
    else if (d.max <= 10) c.push(`No pasará de ${d.max}°. Chaqueta sí o sí.`);
    if (d.max >= 32) c.push(`Hasta ${d.max}°. Agua y sombra.`);
    if (d.viento >= 40) c.push(`Rachas de hasta ${d.viento} km/h.`);
    if (!c.length && /clearsky|fair/.test(d.cielo) && d.max >= 14 && d.max <= 30) c.push('Buen día para estar fuera.');
    if (!c.length) c.push('Sin sorpresas: tiempo tranquilo.');
    const s = sol(l.lat, l.lon), ahora = Date.now();
    const hl = (t) => t.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: ZONA });
    const luz = ahora < s.pone.getTime()
      ? `Anochece a las ${hl(s.pone)}.`
      : `Mañana amanece a las ${hl(sol(l.lat, l.lon, new Date(ahora + 864e5)).sale)}.`;
    return [...c.slice(0, 2), luz];
  }
  // El selector de lugar (lista del sistema: en el móvil sale su rueda nativa)
  const selectorLugar = (etiqueta) => `<select data-tiempo-ciudad aria-label="${esc(etiqueta)}">
      <option value="" selected disabled>${esc(etiqueta)}</option>
      <option value="gps">Usar mi ubicación</option>
      ${CIUDADES.map(([n]) => `<option value="${esc(n)}">${esc(n)}</option>`).join('')}
    </select>`;
  // Un bloque de color plano, como las tarjetas de sección: el color lo pone el cielo
  // (azul si llueve, cálido si hace sol, gris si está nublado, lavanda de noche).
  function tiempoHTML() {
    const l = tiempo.lugar, d = tiempo.datos;
    // Pasada media hora, se pide otra vez (sin parpadeo: se sigue viendo lo que había)
    if (l && tiempo.estado !== 'cargando' && Date.now() - tiempo.cuando > 30 * 60 * 1000 && !tiempoHTML.pidiendo) {
      tiempoHTML.pidiendo = true; setTimeout(() => { tiempoHTML.pidiendo = false; pedirTiempo(); }, 0);
    }
    if (!l || tiempo.estado === 'sin-permiso' || (tiempo.estado === 'error' && !d)) {
      const msg = tiempo.estado === 'sin-permiso' ? 'No sabemos dónde estás. Elige tu ciudad.'
        : tiempo.estado === 'error' ? 'El tiempo no ha cargado. Prueba otra vez.' : 'El tiempo de hoy donde estés, con lo que te conviene saber.';
      return `<section class="tiempo tp-pregunta" data-tono="pregunta" data-tiempo aria-label="El tiempo de hoy">
        <h2 class="tp-preg">¿Paraguas o gafas de sol?</h2>
        <p class="tp-msg">${esc(msg)}</p>
        <div class="tp-botones">
          <button type="button" class="btn lleno" data-tiempo-gps>Usar mi ubicación</button>
          <label class="btn tp-elegir">Elegir ciudad${selectorLugar('Elegir ciudad')}</label>
        </div>
      </section>`;
    }
    if (!d) return `<section class="tiempo tp-cargando" data-tono="nubes" data-tiempo aria-label="El tiempo de hoy" aria-busy="true">
        <span class="etq tp-lugar"><b>${esc(l.nombre)}</b></span><p class="tp-msg">Mirando el cielo…</p></section>`;
    const [txt, tonoYa] = cielo(d.ahora.cielo);
    const [txtDia] = cielo(d.cielo);
    const tono = d.max >= 30 && tonoYa === 'sol' ? 'calor' : tonoYa;
    return `<section class="tiempo" data-tono="${tono}" data-tiempo aria-label="El tiempo de hoy en ${esc(l.nombre)}">
      <div class="tp-cab">
        <label class="etq tp-lugar"><b>${esc(l.nombre)}<svg viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></b>${selectorLugar('Cambiar de sitio')}</label>
        <span class="tp-fuente">${d.fuente === 'AEMET' ? '© AEMET' : 'MET Norway'}</span>
      </div>
      <div class="tp-ahora">
        <b class="tp-temp">${d.ahora.temp}°</b>
        <p class="tp-txt"><b>${esc(txt || txtDia)}</b>Máxima ${d.max}°, mínima ${d.min}°</p>
      </div>
      <ul class="tp-consejos">${consejos(d, l).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
    </section>`;
  }

  // «3 noticias nuevas desde tu última visita»
  function nuevasTxt() {
    if (estado.cat !== 'todo') return '';
    const k = (estado.datos?.noticias || []).filter(esNueva).length;
    return k ? `<b>${k} ${k === 1 ? 'noticia nueva' : 'noticias nuevas'}</b> desde tu última visita` : '';
  }

  function cuentaHTML() {
    const c = cuenta();
    if (!c) return '';
    return `<button type="button" class="dia-num" ${c.seccion ? `data-filtro="${c.seccion}"` : 'tabindex="-1"'}>
      <b>${esc(c.num)}</b>
      <span><strong>${esc(c.txt)}</strong>${esc(c.detalle)}</span>
    </button>`;
  }

  function momentosHTML() {
    const m = estado.datos?.momentos?.[estado.momento];
    const tabs = Object.entries(MOMENTOS).map(([k, nombre]) =>
      `<button type="button" role="tab" data-momento="${k}" aria-selected="${estado.momento === k}">${nombre}</button>`).join('');
    const puntos = (m?.puntos || []).map((p) => {
      const n = buscar(p.id);
      return `<li><button type="button" data-ir="${esc(p.id)}" ${n ? `data-cat="${cat(n)}"` : ''}>${esc(p.texto)}</button></li>`;
    }).join('');
    return `<div class="momentos">
      <div class="momentos-cab">
        <h2>${esc(m?.titulo || 'Lo que tienes que saber')}</h2>
        ${PUEDE_HABLAR ? `<button type="button" class="escuchar" data-escuchar="momento" aria-pressed="false">${ICONO_ESCUCHAR}<span>Escuchar</span></button>` : ''}
        <div class="tabs" role="tablist" aria-label="Momentos del día">${tabs}</div>
      </div>
      ${puntos ? `<ul>${puntos}</ul>` : `<ul>${(estado.datos?.noticias || []).slice(0, 3).map((n) =>
        `<li><button type="button" data-ir="${esc(n.id)}" data-cat="${cat(n)}">${esc(n.titular)}</button></li>`).join('')}</ul>`}
    </div>`;
  }

  const fuentesHTML = (n) => (n.fuentes || []).map((f) =>
    enlace(f.url) ? `<a href="${enlace(f.url)}" target="_blank" rel="noopener">${esc(f.medio)}</a>` : esc(f.medio)).join(', ');

  // En la tarjeta flash los botones son solo icono (ocupan menos); en la ficha llevan texto.
  const botonGuardar = (n, soloIcono) => {
    const g = estado.guardadas.has(n.id);
    const txt = g ? 'Guardada' : 'Guardar';
    return soloIcono
      ? `<button type="button" class="btn icono" data-guardar="${esc(n.id)}" data-icono aria-pressed="${g}" aria-label="${txt}">${ICONO_GUARDAR}</button>`
      : `<button type="button" class="btn" data-guardar="${esc(n.id)}" aria-pressed="${g}">${ICONO_GUARDAR}<span>${txt}</span></button>`;
  };
  // Comentar: lleva a los comentarios de la noticia (con cuántos hay)
  const botonComentar = (n, soloIcono) => {
    const k = n.comentarios || 0;
    return soloIcono
      ? `<button type="button" class="btn icono btn-com" data-comentar="${esc(n.id)}" aria-label="Comentar${k ? ` (${k} comentarios)` : ''}">${ICONO_COMENTAR}${k ? `<b class="com-num">${k > 99 ? '99+' : k}</b>` : ''}</button>`
      : `<button type="button" class="btn" data-comentar="${esc(n.id)}">${ICONO_COMENTAR}<span>Comentar${k ? ` (${k})` : ''}</span></button>`;
  };
  const botonCompartir = (n, soloIcono) => soloIcono
    ? `<button type="button" class="btn icono" data-compartir="${esc(n.id)}" aria-label="Compartir">${ICONO_COMPARTIR}</button>`
    : `<button type="button" class="btn" data-compartir="${esc(n.id)}">${ICONO_COMPARTIR}<span>Compartir</span></button>`;

  // La etiqueta <img> de una foto. "posicion" (opcional) elige qué parte se ve al recortarla,
  // por ejemplo "50% 20%" para que no se corte una cara
  function fotoImg(im) {
    if (!im || !rutaImg(im.src)) return '';
    const pos = /^[\d.% a-z]+$/i.test(im.posicion || '') ? ` style="object-position:${im.posicion}"` : '';
    return `<img src="${rutaImg(im.src)}" alt="${esc(im.alt)}" loading="lazy" decoding="async"${pos}>`;
  }

  // Foto con su pie: autor y licencia (con enlace a la ficha de la licencia, si la hay)
  function imagenHTML(n, clase) {
    const im = n.imagen;
    const img = fotoImg(im);
    if (!img) return '';
    const credito = [im.credito, im.licencia].filter(Boolean).map(esc).join(', ');
    const pie = credito && enlace(im.enlace) ? `<a href="${enlace(im.enlace)}" target="_blank" rel="noopener">${credito}</a>` : credito;
    return `<figure class="${clase}">${img}${pie ? `<figcaption>Foto: ${pie}</figcaption>` : ''}</figure>`;
  }

  // La palabra gigante perfilada (la "imagen" tipográfica de cada noticia)
  const GIGANTE = { ciencia: 'Ciencia' };   // nombres largos: en letra gigante, la versión corta
  const gigante = (c) => `<div class="gigante" aria-hidden="true">${GIGANTE[c] || CATS[c]}</div>`;

  // Una tarjeta del modo Flash
  // seccion: en la primera tarjeta de una sección, su nombre en grande (así se nota que has cambiado)
  function cartaHTML(n, i, total, seccion = null) {
    const c = cat(n);
    const puntos = (n.puntos || []).map((p) => `<li>${esc(p)}</li>`).join('');
    const nombreSec = seccion === 'guardadas' ? 'Guardadas' : CATS[seccion];
    return `<section class="slide" id="s-${esc(n.id)}" aria-label="Noticia ${i + 1} de ${total}">
      <article class="carta ${seccion ? 'primera-sec' : ''}" data-cat="${c}">
        ${seccion ? `<h1 class="sec-titulo">${esc(nombreSec)}<span>${total} ${total === 1 ? 'noticia' : 'noticias'}</span></h1>` : ''}
        <div class="cab">
          <span class="etq"><b>${CATS[c]}</b>${nuevoHTML(n)}<span class="hora">${cuando(n)}${n.ejemplo ? ', ejemplo' : ''}</span></span>
          <span class="cont">${i + 1} de ${total}</span>
        </div>
        ${imagenHTML(n, 'foto') || `<div class="hueco">${gigante(c)}</div>`}
        <div class="cuerpo">
          <h2>${esc(n.titular)}</h2>
          ${bloqueada(n) ? muroHTML(n) : `${puntos ? `<ul class="puntos">${puntos}</ul>` : ''}
          ${n.porque ? `<p class="porque"><b>Por qué te importa.</b> ${esc(n.porque)}</p>` : ''}`}
        </div>
        <div class="pie-carta">
          ${n.fuentes?.length ? `<p class="fuentes">Con información de ${fuentesHTML(n)}</p>` : ''}
          <div class="acciones">
            <button type="button" class="btn lleno" data-abrir="${esc(n.id)}" data-corto="Leer más">${n.titulares?.length ? 'Cómo lo titulan' : 'Leer más'}</button>
            ${botonComentar(n, true)}
            ${botonGuardar(n, true)}
            ${botonCompartir(n, true)}
          </div>
        </div>
      </article>
    </section>`;
  }

  // «Ya leídas» al final de la portada en lista (plegado: se abre si quieres repasar)
  function yaLeidasListaHTML() {
    const l = estado.verLeidas ? [] : (estado.yaLeidas || []);
    if (!l.length) return '';
    return `<details class="bloque ya-leidas-lista">
      <summary class="bloque-cab"><h2>Ya leídas <span>${l.length}</span></h2></summary>
      <div class="items rejilla-items">${l.map((n) => itemHTML(n, true)).join('')}</div>
    </details>`;
  }
  // En la ficha: las versiones anteriores de la misma historia (por si quieres ver cómo ha ido)
  function historiaAnteriorHTML(n) {
    const antes = (n.antes || []).map(buscar).filter(Boolean);
    if (!antes.length) return '';
    return `<h3>Antes en esta historia</h3><div class="items">${antes.map((m) => itemHTML(m, false)).join('')}</div>`;
  }
  // «Tu pulso» en el menú: qué te está ofreciendo y por qué, y cómo cambiarlo o borrarlo
  function tuPulsoHTML() {
    const aj = ajusteAlgoritmo(), p = perfil();
    const top = Object.entries(p.c).filter(([k, v]) => CATS[k] && v >= 1).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const max = Math.max(1, ...top.map(([, v]) => v));
    const n = Object.keys(vistas()).length;
    const interruptor = (clave, texto, ayuda) => `<button type="button" class="tp-switch" data-algoritmo="${clave}" aria-pressed="${aj[clave]}">
        <span><b>${texto}</b><small>${ayuda}</small></span><i aria-hidden="true"></i></button>`;
    return `<section class="menu-bloque tu-pulso" aria-labelledby="tu-pulso-titulo">
      <h2 class="menu-tit" id="tu-pulso-titulo">Tu pulso</h2>
      <p class="pref-nota">Tu portada se ordena con lo que lees. Se calcula en este dispositivo: no se manda a ningún sitio.</p>
      ${top.length ? `<ul class="tp-gustos">${top.map(([k, v]) => `<li data-cat="${k}"><span>${CATS[k]}</span><i style="--w:${Math.round((v / max) * 100)}%"></i></li>`).join('')}</ul>`
        : '<p class="pref-nota">Aún no sabemos qué te interesa: lee un poco y la portada se irá ajustando.</p>'}
      ${interruptor('orden', 'Primero lo que me interesa', 'Lo más importante del día sigue arriba siempre.')}
      ${interruptor('ocultar', 'No repetir lo que ya he leído', `Vuelve si se actualiza.${n ? ` Llevas ${n} esta semana.` : ''}`)}
      <button type="button" class="btn tp-olvidar" data-olvidar-gustos>Empezar de cero</button>
    </section>`;
  }

  // ---------- «El pulso de la mañana»: el boletín por email ----------
  // Un formulario corto (email + casilla de edad y privacidad). Al apuntarse llega un email para
  // confirmar; después, cada mañana hacia las 7:00, las claves del día. En este navegador se recuerda
  // que ya te apuntaste para no volver a pedirlo.
  function boletinFormHTML(donde) {
    const yo = leer('pulso-boletin');
    if (yo === 'si') return '';
    if (yo === 'pendiente') return `<section class="boletin bo-${donde}" aria-label="El pulso de la mañana"><p class="bo-ok"><b>Revisa tu correo.</b> Te hemos mandado un enlace para confirmar «El pulso de la mañana».</p></section>`;
    const idc = `bo-acepto-${donde}`;
    return `<section class="boletin bo-${donde}" aria-labelledby="bo-t-${donde}">
      <h3 id="bo-t-${donde}">${donde === 'flash' ? '¿Mañana te lo mandamos?' : 'El pulso de la mañana'}</h3>
      <p>Cada día a las 7:00, lo que tienes que saber, en tu email. Gratis, en un minuto, y te das de baja en un clic.</p>
      <form class="bo-form" data-boletin novalidate>
        <label class="bo-email"><span class="oculto">Tu email</span><input type="email" name="email" autocomplete="email" inputmode="email" placeholder="tu@email.com" required></label>
        <button type="submit" class="btn lleno">Apúntame</button>
        <label class="bo-acepto" for="${idc}"><input type="checkbox" id="${idc}" name="acepto" required><span>Tengo 14 años o más y acepto la <a href="privacidad.html" target="_blank" rel="noopener">política de privacidad</a>.</span></label>
        <p class="bo-error" role="alert" hidden></p>
      </form>
    </section>`;
  }
  async function apuntarBoletin(form) {
    const email = form.email.value.trim();
    const err = form.querySelector('.bo-error');
    const fallo = (t) => { err.textContent = t; err.hidden = false; };
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) return fallo('Ese email no parece correcto.');
    if (!form.acepto.checked) return fallo('Marca la casilla para seguir.');
    const b = form.querySelector('button'); b.disabled = true; err.hidden = true;
    try {
      const r = await fetch('/api/boletin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, acepto: true }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'No se ha podido apuntar. Inténtalo de nuevo.');
      escribir('pulso-boletin', 'pendiente');
      document.querySelectorAll('.boletin').forEach((s) => { s.outerHTML = boletinFormHTML(s.classList.contains('bo-flash') ? 'flash' : 'lista'); });
    } catch (e) { fallo(e.message); b.disabled = false; }
  }
  // Vuelta desde el email de confirmación (?boletin=ok)
  (() => {
    const q = new URLSearchParams(location.search).get('boletin');
    if (!q) return;
    if (q === 'ok') escribir('pulso-boletin', 'si');
    setTimeout(() => avisar(q === 'ok' ? 'Listo: mañana a las 7:00 te llega el primero' : 'Ese enlace ya no vale. Apúntate otra vez.'), 600);
    try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) { /* nada */ }
  })();

  // ---------- «A fondo»: el artículo de interés del día ----------
  // Una tarjeta del color de su sección con la etiqueta «A fondo»; el artículo se lee en su página.
  const articuloAF = () => (estado.datos?.articulos || [])[0] || null;
  function afondoFlashHTML() {
    const a = articuloAF();
    if (!a) return '';
    const c = CATS[a.tema] ? a.tema : 'sociedad';
    return `<section class="slide" data-cat="${c}" aria-label="A fondo">
      <article class="carta afondo">
        <div class="af-cab"><span class="etq af-etq"><b>${esc(CATS[c])}</b><span class="hora">${a.minutos} min de lectura</span></span></div>
        <div class="hueco af-hueco"><div class="gigante" aria-hidden="true">A fondo</div></div>
        <div class="af-cuerpo">
          <h2>${esc(a.titulo)}</h2>
          <p class="af-entradilla">${esc(a.entradilla)}</p>
        </div>
        <div class="acciones">
          <a class="btn lleno" href="/a-fondo/${encodeURIComponent(a.id)}">Leer el artículo</a>
          <a class="btn" href="/a-fondo">Más A fondo</a>
        </div>
      </article>
    </section>`;
  }
  function afondoListaHTML() {
    const lista = estado.datos?.articulos || [];
    if (!lista.length) return '';
    return `<section class="bloque af-bloque" aria-labelledby="b-afondo">
      <div class="bloque-cab"><h2 id="b-afondo">A fondo</h2><a class="bloque-extra af-todos" href="/a-fondo">Todos</a></div>
      <div class="af-items">${lista.map((a) => {
        const c = CATS[a.tema] ? a.tema : 'sociedad';
        return `<a class="af-item" data-cat="${c}" href="/a-fondo/${encodeURIComponent(a.id)}">
          <span class="etq"><b>${esc(CATS[c])}</b><span class="hora">${a.minutos} min</span></span>
          <h3>${esc(a.titulo)}</h3><p>${esc(a.entradilla)}</p></a>`;
      }).join('')}</div>
    </section>`;
  }

  // «Lo que se habla»: las tendencias de redes, explicadas y comprobadas por el agente.
  // La etiqueta es el veredicto: Confirmado, Sin confirmar, Bulo o Debate.
  const VEREDICTO = { confirmado: 'Confirmado', 'sin-confirmar': 'Sin confirmar', bulo: 'Bulo', debate: 'Debate' };
  const tendencias = () => estado.datos?.tendencias?.lista || [];
  const horaTendencias = () => { const h = estado.datos?.tendencias?.hora; return h ? h.slice(11, 16) : ''; };
  const veredictoHTML = (t) => `<span class="td-v" data-v="${esc(t.estado)}">${esc(VEREDICTO[t.estado] || '')}</span>`;
  function tendenciasFlashHTML() {
    const l = tendencias();
    if (l.length < 3) return '';
    return `<section class="slide" aria-label="Lo que se habla">
      <article class="carta tendencias">
        <div class="td-cab"><h2>Lo que se habla</h2><span class="td-hora">En redes, a las ${esc(horaTendencias())}</span></div>
        <ol class="td-filas">${l.slice(0, 4).map((t) => `<li>
          <div class="td-linea"><b class="td-tema">${esc(t.tema)}</b>${veredictoHTML(t)}</div>
          <p>${esc(t.titulo)}</p></li>`).join('')}</ol>
        <div class="acciones"><a class="btn lleno" href="/tendencias">Por qué se habla, con fuentes</a></div>
      </article>
    </section>`;
  }
  function tendenciasListaHTML() {
    const l = tendencias();
    if (l.length < 3) return '';
    return `<section class="bloque td-bloque" aria-labelledby="b-tendencias">
      <div class="bloque-cab"><h2 id="b-tendencias">Lo que se habla</h2><span class="td-hora">En redes, a las ${esc(horaTendencias())}</span><a class="bloque-extra td-todas" href="/tendencias">Con fuentes</a></div>
      <div class="td-items">${l.map((t) => `<article class="td-item">
        <div class="td-linea"><b class="td-tema">${esc(t.tema)}</b>${veredictoHTML(t)}</div>
        <h3>${esc(t.titulo)}</h3>
        <p>${esc(t.texto)}</p>
        <p class="td-fuentes">${t.noticia ? `<a href="/n/${encodeURIComponent(t.noticia)}">Léela en pulso</a>. ` : ''}${(t.fuentes || []).slice(0, 3).map((f) => `<a href="${enlace(f.url) || '#'}" target="_blank" rel="noopener nofollow">${esc(f.medio)}</a>`).join(', ')}</p>
      </article>`).join('')}</div>
    </section>`;
  }

  function flashHTML(lista) {
    // Primera tarjeta: el día («Domingo, / 6 de diciembre»), el tiempo que va a hacer donde estás
    // (con consejos: paraguas, abrigo…) y lo que tienes que saber (el resumen del momento).
    const portada = `<section class="slide" aria-label="Portada">
      <div class="carta portada">
        <div class="saludo">
          <h1>${fechaPortadaHTML()}</h1>
        </div>
        ${tiempoHTML()}
        ${citaHTML()}
        ${momentosHTML()}
        <p class="pista">${ICONO_ABAJO}${lista.length ? (estado.yaLeidas?.length && !estado.verLeidas ? `Te quedan ${lista.length} ${lista.length === 1 ? 'noticia' : 'noticias'} sin leer` : `Desliza para ver ${lista.length} ${lista.length === 1 ? 'noticia' : 'noticias'}`) : (estado.yaLeidas?.length ? 'Ya lo has leído todo' : 'No hay noticias en esta sección')}</p>
      </div>
    </section>`;

    const vacio = !lista.length ? `<section class="slide"><div class="carta final">
        <h2>${estado.cat === 'guardadas' ? 'Aún no has guardado nada' : 'Nada por aquí todavía'}</h2>
        <p class="resumen">${estado.cat === 'guardadas' ? 'Toca el icono de guardar en cualquier noticia y la tendrás aquí para leerla luego.' : 'En cuanto haya noticias de esta sección aparecerán aquí.'}</p>
        <span></span>
        <div class="acciones"><button type="button" class="btn" data-filtro="todo">Ver todas las noticias</button></div>
      </div></section>` : '';

    const nLeidas = estado.verLeidas ? 0 : (estado.yaLeidas?.length || 0);
    const yaLeidasSlide = nLeidas ? `<section class="slide" aria-label="Ya leídas">
      <div class="carta final ya-leidas">
        <p class="hora">Tu pulso</p>
        <h2>${nLeidas === 1 ? 'Una noticia' : `${nLeidas} noticias`} ya ${nLeidas === 1 ? 'leída' : 'leídas'}.</h2>
        <p class="resumen">Las que ya has leído no se repiten. Si alguna se actualiza, vuelve a salir arriba con «Novedades».</p>
        <div class="acciones"><button type="button" class="btn" data-ver-leidas>Verlas otra vez</button></div>
      </div>
    </section>` : '';
    const final = lista.length ? `<section class="slide" aria-label="Final">
      <div class="carta final">
        <p class="hora">${esc(fechaLarga())}</p>
        <h2>Ya estás al día.</h2>
        <div style="display:grid;gap:14px;align-content:start">
          <p class="resumen">Has repasado ${lista.length} ${lista.length === 1 ? 'noticia' : 'noticias'}. Seguimos la actualidad durante todo el día y añadimos noticias cada hora.</p>
          ${boletinFormHTML('flash') || `<p class="como">${COMO_TRABAJAMOS}</p>`}
        </div>
        <div class="acciones"><button type="button" class="btn" data-arriba>Volver al principio</button></div>
      </div>
    </section>` : '';

    // Última pantalla: el pie (quiénes somos, redes, legal), como en cualquier web
    const pie = `<section class="slide" aria-label="Sobre pulso">
      <footer class="carta pie-flash">
        <div>
          <p class="logo-pie notranslate" translate="no">pulso<span class="latido" aria-hidden="true"></span></p>
          <p class="pie-lema">Lo importante del día, en corto y con fuentes.</p>
        </div>
        <p class="como">${COMO_TRABAJAMOS}</p>
        ${redesHTML()}
        <nav class="pie-flash-secciones" aria-label="Secciones">
          ${presentes().map((k) => `<button type="button" data-filtro="${k}" data-cat="${k}"><i aria-hidden="true"></i>${CATS[k]}</button>`).join('')}
        </nav>
        <div class="pie-flash-base">
          ${legalHTML('legal')}
          <p class="pie-copy">© ${new Date().getFullYear()} pulso · <a href="mailto:hola@pulso.com.es">hola@pulso.com.es</a></p>
        </div>
      </footer>
    </section>`;
    // Una tarjeta de publicidad cada PUBLI_FLASH noticias (nunca detrás de la última)
    const publi = () => {
      const p = publiHTML('flash');
      return p ? `<section class="slide slide-publi" aria-label="Publicidad"><div class="carta carta-publi">${p}</div></section>` : '';
    };
    // En la Portada: última hora, la tarjeta de la fecha (con el resumen del 29N), el recuento fijado y las noticias.
    // En una sección: directamente la primera noticia con el nombre de la sección (la fecha no cambia
    // y parecía que no te habías movido); el recuento, si toca (29N), justo después.
    const enPortada = estado.cat === 'todo';
    const cartas = lista.map((n, i) => cartaHTML(n, i, lista.length, !enPortada && i === 0 ? estado.cat : null)
      + (!enPortada && i === 0 ? recuentoHTML(true) : '')
      + (enPortada && i === Math.min(2, lista.length - 1) ? afondoFlashHTML() : '')
      + (enPortada && i === Math.min(5, lista.length - 1) ? tendenciasFlashHTML() : '')
      + ((i + 1) % PUBLI_FLASH === 0 && i < lista.length - 1 ? publi() : '')).join('');
    return (enPortada ? ultimaHoraHTML(true) + portada + recuentoHTML(true) : (lista.length ? '' : recuentoHTML(true)))
      + cartas + vacio + yaLeidasSlide + final + (lista.length || nLeidas ? pie : '');
  }

  // Metadatos de una noticia: número de fuentes y de titulares comparados
  function metaHTML(n) {
    const k = n.fuentes?.length || 0;
    const t = n.titulares?.length || 0;
    return `<div class="meta">
      <span>${ICONO_FUENTES}${k} ${k === 1 ? 'fuente' : 'fuentes'}</span>
      ${t ? `<span>${ICONO_COMPARA}${t} ${t === 1 ? 'titular comparado' : 'titulares comparados'}</span>` : ''}
      ${n.ejemplo ? '<span>Ejemplo</span>' : ''}
    </div>`;
  }

  // Una tarjeta del modo Lista (con tapa de color).
  //   destacada: ocupa 2 columnas y muestra el sumario (los puntos clave)
  function tarjetaHTML(n, destacada) {
    const c = cat(n);
    const sumario = destacada && n.puntos?.length
      ? `<ul class="sumario">${n.puntos.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : '';
    return `<article class="tarjeta ${destacada ? 'destacada' : ''}" data-cat="${c}">
      <div class="tapa">
        ${fotoImg(n.imagen) || `<div class="marco">${gigante(c)}</div>`}
      </div>
      <div class="txt">
        <span class="etq"><b>${CATS[c]}</b>${nuevoHTML(n)}<span class="hora">${cuando(n)}</span></span>
        <h3><a href="/noticia/${esc(n.id)}">${esc(n.titular)}</a></h3>
        <p class="entr">${esc(n.entradilla)}</p>
        ${sumario}
        ${metaHTML(n)}
      </div>
    </article>`;
  }

  // Un ítem de solo texto (titular + entradilla corta), como en las columnas de los periódicos
  function itemHTML(n, conSeccion) {
    const c = cat(n);
    // Si la noticia tiene foto, va en miniatura a la derecha (decorativa: el titular ya lo dice todo)
    const mini = fotoImg(n.imagen) ? `<div class="item-foto" aria-hidden="true">${fotoImg({ ...n.imagen, alt: '' })}</div>` : '';
    return `<article class="item ${mini ? 'con-foto' : ''}" data-cat="${c}">
      ${mini}
      <p class="item-meta">${conSeccion ? `<b>${CATS[c]}</b>` : ''}${nuevoHTML(n)}<time datetime="${esc(n.actualizada || n.fecha)}">${cuando(n)}</time></p>
      <h3><a href="/noticia/${esc(n.id)}">${esc(n.titular)}</a></h3>
      <p class="item-entr">${esc(n.entradilla)}</p>
    </article>`;
  }

  // Bloque de una sección en la portada: cabecera + pieza principal + titulares en lista
  function bloqueHTML(k, noticias, extra = '') {
    const [principal, ...resto] = noticias;
    return `<section class="bloque" data-cat="${k}" aria-labelledby="b-${k}">
      <div class="bloque-cab">
        <h2 id="b-${k}"><i aria-hidden="true"></i>${CATS[k]}</h2>
        ${extra}
        <button type="button" class="ver-todo" data-filtro="${k}">Ver todo</button>
      </div>
      <div class="bloque-cuerpo ${resto.length ? '' : 'solo'}">
        ${tarjetaHTML(principal, false)}
        ${resto.length ? `<div class="items">${resto.slice(0, 4).map((n) => itemHTML(n, false)).join('')}</div>` : ''}
      </div>
    </section>`;
  }

  // "Lo último": columna con las noticias más recientes, con su hora (como un teletipo)
  // «Lo último»: las noticias de una misma edición salen a la vez, así que la hora se pone una sola
  // vez, en la primera de cada tanda; las demás cuelgan de ella con una línea fina.
  function rioHTML() {
    let anterior = '';
    const items = recientes().slice(0, 6).map((n) => {
      const c = cat(n);
      const cuando = n.actualizada || n.fecha;
      const h = hora(cuando);
      const misma = h === anterior;
      anterior = h;
      return `<li data-cat="${c}" class="${misma ? 'misma-hora' : ''}">
        <time datetime="${esc(cuando)}"${misma ? ' aria-hidden="true"' : ''}>${misma ? '' : h}</time>
        <a href="/noticia/${esc(n.id)}"><span class="mini">${CATS[c]}${nuevoHTML(n)}</span>${esc(n.titular)}</a>
      </li>`;
    }).join('');
    return `<aside class="rio" aria-labelledby="rio-titulo">
      <h2 id="rio-titulo"><span class="vivo" aria-hidden="true"></span>Lo último</h2>
      <ol>${items}</ol>
    </aside>`;
  }

  // Cinta de "Última hora": los titulares más recientes pasando de lado
  // ÚLTIMA HORA: el aviso rojo de arriba del todo (se pone en el panel, en Portada, o lo manda
  // el agente). Dura unas horas y se va solo. En Flash es la primera tarjeta; en Lista, lo primero.
  // «detalle» son líneas cortas (por ejemplo, los escaños de cada partido).
  function ultimaHoraHTML(enFlash) {
    const u = estado.datos?.ultimaHora;
    if (!u || estado.cat !== 'todo' || Date.parse(u.hasta) < Date.now()) return '';
    const n = u.id ? buscar(u.id) : null;
    const lineas = (u.detalle || []).map((x) => `<li>${esc(x)}</li>`).join('');
    const contenido = `<p class="uh-etiqueta"><span class="vivo" aria-hidden="true"></span>Última hora<time datetime="${esc(u.desde)}">${hora(u.desde)}</time></p>
        <h2 class="uh-titular">${esc(u.texto)}</h2>
        ${lineas ? `<ul class="uh-detalle">${lineas}</ul>` : ''}
        ${n ? `<a class="btn uh-leer" href="/noticia/${esc(n.id)}">Leer la noticia</a>` : ''}`;
    return enFlash
      ? `<section class="slide" aria-label="Última hora"><div class="carta ultima-hora">${contenido}<p class="pista">${ICONO_ABAJO}Desliza para el resto</p></div></section>`
      : `<section class="ultima-hora" aria-label="Última hora">${contenido}</section>`;
  }

  // ---------- RECUENTO EN DIRECTO (noche electoral) ----------
  // Hemiciclo de 350 escaños que se va llenando, % escrutado, partidos con su cambio frente a 2023,
  // participación y una calculadora de sumas (tocas partidos y suma sus escaños). Los datos llegan
  // con las noticias (estado.datos.recuento) y se cambian solos, sin recargar (ver comprobarNovedades).
  // Orden de los partidos: por escaños, de más a menos (nada de izquierda/derecha: no lo decidimos nosotros).
  const NUM = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
  const pctTxt = (n) => (n == null ? '—' : `${NUM.format(n)} %`);
  estado.pacto = new Set();
  // Posiciones de los 350 escaños: 12 filas en semicírculo; se llenan de izquierda a derecha
  const ESCANOS = (() => {
    const filas = 11, r0 = 0.47, total = 350;
    const radios = Array.from({ length: filas }, (_, i) => r0 + (1 - r0) * i / (filas - 1));
    const sumaR = radios.reduce((a, b) => a + b, 0);
    const porFila = radios.map((r) => Math.round(total * r / sumaR));
    porFila[filas - 1] += total - porFila.reduce((a, b) => a + b, 0);
    const puntos = [];
    radios.forEach((r, i) => {
      for (let j = 0; j < porFila[i]; j++) {
        const ang = Math.PI * (1 - j / (porFila[i] - 1));
        puntos.push({ ang, x: 100 + 94 * r * Math.cos(ang), y: 100 - 94 * r * Math.sin(ang) });
      }
    });
    return puntos.sort((a, b) => b.ang - a.ang || a.y - b.y);
  })();
  const partidosOrden = (r) => [...(r?.partidos || [])].sort((a, b) => b.escanos - a.escanos || (b.votos || 0) - (a.votos || 0));
  // De qué partido es cada escaño (en orden), o null si aún no está decidido
  function repartoEscanos(r) {
    const lista = [];
    for (const p of partidosOrden(r)) for (let i = 0; i < p.escanos; i++) lista.push(p);
    return ESCANOS.map((_, i) => lista[i] || null);
  }
  // El hemiciclo. Con «escrutado», lleva encima un arco amarillo que se llena según avanza el recuento
  // y una marca en el centro: el escaño 176, la mitad más uno.
  function hemicicloHTML(r, clase = '', etiqueta = 'Hemiciclo del Congreso: 350 escaños', escrutado = null) {
    const rep = repartoEscanos(r);
    const arco = escrutado == null ? '' : `<path class="rc-arco-fondo" d="M -1 100 A 101 101 0 0 1 201 100" pathLength="100"></path>
      <path class="rc-arco" d="M -1 100 A 101 101 0 0 1 201 100" pathLength="100" style="stroke-dashoffset:${100 - Math.min(100, escrutado)}"></path>
      <line class="rc-marca" x1="100" y1="-6" x2="100" y2="4"></line>`;
    return `<svg class="rc-svg ${clase}" viewBox="-6 -8 212 113" role="img" aria-label="${esc(etiqueta)}">${arco}${ESCANOS.map((e, i) => {
      const p = rep[i];
      return `<circle cx="${e.x.toFixed(2)}" cy="${e.y.toFixed(2)}" r="2.3" style="--i:${i}${p ? `;--c:${p.color}` : ''}"${p ? ` data-p="${esc(p.siglas)}"` : ''}></circle>`;
    }).join('')}</svg>`;
  }
  // Calculadora: una barra de 350 escaños con la marca de 176 que se llena con los partidos que tocas
  function pactoHTML(r) {
    const sel = partidosOrden(r).filter((p) => estado.pacto.has(p.siglas));
    const suma = sel.reduce((s, p) => s + p.escanos, 0);
    const llega = suma >= 176;
    const barra = `<div class="rc-pbar" aria-hidden="true">${sel.map((p) => `<i style="--c:${p.color};width:${p.escanos / 3.5}%"></i>`).join('')}<em></em></div>`;
    const texto = !sel.length
      ? '<p class="rc-pacto-txt">Toca los partidos de la lista para sumar sus escaños.</p>'
      : `<p class="rc-pacto-txt"><span class="rc-pacto-quien">${sel.map((p) => esc(p.siglas)).join(' + ')}</span> suman <b class="rc-suma">${suma}</b>.
        ${llega ? '<strong class="rc-llega">Tendrían mayoría absoluta</strong>' : `Les faltan <strong>${176 - suma}</strong> para la mayoría absoluta.`}
        <button type="button" class="rc-limpiar" data-pacto-limpiar>Borrar</button></p>
        <p class="rc-nota">Es una suma, no un pacto anunciado.</p>`;
    return `<h3>¿Quién suma 176?</h3>${barra}<div class="rc-pbar-escala" aria-hidden="true"><span>0</span><span>176</span><span>350</span></div>${texto}`;
  }
  const conResultados = (r) => r.fase !== 'participacion' && (r.partidos || []).some((p) => p.escanos > 0);
  // «Últimas horas»: lo que ha ido pasando (se apunta solo en el servidor al llegar datos, o a mano en el panel)
  function novedadesHTML(r, cuantas, sinParticipacion = false) {
    const n = (r.novedades || []).filter((x) => !sinParticipacion || !/^Participación/.test(x.texto)).slice(0, cuantas);
    return n.length ? `<div class="rc-novedades"><h3>Últimas horas</h3><ol>${n.map((x) =>
      `<li><time>${esc(x.hora || '')}</time><span>${esc(x.texto)}</span></li>`).join('')}</ol></div>` : '';
  }
  // Participación: el último avance en grande y los anteriores debajo
  function participacionHTML(r) {
    const part = r.participacion || [];
    const ult = part[part.length - 1];
    if (!ult) return '<p class="rc-espera">Primer dato de participación sobre las 14:30.</p>';
    return `<div class="rc-part-grande">
        <p class="rc-part-etq">Participación${/^\d/.test(ult.hora) ? ` a las ${esc(ult.hora)}` : ` ${esc(ult.hora.toLowerCase())}`}</p>
        <p class="rc-part-num">${pctTxt(ult.pct)}</p>
        ${ult.pct2023 != null ? `<p class="rc-part-comp">En 2023, a la misma hora: ${pctTxt(ult.pct2023)} <b>${ult.pct >= ult.pct2023 ? '+' : '−'}${NUM.format(Math.abs(Math.round((ult.pct - ult.pct2023) * 100) / 100))} puntos</b></p>
        <div class="rc-comp" aria-hidden="true">
          <p><span>2026</span><i><s style="width:${Math.min(100, ult.pct)}%"></s></i><b>${pctTxt(ult.pct)}</b></p>
          <p class="ant"><span>2023</span><i><s style="width:${Math.min(100, ult.pct2023)}%"></s></i><b>${pctTxt(ult.pct2023)}</b></p>
        </div>` : ''}
        ${part.length > 1 ? `<ul>${part.slice(0, -1).reverse().map((x) => `<li><span>${esc(x.hora)}</span><b>${pctTxt(x.pct)}</b>${x.pct2023 != null ? `<small>2023: ${pctTxt(x.pct2023)}</small>` : ''}</li>`).join('')}</ul>` : ''}
      </div>`;
  }
  // La tabla de partidos: color, siglas y % de voto, barra de escaños (frente al que más tiene),
  // escaños en grande y el cambio desde 2023 (solo si es la misma candidatura). Cada fila se toca para sumar.
  function recuentoDatosHTML(r, enFlash) {
    const partidos = partidosOrden(r).filter((p) => p.escanos > 0 || p.votos);
    const max = Math.max(1, ...partidos.map((p) => p.escanos));
    const filas = (enFlash ? partidos.filter((p) => p.escanos > 0).slice(0, 6) : partidos.slice(0, 16)).map((p) => {
      const d = p.escanos2023 == null ? null : p.escanos - p.escanos2023;
      const delta = d == null ? '<span class="rc-delta nuevo" title="No se presentaba igual en 2023">—</span>'
        : `<span class="rc-delta ${d > 0 ? 'sube' : d < 0 ? 'baja' : ''}">${d > 0 ? `+${d}` : d < 0 ? `−${-d}` : '='}</span>`;
      return `<li><button type="button" class="rc-partido" data-pacto="${esc(p.siglas)}" aria-pressed="${estado.pacto.has(p.siglas)}" style="--c:${p.color};--w:${(p.escanos / max * 100).toFixed(1)}%" ${p.escanos ? '' : 'disabled'}>
        <i class="rc-color" aria-hidden="true"></i>
        <span class="rc-nom"><b>${esc(p.siglas)}</b><small>${p.votos == null ? '' : pctTxt(p.votos)}</small></span>
        <span class="rc-bar" aria-hidden="true"><span></span></span>
        <b class="rc-num">${p.escanos}<span class="oculto"> escaños</span></b>
        ${delta}
      </button></li>`;
    }).join('');
    return `${filas ? `<div class="rc-tabla">
        <p class="rc-tabla-cab" aria-hidden="true"><span>Partido</span><span>Escaños</span><span>vs. 2023</span></p>
        <ul class="rc-filas" aria-label="Escaños por partido. Toca uno para sumarlo">${filas}</ul></div>` : ''}
      <p class="rc-fuente">Fuente: <a href="${enlace(r.fuente?.url) || '#'}" target="_blank" rel="noopener">Ministerio del Interior</a>${r.fase === 'final' ? '' : ', escrutinio provisional: puede cambiar'}.${enFlash ? '' : ' El cambio desde 2023 solo se da cuando es la misma candidatura (Frente Amplio, Podemos y Compromís iban juntos en Sumar).'}</p>`;
  }
  // Columna izquierda en el ordenador, debajo de la calculadora: últimas horas y participación
  function recuentoExtraHTML(r) {
    const part = (r.participacion || []);
    return `${novedadesHTML(r, 4, part.length > 0)}
      ${part.length ? `<div class="rc-part"><h3>Participación</h3><ul>${part.map((x) => `<li>
          <span class="rc-part-h">${esc(x.hora)}</span>
          <span class="rc-part-b" aria-hidden="true"><i style="width:${x.pct}%"></i>${x.pct2023 != null ? `<i class="ant" style="width:${x.pct2023}%"></i>` : ''}</span>
          <b>${pctTxt(x.pct)}</b>${x.pct2023 != null ? `<small>2023: ${pctTxt(x.pct2023)}</small>` : '<small></small>'}</li>`).join('')}</ul></div>` : ''}`;
  }
  const UN_DECIMAL = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
  const centroHTML = (r) => `<b>${UN_DECIMAL.format(Math.floor(r.escrutado * 10) / 10)} %</b><span>escrutado</span>`;
  // Antes de los resultados, para que el bloque no esté vacío: el hemiciclo en gris (350 escaños por
  // repartir; con los colores de 2023 parecía que ya había resultado), las cifras clave del 29N y la
  // agenda del día. Fuentes: BOE de 3/11/2026 (534 candidaturas al Congreso) y Ministerio (61.033 mesas).
  const AGENDA_29N = [['09:00', 'Abren los colegios'], ['14:30', 'Primer avance de participación'], ['18:30', 'Segundo avance de participación'],
    ['20:00', 'Cierran los colegios (en Canarias, a las 21:00 peninsular)'], ['20:30', 'Primeros resultados del escrutinio, aquí en directo']];
  function previoHTML(enFlash, conPart = false) {
    const ahora = new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: ZONA });
    const hoy29 = new Date().toLocaleDateString('en-CA', { timeZone: ZONA }) === '2026-11-29';
    const sig = hoy29 ? AGENDA_29N.findIndex(([h]) => ahora < h) : -1;
    const agenda = AGENDA_29N.map(([h, t], i) => `<li class="${hoy29 && ahora >= h ? 'hecho' : i === sig ? 'siguiente' : sig >= 0 && i > sig + 1 ? 'lejos' : ''}"><time>${h}</time><span>${esc(t)}</span>${i === sig ? '<em>Lo próximo</em>' : ''}</li>`).join('');
    const caja = `<div class="rc-2023-caja">
        <h3>350 escaños en juego</h3>
        <div class="rc-hemi rc-hemi-2023">${hemicicloHTML({ partidos: [] }, 'rc-2023 rc-vacio', 'Hemiciclo del Congreso: 350 escaños, aún sin repartir')}<p class="rc-mayoria"><b>176</b> mayoría absoluta</p></div>
        <p class="rc-nota">El hemiciclo se irá llenando con el escrutinio, a partir de las 20:00.</p>
      </div>`;
    return `${conPart ? '' : caja}
      <ul class="rc-cifras">
        <li><b>350</b><span>escaños</span></li>
        <li><b>176</b><span>para la mayoría absoluta</span></li>
        ${enFlash ? '' : '<li><b>52</b><span>circunscripciones</span></li>'}
        <li><b>534</b><span>candidaturas al Congreso</span></li>
        ${enFlash ? '' : '<li><b>61.033</b><span>mesas electorales</span></li>'}
      </ul>
      <div class="rc-agenda"><h3>Hoy, hora a hora</h3><ol>${agenda}</ol></div>`;
  }
  // Lo de dentro del bloque: cabecera y, según la hora, participación + últimas horas o el escrutinio
  function recuentoInterior(r, enFlash) {
    const cab = `<header class="rc-cab">
        <p class="rc-etq"><span class="vivo" aria-hidden="true"></span>${r.fase === 'final' ? 'Resultados 29N' : '29N en directo'}</p>
        ${enFlash ? '<span class="rc-fijada">Fijada</span>' : ''}
        <p class="rc-hora">${r.hora ? `Datos de las ${esc(r.hora)}.` : ''}${r.fase !== 'final' ? ' Se actualiza solo.' : ''}</p>
      </header>`;
    if (!conResultados(r)) {
      const hayPart = (r.participacion || []).length;
      return `${cab}<div class="rc-previo">
          ${hayPart ? participacionHTML(r) : ''}
          ${novedadesHTML(r, enFlash ? 2 : 5, hayPart)}
          ${previoHTML(enFlash, hayPart && enFlash)}
          <p class="rc-fuente">Desde las 20:00, el escrutinio del <a href="${enlace(r.fuente?.url) || '#'}" target="_blank" rel="noopener">Ministerio del Interior</a> en directo: el hemiciclo se llenará escaño a escaño.</p>
        </div>`;
    }
    return `${cab}<div class="rc-izq">
        <div class="rc-hemi">${hemicicloHTML(r, '', 'Hemiciclo del Congreso con los escaños de cada partido', r.escrutado)}<p class="rc-centro">${centroHTML(r)}</p></div>
        ${(r.partidos || []).some((p) => p.escanos > 0) ? `<div class="rc-pacto" aria-live="polite">${pactoHTML(r)}</div>` : ''}
        ${enFlash ? '' : `<div class="rc-extra">${recuentoExtraHTML(r)}</div>`}
      </div>
      <div class="rc-datos">${recuentoDatosHTML(r, enFlash)}</div>`;
  }
  // En Flash: una tarjeta propia, fijada justo después de la de la fecha. En Lista: arriba de la portada.
  function recuentoHTML(enFlash) {
    const r = estado.datos?.recuento;
    if (!r?.activo || estado.cat !== 'elecciones') return '';   // en la portada ya no: segundo plano
    return enFlash
      ? `<section class="slide" id="s-recuento" aria-label="29N en directo"><div class="carta recuento rc-flash" data-recuento>${recuentoInterior(r, true)}</div></section>`
      : `<section class="recuento" id="s-recuento" data-recuento aria-label="29N en directo">${recuentoInterior(r, false)}</section>`;
  }
  // El resumen pequeño dentro de la tarjeta de la fecha (Flash). Al tocarlo, baja a la tarjeta fijada.
  function miniRecuentoHTML() {
    const r = estado.datos?.recuento;
    if (!r?.activo) return '';
    let cuerpo;
    if (conResultados(r)) {
      const ps = partidosOrden(r).filter((p) => p.escanos > 0);
      cuerpo = `<span class="rc-mini-barra" aria-hidden="true">${ps.map((p) => `<i style="--c:${p.color};flex:${p.escanos}"></i>`).join('')}<i style="flex:${Math.max(0, 350 - ps.reduce((a, p) => a + p.escanos, 0))}"></i><em></em></span>
        <span class="rc-mini-txt">Escrutado <b>${pctTxt(r.escrutado)}</b> · ${ps.slice(0, 3).map((p) => `${esc(p.siglas)} <b>${p.escanos}</b>`).join(' · ')}</span>`;
    } else {
      const ult = (r.participacion || []).at(-1);
      cuerpo = `<span class="rc-mini-txt">${ult ? `Participación${/^\d/.test(ult.hora) ? ` a las ${esc(ult.hora)}` : ''}: <b>${pctTxt(ult.pct)}</b>${ult.pct2023 != null ? ` <small>(2023: ${pctTxt(ult.pct2023)})</small>` : ''}` : 'Hoy se vota, de 9:00 a 20:00'}</span>
        ${(() => { const n = (r.novedades || []).find((x) => !/^Participación/.test(x.texto)); return n ? `<span class="rc-mini-ult">${esc(n.hora)} · ${esc(n.texto)}</span>` : ''; })()}`;
    }
    return `<button type="button" class="rc-mini" data-ir-recuento>
        <span class="rc-mini-etq"><span class="vivo" aria-hidden="true"></span>${r.fase === 'final' ? 'Resultados 29N' : '29N en directo'}</span>
        ${cuerpo}
        <span class="rc-mini-ver">Ver todos los datos${ICONO_DERECHA}</span>
      </button>`;
  }
  // Datos nuevos: el hemiciclo cambia de color escaño a escaño (sin repintar); el resto se rehace
  function actualizarRecuento() {
    const r = estado.datos?.recuento;
    if (!r?.activo) return;
    document.querySelectorAll('[data-recuento]').forEach((caja) => {
      const flash = caja.classList.contains('rc-flash');
      const svg = caja.querySelector('.rc-svg:not(.rc-2023)');
      if (svg && conResultados(r)) {
        const rep = repartoEscanos(r);
        svg.querySelectorAll('circle').forEach((c, i) => {
          const p = rep[i];
          if (p) { c.style.setProperty('--c', p.color); c.dataset.p = p.siglas; } else { c.style.removeProperty('--c'); delete c.dataset.p; }
        });
        const arco = svg.querySelector('.rc-arco');
        if (arco) arco.style.strokeDashoffset = 100 - Math.min(100, r.escrutado);
        const centro = caja.querySelector('.rc-centro');
        if (centro) centro.innerHTML = centroHTML(r);
        const tmp = document.createElement('div');
        tmp.innerHTML = recuentoInterior(r, flash);
        caja.querySelector('.rc-cab').innerHTML = tmp.querySelector('.rc-cab').innerHTML;
        caja.querySelector('.rc-datos').innerHTML = recuentoDatosHTML(r, flash);
        const extra = caja.querySelector('.rc-extra');
        if (extra) extra.innerHTML = recuentoExtraHTML(r);
      } else {
        caja.innerHTML = recuentoInterior(r, flash);
      }
      caja.classList.remove('uh-cambia'); void caja.offsetWidth; caja.classList.add('uh-cambia');
    });
    document.querySelectorAll('.rc-mini').forEach((m) => { m.outerHTML = miniRecuentoHTML(); });
    marcarPacto();
    if (estado.modo === 'flash') ajustarCartas();
  }
  function marcarPacto() {
    document.querySelectorAll('[data-recuento]').forEach((caja) => {
      caja.classList.toggle('con-pacto', estado.pacto.size > 0);
      caja.querySelectorAll('.rc-svg circle').forEach((c) => c.classList.toggle('sel', estado.pacto.has(c.dataset.p)));
      caja.querySelectorAll('[data-pacto]').forEach((b) => b.setAttribute('aria-pressed', estado.pacto.has(b.dataset.pacto)));
      const caj = caja.querySelector('.rc-pacto');
      if (caj) caj.innerHTML = pactoHTML(estado.datos.recuento);
    });
  }

  function cintaHTML() {
    const items = recientes().slice(0, 6).map((n) =>
      `<a href="/noticia/${esc(n.id)}" data-cat="${cat(n)}"><i aria-hidden="true"></i>${esc(n.titular)}</a>`).join('');
    // Se repite dos veces para que el bucle no tenga corte; la copia la ignoran los lectores de pantalla
    return `<section class="cinta" aria-label="Última hora">
      <span class="cinta-titulo"><span class="vivo" aria-hidden="true"></span>Última hora</span>
      <div class="cinta-pista"><div class="cinta-mov">
        <div class="cinta-grupo">${items}</div>
        <div class="cinta-grupo" aria-hidden="true" inert>${items}</div>
      </div></div>
    </section>`;
  }

  // Publicidad: los banners se gestionan en el panel (Publicidad), en tres huecos: portada,
  // secciones y modo Flash. Si hay varios para el mismo hueco, sale uno al azar.
  // Siempre llevan la etiqueta «Publicidad»: la ley pide que se distinga.
  // Los de Google AdSense no ocupan sitio hasta que Google rellena el hueco (ver estilos.css):
  // así nunca se queda una caja vacía si no hay anuncio o si no has dado permiso.
  const enlaceBanner = (u) => (/^(https:\/\/\S+|mailto:\S+)$/i.test(u || '') ? esc(u) : '');
  function publiHTML(hueco) {
    const posibles = (estado.datos?.banners || []).filter((b) => b.hueco === hueco);
    if (!posibles.length) return '';
    const b = posibles[Math.floor(Math.random() * posibles.length)];
    const url = enlaceBanner(b.enlace);
    const fuera = url.startsWith('https') ? ' target="_blank" rel="sponsored noopener"' : '';
    if (b.tipo === 'adsense') {
      if (!/^\d{6,20}$/.test(b.slot || '')) return '';
      const formato = hueco === 'flash' ? 'rectangle' : 'horizontal';
      return `<aside class="publi publi-ads" aria-label="Publicidad">
        <span class="publi-etq">Publicidad</span>
        <ins class="adsbygoogle" style="display:block" data-ad-client="${ADSENSE}" data-ad-slot="${esc(b.slot)}" data-ad-format="${formato}" data-full-width-responsive="true"></ins>
      </aside>`;
    }
    if (b.tipo === 'imagen' && rutaImg(b.imagen) && url) {
      return `<aside class="publi publi-img" aria-label="Publicidad">
        <span class="publi-etq">Publicidad${b.anunciante ? ` · ${esc(b.anunciante)}` : ''}</span>
        <a href="${url}"${fuera}><img src="${rutaImg(b.imagen)}" alt="${esc(b.alt)}" loading="lazy"></a>
      </aside>`;
    }
    return `<aside class="publi publi-casa" aria-label="Publicidad">
        <span class="publi-etq">Publicidad${b.anunciante ? ` · ${esc(b.anunciante)}` : ''}</span>
        <div class="publi-txt">
          <p class="publi-tit">${esc(b.titulo)}</p>
          ${b.texto ? `<p>${esc(b.texto)}</p>` : ''}
        </div>
        ${url && b.boton ? `<a class="btn publi-btn" href="${url}"${fuera}>${esc(b.boton)}</a>` : ''}
      </aside>`;
  }

  // Versión corta de "Cómo trabajamos" para la última pantalla del modo Flash y el menú
  const COMO_TRABAJAMOS = '<b>Cómo trabajamos.</b> Leemos varios medios, te lo contamos con nuestras palabras y siempre te dejamos el enlace al original, para que lo compruebes tú.';

  // Pie: marca, secciones, cómo trabajamos y (si están configuradas) redes y páginas legales
  const pieHTML = () => {
    return `<footer class="pie" id="como-trabajamos">
      <div class="pie-marca">
        <p class="logo-pie notranslate" translate="no">pulso<span class="latido" aria-hidden="true"></span></p>
        <p>Noticias cortas para estar al día sin perder la tarde.</p>
        ${redesHTML()}
      </div>
      <nav class="pie-secciones" aria-label="Todas las secciones">
        <h2>Secciones</h2>
        <ul>${presentes().map((k) => `<li><button type="button" data-filtro="${k}" data-cat="${k}">${CATS[k]}</button></li>`).join('')}</ul>
      </nav>
      <div class="pie-como">
        <h2>Cómo trabajamos</h2>
        <p>Cada día leemos un montón de medios para que tú no tengas que hacerlo. Te contamos lo importante con nuestras palabras, en corto, y siempre con el enlace a la fuente: si quieres saber más, lo tienes a un toque.</p>
        <p>En «Cómo lo titulan» ves titulares reales de otros medios, tal cual y con su enlace. Así compruebas cómo cambia una misma noticia según quién la cuente.</p>
        <p>No somos de ningún partido ni vamos a decirte qué pensar. Las fotos son nuestras, libres o con permiso, y siempre llevan el nombre de quien las hizo.</p>
        <p>¿Nos hemos equivocado? Puede pasar. Lo corregimos y lo contamos al final de la noticia. Y si ves algo raro, escríbenos a hola@pulso.com.es.</p>
      </div>
      <div class="pie-base">
        ${legalHTML('legal')}
      </div>
    </footer>`;
  };

  // Enlaces legales (aviso legal, privacidad, cookies, contacto): en el pie y en el menú,
  // porque en el móvil se lee en modo Flash y el pie casi no se ve
  const legalHTML = (clase) => {
    const legales = LEGAL.filter((x) => enlacePropio(x.url));
    // «Configurar cookies» vuelve a abrir el aviso de privacidad de Google para cambiar lo que elegiste
    return legales.length ? `<p class="${clase}">${legales.map((x) => `<a href="${enlacePropio(x.url)}">${esc(x.nombre)}</a>`).join('')}<a href="cookies.html#configurar" data-config-cookies>Configurar cookies</a></p>` : '';
  };


  const redesHTML = () => {
    const r = REDES.filter((x) => enlace(x.url));
    // Cada red: su icono y el usuario. El nombre de la red va oculto para lectores de pantalla
    return r.length ? `<p class="redes">${r.map((x) => `<a href="${enlace(x.url)}" target="_blank" rel="noopener">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${x.icono}"/></svg><span class="oculto">${esc(x.nombre)}: </span>${esc(x.usuario)}</a>`).join('')}</p>` : '';
  };

  // Banda del día: fecha, hora de actualización, cuenta atrás y momentos del día
  const diaHTML = () => `<section class="dia">
      <div class="dia-izq">
        <h1>${esc(fechaLarga())}</h1>
        <p class="lema">${nuevasTxt() || 'Lo importante de hoy, en corto y con fuentes.'}${ultimaNoticia() ? ` <span>Actualizado ${esc(haceCorto(ultimaNoticia()))}</span>` : ''}</p>
        ${citaHTML()}
      </div>
      <div>${momentosHTML()}</div>
    </section>`;

  // PORTADA (modo Lista, sección "Portada"). Estructura de periódico:
  //   1. Cinta de última hora
  //   2. Banda del día
  //   3. Apertura: la noticia principal con su sumario + columna "Lo último"
  //   4. Un bloque por sección (pieza principal + titulares), en el orden de CATS
  //   5. Breves: las secciones que hoy solo tienen una noticia
  //   6. Pie
  function portadaHTML(lista) {
    const [apertura, ...resto] = lista;
    const porSeccion = seccionesPorInteres(Object.keys(CATS))
      .map((k) => [k, resto.filter((n) => cat(n) === k)])
      .filter(([, ns]) => ns.length);
    const bloques = porSeccion.filter(([, ns]) => ns.length > 1);
    const breves = porSeccion.filter(([, ns]) => ns.length === 1).map(([, ns]) => ns[0]);
    const c = cuenta();
    const extraCita = c ? `<span class="bloque-extra">${esc(c.fuerte)} ${esc(c.resto)}</span>` : '';

    // Un único hueco de publicidad, a mitad de portada
    const html = bloques.map(([k, ns], i) =>
      bloqueHTML(k, ns, c && k === c.seccion ? extraCita : '') + (i === 1 ? publiHTML('portada') : '')).join('');

    return `<div class="lista">
      ${diaHTML()}
      ${ultimaHoraHTML(false)}
      ${recuentoHTML(false)}
      ${cintaHTML()}
      ${apertura ? `<div class="apertura">${tarjetaHTML(apertura, true)}${rioHTML()}</div>` : ''}
      ${tendenciasListaHTML()}
      ${afondoListaHTML()}
      ${boletinFormHTML('lista')}
      ${html}
      ${bloques.length < 2 ? publiHTML('portada') : ''}
      ${breves.length ? `<section class="bloque breves" aria-labelledby="b-breves">
        <div class="bloque-cab"><h2 id="b-breves">Breves</h2></div>
        <div class="items rejilla-items">${breves.map((n) => itemHTML(n, true)).join('')}</div>
      </section>` : ''}
      ${yaLeidasListaHTML()}
      ${pieHTML()}
    </div>`;
  }

  // Una sección concreta (o Guardadas): cabecera grande + la primera destacada + el resto en rejilla
  function seccionHTML(lista) {
    const k = estado.cat;
    const titulo = k === 'guardadas' ? 'Guardadas' : CATS[k];
    const vacio = `<p class="vacio-txt" style="padding:0">${k === 'guardadas' ? 'Aún no has guardado nada. Toca «Guardar» en cualquier noticia y la tendrás aquí.' : 'Todavía no hay noticias en esta sección.'}</p>`;
    const [primera, ...resto] = lista;
    const items = resto.map((n, i) => tarjetaHTML(n, false)
      + ((i + 1) % PUBLI_CADA === 0 && i < resto.length - 1 ? publiHTML('secciones') : '')).join('');
    return `<div class="lista">
      <header class="seccion-cab" ${k !== 'guardadas' ? `data-cat="${k}"` : ''}>
        <h1>${esc(titulo)}</h1>
        <p>${lista.length} ${lista.length === 1 ? 'noticia' : 'noticias'}${cuenta() && k === cuenta().seccion ? ` · ${esc(cuenta().fuerte)} ${esc(cuenta().resto)}` : ''}</p>
        <button type="button" class="ver-todo" data-filtro="todo">Volver a la portada</button>
      </header>
      ${recuentoHTML(false)}
      ${primera ? `<div class="rejilla">${tarjetaHTML(primera, true)}${items}</div>` : vacio}
      ${pieHTML()}
    </div>`;
  }

  const listaHTML = (lista) => (estado.cat === 'todo' ? portadaHTML(lista) : seccionHTML(lista));

  function fichaHTML(n) {
    const c = cat(n);
    const puntos = (n.puntos || []).map((p) => `<li>${esc(p)}</li>`).join('');
    const titulares = (n.titulares || []).map((t) => `<li>
        <span class="medio notranslate" translate="no">${esc(t.medio)}</span>
        <q class="notranslate" translate="no" lang="es">${esc(t.titular)}</q>
        ${enlace(t.url) ? `<a href="${enlace(t.url)}" target="_blank" rel="noopener">Leer en ${esc(t.medio)}</a>` : ''}
      </li>`).join('');
    const fuentes = (n.fuentes || []).map((f) =>
      `<li>${enlace(f.url) ? `<a href="${enlace(f.url)}" target="_blank" rel="noopener">${esc(f.medio)}</a>` : esc(f.medio)}</li>`).join('');
    const fecha = new Date(n.fecha).toLocaleString('es-ES', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: ZONA });
    // Hasta 3 noticias más de la misma sección, para seguir leyendo
    const relacionadas = recientes().filter((x) => cat(x) === c && x.id !== n.id).slice(0, 3).map((x) => itemHTML(x, false)).join('');
    return `<div class="f-tapa" data-cat="${c}">
        <span class="etq"><b>${CATS[c]}</b><span class="hora">${cuando(n)}</span></span>
        <button type="button" class="cerrar" data-cerrar aria-label="Cerrar">${ICONO_X}</button>
      </div>
      <div class="f-txt">
        <h2 id="ficha-titulo">${esc(n.titular)}</h2>
        ${n.entradilla ? `<p class="entradilla">${esc(n.entradilla)}</p>` : ''}
        ${imagenHTML(n, 'foto')}
        ${bloqueada(n) ? muroHTML(n) : `
        ${puntos ? `<ul class="puntos">${puntos}</ul>` : ''}
        ${n.porque ? `<p class="porque"><b>Por qué te importa.</b> ${esc(n.porque)}</p>` : ''}
        ${n.correccion ? `<p class="correccion"><b>Corrección.</b> ${esc(n.correccion)}</p>` : ''}
        ${titulares ? `<h3>Cómo lo titulan</h3><ul class="titulares">${titulares}</ul>` : ''}
        ${historiaAnteriorHTML(n)}
        ${fuentes ? `<h3>Fuentes</h3><ul class="lista-fuentes">${fuentes}</ul>` : ''}
        <p class="firma">Redactado por pulso a partir de las fuentes citadas. Publicado el ${esc(fecha)}.${n.ejemplo ? ' Contenido de ejemplo.' : ''}</p>`}
        <div class="acciones">
          ${botonComentar(n)}
          ${botonGuardar(n)}
          ${botonCompartir(n)}
          <button type="button" class="btn" data-historia="${esc(n.id)}">${ICONO_HISTORIA}<span>Historia</span></button>
          ${PUEDE_HABLAR && !bloqueada(n) ? `<button type="button" class="btn" data-escuchar="${esc(n.id)}" aria-pressed="false">${ICONO_ESCUCHAR}<span>Escuchar</span></button>` : ''}
        </div>
        ${bloqueada(n) ? '' : `<section class="comentarios" id="comentarios" data-noticia="${esc(n.id)}" aria-labelledby="com-titulo">
          <h3 id="com-titulo">Comentarios</h3>
          <div class="com-cuerpo"><p class="com-vacio">Cargando…</p></div>
        </section>`}
        ${relacionadas ? `<h3>Más de ${CATS[c]}</h3><div class="items">${relacionadas}</div>` : ''}
      </div>`;
  }

  function menuHTML() {
    const secciones = presentes().map((k) =>
      `<li><button type="button" data-filtro="${k}" data-cat="${k}" aria-pressed="${estado.cat === k}">
        <i aria-hidden="true"></i>${CATS[k]}</button></li>`).join('');
    const c = cuenta();
    const opcion = (grupo, valor, texto, actual) =>
      `<button type="button" data-${grupo}="${valor}" aria-pressed="${actual === valor}">${texto}</button>`;
    const tema = document.documentElement.dataset.tema || 'auto';
    const letra = document.documentElement.dataset.letra || 'normal';
    // Orden del menú, de lo que más se usa a lo que menos:
    // buscar (con tu cuenta al lado si has entrado) → cuenta atrás → «Regístrate» (si no has entrado)
    // → secciones → ajustes de lectura.
    // Quiénes somos, redes y legal van en el pie (también en el modo Flash, en su última pantalla).
    return `<div class="menu-cab">
        <p class="logo-pie notranslate" translate="no">pulso<span class="latido" aria-hidden="true"></span></p>
        <button type="button" class="cerrar" data-cerrar-menu aria-label="Cerrar el menú">${ICONO_X}</button>
      </div>
      <div class="buscar" role="search">
        <div class="buscar-fila${estado.lector ? '' : ' sin-cuenta'}">
          <label for="buscar" class="oculto">Buscar noticias</label>
          <input type="search" id="buscar" placeholder="Buscar noticias" autocomplete="off" enterkeyhint="search">
          ${estado.lector ? `<button type="button" class="btn-cuenta dentro" data-cuenta aria-label="Tu cuenta (${esc(estado.lector.email)})">${ICONO_CUENTA}</button>` : ''}
        </div>
        <div id="resultados" aria-live="polite"></div>
      </div>
      ${c ? `<button type="button" class="menu-29n" ${c.seccion ? `data-filtro="${c.seccion}"` : 'tabindex="-1"'}>
          <b>${esc(c.num)}</b><span><strong>${esc(c.txt)}</strong>${esc(c.detalle)}</span>
        </button>` : ''}
      ${estado.lector ? '' : `<button type="button" class="menu-cuenta-btn" data-cuenta><b>Regístrate o inicia sesión</b><span>Es gratis: guarda noticias en todos tus dispositivos, comenta y lee sin límite</span></button>`}
      <nav class="menu-bloque" aria-labelledby="menu-tit-secciones">
        <h2 class="menu-tit" id="menu-tit-secciones">Secciones</h2>
        <ul class="menu-secciones">
          <li><button type="button" data-filtro="todo" aria-pressed="${estado.cat === 'todo'}"><i aria-hidden="true"></i>Portada</button></li>
          ${secciones}
          <li><button type="button" data-filtro="guardadas" aria-pressed="${estado.cat === 'guardadas'}"><i aria-hidden="true"></i>Guardadas</button></li>
        </ul>
      </nav>
      ${avisosHTML()}
      ${tuPulsoHTML()}
      <section class="menu-bloque lectura" id="lectura" aria-labelledby="lectura-titulo">
        <h2 class="menu-tit" id="lectura-titulo">Lectura</h2>
        <div class="pref">
          <p id="pref-modo">Modo</p>
          <div class="modo modo-menu" data-modo="${estado.modo}" role="group" aria-labelledby="pref-modo">
            <button type="button" data-poner-modo="flash" aria-pressed="${estado.modo === 'flash'}">Flash</button>
            <button type="button" data-poner-modo="lista" aria-pressed="${estado.modo === 'lista'}">Lista</button>
          </div>
        </div>
        <div class="pref menu-idioma notranslate" translate="no">
          <p id="pref-idioma">Idioma</p>
          <div class="seg" role="group" aria-labelledby="pref-idioma">
            ${Object.entries(IDIOMAS).map(([k, t]) => `<button type="button" data-idioma="${k}" lang="${k}" aria-label="${t}" title="${t}" aria-pressed="${idiomaGuardado() === k}">${k.toUpperCase()}</button>`).join('')}
          </div>
        </div>
        ${idiomaGuardado() === 'es' ? '' : '<p class="pref-nota notranslate" translate="no">Traducción automática de Google. El original está en castellano.</p>'}
        <div class="pref">
          <p id="pref-tema">Tema</p>
          <div class="seg" role="group" aria-labelledby="pref-tema">
            ${opcion('tema', 'auto', 'Auto', tema)}${opcion('tema', 'claro', 'Claro', tema)}${opcion('tema', 'oscuro', 'Oscuro', tema)}
          </div>
        </div>
        <div class="pref">
          <p id="pref-letra">Tamaño de letra</p>
          <div class="seg" role="group" aria-labelledby="pref-letra">
            ${opcion('letra', 'normal', '<span class="a1">A</span><span class="oculto">Normal</span>', letra)}${opcion('letra', 'grande', '<span class="a2">A</span><span class="oculto">Grande</span>', letra)}${opcion('letra', 'enorme', '<span class="a3">A</span><span class="oculto">Muy grande</span>', letra)}
          </div>
        </div>
      </section>`;
  }

  // ---------- Buscador ----------
  // Quita tildes y pasa a minúsculas, para que "economia" encuentre "Economía"
  const normal = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function buscarNoticias(texto) {
    const palabras = normal(texto).split(/\s+/).filter(Boolean);
    const caja = $('#resultados');
    if (!caja) return;
    if (!palabras.length) { caja.innerHTML = ''; return; }
    const encontradas = recientes().filter((n) => {
      const todo = normal([n.titular, n.entradilla, ...(n.puntos || []), CATS[cat(n)]].join(' '));
      return palabras.every((p) => todo.includes(p));
    });
    caja.innerHTML = encontradas.length
      ? `<p class="res-num">${encontradas.length} ${encontradas.length === 1 ? 'resultado' : 'resultados'}</p><div class="items">${encontradas.slice(0, 8).map((n) => itemHTML(n, true)).join('')}</div>`
      : `<p class="res-num">No hay noticias con «${esc(texto)}». Prueba con otra palabra.</p>`;
  }

  // ---------- Preferencias de lectura ----------
  // Tema: auto (el del sistema), claro u oscuro. Letra: normal, grande o enorme.
  // Color de la barra de la hora (y de la barra del navegador): el del tema que se ve de verdad,
  // también si eliges claro u oscuro a mano en contra del sistema
  function colorBarra() {
    const tema = document.documentElement.dataset.tema;
    const oscuro = tema === 'oscuro' || (tema !== 'claro' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => { m.content = oscuro ? '#1c1d21' : '#ffffff'; });
  }
  colorBarra();
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', colorBarra);

  function ponerPref(clave, valor) {
    document.documentElement.dataset[clave] = valor;
    escribir(`pulso-${clave}`, valor);
    if (clave === 'tema') colorBarra();
    document.querySelectorAll(`[data-${clave}]`).forEach((b) => {
      if (b.tagName === 'BUTTON') b.setAttribute('aria-pressed', b.dataset[clave] === valor);
    });
    // Con otra letra o tema cambian los tamaños: reajustamos lo que se mide
    requestAnimationFrame(() => {
      if (estado.modo === 'flash') ajustarCartas();
      encajarPalabras();
      medirCabecera();
    });
  }

  // ---------- 5. Pintar ----------

  function pintarCabecera() {
    const c = cuenta();
    const pastilla = $('#cuenta');
    const vivo = !c && vivoHTML();
    pastilla.hidden = !c && !vivo;
    pastilla.classList.toggle('cuenta-vivo', !!vivo);
    if (c) {
      pastilla.innerHTML = `<strong>${esc(c.fuerte)}</strong>${c.resto ? ` <span>${esc(c.resto)}</span>` : ''}`;
      if (c.seccion) pastilla.dataset.filtro = c.seccion; else delete pastilla.dataset.filtro;
      pastilla.removeAttribute('aria-label');
    } else if (vivo) {
      // Tocarla lleva a la portada y busca noticias nuevas
      // El nombre accesible empieza por lo que se ve (lo pide WCAG 2.5.3) y añade qué hace
      pastilla.innerHTML = `${vivo}<span class="oculto">. Buscar novedades</span>`;
      delete pastilla.dataset.filtro;
      pastilla.dataset.alDia = '';
      pastilla.removeAttribute('aria-label');
    }
    $('#top-fecha').innerHTML = fechaHTML();
    $('#btn-flash').setAttribute('aria-pressed', estado.modo === 'flash');
    $('#btn-lista').setAttribute('aria-pressed', estado.modo === 'lista');
    $('#modo').dataset.modo = estado.modo;
    pintarChips();
  }

  // Línea que se desliza bajo la sección elegida
  // La pastilla de color se desliza hasta la sección elegida y toma su color
  function moverIndicador(animar = true) {
    const activo = chips.querySelector('.chip[aria-pressed=true]');
    const ind = chips.querySelector('.indicador');
    if (!activo || !ind) return;
    ind.style.transition = animar && !pocoMovimiento ? '' : 'none';
    ind.style.width = `${activo.offsetWidth}px`;
    ind.style.transform = `translateX(${activo.offsetLeft}px)`;
    const color = getComputedStyle(activo).getPropertyValue('--c').trim();
    if (color) ind.style.setProperty('--c', color); else ind.style.removeProperty('--c');
    ind.classList.toggle('con-color', !!color);   // Portada y Guardadas: pastilla gris suave
    // La sección elegida se centra en la fila (sin mover el resto de la página)
    const centro = activo.offsetLeft - (chips.clientWidth - activo.offsetWidth) / 2;
    chips.scrollTo({ left: Math.max(0, centro), behavior: animar ? suave : 'auto' });
    bordesChips();
  }

  // Difumina los bordes de la barra solo por el lado donde quedan secciones ocultas
  function bordesChips() {
    const resto = chips.scrollWidth - chips.clientWidth - chips.scrollLeft;
    chips.style.setProperty('--fi', chips.scrollLeft > 2 ? '32px' : '0px');
    chips.style.setProperty('--fd', resto > 2 ? '32px' : '0px');
  }
  chips.addEventListener('scroll', bordesChips, { passive: true });

  function pintar() {
    if (!estado.datos) return;
    pintarCabecera();
    const lista = visibles();
    main.className = estado.modo === 'flash' ? 'flash' : 'en-lista';
    main.innerHTML = estado.modo === 'flash'
      ? `<div class="progreso" aria-hidden="true"><i></i></div>${flashHTML(lista)}`
      : listaHTML(lista);
    main.scrollTop = 0;
    if (estado.modo === 'flash') { ajustarCartas(); observarSlides(); }
    encajarPalabras();
    logo.reiniciar();
    activarAnuncios();
  }

  // Pide a Google un anuncio para cada hueco de AdSense nuevo que haya en pantalla.
  // El script de Google (adsbygoogle.js) va en index.html y él mismo muestra el aviso de cookies.
  function activarAnuncios() {
    main.querySelectorAll('ins.adsbygoogle:not([data-adsbygoogle-status])').forEach((ins) => {
      if (!ins.offsetWidth) return;   // sin ancho Google da error: se pedirá en el siguiente repintado
      try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch (e) { /* bloqueador de anuncios: no pasa nada */ }
    });
  }

  // Cambiar de sección o de modo con una transición suave (si el navegador la tiene)
  function cambiar(fn) {
    if (document.startViewTransition && !pocoMovimiento) document.startViewTransition(fn);
    else fn();
  }

  // Si una tarjeta Flash no cabe en la pantalla (titular largo, móvil bajito…),
  // la "apretamos" por pasos hasta que quepa:
  //   1.º .apretada     → se oculta "Por qué te importa" (se sigue leyendo en la ficha)
  //   2.º .muy-apretada → titular y puntos un poco más pequeños
  //   3.º .sin-minimo   → la foto cede su altura mínima
  //   4.º .recortada    → solo 2 puntos y sin la línea de fuentes
  //   5.º .minima       → solo el primer punto
  // Lo que se oculta sigue en la ficha ("Leer más"). La tarjeta NUNCA tiene scroll propio:
  // si lo tuviera, el dedo movería el interior de la tarjeta y no pasaría a la siguiente.
  const PASOS = ['apretada', 'muy-apretada', 'sin-minimo', 'recortada', 'minima'];
  // Con foto, la foto es lo último que se encoge: antes se recortan puntos (siguen en «Leer más»)
  const PASOS_FOTO = ['apretada', 'recortada', 'muy-apretada', 'minima', 'sin-minimo'];
  function ajustarCartas() {
    const noCabe = (c) => c.scrollHeight > c.clientHeight + 1;
    main.querySelectorAll('.carta[data-cat]').forEach((c) => {
      c.classList.remove(...PASOS, 'sin-foto', 'encoge');
      c.style.removeProperty('--h2');
      // «Cómo lo titulan» no cabe entero en los móviles estrechos: entonces dice «Leer más»
      const leer = c.querySelector('.btn.lleno[data-corto]');
      if (leer) {
        leer.textContent = leer.dataset.largo || (leer.dataset.largo = leer.textContent);
        if (leer.scrollWidth > leer.clientWidth + 1) leer.textContent = leer.dataset.corto;
      }
      for (const paso of (c.querySelector('.foto img') ? PASOS_FOTO : PASOS)) {
        if (!noCabe(c)) break;
        c.classList.add(paso);
      }
      // Si la foto se queda en una tira estrecha (móviles muy bajos), mejor no mostrarla
      const foto = c.querySelector('.foto');
      c.classList.toggle('sin-foto', !!foto && foto.clientHeight < 72);
      // Último recurso (titulares muy largos en móviles pequeños): el titular encoge hasta caber
      // También si una palabra del titular no cabe a lo ancho: nunca se parte, encoge
      const h2 = c.querySelector('h2');
      const sobra = () => noCabe(c) || (h2 && h2.scrollWidth > h2.clientWidth + 1);
      if (h2 && sobra()) {
        let tam = parseFloat(getComputedStyle(h2).fontSize);
        c.classList.add('encoge');
        while (sobra() && tam > 18) { tam -= 2; c.style.setProperty('--h2', `${tam}px`); }
      }
    });
    // Pie (última tarjeta): fuera «Cómo trabajamos», luego el lema y luego aire, hasta caber
    main.querySelectorAll('.carta.pie-flash').forEach((p) => {
      const pasos = ['sin-como', 'compacto', 'sin-lema'];
      p.classList.remove(...pasos);
      for (const paso of pasos) { if (!noCabe(p)) break; p.classList.add(paso); }
    });
    // Recuento en Flash: sin calculadora y, si aún no cabe, menos partidos (los pequeños, al final)
    main.querySelectorAll('.carta.rc-flash').forEach((c) => {
      c.classList.remove('sin-pacto');
      const filas = [...c.querySelectorAll('.rc-filas li')];
      filas.forEach((li) => { li.hidden = false; });
      const datos = c.querySelector('.rc-datos');
      const sobra = () => noCabe(c) || (datos && noCabe(datos));
      if (sobra()) c.classList.add('sin-pacto');
      for (let i = filas.length - 1; i >= 3 && sobra(); i--) filas[i].hidden = true;
    });
    // Portada: el resumen del momento quita puntos (del último al primero) hasta caber en su hueco,
    // para que nunca se monte sobre «Desliza para ver…»
    // Portada: el resumen del momento quita puntos (del último al primero) hasta caber en su hueco,
    // para que nunca se monte sobre «Desliza para ver…»
    main.querySelectorAll('.carta.portada .momentos').forEach((m) => {
      const items = [...m.querySelectorAll('li')];
      items.forEach((li) => { li.hidden = false; });
      m.classList.remove('sin-lista');
      for (let i = items.length - 1; i >= 0 && noCabe(m); i--) items[i].hidden = true;
      if (noCabe(m)) m.classList.add('sin-lista');
    });
    // Tarjeta del 29N antes del escrutinio: si no cabe, se quitan por orden cifras, agenda y últimas horas
    main.querySelectorAll('.carta.rc-flash .rc-previo').forEach((p) => {
      const pasos = ['sin-cifras', 'sin-agenda', 'sin-novedades'];
      const carta = p.closest('.carta');
      p.classList.remove(...pasos);
      for (const paso of pasos) { if (!noCabe(carta) && !noCabe(p)) break; p.classList.add(paso); }
    });
  }

  // La palabra gigante se ajusta a su hueco para verse ENTERA, nunca cortada a media letra.
  // Medimos lo que ocupa a 100 px y calculamos el tamaño que llena el hueco a lo ancho o a lo alto.
  function encajarPalabras() {
    main.querySelectorAll('.gigante').forEach((g) => {
      const caja = g.parentElement;
      g.style.fontSize = '100px';
      const ancho = g.offsetWidth || 1;
      const porAncho = (caja.clientWidth / ancho) * 100;
      const porAlto = caja.clientHeight / 0.8;          // line-height 0.8
      const tam = Math.min(porAncho, porAlto, 260);
      g.style.fontSize = `${Math.floor(tam)}px`;
      g.classList.toggle('oculta', tam < 44);            // si quedaría diminuta, mejor no mostrarla
    });
  }

  // Al girar el móvil o cambiar el tamaño de la ventana, se vuelve a ajustar
  let esperaResize;
  addEventListener('resize', () => {
    clearTimeout(esperaResize);
    esperaResize = setTimeout(() => {
      medirCabecera();   // primero la cabecera: de ella depende el alto de las tarjetas
      if (estado.modo === 'flash') ajustarCartas();
      encajarPalabras();
      moverIndicador(false);
    }, 150);
  });

  // La cabecera flota encima del contenido (por el efecto cristal).
  // Guardamos su altura en --cab para que el contenido empiece justo debajo.
  // Si cambia, las tarjetas Flash cambian de alto: hay que volver a encajarlas.
  let altoCab = 0;
  function medirCabecera() {
    const alto = top.offsetHeight;
    if (alto === altoCab) return;
    altoCab = alto;
    document.documentElement.style.setProperty('--cab', `${alto}px`);
    if (estado.datos && estado.modo === 'flash') { ajustarCartas(); encajarPalabras(); }
  }
  if ('ResizeObserver' in window) {
    new ResizeObserver(medirCabecera).observe(top);
    // En el móvil, la barra del navegador se esconde al bajar y la pantalla útil crece o mengua:
    // volvemos a encajar las tarjetas para que ninguna se salga
    let altoMain = 0;
    new ResizeObserver(() => {
      if (main.clientHeight === altoMain) return;
      altoMain = main.clientHeight;
      if (estado.datos && estado.modo === 'flash') { ajustarCartas(); encajarPalabras(); }
    }).observe(main);
  }
  medirCabecera();

  // Guardada como app en el iPhone (barra de la hora transparente), el «100 %» de alto se queda corto:
  // descuenta la barra de la hora y deja una franja vacía abajo y las tarjetas descuadradas.
  // Medimos el alto real de la pantalla y se lo damos a la página.
  const comoApp = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (comoApp) {
    const ajustarAlto = () => {
      const alto = `${Math.max(innerHeight, document.documentElement.clientHeight)}px`;
      document.documentElement.style.height = alto;
      document.body.style.height = alto;
    };
    ajustarAlto();
    addEventListener('resize', ajustarAlto);
    addEventListener('orientationchange', () => setTimeout(ajustarAlto, 300));
  }

  // Detecta qué tarjeta está en pantalla: le pone la clase .activa (lanza su animación)
  // y mueve la barra de progreso.
  let observador;
  function observarSlides() {
    observador?.disconnect();
    const slides = [...main.querySelectorAll('.slide')];
    const barra = main.querySelector('.progreso i');
    observador = new IntersectionObserver((entradas) => {
      entradas.forEach((en) => {
        const sid = en.target.id.startsWith('s-') ? en.target.id.slice(2) : null;
        if (!en.isIntersecting) { en.target.classList.remove('activa'); if (sid) tarjetaVista(sid, false); return; }
        en.target.classList.add('activa');
        if (sid) { tarjetaVista(sid, true); contarLectura(sid); medir('lectura', sid); }
        const i = slides.indexOf(en.target);
        if (barra) barra.style.setProperty('--p', slides.length > 1 ? i / (slides.length - 1) : 1);
      });
    }, { root: main, threshold: 0.6 });
    slides.forEach((s) => observador.observe(s));
  }

  // Cambiar de pestaña de momento sin repintar todo (así no se pierde la posición)
  function pintarMomentos() {
    document.querySelectorAll('.momentos').forEach((el) => { el.outerHTML = momentosHTML(); });
    // Primero se encaja y después se anima: mientras suben, los puntos parecen más altos de lo que son
    if (estado.modo === 'flash') ajustarCartas();
    document.querySelectorAll('.momentos').forEach((el) => el.classList.add('aparece'));
  }

  // ---------- 6. El logo interactivo ----------
  // Al bajar, "pulso" se pliega en "p•": las letras u-l-s-o se encogen y se apagan en ola,
  // de derecha a izquierda, y el punto amarillo se desliza hasta la p y da un latido al llegar.
  // Al volver arriba, las letras vuelven a crecer de izquierda a derecha.
  // Cada letra tiene su propio "muelle" (física sencilla): el movimiento es orgánico
  // y, si cambias de dirección a mitad de camino, sigue fluido desde donde estaba.
  const logo = (() => {
    const el = $('#logo');
    const letras = [...el.querySelectorAll('.lt')].slice(1);   // u, l, s, o (la p se queda)
    let piezas = [];
    let objetivo = 0;              // 0 = logo completo, 1 = plegado
    let corriendo = false;
    let ultimo = 0;
    let aterrizado = false;

    function medir() {
      // Medimos con el logo desplegado
      el.style.minWidth = '';
      letras.forEach((x) => { x.style.width = ''; x.style.opacity = ''; x.style.scale = ''; x.style.translate = ''; });
      // El hueco del logo no cambia de tamaño: así la fecha y la cuenta atrás no se mueven
      el.style.minWidth = `${el.getBoundingClientRect().width}px`;
      piezas = letras.map((x, i) => {
        const k = 300 + i * 30;                            // rigidez: cada letra algo distinta
        return { x, ancho: x.getBoundingClientRect().width, p: 0, v: 0, k, c: 2 * Math.sqrt(k) * 0.92, espera: 0 };
      });
    }

    // p = 0 → letra entera; p = 1 → letra plegada (ancho 0, invisible)
    function dibujar() {
      for (const q of piezas) {
        const t = Math.min(Math.max(q.p, 0), 1);
        // El ancho cae más deprisa que la opacidad: la letra se ve encogerse hasta el final
        // y no queda un hueco vacío entre la p y el punto
        q.x.style.width = `${(q.ancho * (1 - t) ** 2).toFixed(2)}px`;
        q.x.style.opacity = (1 - t).toFixed(3);
        q.x.style.scale = (1 - 0.35 * t).toFixed(3);
        q.x.style.translate = `0 ${(-0.12 * t).toFixed(3)}em`;
      }
    }

    function fotograma(ahora) {
      const dt = Math.min((ahora - ultimo) / 1000, 0.032);   // si la pestaña se congela, sin saltos
      ultimo = ahora;
      let activo = false;
      for (const q of piezas) {
        if (ahora < q.espera) { activo = true; continue; }
        q.v += (q.k * (objetivo - q.p) - q.c * q.v) * dt;
        q.p += q.v * dt;
        if (Math.abs(objetivo - q.p) > 0.001 || Math.abs(q.v) > 0.001) activo = true;
      }
      dibujar();
      // Cuando la última letra casi ha desaparecido, el punto "aterriza" con un latido
      if (objetivo === 1 && !aterrizado && piezas.every((q) => q.p > 0.85)) { aterrizado = true; latir(); }
      if (activo) requestAnimationFrame(fotograma);
      else corriendo = false;
    }

    function ir(destino) {
      if (destino === objetivo) return;
      objetivo = destino;
      aterrizado = false;
      el.classList.toggle('plegado', destino === 1);
      if (pocoMovimiento) { piezas.forEach((q) => { q.p = destino; q.v = 0; }); dibujar(); return; }
      const ahora = performance.now();
      // Efecto ola: al plegar, primero la "o"; al desplegar, primero la "u"
      piezas.forEach((q, i) => { q.espera = ahora + (destino ? piezas.length - 1 - i : i) * 38; });
      if (!corriendo) { corriendo = true; ultimo = ahora; requestAnimationFrame(fotograma); }
    }

    // Latido fuerte del punto (al aterrizar y al saludar)
    function latir() {
      if (pocoMovimiento) return;
      el.classList.remove('late');
      void el.offsetWidth;            // truco para reiniciar una animación CSS
      el.classList.add('late');
    }

    // Dos umbrales (70 y 24 px) evitan parpadeos cuando el scroll está justo en el límite
    let esperando = false;
    main.addEventListener('scroll', () => {
      if (esperando) return;
      esperando = true;
      requestAnimationFrame(() => {
        esperando = false;
        const y = main.scrollTop;
        ir(objetivo ? (y >= 24 ? 1 : 0) : (y > 70 ? 1 : 0));
        top.classList.toggle('con-sombra', y > 4);
      });
    }, { passive: true });

    // Al pasar el ratón o tocarlo, las letras dan un pequeño salto en ola y el punto late fuerte
    function saludar() {
      if (pocoMovimiento) return;
      el.classList.remove('saluda');
      void el.offsetWidth;
      el.classList.add('saluda');
      latir();
    }
    el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') saludar(); });
    el.addEventListener('animationend', (e) => {
      if (e.animationName === 'latido-fuerte') el.classList.remove('late');
      if (e.animationName === 'salto') el.classList.remove('saluda');
    });

    return {
      reiniciar() { objetivo = 0; aterrizado = false; el.classList.remove('plegado'); medir(); dibujar(); top.classList.remove('con-sombra'); },
      medir,
      saludar
    };
  })();
  document.fonts?.ready.then(() => logo.reiniciar());

  // ---------- 7. Efectos de puntero en la Lista ----------
  // La tarjeta bajo el ratón recibe un brillo que sigue al cursor (variables --mx y --my)
  main.addEventListener('pointermove', (e) => {
    const t = e.target.closest('.tarjeta');
    if (!t || e.pointerType !== 'mouse') return;
    const r = t.getBoundingClientRect();
    t.style.setProperty('--mx', `${e.clientX - r.left}px`);
    t.style.setProperty('--my', `${e.clientY - r.top}px`);
  });

  // ---------- 8. Abrir, guardar, compartir ----------

  // Las fichas usan el "hash" de la dirección: pulso.es/#recta-final-29n abre esa noticia.
  // Así cualquier enlace compartido lleva directo a la noticia.
  // La página de resultados del 29N: se abre en la ficha, como una noticia, con todo el recuento
  // (hemiciclo, partidos frente a 2023, calculadora, participación y últimas horas).
  const RESULTADOS = 'resultados-29n';
  function resultadosHTML(r) {
    const hora = r.hora ? `Datos de las ${esc(r.hora)}` : '';
    const relacionadas = recientes().filter((x) => cat(x) === 'elecciones').slice(0, 4).map((x) => itemHTML(x, false)).join('');
    return `<div class="f-tapa" data-cat="elecciones">
        <span class="etq"><b>${CATS.elecciones}</b><span class="hora">${hora}</span></span>
        <button type="button" class="cerrar" data-cerrar aria-label="Cerrar">${ICONO_X}</button>
      </div>
      <div class="f-txt">
        <h2 id="ficha-titulo">${r.fase === 'final' ? 'Resultados de las elecciones generales del 29N' : 'Recuento de las elecciones generales del 29N'}</h2>
        <p class="entradilla">Escaños de cada partido en el Congreso, cambio desde 2023, participación y una calculadora para ver quién suma la mayoría absoluta (176).</p>
        <section class="recuento rc-ficha" data-recuento aria-label="Datos del 29N">${recuentoInterior(r, false)}</section>
        ${relacionadas ? `<h3>Más de ${CATS.elecciones}</h3><div class="items">${relacionadas}</div>` : ''}
      </div>`;
  }

  function abrirDesdeHash() {
    const id = decodeURIComponent(location.hash.slice(1));
    if (id === RESULTADOS && estado.datos?.recuento?.activo) {
      if (menu.open) menu.close();
      ficha.classList.remove('saliendo');
      fichaCuerpo.innerHTML = resultadosHTML(estado.datos.recuento);
      marcarPacto();
      if (!ficha.open) { ficha.showModal(); ficha.classList.toggle('sin-anillo', !conTeclado); ficha.querySelector('.cerrar').focus({ focusVisible: conTeclado }); }
      ficha.scrollTop = 0;
      medir('lectura', RESULTADOS);
      return;
    }
    const n = id && buscar(id);
    if (!n) {
      cerrarFicha();
      // Puede ser una noticia que ya no está en portada: se pide sola al servidor
      if (/^[a-z0-9-]+$/.test(id) && estado.datos && !(id in estado.sueltas)) {
        estado.sueltas[id] = null;
        fetch(`/api/noticias/${id}`).then((r) => (r.ok ? r.json() : null)).then((x) => {
          if (!x) return;
          estado.sueltas[id] = x;
          if (decodeURIComponent(location.hash.slice(1)) === id) abrirDesdeHash();
        }).catch(() => {});
      }
      return;
    }
    if (menu.open) menu.close();
    contarLectura(n.id);
    if (!abiertas.has(n.id)) sumarInteres(n, 2);
    marcarLeida(n);
    abiertas.add(n.id);
    medir('lectura', n.id);
    ficha.classList.remove('saliendo');
    fichaCuerpo.innerHTML = fichaHTML(n);
    if (!ficha.open) {
      ficha.showModal();
      ficha.classList.toggle('sin-anillo', !conTeclado);
      ficha.querySelector('.cerrar').focus({ focusVisible: conTeclado });
    }
    ficha.scrollTop = 0;
    if (fichaCuerpo.querySelector('#comentarios')) cargarComentarios(n.id);
  }
  function abrir(id) {
    if (location.hash === `#${id}`) abrirDesdeHash();
    else location.hash = id;
  }
  function quitarHash() {
    if (!location.hash) return;
    try { history.replaceState(null, '', location.pathname + location.search); }
    catch (e) { location.hash = ''; }
  }

  function guardar(id, boton) {
    if (estado.guardadas.has(id)) estado.guardadas.delete(id);
    else { estado.guardadas.add(id); sumarInteres(buscar(id), 3); }
    escribir('pulso-guardadas', JSON.stringify([...estado.guardadas]));
    const g = estado.guardadas.has(id);
    if (estado.lector) sincronizarGuardadas(g ? { anadir: [id] } : { quitar: [id] });
    // Actualiza todos los botones de esa noticia (tarjeta y ficha) sin repintar la página
    document.querySelectorAll(`[data-guardar="${CSS.escape(id)}"]`).forEach((b) => {
      b.setAttribute('aria-pressed', g);
      if ('icono' in b.dataset) b.setAttribute('aria-label', g ? 'Guardada' : 'Guardar');
      else b.innerHTML = `${ICONO_GUARDAR}<span>${g ? 'Guardada' : 'Guardar'}</span>`;
    });
    // Pequeño "pop" en el botón que se ha pulsado
    boton?.classList.remove('pop');
    void boton?.offsetWidth;
    if (g) boton?.classList.add('pop');
    pintarChips(false);
    avisar(g ? (estado.lector ? 'Guardada en tu cuenta' : 'Guardada en este dispositivo') : 'Quitada de guardadas');
  }

  // ---------- Estadísticas (sin cookies) ----------
  // Avisa al servidor de una entrada, una lectura o un compartir. Solo suma contadores del día:
  // no guarda nada en tu navegador ni quién eres. Cada noticia cuenta una vez por visita.
  const medidas = new Set();
  function medir(tipo, id) {
    if (navigator.webdriver || location.hostname !== 'pulso.com.es') return;
    if (tipo === 'lectura') { if (medidas.has(id)) return; medidas.add(id); }
    const datos = { tipo, id };
    if (tipo === 'pagina') {
      datos.origen = origenVisita();
      datos.disp = matchMedia('(pointer: coarse)').matches ? 'movil' : 'ordenador';
    }
    try { navigator.sendBeacon('/api/visita', JSON.stringify(datos)); } catch (e) { /* no es imprescindible */ }
  }
  // De dónde llega: ?ref= en los enlaces que publicamos nosotros, o la página anterior
  function origenVisita() {
    const params = new URLSearchParams(location.search);
    const ref = params.get('ref');
    if (ref) {
      params.delete('ref');
      const resto = params.toString();
      try { history.replaceState(null, '', location.pathname + (resto ? `?${resto}` : '') + location.hash); } catch (e) {}
      return { bsky: 'bluesky', x: 'x' }[ref] || clasificar(ref);
    }
    let host = '';
    try { host = new URL(document.referrer).hostname; } catch (e) { return 'directo'; }
    return clasificar(host);
  }
  function clasificar(host) {
    host = host.replace(/^www\./, '');
    if (!host || /(^|\.)pulso(medio)?\.(com\.)?es$/.test(host)) return 'directo';
    const conocidos = [['bluesky', /bsky\.app|bsky\.social/], ['x', /^(t\.co|x\.com|twitter\.com)$/], ['google', /google\./],
      ['instagram', /instagram\./], ['tiktok', /tiktok\./], ['whatsapp', /whatsapp\./], ['facebook', /facebook\.|fb\./], ['telegram', /t\.me|telegram\./]];
    return (conocidos.find(([, re]) => re.test(host)) || ['otros'])[0];
  }

  async function compartir(id) {
    const n = buscar(id);
    if (!n) return;
    medir('compartir', id);
    sumarInteres(n, 3);
    // /n/<id>: la tarjeta del enlace en WhatsApp, X o Bluesky sale con el titular y la foto de la noticia
    const url = `${location.origin}/n/${encodeURIComponent(id)}`;
    // En el móvil abre el menú nativo de compartir (WhatsApp, Instagram…)
    if (navigator.share) {
      try { await navigator.share({ title: n.titular, text: n.titular, url }); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    // Si no hay menú nativo, copia el enlace
    try { await navigator.clipboard.writeText(url); avisar('Enlace copiado'); }
    catch (e) { avisar('No se ha podido copiar. Copia la dirección del navegador.'); }
  }

  // «Historia»: una imagen vertical 1080×1920 de la noticia, con la identidad de pulso, para subirla
  // a Instagram, TikTok o el estado de WhatsApp. Se dibuja aquí mismo (canvas): no sale nada del móvil
  // hasta que el lector elige dónde compartirla.
  async function compartirHistoria(id, boton) {
    const n = buscar(id);
    if (!n) return;
    medir('compartir', id);
    sumarInteres(n, 3);
    if (boton) boton.disabled = true;
    try {
      await document.fonts.load('850 100px Archivo').catch(() => {});
      const c = cat(n);
      const prueba = document.createElement('i'); prueba.dataset.cat = c; document.body.appendChild(prueba);
      const color = getComputedStyle(prueba).getPropertyValue('--c').trim() || '#FFD400'; prueba.remove();
      const W = 1080, H = 1920, M = 96;
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const x = cv.getContext('2d');
      x.fillStyle = color; x.fillRect(0, 0, W, H);
      const fuente = (peso, px) => `${peso} ${px}px Archivo, system-ui, sans-serif`;
      if ('fontStretch' in x) x.fontStretch = 'expanded';
      // Marca arriba: «pulso» con su punto amarillo sobre una pastilla oscura
      x.fillStyle = '#141414'; redondo(x, M, 200, 330, 110, 30); x.fill();
      x.font = fuente(900, 72); x.fillStyle = '#f3f3f0'; x.textBaseline = 'middle'; x.fillText('pulso', M + 36, 258);
      const anchoMarca = x.measureText('pulso').width;
      x.fillStyle = '#FFD400'; x.beginPath(); x.arc(M + 36 + anchoMarca + 16, 280, 12, 0, 7); x.fill();
      // Sección
      x.font = fuente(800, 40); const sec = CATS[c] || '';
      const anchoSec = x.measureText(sec).width + 48;
      x.fillStyle = '#141414'; redondo(x, M, 380, anchoSec, 70, 14); x.fill();
      x.fillStyle = color; x.fillText(sec, M + 24, 417);
      // Titular grande y entradilla
      x.fillStyle = '#141414'; x.textBaseline = 'alphabetic';
      let px = 104, lineas;
      do { x.font = fuente(900, px); lineas = partir(x, n.titular, W - 2 * M); px -= 6; } while (lineas.length > 7 && px > 60);
      let y = 580; const alto = px * 1.06;
      for (const l of lineas) { y += alto; x.fillText(l, M, y); }
      if (n.entradilla) {
        x.font = fuente(500, 42); y += 60;
        for (const l of partir(x, n.entradilla, W - 2 * M).slice(0, 6)) { y += 58; x.fillText(l, M, y); }
      }
      // Pie: dónde leerla entera
      // (por encima de los 300 px de abajo, donde Instagram pone la barra de responder)
      x.fillStyle = '#141414'; redondo(x, M, H - 480, W - 2 * M, 190, 40); x.fill();
      x.fillStyle = '#f3f3f0'; x.font = fuente(800, 46); x.fillText('Léela entera, con fuentes, en', M + 48, H - 395);
      x.fillStyle = '#FFD400'; x.font = fuente(900, 58); x.fillText('pulso.com.es', M + 48, H - 325);
      const blob = await new Promise((ok) => cv.toBlob(ok, 'image/png'));
      const archivo = new File([blob], `pulso-${id}.png`, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
        try { await navigator.share({ files: [archivo], title: n.titular, text: `${n.titular} ${location.origin}/n/${id}` }); }
        catch (e) { if (e.name !== 'AbortError') throw e; }
      } else {
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = archivo.name;
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        avisar('Imagen descargada: súbela a tu historia');
      }
    } catch (e) {
      avisar('No se ha podido crear la imagen. Prueba otra vez.');
    } finally { if (boton) boton.disabled = false; }
  }
  function redondo(x, l, t, w, h, r) {
    x.beginPath(); x.moveTo(l + r, t); x.arcTo(l + w, t, l + w, t + h, r); x.arcTo(l + w, t + h, l, t + h, r);
    x.arcTo(l, t + h, l, t, r); x.arcTo(l, t, l + w, t, r); x.closePath();
  }
  function partir(x, texto, ancho) {
    const lineas = []; let l = '';
    for (const p of String(texto).split(/\s+/)) {
      const prueba = l ? `${l} ${p}` : p;
      if (x.measureText(prueba).width > ancho && l) { lineas.push(l); l = p; } else l = prueba;
    }
    if (l) lineas.push(l);
    return lineas;
  }

  // «Escuchar»: el navegador lee en voz alta el resumen del momento o una noticia (Web Speech, sin
  // enviar nada a ningún servidor). Útil para ir en el bus, con las manos ocupadas o con poca vista.
  let hablando = null;
  function pararVoz() {
    try { speechSynthesis.cancel(); } catch (e) { /* nada */ }
    hablando = null;
    document.querySelectorAll('[data-escuchar][aria-pressed=true]').forEach((b) => {
      b.setAttribute('aria-pressed', 'false'); b.querySelector('span').textContent = 'Escuchar';
    });
  }
  function vozEspanola() {
    const voces = speechSynthesis.getVoices();
    return voces.find((v) => v.lang === 'es-ES' && /natural|premium|enhanced|google/i.test(v.name))
      || voces.find((v) => v.lang === 'es-ES') || voces.find((v) => /^es/.test(v.lang)) || null;
  }
  function escuchar(que, boton) {
    if (hablando === que) { pararVoz(); return; }
    pararVoz();
    let partes;
    if (que === 'momento') {
      const m = estado.datos?.momentos?.[estado.momento];
      const puntos = (m?.puntos || []).map((p) => p.texto);
      const lista = puntos.length ? puntos : (estado.datos?.noticias || []).slice(0, 3).map((n) => n.titular);
      partes = [`${m?.titulo || 'Lo que tienes que saber'}.`, ...lista, 'Esto es pulso. Ahora el que sabe eres tú.'];
    } else {
      const n = buscar(que);
      if (!n) return;
      sumarInteres(n, 1); marcarLeida(n);
      partes = [n.titular + '.', n.entradilla, ...(n.puntos || []).map((p) => (typeof p === 'string' ? p : p.texto)),
        n.porque ? `Por qué te importa: ${n.porque}` : ''];
      medir('lectura', n.id);
    }
    const voz = vozEspanola();
    hablando = que;
    boton?.setAttribute('aria-pressed', 'true');
    const et = boton?.querySelector('span'); if (et) et.textContent = 'Parar';
    partes.filter(Boolean).forEach((t, i, todas) => {
      const u = new SpeechSynthesisUtterance(String(t).replace(/\s+/g, ' '));
      u.lang = 'es-ES'; if (voz) u.voice = voz; u.rate = 1.04;
      if (i === todas.length - 1) u.onend = () => { if (hablando === que) pararVoz(); };
      speechSynthesis.speak(u);
    });
  }
  // Si se cierra la ficha o se cambia de página, se calla
  addEventListener('pagehide', pararVoz);

  let temporizador;
  function avisar(texto, accion) {
    aviso.innerHTML = `<span>${esc(texto)}</span>${accion ? `<button type="button" data-actualizar>${esc(accion)}</button>` : ''}`;
    aviso.classList.add('ver');
    clearTimeout(temporizador);
    if (!accion) temporizador = setTimeout(() => aviso.classList.remove('ver'), 2400);
  }

  // donde: 'buscar' pone el cursor en el buscador; 'lectura' baja hasta las preferencias
  function abrirMenu(donde) {
    $('#menu-cuerpo').innerHTML = menuHTML();
    menu.showModal();
    // El anillo de foco solo se ve si se abrió con el teclado (con el dedo o el ratón molesta)
    const anillo = { focusVisible: conTeclado };
    menu.classList.toggle('sin-anillo', !conTeclado);
    if (donde === 'buscar') $('#buscar').focus();
    else if (donde === 'lectura') {
      const l = $('#lectura');
      l.scrollIntoView({ block: 'center' });
      l.querySelector('button[aria-pressed=true]')?.focus(anillo);
    } else menu.querySelector('.cerrar').focus(anillo);
  }
  // El buscador filtra mientras escribes
  menu.addEventListener('input', (e) => { if (e.target.id === 'buscar') buscarNoticias(e.target.value); });
  // Cerrar la ficha con su animación de salida (baja y se desvanece)
  // «velocidad» (px/ms) llega cuando se cierra arrastrando con el dedo: la hoja sigue el impulso del gesto
  function cerrarFicha(velocidad = 0) {
    if (!ficha.open || ficha.classList.contains('saliendo')) return;
    if (hablando && hablando !== 'momento') pararVoz();
    const fin = () => {
      ficha.classList.remove('saliendo', 'soltada');
      ficha.style.translate = ''; ficha.style.transition = ''; document.documentElement.style.removeProperty('--tirado');
      ficha.close();
    };
    if (pocoMovimiento) { fin(); return; }
    if (ficha.style.translate && hojaMovil.matches) {
      // Viene de un arrastre: sigue bajando desde donde la soltaste, más deprisa cuanto más fuerte el tirón
      const y = parseFloat(ficha.style.translate.split(' ')[1]) || 0;
      const resto = Math.max(ficha.offsetHeight - y, 0);
      const ms = Math.round(Math.min(Math.max(resto / Math.max(velocidad, 1.2), 160), 340));
      ficha.classList.add('saliendo', 'soltada');
      ficha.style.transition = `translate ${ms}ms cubic-bezier(.2, .75, .35, 1)`;
      ficha.style.translate = '0 100%';
      document.documentElement.style.setProperty('--tirado', '1');
      setTimeout(fin, ms);
      return;
    }
    ficha.classList.add('saliendo');
    setTimeout(fin, 250);
  }
  // Cerrar el menú con su animación de salida
  function cerrarMenu() {
    if (!menu.open) return;
    if (pocoMovimiento) { menu.close(); return; }
    menu.classList.add('saliendo');
    setTimeout(() => { menu.classList.remove('saliendo'); menu.style.translate = ''; menu.close(); }, 300);
  }

  function ponerModo(m) {
    estado.modo = m;
    escribirSesion('pulso-modo', m);
    cambiar(pintar);
  }

  // Deslizar con el dedo para cerrar: el menú hacia la izquierda, la ficha (en el móvil) hacia abajo.
  // El panel sigue al dedo; si lo sueltas lejos o con impulso se cierra, si no vuelve a su sitio.
  // Velocidad del final del gesto (px/ms), con las posiciones de los últimos ~100 ms: lo que cuenta es el tirón
  // al soltar, no la media de todo el gesto (si no, un arranque lento seguido de un golpe fuerte no cierra).
  function velocidadFinal(muestras) {
    const b = muestras[muestras.length - 1];
    const a = muestras.find((m) => b.t - m.t <= 100) || muestras[0];
    return (b.v - a.v) / Math.max(b.t - a.t, 1);
  }
  function arrastrable(panel, eje, cerrar) {
    let x0 = null; let y0 = 0; let d = 0; let decidido = false; let muestras = [];
    panel.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      x0 = e.clientX; y0 = e.clientY; d = 0; decidido = false; muestras = [{ v: 0, t: e.timeStamp }];
    });
    panel.addEventListener('pointermove', (e) => {
      if (x0 === null) return;
      const dx = e.clientX - x0;
      const dy = e.clientY - y0;
      // Esperamos a que el gesto tenga una dirección clara (8 px).
      // Si va en el otro eje (p. ej. hacer scroll en el menú), no lo tocamos.
      if (!decidido) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        const enSuEje = eje === 'x' ? Math.abs(dx) > Math.abs(dy) : Math.abs(dy) > Math.abs(dx);
        if (!enSuEje) { x0 = null; return; }
        decidido = true;
      }
      // Hacia fuera sigue al dedo; hacia dentro ofrece resistencia, como en iOS
      const mov = eje === 'x' ? -dx : dy;
      d = mov >= 0 ? mov : -Math.sqrt(-mov) * 2;
      muestras.push({ v: mov, t: e.timeStamp });
      if (muestras.length > 12) muestras.shift();
      panel.style.transition = 'none';
      panel.style.translate = eje === 'x' ? `${-d}px 0` : `0 ${d}px`;
    });
    const soltar = () => {
      if (x0 === null) return;
      x0 = null;
      panel.style.transition = '';
      if (!decidido) return;
      const v = velocidadFinal(muestras);
      if (d > 90 || (d > 12 && v > 0.4)) cerrar();
      else panel.style.translate = '';
    };
    panel.addEventListener('pointerup', soltar);
    panel.addEventListener('pointercancel', soltar);
  }
  arrastrable(menu, 'x', () => cerrarMenu());

  // La ficha en el móvil es una hoja como las de iOS: se baja con el dedo desde la barra de arriba o desde
  // cualquier punto si el texto ya está arriba del todo. Sigue al dedo, el fondo se aclara a la vez y, al
  // soltar, un tirón rápido basta para cerrarla; si no, vuelve a su sitio. Hacia arriba ofrece resistencia.
  // Va con eventos táctiles (no «pointer») porque hay que decidir en el primer movimiento si es arrastre o
  // scroll: después, Safari ya no deja frenar el scroll.
  (function hojaArrastrable(hoja) {
    let y0 = null; let x0 = 0; let d = 0; let arrastrando = false; let muestras = [];
    hoja.addEventListener('touchstart', (e) => {
      y0 = null;
      if (!hojaMovil.matches || e.touches.length > 1 || hoja.classList.contains('saliendo')) return;
      if (e.target.closest('input, textarea, select, [data-sin-arrastre]')) return;
      if (!e.target.closest('.f-tapa') && hoja.scrollTop > 0) return;
      const t = e.touches[0];
      y0 = t.clientY; x0 = t.clientX; d = 0; arrastrando = false;
      muestras = [{ v: 0, t: e.timeStamp }];
    }, { passive: true });
    hoja.addEventListener('touchmove', (e) => {
      if (y0 === null) return;
      const t = e.touches[0];
      const dy = t.clientY - y0;
      const dx = t.clientX - x0;
      if (!arrastrando) {
        // Primer movimiento: hacia abajo y más vertical que horizontal → arrastre; si no, scroll normal
        if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) { y0 = null; return; }
        arrastrando = true;
        hoja.classList.add('arrastrada');
      }
      e.preventDefault();
      d = dy >= 0 ? dy : -Math.sqrt(-dy) * 2;
      hoja.style.translate = `0 ${d}px`;
      document.documentElement.style.setProperty('--tirado', Math.min(Math.max(d, 0) / hoja.offsetHeight, 1).toFixed(3));
      muestras.push({ v: dy, t: e.timeStamp });
      if (muestras.length > 12) muestras.shift();
    }, { passive: false });
    const soltar = () => {
      if (y0 === null) return;
      y0 = null;
      if (!arrastrando) return;
      hoja.classList.remove('arrastrada');
      const v = velocidadFinal(muestras);
      if (d > hoja.offsetHeight * 0.3 || (d > 12 && v > 0.4)) cerrarFicha(v);
      else { hoja.style.translate = ''; document.documentElement.style.removeProperty('--tirado'); }
    };
    hoja.addEventListener('touchend', soltar);
    hoja.addEventListener('touchcancel', soltar);
  })(ficha);

  // ¿El lector está usando el teclado? (para decidir si mostramos el anillo de foco al abrir paneles)
  let conTeclado = false;
  addEventListener('keydown', () => {
    conTeclado = true;
    menu.classList.remove('sin-anillo');
    ficha.classList.remove('sin-anillo');
  }, true);
  addEventListener('pointerdown', () => { conTeclado = false; }, true);

  // ---------- 9. Eventos (uno solo para toda la página) ----------

  // El formulario del boletín
  document.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-boletin]');
    if (!f) return;
    e.preventDefault();
    apuntarBoletin(f);
  });

  // El selector de ciudad del tiempo
  document.addEventListener('change', (e) => {
    const s = e.target.closest('[data-tiempo-ciudad]');
    if (!s) return;
    if (s.value === 'gps') return usarUbicacion();
    const c = CIUDADES.find(([n]) => n === s.value);
    if (c) ponerLugar({ tipo: 'ciudad', nombre: c[0], lat: c[1], lon: c[2] });
  });

  document.addEventListener('click', (e) => {
    const t = e.target.closest('button, a');
    if (!t) return;
    const d = t.dataset;
    // Los titulares enlazan a la página propia de cada noticia (/noticia/<id>): así Google los sigue
    // y con Cmd/Ctrl+clic se abren aparte. Con un clic normal, la noticia se abre aquí, en la ficha.
    const ruta = t.tagName === 'A' && t.getAttribute('href')?.match(/^\/noticia\/([a-z0-9-]+)$/);
    if (ruta && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      location.hash = ruta[1];
      return;
    }

    if ('tiempoGps' in d) {
      usarUbicacion();
    } else if ('irRecuento' in d) {
      abrir(RESULTADOS);
    } else if ('pacto' in d) {
      if (estado.pacto.has(d.pacto)) estado.pacto.delete(d.pacto); else estado.pacto.add(d.pacto);
      marcarPacto();
    } else if ('pactoLimpiar' in d) {
      estado.pacto.clear();
      marcarPacto();
    } else if ('configCookies' in d) {
      // Si el aviso de Google está cargado, se abre aquí mismo; si no, se va a la página de cookies
      if (window.googlefc?.callbackQueue) {
        e.preventDefault();
        window.googlefc.callbackQueue.push(window.googlefc.showRevocationMessage);
      }
    } else if (t.id === 'btn-flash' || t.id === 'btn-lista') {
      ponerModo(t.id === 'btn-flash' ? 'flash' : 'lista');
    } else if (d.ponerModo) {
      cerrarMenu();
      ponerModo(d.ponerModo);
    } else if (t.id === 'btn-menu') {
      abrirMenu();
    } else if (d.abrirMenu) {
      abrirMenu(d.abrirMenu);
    } else if (d.tema && t.tagName === 'BUTTON') {
      ponerPref('tema', d.tema);
    } else if (d.letra && t.tagName === 'BUTTON') {
      ponerPref('letra', d.letra);
    } else if (d.idioma && t.tagName === 'BUTTON') {
      if (d.idioma !== idiomaGuardado()) ponerIdioma(d.idioma);
    } else if ('saltar' in d) {
      e.preventDefault();
      main.focus();
    } else if ('cerrarMenu' in d) {
      cerrarMenu();
    } else if (d.filtro) {
      if (menu.open) cerrarMenu();
      if (ficha.open) cerrarFicha();
      estado.cat = d.filtro; estado.verLeidas = false;
      cambiar(pintar);
      if (d.filtro === 'guardadas') traerGuardadas();
    } else if (d.momento) {
      estado.momento = d.momento;
      pintarMomentos();
    } else if (d.ir) {
      const slide = document.getElementById(`s-${d.ir}`);
      if (estado.modo === 'flash' && slide) slide.scrollIntoView({ behavior: suave });
      else abrir(d.ir);
    } else if (d.abrir) {
      abrir(d.abrir);
    } else if (d.cuentaModo) {
      const actual = $('#form-cuenta')?.dataset.modo;
      fichaCuerpo.innerHTML = cuentaLectorHTML($('#form-cuenta')?.dataset.volver, d.cuentaModo === 'otra' ? actual : d.cuentaModo);
      $('#cuenta-email')?.focus();
    } else if ('cuenta' in d) {
      abrirCuenta(d.cuenta, d.modo);
    } else if ('salir' in d) {
      salirCuenta();
    } else if ('borrarCuenta' in d) {
      borrarCuenta();
    } else if (d.comentar) {
      irAComentarios(d.comentar);
    } else if (d.borrarCom) {
      borrarComentario(d.borrarCom);
    } else if (d.denunciar) {
      denunciarComentario(d.denunciar, t);
    } else if (d.guardar) {
      guardar(d.guardar, t);
    } else if (d.compartir) {
      compartir(d.compartir);
    } else if ('verLeidas' in d) {
      estado.verLeidas = true; pintar();
      if (estado.modo === 'flash') main.querySelector(`#s-${CSS.escape(estado.yaLeidas[0]?.id || '')}`)?.scrollIntoView({ behavior: suave });
    } else if (d.algoritmo) {
      const aj = ajusteAlgoritmo(); aj[d.algoritmo] = !aj[d.algoritmo];
      escribir(AJUSTE_K, JSON.stringify(aj)); t.setAttribute('aria-pressed', aj[d.algoritmo]);
      estado.verLeidas = false; pintar();
    } else if ('olvidarGustos' in d) {
      try { localStorage.removeItem(PERFIL_K); localStorage.removeItem(LEIDAS_K); } catch (e) { /* nada */ }
      $('#menu-cuerpo').innerHTML = menuHTML(); estado.verLeidas = false; pintar();
      avisar('Listo: tu portada vuelve a empezar de cero');
    } else if (d.escuchar) {
      escuchar(d.escuchar, t);
    } else if (d.historia) {
      compartirHistoria(d.historia, t);
    } else if ('cerrar' in d) {
      cerrarFicha();
    } else if ('arriba' in d) {
      main.scrollTo({ top: 0, behavior: suave });
    } else if ('alDia' in d) {
      if (estado.cat !== 'todo') { estado.cat = 'todo'; cambiar(pintar); } else main.scrollTo({ top: 0, behavior: suave });
      ultimaComprobacion = Date.now();
      comprobarNovedades(true);
    } else if ('actualizar' in d) {
      aviso.classList.remove('ver');
      cargar().then(() => { if (estado.datos?.ultimaHora && estado.cat === 'todo') main.scrollTo({ top: 0, behavior: suave }); });
    } else if ('reintentar' in d) {
      cargar();
    } else if (t.id === 'logo') {
      e.preventDefault();
      logo.saludar();
      if (estado.cat !== 'todo') { estado.cat = 'todo'; cambiar(pintar); }
      else main.scrollTo({ top: 0, behavior: suave });
    }
  });

  // Tocar fuera de la ficha o del menú los cierra
  ficha.addEventListener('click', (e) => { if (e.target === ficha) cerrarFicha(); });
  ficha.addEventListener('cancel', (e) => { e.preventDefault(); cerrarFicha(); });
  menu.addEventListener('click', (e) => { if (e.target === menu) cerrarMenu(); });
  menu.addEventListener('cancel', (e) => { e.preventDefault(); cerrarMenu(); });
  ficha.addEventListener('close', quitarHash);
  addEventListener('hashchange', abrirDesdeHash);

  // Teclado en el ordenador: flechas o j/k pasan de tarjeta en el modo Flash
  document.addEventListener('keydown', (e) => {
    if (estado.modo !== 'flash' || ficha.open || menu.open || e.target.closest('input, textarea')) return;
    const abajo = ['ArrowDown', 'PageDown', 'j'].includes(e.key);
    const arriba = ['ArrowUp', 'PageUp', 'k'].includes(e.key);
    if (!abajo && !arriba) return;
    e.preventDefault();
    const alto = main.querySelector('.slide')?.offsetHeight || main.clientHeight;
    main.scrollBy({ top: (abajo ? 1 : -1) * alto, behavior: suave });
  });

  // ---------- 10. Cargar datos ----------

  // Primero el servidor; si no responde (abierta en local o en GitHub Pages), el archivo
  async function pedirNoticias() {
    for (const url of ['/api/noticias', 'data/noticias.json']) {
      try {
        const r = await fetch(url, { cache: 'no-store' });
        if (r.ok && (r.headers.get('Content-Type') || '').includes('json')) {
          const d = await r.json();
          // Los resultados del 29N se retiraron el 6 de diciembre: aunque el servidor aún los mande
          // (bloque «Recuento» encendido en el panel), la web ya no los enseña en ningún sitio.
          d.recuento = null;
          return d;
        }
      } catch (e) { /* probamos la siguiente */ }
    }
    throw new Error('No hay noticias');
  }

  async function cargar() {
    try {
      const primera = !estado.datos;
      const antes = new Set((estado.datos?.noticias || []).map((n) => n.id + (n.actualizada || '')));
      estado.datos = await pedirNoticias();
      // Lo que no estaba (o se ha actualizado) desde la última carga sale el primero
      if (!primera) estado.primero = new Set(estado.datos.noticias.filter((n) => !antes.has(n.id + (n.actualizada || ''))).map((n) => n.id));
      pintar();
      // Primera carga: la página entra en una secuencia escalonada (una sola vez)
      if (primera && !pocoMovimiento) {
        main.classList.add('entrada');
        setTimeout(() => main.classList.remove('entrada'), 1000);
      }
      abrirDesdeHash();
      // Cuando termina de llegar la tipografía, los textos cambian de tamaño: reajustamos
      document.fonts?.ready.then(() => {
        medirCabecera();
        if (estado.modo === 'flash') ajustarCartas();
        encajarPalabras();
        moverIndicador(false);
      });
    } catch (err) {
      main.className = '';
      main.innerHTML = `<div class="lista"><div class="vacio-txt" style="padding:0">
        <p><b>No se han podido cargar las noticias.</b></p>
        <p>Si has abierto el archivo con doble clic, el navegador no deja leer el JSON. Ábrelo con un servidor local: en Terminal, entra en la carpeta del proyecto y escribe <code>python3 -m http.server</code>, luego visita <code>http://localhost:8000</code>.</p>
        <p style="margin-top:12px"><button type="button" class="btn" data-reintentar>Reintentar</button></p>
      </div></div>`;
    }
  }

  // Cada 5 minutos comprueba si el agente ha subido noticias nuevas.
  // No repinta solo (perderías por dónde ibas): te avisa y tú decides.
  // Excepción: la «Última hora» sí se cambia sola (resultados que van llegando), sin mover la página.
  async function comprobarNovedades(manual = false) {
    if (document.hidden || !estado.datos) return;
    try {
      const nuevo = await pedirNoticias();
      const antes = JSON.stringify(estado.datos.ultimaHora || null);
      const cambiaUH = JSON.stringify(nuevo.ultimaHora || null) !== antes;
      // Lo que hace falta repintar: noticias nuevas o actualizadas (la última hora va aparte)
      const firma = (d) => (d.noticias || []).map((n) => n.id + (n.actualizada || '')).join() + JSON.stringify(d.momentos || null);
      const cambiaResto = firma(nuevo) !== firma(estado.datos) || (!cambiaUH && nuevo.actualizado !== estado.datos.actualizado);
      // Recuento: se cambia solo, sin avisar (o se avisa si acaba de empezar)
      if (JSON.stringify(nuevo.recuento || null) !== JSON.stringify(estado.datos.recuento || null)) {
        const habiaR = !!document.querySelector('[data-recuento]');
        estado.datos.recuento = nuevo.recuento;
        if (habiaR && nuevo.recuento?.activo) actualizarRecuento();
        else if (nuevo.recuento?.activo) avisar('Recuento del 29N en directo', 'Ver');
      }
      if (cambiaUH) {
        const habia = !!estado.datos.ultimaHora;
        estado.datos.ultimaHora = nuevo.ultimaHora;
        // Si ya se veía, se cambia solo su contenido; si es nueva (o se ha quitado), te avisamos
        const cajas = document.querySelectorAll('.ultima-hora');
        if (habia && nuevo.ultimaHora && cajas.length) {
          const tmp = document.createElement('div');
          tmp.innerHTML = ultimaHoraHTML(estado.modo === 'flash');
          const nueva = tmp.querySelector('.ultima-hora');
          cajas.forEach((c) => { c.innerHTML = nueva.innerHTML; c.classList.remove('uh-cambia'); void c.offsetWidth; c.classList.add('uh-cambia'); });
        } else if (nuevo.ultimaHora) {
          avisar('Última hora', 'Ver');
          return;
        }
      }
      if (cambiaResto) {
        const ya = new Set(estado.datos.noticias.map((n) => n.id));
        const k = nuevo.noticias.filter((n) => !ya.has(n.id)).length;
        avisar(k ? `${k} ${k === 1 ? 'noticia nueva' : 'noticias nuevas'}` : 'Hay noticias actualizadas', 'Ver');
      } else {
        estado.datos.actualizado = nuevo.actualizado;
        if (manual) avisar('Ya estás al día');
      }
    } catch (e) { /* sin conexión: ya lo intentaremos luego */ }
  }
  // Con una última hora activa se mira cada 2 minutos; si no, cada 5.
  // (Más a menudo gastaría mucho del límite diario de peticiones de Cloudflare en una noche con mucha gente.)
  let ultimaComprobacion = Date.now();
  setInterval(() => {
    // «Actualizado hace 12 min» de la cabecera: se pone al día cada minuto
    const p = $('#cuenta');
    if (p?.classList.contains('cuenta-vivo') && !cuenta()) p.innerHTML = vivoHTML();
    const cada = estado.datos?.ultimaHora || estado.datos?.recuento?.activo ? 2 * 60 * 1000 : CADA_CUANTO;
    if (Date.now() - ultimaComprobacion < cada - 1000) return;
    ultimaComprobacion = Date.now();
    comprobarNovedades();
  }, 60 * 1000);

  // ---------- 10 ter. Deslizar a los lados en Flash: cambiar de sección ----------
  // Dedo hacia la izquierda → la sección siguiente; hacia la derecha → la anterior.
  // En la Portada (la primera), hacia la derecha abre el menú, que vive a la izquierda.
  // La página sigue al dedo y, al soltar, sale por ese lado y la nueva entra por el otro.
  // Es un atajo: lo mismo se hace tocando la barra de secciones o el botón del menú.
  const ordenSecciones = () => ['todo', ...presentes(), 'guardadas'];
  let lado = null; // { x, y, eje: null | 'x' | 'y', dx, t }
  const UMBRAL = 70;
  main.addEventListener('touchstart', (e) => {
    lado = null;
    if (estado.modo !== 'flash' || e.touches.length > 1 || ficha.open || menu.open || recargando) return;
    const t = e.touches[0];
    // Desde el mismo borde izquierdo, Safari hace «atrás»: no lo pisamos
    if (t.clientX < 24 || e.target.closest('.rc-partidos, .tabs, input, textarea')) return;
    lado = { x: t.clientX, y: t.clientY, eje: null, dx: 0, t: Date.now() };
  }, { passive: true });
  main.addEventListener('touchmove', (e) => {
    if (!lado) return;
    const t = e.touches[0];
    const dx = t.clientX - lado.x, dy = t.clientY - lado.y;
    if (!lado.eje) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      lado.eje = Math.abs(dx) > Math.abs(dy) * 1.3 ? 'x' : 'y';
      if (lado.eje === 'x') { tirarDesde = null; tirar.style.cssText = ''; main.classList.add('arrastrando'); }
    }
    if (lado.eje !== 'x') return;
    const lista = ordenSecciones();
    const i = lista.indexOf(estado.cat);
    // Al final de la lista (sin más secciones), cuesta más: se nota que no hay nada detrás
    const tope = (dx < 0 && i === lista.length - 1);
    lado.dx = tope ? dx * 0.25 : dx;
    const w = innerWidth;
    main.style.transform = `translateX(${lado.dx}px) rotate(${lado.dx / w * 2.5}deg)`;
    main.style.opacity = String(1 - Math.min(0.35, Math.abs(lado.dx) / w * 0.5));
  }, { passive: true });
  function soltarLado() {
    if (!lado || lado.eje !== 'x') { lado = null; return; }
    const { dx, t } = lado;
    lado = null;
    const rapido = Math.abs(dx) / Math.max(1, Date.now() - t) > 0.5 && Math.abs(dx) > 30;
    const lista = ordenSecciones();
    const i = lista.indexOf(estado.cat);
    const destino = dx < 0 ? lista[i + 1] : lista[i - 1];
    const volver = () => {
      main.style.transition = 'transform 0.35s var(--muelle), opacity 0.25s';
      main.style.transform = '';
      main.style.opacity = '';
      setTimeout(() => { main.style.transition = ''; main.classList.remove('arrastrando'); }, 360);
    };
    if (!(Math.abs(dx) > UMBRAL || rapido)) return volver();
    if (dx > 0 && i <= 0) { volver(); abrirMenu(); return; }
    if (!destino) return volver();
    // Sale por el lado del dedo…
    const sentido = dx < 0 ? -1 : 1;
    main.style.transition = 'transform 0.22s ease-in, opacity 0.22s';
    main.style.transform = `translateX(${sentido * innerWidth * 0.9}px) rotate(${sentido * 3}deg)`;
    main.style.opacity = '0';
    setTimeout(() => {
      estado.cat = destino;
      pintar();
      if (destino === 'guardadas') traerGuardadas();
      if (navigator.vibrate) try { navigator.vibrate(8); } catch (e) { /* nada */ }
      // …y la nueva entra por el otro con un pequeño rebote
      main.style.transition = 'none';
      main.style.transform = `translateX(${-sentido * innerWidth * 0.5}px) rotate(${-sentido * 2}deg)`;
      main.style.opacity = '0';
      void main.offsetWidth;
      main.style.transition = 'transform 0.45s var(--muelle), opacity 0.3s';
      main.style.transform = '';
      main.style.opacity = '';
      setTimeout(() => { main.style.transition = ''; main.classList.remove('arrastrando'); }, 460);
    }, 220);
  }
  main.addEventListener('touchend', soltarLado);
  main.addEventListener('touchcancel', () => { if (lado?.eje === 'x') { lado.dx = 0; soltarLado(); } else lado = null; });

  // ---------- 10 bis. Tirar hacia abajo para actualizar ----------
  // Arriba del todo, si arrastras el dedo hacia abajo aparece una flecha; al soltar pasada la
  // marca, se piden las noticias otra vez. (El navegador no lo hace solo porque la página
  // se desliza dentro de <main>, no en la ventana.)
  const tirar = document.createElement('div');
  tirar.className = 'tirar';
  tirar.setAttribute('aria-hidden', 'true');
  tirar.innerHTML = svg('<path d="M12 5v14M6 13l6 6 6-6"/>');
  document.body.append(tirar);
  const MARCA = 70;
  let tirarDesde = null;
  let tirado = 0;
  let recargando = false;
  main.addEventListener('touchstart', (e) => {
    if (recargando || main.scrollTop > 0 || e.touches.length > 1 || ficha.open || menu.open) { tirarDesde = null; return; }
    tirarDesde = e.touches[0].clientY;
    tirado = 0;
  }, { passive: true });
  main.addEventListener('touchmove', (e) => {
    if (tirarDesde == null) return;
    if (main.scrollTop > 0 || lado?.eje === 'x') { tirarDesde = null; tirar.style.cssText = ''; return; }
    tirado = Math.max(0, (e.touches[0].clientY - tirarDesde) * 0.5);
    if (!tirado) { tirar.style.cssText = ''; return; }
    const d = Math.min(tirado, MARCA * 1.4);
    tirar.style.opacity = Math.min(1, d / MARCA);
    tirar.style.translate = `-50% ${d}px`;
    tirar.style.rotate = tirado >= MARCA ? '180deg' : '0deg';
    tirar.classList.toggle('listo', tirado >= MARCA);
  }, { passive: true });
  main.addEventListener('touchend', async () => {
    if (tirarDesde == null) return;
    tirarDesde = null;
    if (tirado < MARCA) { tirar.style.cssText = ''; tirar.classList.remove('listo'); return; }
    recargando = true;
    tirar.classList.add('cargando');
    tirar.style.rotate = '';
    tirar.style.translate = `-50% ${MARCA}px`;
    const antes = estado.datos?.actualizado;
    await cargar();
    ultimaComprobacion = Date.now();
    aviso.classList.remove('ver');
    avisar(estado.datos?.actualizado !== antes ? 'Noticias actualizadas' : 'Ya estás al día');
    tirar.classList.remove('cargando', 'listo');
    tirar.style.cssText = '';
    recargando = false;
  });

  // ---------- 11. Idiomas (traductor de Google) ----------
  // pulso se escribe en castellano. Para leerlo en catalán, euskera o gallego usamos,
  // de momento, el traductor de Google. Su código solo se carga si alguien elige otro idioma
  // y acepta el aviso: hasta entonces Google no recibe nada.
  // Google recuerda el idioma con la cookie "googtrans" (/es/ca); nosotros, con "pulso-idioma".
  const IDIOMAS = { es: 'Castellano', ca: 'Català', eu: 'Euskara', gl: 'Galego' };
  const idiomaGuardado = () => (IDIOMAS[leer('pulso-idioma')] ? leer('pulso-idioma') : 'es');
  function borrarCookieTraductor() {
    const partes = location.hostname.split('.');
    const dominios = ['', location.hostname, `.${location.hostname}`];
    for (let i = 1; i < partes.length - 1; i++) dominios.push(`.${partes.slice(i).join('.')}`);
    for (const d of dominios) document.cookie = `googtrans=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${d ? `; domain=${d}` : ''}`;
  }
  function cargarTraductor() {
    if (window.google?.translate || document.getElementById('gt-script')) return;
    const caja = document.createElement('div');
    caja.id = 'gt-caja';
    caja.hidden = true;
    document.body.append(caja);
    window.iniciarTraductorPulso = () => new window.google.translate.TranslateElement(
      { pageLanguage: 'es', includedLanguages: 'ca,eu,gl', autoDisplay: false }, 'gt-caja');
    const sc = document.createElement('script');
    sc.id = 'gt-script';
    sc.src = 'https://translate.google.com/translate_a/element.js?cb=iniciarTraductorPulso';
    document.head.append(sc);
  }
  // Barra fina bajo la cabecera: avisa de que es una traducción y deja volver al original
  function barraTraduccion(idioma) {
    if (document.getElementById('barra-idioma')) return;
    const b = document.createElement('div');
    b.id = 'barra-idioma';
    b.className = 'barra-idioma notranslate';
    b.setAttribute('translate', 'no');
    const aviso = { ca: 'Traducció automàtica de Google', eu: 'Google-ren itzulpen automatikoa', gl: 'Tradución automática de Google' }[idioma];
    b.innerHTML = `<span lang="${idioma}">${aviso}</span>
      <button type="button" data-idioma="es">Ver en castellano</button>`;
    $('#top').append(b);
    requestAnimationFrame(() => medirCabecera());
  }
  function ponerIdioma(idioma, { preguntar = true } = {}) {
    if (!IDIOMAS[idioma]) return;
    if (idioma === 'es') {
      escribir('pulso-idioma', 'es');
      borrarCookieTraductor();
      const u = new URL(location.href);
      u.searchParams.delete('lang');
      location.replace(u.toString());
      return;
    }
    if (preguntar && leer('pulso-traductor') !== 'si' && !confirm(
      `Para leer pulso en ${IDIOMAS[idioma]} usamos el traductor de Google: el texto de la página se envía a Google, ` +
      'que lo traduce automáticamente y puede usar sus propias cookies. Las noticias originales están en castellano. ¿Seguimos?')) return;
    escribir('pulso-traductor', 'si');
    escribir('pulso-idioma', idioma);
    borrarCookieTraductor();
    document.cookie = `googtrans=/es/${idioma}; path=/; max-age=31536000; SameSite=Lax`;
    location.reload();
  }
  // Al entrar: ?lang=ca en la dirección (enlace compartido) o el idioma que elegiste otra vez
  (function arrancarIdioma() {
    const pedido = new URL(location.href).searchParams.get('lang');
    if (pedido && IDIOMAS[pedido] && pedido !== idiomaGuardado()) {
      if (pedido === 'es') { escribir('pulso-idioma', 'es'); borrarCookieTraductor(); return; }
      ponerIdioma(pedido);
      return;
    }
    const idioma = idiomaGuardado();
    if (idioma !== 'es' && leer('pulso-traductor') === 'si') {
      if (!document.cookie.includes(`googtrans=/es/${idioma}`)) document.cookie = `googtrans=/es/${idioma}; path=/; max-age=31536000; SameSite=Lax`;
      barraTraduccion(idioma);
      cargarTraductor();
    } else borrarCookieTraductor();
  })();

  // ---------- 13. Comentarios ----------
  // Los escriben lectores con cuenta y salen al momento. Se pueden denunciar (con 3 denuncias se
  // ocultan hasta que la redacción los revisa) y cada cual puede borrar los suyos.
  let comentariosAbiertos = null; // id de la noticia cuyos comentarios están pintados
  let irAComentariosDe = null;

  function irAComentarios(id) {
    sumarInteres(buscar(id), 1);
    const enFicha = ficha.open && decodeURIComponent(location.hash.slice(1)) === id;
    if (enFicha) { bajarAComentarios(); return; }
    irAComentariosDe = id;
    abrir(id);
  }
  function bajarAComentarios() {
    const sec = $('#comentarios');
    if (!sec) return;
    sec.scrollIntoView({ behavior: suave, block: 'start' });
  }
  const fechaCom = (ms) => hace(new Date(ms).toISOString());
  function comentarioHTML(c) {
    const acc = c.mio
      ? `<button type="button" class="enlace-txt" data-borrar-com="${c.id}">Borrar</button>`
      : estado.lector
        ? (c.denunciado ? '<span>Denunciado</span>' : `<button type="button" class="enlace-txt" data-denunciar="${c.id}">Denunciar</button>`)
        : '';
    return `<article class="com" id="com-${c.id}">
        <p class="com-cab"><b class="notranslate" translate="no">${esc(c.nombre)}</b><span>${esc(fechaCom(c.creado))}</span></p>
        <p class="com-txt">${esc(c.texto).replace(/\n/g, '<br>')}</p>
        ${acc ? `<p class="com-acc">${acc}</p>` : ''}
      </article>`;
  }
  function formComentarHTML(r, id) {
    if (!r.abiertos) return `<p class="com-aviso">${esc(r.motivo)}</p>`;
    if (!estado.lector) {
      return `<div class="com-aviso">
          <p>Para comentar necesitas una cuenta. Es gratis.</p>
          <p class="com-botones"><button type="button" class="btn lleno" data-cuenta="${esc(id)}" data-modo="entrar">Iniciar sesión</button>
          <button type="button" class="btn" data-cuenta="${esc(id)}" data-modo="crear">Crear cuenta</button></p>
        </div>`;
    }
    return `<form id="form-comentar" class="form-comentar" data-noticia="${esc(id)}" novalidate>
        ${r.nombre ? '' : `<label for="com-nombre">Tu nombre público</label>
          <input type="text" id="com-nombre" maxlength="30" autocomplete="nickname" placeholder="Cómo quieres que te vean (tu email nunca se enseña)">`}
        <label for="com-texto" class="oculto">Tu comentario</label>
        <textarea id="com-texto" maxlength="800" rows="3" placeholder="${r.nombre ? `Comenta como ${esc(r.nombre)}…` : '¿Qué opinas?'}"></textarea>
        <div class="com-pie"><span id="com-cuenta" class="com-cuenta">0/800</span><button type="submit" class="btn lleno">Publicar</button></div>
        <p class="com-normas">Con respeto: sin insultos, sin datos personales y sin spam. Lo que no cumpla, se borra.</p>
        <p id="com-msg" class="cuenta-msg" role="status" aria-live="polite"></p>
      </form>`;
  }
  async function cargarComentarios(id) {
    comentariosAbiertos = id;
    const sec = $('#comentarios');
    try {
      const r = await (await fetch(`/api/comentarios?noticia=${encodeURIComponent(id)}`, { credentials: 'same-origin' })).json();
      if (comentariosAbiertos !== id || !sec.isConnected) return;
      sec.querySelector('#com-titulo').textContent = r.comentarios.length ? `Comentarios (${r.comentarios.length})` : 'Comentarios';
      sec.querySelector('.com-cuerpo').innerHTML = formComentarHTML(r, id)
        + `<div class="com-lista">${r.comentarios.map(comentarioHTML).join('') || '<p class="com-vacio">Todavía no hay comentarios. Abre tú la conversación.</p>'}</div>`;
      ponerCuentaComentarios(id, r.comentarios.length);
    } catch (e) {
      sec.querySelector('.com-cuerpo').innerHTML = '<p class="com-vacio">No se han podido cargar los comentarios.</p>';
    }
    if (irAComentariosDe === id) {
      irAComentariosDe = null;
      bajarAComentarios();
      if (conTeclado) $('#com-texto')?.focus({ preventScroll: true });
    }
  }
  // Actualiza el número en los botones «Comentar» de esa noticia
  function ponerCuentaComentarios(id, k) {
    const n = buscar(id);
    if (n) n.comentarios = k;
    if (!n) return;
    document.querySelectorAll(`[data-comentar="${CSS.escape(id)}"]`).forEach((b) => {
      const solo = b.classList.contains('icono');
      b.outerHTML = botonComentar(n, solo);
    });
  }
  document.addEventListener('input', (e) => {
    if (e.target.id === 'com-texto') $('#com-cuenta').textContent = `${e.target.value.length}/800`;
  });
  document.addEventListener('submit', async (e) => {
    if (e.target.id !== 'form-comentar') return;
    e.preventDefault();
    const form = e.target;
    const id = form.dataset.noticia;
    const texto = $('#com-texto').value.trim();
    const nombre = $('#com-nombre')?.value.trim();
    const msg = $('#com-msg');
    if (texto.length < 2) { msg.textContent = 'Escribe algo antes de publicar.'; $('#com-texto').focus(); return; }
    if ($('#com-nombre') && (!nombre || nombre.length < 2)) { msg.textContent = 'Elige un nombre público (2 a 30 letras).'; $('#com-nombre').focus(); return; }
    const boton = form.querySelector('button[type=submit]');
    boton.disabled = true;
    msg.textContent = 'Publicando…';
    try {
      await pedirJSON('/api/lector/comentarios', 'POST', { noticia: id, texto, nombre });
      await cargarComentarios(id);
      avisar('Comentario publicado');
    } catch (err) { msg.textContent = err.message; boton.disabled = false; }
  });
  async function borrarComentario(cid) {
    if (!confirm('¿Borrar tu comentario?')) return;
    try {
      await pedirJSON(`/api/lector/comentarios/${cid}`, 'DELETE');
      if (comentariosAbiertos) await cargarComentarios(comentariosAbiertos);
      avisar('Comentario borrado');
    } catch (e) { avisar(e.message); }
  }
  async function denunciarComentario(cid, boton) {
    if (!confirm('¿Denunciar este comentario? La redacción lo revisará.')) return;
    try {
      await pedirJSON(`/api/lector/comentarios/${cid}`, 'POST', { denunciar: true });
      boton.outerHTML = '<span>Denunciado</span>';
      avisar('Gracias. Lo revisaremos');
    } catch (e) { avisar(e.message); }
  }

  // ---------- 12. Cuenta de lector y límite de lectura ----------
  // La cuenta es gratis y sin contraseña: se entra con un enlace que llega al email.
  // Sirve para guardar noticias en todos los dispositivos y leer sin límite.
  // Sin cuenta se pueden leer unas cuantas noticias completas cada semana (lo decide el ajuste
  // "lectura" del servidor: { gratis: 5, dias: 7 }; sin ajuste no hay límite). Los titulares
  // se ven siempre, y una noticia ya leída se puede volver a abrir.

  const pedirJSON = async (url, metodo = 'GET', cuerpo) => {
    const r = await fetch(url, {
      method: metodo,
      credentials: 'same-origin',
      headers: cuerpo ? { 'Content-Type': 'application/json' } : {},
      body: cuerpo ? JSON.stringify(cuerpo) : undefined
    });
    const datos = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(datos.error || 'No se ha podido conectar. Inténtalo de nuevo.');
    return datos;
  };

  // Límite: null si no hay
  const limite = () => {
    const l = estado.datos?.lectura;
    return l && l.gratis > 0 ? { gratis: l.gratis, dias: l.dias || 7 } : null;
  };
  // Noticias leídas sin cuenta dentro del periodo: { id: cuándo }
  function leidas() {
    const l = limite();
    let todas = {};
    try { todas = JSON.parse(leer('pulso-leidas') || '{}'); } catch (e) { /* empezamos de cero */ }
    if (!l) return todas;
    const desde = Date.now() - l.dias * 86400000;
    return Object.fromEntries(Object.entries(todas).filter(([, t]) => t > desde));
  }
  function bloqueada(n) {
    const l = limite();
    if (!l || estado.lector) return false;
    const ya = leidas();
    return !(n.id in ya) && Object.keys(ya).length >= l.gratis;
  }
  function contarLectura(id) {
    const l = limite();
    if (!l || estado.lector) return;
    const ya = leidas();
    if (id in ya || Object.keys(ya).length >= l.gratis) return;
    ya[id] = Date.now();
    escribir('pulso-leidas', JSON.stringify(ya));
    // Con la última gratis, las tarjetas que aún no has visto pasan a pedir la cuenta
    if (Object.keys(ya).length >= l.gratis) aplicarMuro();
  }
  function aplicarMuro() {
    main.querySelectorAll('.slide[id^="s-"]').forEach((s) => {
      const n = buscar(s.id.slice(2));
      const cuerpo = s.querySelector('.cuerpo');
      if (!n || !cuerpo || !bloqueada(n) || cuerpo.querySelector('.muro')) return;
      cuerpo.innerHTML = `<h2>${esc(n.titular)}</h2>${muroHTML(n)}`;
    });
  }
  function muroHTML(n) {
    const l = limite();
    const periodo = l.dias === 7 ? 'esta semana' : l.dias === 1 ? 'hoy' : `en ${l.dias} días`;
    return `<div class="muro">
        <p><b>Ya has leído tus ${l.gratis} noticias sin cuenta de ${periodo}.</b> Regístrate o inicia sesión para seguir leyendo sin límite. Es gratis.</p>
        <button type="button" class="btn lleno" data-cuenta="${esc(n.id)}" data-modo="crear">Registrarme gratis</button>
        <p class="muro-ya">¿Ya tienes cuenta? <button type="button" data-cuenta="${esc(n.id)}" data-modo="entrar">Inicia sesión</button></p>
      </div>`;
  }


  function cuentaLectorHTML(volver, modo) {
    const tapa = `<div class="f-tapa cuenta-tapa">
        <span class="etq"><b>Tu cuenta</b></span>
        <button type="button" class="cerrar" data-cerrar aria-label="Cerrar">${ICONO_X}</button>
      </div>`;
    if (estado.lector) {
      const n = estado.guardadas.size;
      return `${tapa}<div class="f-txt f-cuenta">
          <h2 id="ficha-titulo">Tu cuenta de pulso</h2>
          <p class="entradilla">Has entrado como <b class="notranslate" translate="no">${esc(estado.lector.email)}</b>. Lo que guardes aparece en todos los dispositivos donde entres con este email.</p>
          <div class="acciones">
            <button type="button" class="btn lleno" data-filtro="guardadas">${ICONO_GUARDAR}<span>Tus guardadas (${n})</span></button>
            <button type="button" class="btn" data-salir>Cerrar sesión</button>
          </div>
          <p class="cuenta-nota">Es gratis. No mandamos correos salvo los enlaces para entrar.</p>
          <p class="cuenta-nota"><button type="button" class="enlace-txt" data-borrar-cuenta>Borrar mi cuenta</button> (se borran tu email y tus guardadas).</p>
        </div>`;
    }
    // Sin cuenta: dos pestañas (Iniciar sesión / Crear cuenta) y dos pasos (email → código de 6 cifras)
    const entrar = modo !== 'crear';
    return `${tapa}<div class="f-txt f-cuenta">
        <div class="seg cuenta-pestanas" role="tablist" aria-label="Tu cuenta">
          <button type="button" role="tab" data-cuenta-modo="entrar" aria-selected="${entrar}" aria-pressed="${entrar}">Iniciar sesión</button>
          <button type="button" role="tab" data-cuenta-modo="crear" aria-selected="${!entrar}" aria-pressed="${!entrar}">Crear cuenta</button>
        </div>
        <h2 id="ficha-titulo">${entrar ? 'Entra en tu cuenta' : 'Crea tu cuenta gratis'}</h2>
        <p class="entradilla">${entrar
          ? 'Escribe tu email y te mandamos un código de 6 cifras. Sin contraseñas, y este dispositivo te recuerda durante un año.'
          : 'Guarda noticias en todos tus dispositivos y lee sin límite. Te mandamos un código al email y listo.'}</p>
        <form id="form-cuenta" class="form-cuenta" data-volver="${esc(volver || '')}" data-modo="${entrar ? 'entrar' : 'crear'}" novalidate>
          <label for="cuenta-email">Tu email</label>
          <input type="email" id="cuenta-email" name="email" autocomplete="email" inputmode="email" spellcheck="false" autocapitalize="off" required placeholder="tu@email.com" value="${esc(leer('pulso-ultimo-email') || '')}">
          ${entrar ? '' : `<label class="casilla"><input type="checkbox" id="cuenta-acepto" required>
            <span>Tengo 14 años o más y acepto la <a href="privacidad.html" target="_blank" rel="noopener">política de privacidad</a>.</span></label>`}
          <button type="submit" class="btn lleno">Mandarme el código</button>
          <p id="cuenta-msg" class="cuenta-msg" role="status" aria-live="polite"></p>
        </form>
        <p class="cuenta-nota">pulso es gratis. Solo usamos tu email para que entres.</p>
      </div>`;
  }
  // Segundo paso: escribir el código que ha llegado al email
  function pasoCodigoHTML(email) {
    return `<p class="cuenta-ok"><b>Mira tu correo.</b> Te hemos mandado un código a <b class="notranslate" translate="no">${esc(email)}</b>. Si no llega en un minuto, busca en spam.</p>
      <label for="cuenta-codigo">Código de 6 cifras</label>
      <input type="text" id="cuenta-codigo" class="campo-codigo" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]*" maxlength="7" placeholder="000 000" required>
      <button type="submit" class="btn lleno">Entrar</button>
      <p id="cuenta-msg" class="cuenta-msg" role="status" aria-live="polite"></p>
      <p class="cuenta-nota"><button type="button" class="enlace-txt" data-cuenta-modo="otra">Usar otro email o pedir otro código</button></p>`;
  }

  function abrirCuenta(volver, modo) {
    if (menu.open) menu.close();
    if (ficha.open) quitarHash();
    ficha.classList.remove('saliendo');
    fichaCuerpo.innerHTML = cuentaLectorHTML(volver, modo);
    if (!ficha.open) ficha.showModal();
    ficha.scrollTop = 0;
    const campo = $('#cuenta-email');
    if (campo && conTeclado) campo.focus();
    else ficha.querySelector('.cerrar').focus({ focusVisible: conTeclado });
  }

  document.addEventListener('submit', async (e) => {
    if (e.target.id !== 'form-cuenta') return;
    e.preventDefault();
    const form = e.target;
    const msg = () => $('#cuenta-msg');
    const boton = form.querySelector('button[type=submit]');

    // Paso 2: comprobar el código
    if (form.dataset.paso === 'codigo') {
      const codigo = $('#cuenta-codigo').value.replace(/\D/g, '');
      if (codigo.length !== 6) { msg().textContent = 'Escribe las 6 cifras.'; $('#cuenta-codigo').focus(); return; }
      boton.disabled = true;
      msg().textContent = 'Comprobando…';
      try {
        const r = await pedirJSON('/api/lector/verificar', 'POST', { email: form.dataset.email, codigo });
        ponerLector(r.lector);
        await arrancarCuenta();
        const volver = form.dataset.volver;
        // Cerrar sin animación y volver al inicio: en el iPhone, el teclado desplaza la página
        // y al cerrar la ventana se quedaba la pantalla corrida (en blanco)
        if (ficha.open) ficha.close();
        irAlInicio();
        avisar('¡Dentro! Ya puedes leer sin límite');
        if (volver) setTimeout(() => abrir(volver), 300);
      } catch (err) { msg().textContent = err.message; boton.disabled = false; $('#cuenta-codigo').select(); }
      return;
    }

    // Paso 1: pedir el código
    const email = $('#cuenta-email').value.trim().toLowerCase();
    const crear = form.dataset.modo === 'crear';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg().textContent = 'Escribe un email válido.'; $('#cuenta-email').focus(); return; }
    if (crear && !$('#cuenta-acepto').checked) { msg().textContent = 'Marca la casilla para seguir.'; return; }
    boton.disabled = true;
    msg().textContent = 'Enviando…';
    try {
      await pedirJSON('/api/lector/pedir', 'POST', { email, modo: crear ? 'crear' : 'entrar', acepto: crear || undefined, volver: form.dataset.volver || undefined });
      escribir('pulso-ultimo-email', email);
      form.dataset.paso = 'codigo';
      form.dataset.email = email;
      form.innerHTML = pasoCodigoHTML(email);
      $('#cuenta-codigo').focus();
    } catch (err) {
      msg().textContent = err.message;
      boton.disabled = false;
    }
  });
  // Al pegar o escribir 6 cifras, se envía solo
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'cuenta-codigo') return;
    const cifras = e.target.value.replace(/\D/g, '').slice(0, 6);
    e.target.value = cifras.length > 3 ? `${cifras.slice(0, 3)} ${cifras.slice(3)}` : cifras;
    if (cifras.length === 6) e.target.form.requestSubmit();
  });

  // Portada, arriba del todo y sin nada desplazado
  function irAlInicio() {
    document.activeElement?.blur?.();
    estado.cat = 'todo';
    pintar();
    scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    main.scrollTo(0, 0);
  }

  async function sincronizarGuardadas(cambios) {
    try {
      const r = await pedirJSON('/api/lector/guardadas', 'POST', cambios);
      estado.guardadas = new Set([...r.guardadas].reverse());
      escribir('pulso-guardadas', JSON.stringify([...estado.guardadas]));
      pintarChips(false);
    } catch (e) { avisar(e.message); }
  }

  // Las guardadas que ya no están en portada se piden al servidor
  async function traerGuardadas() {
    const faltan = [...estado.guardadas].filter((id) => !buscar(id));
    if (!faltan.length) return;
    try {
      if (estado.lector) {
        const r = await pedirJSON('/api/lector/guardadas');
        r.noticias.forEach((n) => { if (!buscar(n.id)) estado.sueltas[n.id] = n; });
      } else {
        await Promise.all(faltan.slice(0, 30).map((id) => fetch(`/api/noticias/${encodeURIComponent(id)}`)
          .then((r) => (r.ok ? r.json() : null)).then((n) => { if (n) estado.sueltas[id] = n; }).catch(() => {})));
      }
    } catch (e) { return; }
    if (estado.cat === 'guardadas') pintar();
  }

  function ponerLector(lector) {
    const antes = !!estado.lector;
    estado.lector = lector;
    if (lector) escribir('pulso-lector', lector.email);
    else try { localStorage.removeItem('pulso-lector'); } catch (e) { /* nada */ }
    // Si cambia y hay límite, las tarjetas y la ficha abierta cambian (muro sí o no)
    if (antes !== !!lector && limite()) {
      pintar();
      if (ficha.open && location.hash) abrirDesdeHash();
    }
  }

  async function salirCuenta() {
    try { await pedirJSON('/api/lector/yo', 'POST', { salir: true }); } catch (e) { /* la cerramos igual aquí */ }
    ponerLector(null);
    // En un dispositivo compartido, lo guardado se va con la cuenta
    estado.guardadas = new Set();
    escribir('pulso-guardadas', '[]');
    cerrarFicha();
    pintar();
    avisar('Has cerrado sesión');
  }

  async function borrarCuenta() {
    if (!confirm('¿Borrar tu cuenta? Se borran tu email y tus noticias guardadas. No se puede deshacer.')) return;
    try {
      await pedirJSON('/api/lector/yo', 'DELETE');
      ponerLector(null);
      estado.guardadas = new Set();
      escribir('pulso-guardadas', '[]');
      cerrarFicha();
      pintar();
      avisar('Cuenta borrada');
    } catch (e) { avisar(e.message); }
  }

  async function arrancarCuenta() {
    // ¿Venimos del enlace del email? (?entrar=…)
    const url = new URL(location.href);
    // ?cuenta=crear (viene del email «No tienes cuenta»): abre directamente el registro
    if (url.searchParams.get('cuenta') === 'crear') {
      url.searchParams.delete('cuenta');
      try { history.replaceState(null, '', url.pathname + url.search + url.hash); } catch (e) { /* nada */ }
      setTimeout(() => abrirCuenta(null, 'crear'), 400);
    }
    const token = url.searchParams.get('entrar');
    if (token) {
      url.searchParams.delete('entrar');
      try { history.replaceState(null, '', url.pathname + url.search + url.hash); } catch (e) { /* nada */ }
      try {
        const r = await pedirJSON('/api/lector/verificar', 'POST', { token });
        ponerLector(r.lector);
        if (!location.hash) irAlInicio();
        avisar('¡Dentro! Ya puedes leer sin límite');
      } catch (e) { avisar(e.message); }
    }
    // ¿Quién soy? Si hay cuenta, se juntan las guardadas de este dispositivo con las de la cuenta
    try {
      const r = await pedirJSON('/api/lector/yo');
      ponerLector(r.lector);
      if (r.lector) {
        const nuevas = [...estado.guardadas].filter((id) => !r.guardadas.includes(id));
        if (nuevas.length) await sincronizarGuardadas({ anadir: nuevas });
        else {
          estado.guardadas = new Set([...r.guardadas].reverse());
          escribir('pulso-guardadas', JSON.stringify([...estado.guardadas]));
          pintarChips(false);
        }
      }
    } catch (e) { /* sin servidor (archivo local): la web funciona sin cuentas */ }
  }

  // ---------- Avisos en el móvil (push) ----------
  // Solo para lo importante: se activan desde el menú (o la invitación) y se guardan sin cuenta.
  // En iPhone solo funcionan con pulso añadida a la pantalla de inicio (iOS 16.4 o posterior).
  // Niveles: «importante» (lo importante, la última hora y el resumen de la mañana) o «ultimahora».
  const AVISOS = {
    soporte: 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
    instalada: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
    ios: /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  };
  // En iPhone hace falta tenerla instalada; en Android y ordenador, no
  const avisosPosibles = () => AVISOS.soporte && (!AVISOS.ios || AVISOS.instalada);
  const nivelAvisos = () => leer('pulso-avisos') || '';
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => null);

  function avisosHTML() {
    const cab = '<h2 class="menu-tit" id="avisos-titulo">Avisos en el móvil</h2>';
    const caja = (dentro) => `<section class="menu-bloque avisos" id="menu-avisos" aria-labelledby="avisos-titulo">${cab}${dentro}</section>`;
    if (AVISOS.ios && !AVISOS.instalada) {
      return caja('<p class="avisos-txt">Para recibir lo importante en el móvil, añade pulso a tu pantalla de inicio: pulsa <b>Compartir</b> y después <b>«Añadir a pantalla de inicio»</b>. Ábrela desde ahí y activa los avisos.</p>');
    }
    if (!AVISOS.soporte) return '';
    if (Notification.permission === 'denied') {
      return caja(`<p class="avisos-txt">Has bloqueado los avisos de pulso. Para recibirlos, actívalos en ${AVISOS.ios ? 'Ajustes → Notificaciones → pulso' : 'los ajustes del navegador'}.</p>`);
    }
    const n = nivelAvisos();
    if (!n) {
      return caja(`<button type="button" class="menu-cuenta-btn" data-avisos-activar><b>Activar avisos</b><span>Lo importante, la última hora y un resumen por la mañana. Como mucho unos pocos al día y nada de noche.</span></button>`);
    }
    return caja(`<div class="pref">
        <p id="pref-avisos">Recibir</p>
        <div class="seg" role="group" aria-labelledby="pref-avisos">
          <button type="button" data-avisos-nivel="importante" aria-pressed="${n === 'importante'}">Lo importante</button>
          <button type="button" data-avisos-nivel="ultimahora" aria-pressed="${n === 'ultimahora'}">Solo última hora</button>
        </div>
      </div>
      <button type="button" class="avisos-quitar" data-avisos-quitar>Desactivar avisos</button>`);
  }
  const repintarAvisos = () => { const v = $('#menu-avisos'); if (v) v.outerHTML = avisosHTML(); };

  const bytesClave = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  async function guardarSuscripcion(nivel) {
    const reg = await navigator.serviceWorker.ready;
    let sus = await reg.pushManager.getSubscription();
    if (!sus) {
      const { clave } = await pedirJSON('/api/avisos');
      sus = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesClave(clave) });
    }
    const r = await fetch('/api/avisos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ suscripcion: sus.toJSON(), nivel }) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'No se han podido activar los avisos.');
    escribir('pulso-avisos', nivel);
  }
  // Tiene que llamarse justo al tocar el botón: iOS solo pide permiso si viene de un toque
  async function activarAvisos() {
    escribir('pulso-avisos-invitado', '1');
    $('.invita-avisos')?.remove();
    const permiso = await Notification.requestPermission();
    if (permiso !== 'granted') { repintarAvisos(); avisar(permiso === 'denied' ? 'Avisos bloqueados. Puedes activarlos en los ajustes.' : 'Avisos sin activar'); return; }
    try { await guardarSuscripcion('importante'); avisar('Avisos activados'); }
    catch (e) { avisar('No se han podido activar los avisos. Inténtalo de nuevo.'); }
    repintarAvisos();
  }
  async function quitarAvisos() {
    try {
      const sus = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (sus) {
        await fetch('/api/avisos', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sus.endpoint }) }).catch(() => null);
        await sus.unsubscribe();
      }
    } catch (e) { /* aunque falle, aquí se dejan de mostrar como activos */ }
    escribir('pulso-avisos', '');
    avisar('Avisos desactivados');
    repintarAvisos();
  }
  menu.addEventListener('click', async (e) => {
    if (e.target.closest('[data-avisos-activar]')) return activarAvisos();
    if (e.target.closest('[data-avisos-quitar]')) return quitarAvisos();
    const b = e.target.closest('[data-avisos-nivel]');
    if (b && b.dataset.avisosNivel !== nivelAvisos()) {
      try { await guardarSuscripcion(b.dataset.avisosNivel); avisar(b.dataset.avisosNivel === 'ultimahora' ? 'Solo te avisaremos de la última hora' : 'Te avisaremos de lo importante'); }
      catch (err) { avisar('No se ha podido cambiar. Inténtalo de nuevo.'); }
      repintarAvisos();
    }
  });

  // Al abrir: si el permiso se quitó en los ajustes o la suscripción desapareció, deja de constar como activo.
  // Si sigue activa, una vez al día se vuelve a mandar al servidor: el navegador puede cambiar la dirección
  // y el servidor borra las que fallan, así ambos lados vuelven a coincidir.
  async function revisarAvisos() {
    if (!AVISOS.soporte || !nivelAvisos()) return;
    try {
      const sus = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (Notification.permission !== 'granted' || !sus) { escribir('pulso-avisos', ''); return; }
      const hoy = new Date().toDateString();
      if (leer('pulso-avisos-revisado') === hoy) return;
      const r = await fetch('/api/avisos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ suscripcion: sus.toJSON(), nivel: nivelAvisos() }) });
      if (r.ok) escribir('pulso-avisos-revisado', hoy);
    } catch (e) { /* sin conexión: se intenta otro día */ }
  }
  // Invitación: una sola vez, con la app instalada, desde la 3.ª visita y si nunca se ha decidido
  function invitarAvisos() {
    if (!leerSesion('pulso-visita-contada')) {
      escribirSesion('pulso-visita-contada', '1');
      escribir('pulso-visitas', String((Number(leer('pulso-visitas')) || 0) + 1));
    }
    if (!avisosPosibles() || !AVISOS.instalada || nivelAvisos() || leer('pulso-avisos-invitado')) return;
    if (Notification.permission !== 'default' || (Number(leer('pulso-visitas')) || 0) < 3) return;
    const t = document.createElement('div');
    t.className = 'invita-avisos';
    t.setAttribute('role', 'dialog');
    t.setAttribute('aria-label', 'Avisos en el móvil');
    t.innerHTML = `<p><b>¿Te avisamos de lo importante?</b><span>Unos pocos avisos al día, nada de noche. Lo cambias en el menú.</span></p>
      <div><button type="button" class="btn invita-no">Ahora no</button><button type="button" class="btn lleno invita-si">Activar</button></div>`;
    t.querySelector('.invita-si').addEventListener('click', activarAvisos);
    t.querySelector('.invita-no').addEventListener('click', () => { escribir('pulso-avisos-invitado', '1'); t.remove(); });
    document.body.append(t);
  }
  revisarAvisos().then(() => setTimeout(invitarAvisos, 4000));

  setInterval(() => { if (estado.datos) pintarCabecera(); }, 60 * 1000);
  medir('pagina');
  cargar();
  arrancarCuenta();
}
