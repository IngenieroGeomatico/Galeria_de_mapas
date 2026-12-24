/* =====================================================================
   Comparación de vistas — supraplugin para API-IDEE (modelo IFRAME)
   --------------------------------------------------------------------
   Reimplementación (sin dependencia de "virgilio" ni de ol-ext) del
   comparador de mapas. Es un SUPRAPLUGIN: vive en una barra transversal
   (miPlugin_supraplugin) sobre el visualizador y gestiona VARIAS "vistas".

   CADA VISTA ES UN <iframe> que carga mapas/comparacionVistas/vista.html
   con ?impl=ol|cesium. Motivo: la API-IDEE usa UN objeto global `IDEE`
   ligado a UN bundle (OpenLayers o Cesium); no admite ambos motores vivos
   a la vez en el mismo documento. Aislando cada vista en su propio iframe,
   cada una tiene su `IDEE` independiente y PUEDEN COEXISTIR una vista 2D
   (OpenLayers) y otra 3D (Cesium) en la misma pantalla.

   La sincronización de encuadre se hace por postMessage:
     - El iframe emite  { type:'cmpv:view',  lon, lat, zoom } en continuo.
     - El padre reenvía  { type:'cmpv:setView', lon, lat, zoom } al resto.
   Un guard per-vista (`_progUpdates`) evita bucles de realimentación.

   Herramientas:
     - Crear vista        -> nueva vista (iframe) clonando el encuadre actual.
     - Ver vista          -> elige qué vista ocupa el área principal.
     - Cortinilla (swipe) -> dos vistas superpuestas + divisor (clip-path).
     - Espejo             -> N vistas en rejilla lado a lado, sincronizadas.
     - Molde              -> una figura (SVG clip-path) recorta la vista
                             superior y por la abertura se ve la inferior.
     - Opciones           -> gestión de vistas (renombrar, eliminar, 2D/3D
                             por vista, nº columnas, sincronización on/off).

   Integración (ver mapas/comparacionVistas/js/mapa.js):
     const supra = new miPlugin_supraplugin({ id:'supra-top', position:'top' });
     const comp  = new miPlugin_comparacionVistas({ vistaUrl:'./vista.html' });
     supra.addItem(comp);
     mapajs.addPlugin(supra);
   ===================================================================== */
(function () {
  "use strict";

  function api() { return window.IDEE || window.M; }

  var _uid = 0;
  function nextUid() { _uid += 1; return _uid; }

  // URL base de ESTE plugin (carpeta ext/comparacionVistas/). Se detecta al
  // cargar el script y sirve para el <base href> del srcdoc de las vistas y
  // para resolver recursos relativos (spinner, cambioImpl.css) desde el iframe.
  var PLUGIN_BASE = (function () {
    try {
      var s = document.currentScript;
      if (!s) {
        var scripts = document.getElementsByTagName("script");
        for (var i = scripts.length - 1; i >= 0; i--) {
          if (scripts[i].src && /comparacionVistas\.js(\?|$)/.test(scripts[i].src)) { s = scripts[i]; break; }
        }
      }
      if (s && s.src) {
        // Carpeta del script (con barra final): .../ext/comparacionVistas/
        return s.src.replace(/[^/]*$/, "");
      }
    } catch (e) {}
    return "";
  })();

  /**
   * Icono por defecto del botón: comparación de mapas.
   * Fichero: img/iconos/compare-map.svg (SVG Repo 399345/compare-map, pack Gis Mapping Icons).
   */
  var ICONO_COMPARACION = (function () {
    try {
      return new URL('../../img/iconos/compare-map.svg', PLUGIN_BASE || location.href).href;
    } catch (e) { return ''; }
  })();

  /**
   * Carga la dependencia `miPlugin_supraplugin` (JS + CSS) si no está ya
   * disponible. El comparador la necesita para abrir su barra; se importa
   * aquí para que el plugin sea autónomo y no dependa de que la página la
   * incluya a mano.
   * @returns {Promise<void>}
   */
  function cargarSupraplugin() {
    var API = api();
    if (API && API.plugin && API.plugin.miPlugin_supraplugin) return Promise.resolve();
    if (cargarSupraplugin._p) return cargarSupraplugin._p;
    cargarSupraplugin._p = new Promise(function (resolve, reject) {
      var base = PLUGIN_BASE || '';
      var cssHref = new URL('../supraplugin/supraplugin.css', base || location.href).href;
      if (!document.querySelector('link[href*="supraplugin/supraplugin.css"]')) {
        var link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = cssHref;
        document.head.appendChild(link);
      }
      var jsSrc = new URL('../supraplugin/supraplugin.js', base || location.href).href;
      var existente = document.querySelector('script[src*="supraplugin/supraplugin.js"]');
      var resolver = function () {
        var A = api();
        if (A && A.plugin && A.plugin.miPlugin_supraplugin) resolve();
        else reject(new Error('supraplugin cargado pero no disponible'));
      };
      if (existente) {
        if (API && API.plugin && API.plugin.miPlugin_supraplugin) { resolve(); return; }
        existente.addEventListener('load', resolver, { once: true });
        existente.addEventListener('error', function () { reject(new Error('No se pudo cargar supraplugin')); }, { once: true });
        // Si ya terminó de cargar antes de enganchar el listener.
        setTimeout(function () {
          var A = api();
          if (A && A.plugin && A.plugin.miPlugin_supraplugin) resolve();
        }, 0);
        return;
      }
      var s = document.createElement('script');
      s.src = jsSrc;
      s.onload = resolver;
      s.onerror = function () { reject(new Error('No se pudo cargar supraplugin: ' + jsSrc)); };
      document.head.appendChild(s);
    }).catch(function (err) {
      // Permitir reintento si falló la carga.
      cargarSupraplugin._p = null;
      throw err;
    });
    return cargarSupraplugin._p;
  }

  // Máximo común divisor / mínimo común múltiplo (para el nº de columnas base
  // del CSS Grid cuando las filas tienen distinto número de celdas).
  function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) { var t = b; b = a % b; a = t; } return a || 1; }
  function lcm(a, b) { return Math.abs(a * b) / gcd(a, b); }

  // =====================================================================
  //  Iconos de la interfaz (herramientas, botones y tabla de vistas)
  // ---------------------------------------------------------------------
  // Vienen de SVG Repo (packs monocolor de trazo fino) y se pintan EN LÍNEA
  // en el DOM, nunca con <img> ni con una URL de fondo: así el trazo es
  // currentColor y el icono toma el color del botón que lo contiene (gris
  // normal, naranja al pasar el ratón y blanco en la herramienta activa), sin
  // escribir ningún color aquí. Los ficheros originales, con su ficha y su
  // pack, están guardados en img/iconos/.
  // A los nueve se les ha quitado el grosor propio (unos traían 1, otros 1,5 y
  // otros 2) y se les ha puesto 1.6 en el nodo raíz: el mismo trazo para todos
  // es lo que hace que parezcan una familia. Los que traen formas rellenas
  // llevan stroke="none" en ellas, que si no heredarían el trazo y engordarían.
  function cmpvIconoSvg(interior) {
    return '<svg class="cmpv-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"' +
      ' fill="none" stroke="currentColor" stroke-width="1.6"' +
      ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
      interior + '</svg>';
  }

  var CMPV_ICONO = {
    // Crear -> add (SVG Repo 458480, Lets Light Line Interface Icons).
    crear: cmpvIconoSvg('<path d="M12 6L12 18" stroke-linecap="square" stroke-linejoin="round"/><path d="M18 12L6 12" stroke-linecap="square" stroke-linejoin="round"/>'),
    // Ver -> view-alt (SVG Repo 458429, Lets Light Line Interface Icons).
    ver: cmpvIconoSvg('<circle cx="12" cy="12" r="2.5"/><path d="M18.2265 11.3805C18.3552 11.634 18.4195 11.7607 18.4195 12C18.4195 12.2393 18.3552 12.366 18.2265 12.6195C17.6001 13.8533 15.812 16.5 12 16.5C8.18799 16.5 6.39992 13.8533 5.77348 12.6195C5.64481 12.366 5.58048 12.2393 5.58048 12C5.58048 11.7607 5.64481 11.634 5.77348 11.3805C6.39992 10.1467 8.18799 7.5 12 7.5C15.812 7.5 17.6001 10.1467 18.2265 11.3805Z"/><path d="M17.5 3.5H17.7C19.4913 3.5 20.387 3.5 20.9435 4.0565C21.5 4.61299 21.5 5.50866 21.5 7.3V7.5"/><path d="M17.5 20.5H17.7C19.4913 20.5 20.387 20.5 20.9435 19.9435C21.5 19.387 21.5 18.4913 21.5 16.7V16.5"/><path d="M6.5 3.5H6.3C4.50866 3.5 3.61299 3.5 3.0565 4.0565C2.5 4.61299 2.5 5.50866 2.5 7.3V7.5"/><path d="M6.5 20.5H6.3C4.50866 20.5 3.61299 20.5 3.0565 19.9435C2.5 19.387 2.5 18.4913 2.5 16.7V16.5"/>'),
    // Cortinilla -> columns-two (SVG Repo 488876, Iconcino Interface Icons).
    cortinilla: cmpvIconoSvg('<path d="M12 4V20M6 20H18C19.1046 20 20 19.1046 20 18V6C20 4.89543 19.1046 4 18 4H6C4.89543 4 4 4.89543 4 6V18C4 19.1046 4.89543 20 6 20Z"/>'),
    // Espejo -> grid-4 (SVG Repo 506211, Software Mansion Curved Line Icons).
    espejo: cmpvIconoSvg('<path d="M6.75 3C3.88235 3 3 3.88235 3 6.75C3 9.61765 3.88235 10.5 6.75 10.5C9.61765 10.5 10.5 9.61765 10.5 6.75C10.5 3.88235 9.61765 3 6.75 3Z"/><path d="M17.25 3C14.3824 3 13.5 3.88235 13.5 6.75C13.5 9.61765 14.3824 10.5 17.25 10.5C20.1176 10.5 21 9.61765 21 6.75C21 3.88235 20.1176 3 17.25 3Z"/><path d="M6.75 13.5C3.88235 13.5 3 14.3824 3 17.25C3 20.1176 3.88235 21 6.75 21C9.61765 21 10.5 20.1176 10.5 17.25C10.5 14.3824 9.61765 13.5 6.75 13.5Z"/><path d="M17.25 13.5C14.3824 13.5 13.5 14.3824 13.5 17.25C13.5 20.1176 14.3824 21 17.25 21C20.1176 21 21 20.1176 21 17.25C21 14.3824 20.1176 13.5 17.25 13.5Z"/>'),
    // Molde -> dimond (SVG Repo 458142, Lets Light Line Interface Icons).
    molde: cmpvIconoSvg('<path d="M4.87403 12.874L10.5858 18.5858C11.2525 19.2525 11.5858 19.5858 12 19.5858C12.4142 19.5858 12.7475 19.2525 13.4142 18.5858L19.126 12.874C19.5512 12.4488 19.7639 12.2361 19.8291 11.9597C19.8944 11.6832 19.7993 11.3979 19.6091 10.8274L18.9117 8.73509C18.4717 7.41505 18.2517 6.75503 17.7279 6.37752C17.2041 6 16.5084 6 15.117 6H8.88304C7.49159 6 6.79587 6 6.2721 6.37752C5.74832 6.75503 5.52832 7.41505 5.0883 8.73509L4.39088 10.8274C4.2007 11.3979 4.10561 11.6832 4.17087 11.9597C4.23614 12.2361 4.44877 12.4488 4.87403 12.874Z"/>'),
    // Ventana -> img-out-box (SVG Repo 458237, Lets Light Line Interface Icons).
    ventana: cmpvIconoSvg('<path d="M21 11V13C21 16.7712 21 18.6569 19.8284 19.8284C18.6569 21 16.7712 21 13 21H11C7.22876 21 5.34315 21 4.17157 19.8284C3 18.6569 3 16.7712 3 13V11C3 7.22876 3 5.34315 4.17157 4.17157C5.34315 3 7.22876 3 11 3H12"/><path fill="currentColor" stroke="none" fill-rule="evenodd" clip-rule="evenodd" d="M18.9976 14.2904L18.4033 13.6961C18.3245 13.6173 18.2784 13.5712 18.2394 13.5353C17.0477 12.4403 15.1454 12.749 14.3611 14.1647C14.3354 14.2111 14.3062 14.2694 14.2628 14.3561L14.2564 14.369C14.227 14.4278 14.22 14.4416 14.2161 14.4486C14.0513 14.7448 13.6458 14.7948 13.4142 14.5474C13.4087 14.5415 13.3985 14.5298 13.3557 14.4799L8.37962 8.67449C8.19991 8.46483 7.88426 8.44055 7.6746 8.62026C7.46494 8.79997 7.44065 9.11562 7.62037 9.32528L12.5964 15.1307C12.6352 15.1759 12.6614 15.2066 12.6842 15.2309C13.3793 15.9731 14.5957 15.8233 15.09 14.9348C15.1062 14.9056 15.1242 14.8695 15.1458 14.8263L15.1508 14.8162C15.203 14.712 15.2218 14.6746 15.2358 14.6493C15.7064 13.7999 16.8478 13.6147 17.5628 14.2717C17.5841 14.2912 17.6138 14.3208 17.6962 14.4032L18.9755 15.6825C18.9887 15.2721 18.9948 14.812 18.9976 14.2904Z"/><path fill="currentColor" stroke="none" d="M21 3V2.5H21.5V3H21ZM16.3123 7.39043C16.0967 7.56294 15.7821 7.52798 15.6096 7.31235C15.4371 7.09672 15.472 6.78207 15.6877 6.60957L16.3123 7.39043ZM20.5 8V3H21.5V8H20.5ZM21 3.5H16V2.5H21V3.5ZM21.3123 3.39043L16.3123 7.39043L15.6877 6.60957L20.6877 2.60957L21.3123 3.39043Z"/>'),
    // Opciones -> setting-alt-line (SVG Repo 458349, Lets Light Line Interface Icons).
    opciones: cmpvIconoSvg('<path d="M3.08168 13.9445C2.55298 12.9941 2.28862 12.5188 2.28862 12C2.28862 11.4812 2.55298 11.0059 3.08169 10.0555L4.43094 7.63L5.85685 5.24876C6.4156 4.31567 6.69498 3.84912 7.14431 3.5897C7.59364 3.33028 8.13737 3.3216 9.22483 3.30426L12 3.26L14.7752 3.30426C15.8626 3.3216 16.4064 3.33028 16.8557 3.5897C17.305 3.84912 17.5844 4.31567 18.1431 5.24876L19.5691 7.63L20.9183 10.0555C21.447 11.0059 21.7114 11.4812 21.7114 12C21.7114 12.5188 21.447 12.9941 20.9183 13.9445L19.5691 16.37L18.1431 18.7512C17.5844 19.6843 17.305 20.1509 16.8557 20.4103C16.4064 20.6697 15.8626 20.6784 14.7752 20.6957L12 20.74L9.22483 20.6957C8.13737 20.6784 7.59364 20.6697 7.14431 20.4103C6.69498 20.1509 6.4156 19.6843 5.85685 18.7512L4.43094 16.37L3.08168 13.9445Z"/><circle cx="12" cy="12" r="3"/>'),
    // Ojo de la tabla de vistas -> eye (SVG Repo 458171).
    ojo: cmpvIconoSvg('<path d="M12 5C6.55576 5 3.53109 9.23425 2.45554 11.1164C2.23488 11.5025 2.12456 11.6956 2.1367 11.9836C2.14885 12.2716 2.27857 12.4598 2.53799 12.8362C3.8182 14.6935 7.29389 19 12 19C16.7061 19 20.1818 14.6935 21.462 12.8362C21.7214 12.4598 21.8511 12.2716 21.8633 11.9836C21.8754 11.6956 21.7651 11.5025 21.5445 11.1164C20.4689 9.23425 17.4442 5 12 5Z"/><circle cx="12" cy="12" r="3"/>'),
    // Papelera -> trash (SVG Repo 458407).
    papelera: cmpvIconoSvg('<path d="M9.5 14.5L9.5 11.5"/><path d="M14.5 14.5L14.5 11.5"/><path d="M3 6.5H21V6.5C19.5955 6.5 18.8933 6.5 18.3889 6.83706C18.1705 6.98298 17.983 7.17048 17.8371 7.38886C17.5 7.89331 17.5 8.59554 17.5 10V15.5C17.5 17.3856 17.5 18.3284 16.9142 18.9142C16.3284 19.5 15.3856 19.5 13.5 19.5H10.5C8.61438 19.5 7.67157 19.5 7.08579 18.9142C6.5 18.3284 6.5 17.3856 6.5 15.5V10C6.5 8.59554 6.5 7.89331 6.16294 7.38886C6.01702 7.17048 5.82952 6.98298 5.61114 6.83706C5.10669 6.5 4.40446 6.5 3 6.5V6.5Z"/><path d="M9.5 3.50024C9.5 3.50024 10 2.5 12 2.5C14 2.5 14.5 3.5 14.5 3.5"/>')
  };

  // =====================================================================
  //  Documento de VISTA (antes: vista.html + vista.js). Ahora se genera
  //  dinámicamente y se inyecta en cada iframe vía srcdoc, para que el
  //  plugin sea AUTOCONTENIDO (no depende de ficheros en mapas/).
  //  --------------------------------------------------------------------
  //  _vistaBoot es la lógica que corre DENTRO de cada iframe. Se serializa
  //  con .toString() y se incrusta en el srcdoc. Lee sus parámetros de
  //  window.__CMPV_PARAMS (inyectados por el padre en el propio srcdoc), NO
  //  de location.search (el srcdoc no tiene query string).
  //
  //  Comunicación con el padre por postMessage (idéntica que antes):
  //    Recibe: cmpv:setView, cmpv:setControls, cmpv:setConfig, cmpv:getView
  //    Emite : cmpv:ready, cmpv:view, cmpv:implChange
  //  El cambio 2D/3D ya NO recarga por location: emite cmpv:implChange y el
  //  padre regenera el srcdoc con la otra implementación.
  // =====================================================================
  function _vistaBoot() {
    "use strict";

    // Parámetros inyectados por el padre en el srcdoc.
    var P = window.__CMPV_PARAMS || {};
    var IMPL = (P.impl === "cesium") ? "cesium" : "ol";
    var VP_ID = P.vp || "vista";
    var INIT_LON = (typeof P.lon === "number") ? P.lon : parseFloat(P.lon);
    var INIT_LAT = (typeof P.lat === "number") ? P.lat : parseFloat(P.lat);
    var INIT_ZOOM = (typeof P.zoom === "number") ? P.zoom : parseFloat(P.zoom);
    var INIT_EPSG = (typeof P.epsg === "string" && P.epsg) ? P.epsg : null;
    var VISTA_NOMBRE = (typeof P.name === "string" && P.name) ? P.name : "";
    if (isNaN(INIT_LON)) INIT_LON = -3.70;
    if (isNaN(INIT_LAT)) INIT_LAT = 40.42;
    if (isNaN(INIT_ZOOM)) INIT_ZOOM = 12;

    // Label visible de la vista (solo se muestra en el modo "minimo" de
    // controles, ver applyControlsVisibility).
    var ETIQUETA = document.getElementById("cmpv-vista-label");
    if (ETIQUETA) ETIQUETA.textContent = VISTA_NOMBRE || "Vista";

    var BASE_HOST = "https://componentes.idee.es/api-idee";
    var SVGCarga = document.getElementById("cargaSVG");

    // --- Carga dinámica de la API según implementación --------------------
    function loadCSS(href) {
      return new Promise(function (resolve) {
        var l = document.createElement("link");
        l.rel = "stylesheet"; l.href = href;
        l.onload = function () { resolve(); };
        l.onerror = function () { resolve(); };
        document.head.appendChild(l);
      });
    }
    function loadJS(src) {
      return new Promise(function (resolve, reject) {
        var s = document.createElement("script");
        s.src = src;
        s.onload = function () { resolve(); };
        s.onerror = function () { reject(new Error("No se pudo cargar " + src)); };
        document.head.appendChild(s);
      });
    }
    function bundleSuffix() { return IMPL === "cesium" ? "cesium" : "ol"; }
    async function loadApi() {
      var suf = bundleSuffix();
      await loadCSS(BASE_HOST + "/assets/css/apiidee." + suf + ".min.css");
      await loadJS(BASE_HOST + "/vendor/browser-polyfill.js");
      await loadJS(BASE_HOST + "/js/apiidee." + suf + ".min.js");
      await loadJS(BASE_HOST + "/js/configuration.js");
      await waitFor(function () { return window.IDEE && window.IDEE.map; }, 8000);
    }
    function waitFor(cond, timeoutMs) {
      return new Promise(function (resolve, reject) {
        var t0 = Date.now();
        (function poll() {
          try { if (cond()) return resolve(); } catch (e) {}
          if (Date.now() - t0 > timeoutMs) return reject(new Error("timeout"));
          setTimeout(poll, 60);
        })();
      });
    }

    // --- Capas base IGN ---------------------------------------------------
    function configBaseLayers() {
      var IDEE = window.IDEE;
      try {
        var base = new IDEE.layer.TMS({
          url: "https://tms-ign-base.idee.es/1.0.0/IGNBaseTodo/{z}/{x}/{-y}.jpeg",
          legend: "IGNBaseTodo", visible: true, isBase: true, tileGridMaxZoom: 17,
          name: "IGNBaseTodo_cmpv",
          attribution: '<p><b>Mapa base</b>: <a style="color:#0000FF" href="https://www.scne.es" target="_blank">SCNE</a></p>',
        }, { crossOrigin: "anonymous", displayInLayerSwitcher: false });
        IDEE.addQuickLayers({ IGNBaseTodo_cmpv: base });
        IDEE.config("tms", { base: "QUICK*IGNBaseTodo_cmpv" });
        IDEE.config.backgroundlayers = [
          { id: "mapa", title: "Callejero", layers: ["QUICK*IGNBaseTodo_cmpv"] },
          { id: "imagen", title: "Imagen", layers: ["QUICK*BASE_PNOA_MA_TMS"] },
        ];
        IDEE.proxy(false);
      } catch (e) { /* usa config por defecto */ }
    }

    // --- Conversión de encuadre ------------------------------------------
    function altitudeForZoom(z) { var base = 40075016.686; return (base / Math.pow(2, z)) * 1.0; }
    function zoomForAltitude(alt) { var base = 40075016.686; return Math.log2(base / Math.max(1, alt)); }

    // Resolución efectiva (metros por píxel) en el CENTRO de la pantalla de una
    // vista Cesium: distancia sobre el globo entre el rayo del centro y el del
    // píxel inmediatamente a su izquierda. Se usa como métrica de escala común
    // con OpenLayers (view.getResolution). Mide el terreno real, así que es
    // robusta al FoV, al tamaño del canvas e incluso a una cámara inclinada.
    // Punto de la elipsoide WGS84 al que apunta un rayo. A diferencia de
    // scene.globe.pick(), NO necesita las teselas de terreno, asi que sirve
    // para medir la resolucion desde el primer fotograma (medido: con
    // terreno 69,00 m/px y con elipsoide 68,99 m/px en el mismo punto, la
    // diferencia es la elevacion del terreno, despreciable a esa altitud).
    function pickElipsoide(ray) {
      try {
        var C = window.Cesium;
        var it = C.IntersectionTests.rayEllipsoid(ray, C.Ellipsoid.WGS84);
        if (!it) return undefined;
        var d = new C.Cartesian3();
        C.Cartesian3.multiplyByScalar(ray.direction, it.start, d);
        var p = new C.Cartesian3();
        C.Cartesian3.add(ray.origin, d, p);
        return p;
      } catch (e) { return undefined; }
    }
    function getCesiumCenterRes(impl) {
      try {

        var C = window.Cesium;
        var cam = impl.camera, scene = impl.scene;
        var W = scene.canvas.clientWidth, H = scene.canvas.clientHeight;
        // Lienzo sin medir: los dos pixeles cae en el mismo rayo y la
        // distancia entre ellos sale 0, que no es una resolucion.
        if (!(W > 50 && H > 50)) return null;
        var c = new C.Cartesian2(Math.floor(W / 2), Math.floor(H / 2));
        var l = new C.Cartesian2(Math.floor(W / 2) - 1, Math.floor(H / 2));
        var rc = cam.getPickRay(c), rl = cam.getPickRay(l);
        var pc = rc ? scene.globe.pick(rc, scene) : undefined;
        var pl = rl ? scene.globe.pick(rl, scene) : undefined;
        // Sin teselas de terreno todavia: se mide contra la elipsoide. Es lo
        // que permite aplicar el encuadre del padre al primer fotograma en vez
        // de esperar a que el globo termine de cargar el suelo.
        if (!pc || !pl) {
          pc = rc ? pickElipsoide(rc) : undefined;
          pl = rl ? pickElipsoide(rl) : undefined;
        }
        if (!pc || !pl) return null;
        // Con la camara todavia sin colocar, el rayo del centro puede dar en
        // un punto lejisimo (o en ninguno) y la medida sale disparada
        // (medido: 6263 m/px). Se compara con la distancia ESPERADA al punto
        // de mira, que con la camara inclinada es alt/sin(inclinacion) y no
        // alt: con el limite fijo alt..1,5*alt toda inclinacion de mas de ~42
        // grados se descartaba como si la camara no estuviera colocada y la
        // vista 3D dejaba de sincronizar (medido: a -0,70 rad la medida solo
        // pasaba con el terreno cargado, y a -0,40 rad ya daba null).
        var alt = cam.positionCartographic && cam.positionCartographic.height;
        if (typeof alt === "number" && alt > 0) {
          var d = C.Cartesian3.distance(cam.positionWC, pc);
          var inc = cam.pitch;
          var esperada = alt;
          if (typeof inc === "number" && isFinite(inc) && inc < -1e-4) {
            esperada = alt / Math.sin(-inc);
          }
          if (!(esperada > 0) || !isFinite(esperada)) esperada = alt;
          if (!(d > esperada * 0.5 && d < esperada * 1.5)) return null;
        }
        return C.Cartesian3.distance(pc, pl);
      } catch (e) { return null; }
    }

    // Elevación del terreno (m sobre el elipsoide) bajo la cámara, para
    // convertir resolución m/px ↔ altitud DESCONTANDO el terreno: la resolución
    // de un píxel es proporcional a la altura sobre el terreno (alt − elevación),
    // no a la altitud elipsoidal (que deja la cámara ~660 m demasiado alta sobre
    // terreno elevado tipo Madrid). Si el terreno aún no está cargado en ese
    // punto devuelve undefined (se cae a la conversión lineal actual).
    function cesiumGroundHeight(impl, lon, lat) {
      try {
        var C = window.Cesium;
        var cam = impl.camera, scene = impl.scene;
        var globe = scene && scene.globe;
        if (!globe || !cam || !cam.positionCartographic) return undefined;
        var carto = cam.positionCartographic;
        // Sin coordenadas se consulta bajo la cámara; con ellas, en ese punto:
        // la elevación del punto de mira no es la de debajo de la cámara y, al
        // colocar la cámara, esa diferencia desplazaba el encuadre (medido:
        // 62 m de latitud por eco con la cámara a -0,70 rad).
        var consulta = carto;
        if (typeof lon === "number" && typeof lat === "number" && typeof C.Cartographic.fromDegrees === "function") {
          consulta = C.Cartographic.fromDegrees(lon, lat);
        }
        var h;
        if (typeof globe.getHeight === "function") {
          h = globe.getHeight(new C.Cartographic(consulta.longitude, consulta.latitude));
        }
        if (typeof h !== "number") {
          // Fallback: elevación del punto del globo al que apunta el centro de
          // la pantalla (look-at), si getHeight no existe o el tile aún no está.
          var W = scene.canvas.clientWidth, H = scene.canvas.clientHeight;
          var ray = cam.getPickRay(new C.Cartesian2(Math.floor(W / 2), Math.floor(H / 2)));
          var ip = ray ? globe.pick(ray, scene) : undefined;
          if (ip) h = C.Cartographic.fromCartesian(ip).height;
        }
        // Sanidad: descartar valores espurios de un globo aún sin teselas
        // cargadas (p.ej. −45 524 m). Todo terreno real de la Tierra está
        // entre −500 m (fondo del mar Muerto) y +9 000 m (Everest); además
        // el suelo no puede estar POR ENCIMA de la cámara.
        if (typeof h !== "number" || !isFinite(h)) return undefined;
        if (h < -500 || h > 9000 || h >= carto.height) return undefined;
        return h;
      } catch (e) { return undefined; }
    }

    // ¿La cámara está rotada/inclinada? rotation (OL) ≠ 0, heading ≠ 0, roll ≠ 0
    // o pitch alejado del nadir (-PI/2) / girado ±PI (mirando hacia arriba).
    // Con orientación no trivial el extent visible NO es comparable entre
    // vistas (calculateExtent/computeViewRectangle devuelven la caja que
    // envolvería el área girada), así que hay que sincronizar por
    // centro + zoom + orientación en lugar de encajar un extent.
    function isRotatedOrientation(o) {
      if (!o || typeof o !== "object") return false;
      // Normaliza un ángulo a su equivalente en (-PI, PI]: un giro de ±2*PI es
      // un giro nulo. OL/Cesium pueden reportar rotación como múltiplos de 2*PI
      // (p.ej. -6.2831 en vez de 0); sin normalizar, una cámara sin rotar se
      // consideraría "rotada" y el iframe descartaría el extent (la vista base
      // quedaría en blanco al recibir applyView sin centro).
      function norm(a) {
        var r = a % (2 * Math.PI);
        if (r > Math.PI) r -= 2 * Math.PI;
        if (r < -Math.PI) r += 2 * Math.PI;
        return r;
      }
      // Umbral de giro Kappa (rotation/heading): al girar la vista y volver a
      // giro 0, OL deja un ángulo residual NO múltiplo exacto de 2π (p.ej.
      // -2π + 0.05). Si se considera "rotado" se sincroniza por centro+zoom y la
      // conversión zoom→altitud deja en Cesium ~2.18x más zoom. Con giro residual
      // pequeño (<3°) el extent encaja casi exacto (error <0.2%), así que se
      // relaja el umbral de Kappa a 3° (0.0524 rad) manteniendo el de pitch
      // (inclinación 3D, que sí rompe el extent) estricto.
      var KAPPA = 0.0524; // 3° en radianes
      return (typeof o.rotation === "number" && Math.abs(norm(o.rotation)) > KAPPA)
        || (typeof o.heading === "number" && Math.abs(norm(o.heading)) > KAPPA)
        || (typeof o.roll === "number" && Math.abs(norm(o.roll)) > 1e-4)
        || (typeof o.pitch === "number" && Math.abs(o.pitch - (-Math.PI / 2)) > 1e-4);
    }

    // Lee el extent visible actual en grados.
    function readExtent(map) {
      try {
        var impl = map.getMapImpl();
        if (impl && typeof impl.getView === "function") {
          var view = impl.getView();
          var size = impl.getSize();
          if (!size || !size[0] || !size[1]) return null;
          var ext = view.calculateExtent(size);
          var code = view.getProjection().getCode();
          var sw = window.ol.proj.toLonLat([ext[0], ext[1]], code);
          var ne = window.ol.proj.toLonLat([ext[2], ext[3]], code);
          return { west: sw[0], south: sw[1], east: ne[0], north: ne[1] };
        } else if (impl && impl.scene && impl.camera) {
          var C = window.Cesium;
          var rect = impl.camera.computeViewRectangle(impl.scene.globe.ellipsoid);
          if (!rect) {
            var carto = impl.camera.positionCartographic;
            var lon = C.Math.toDegrees(carto.longitude);
            var lat = C.Math.toDegrees(carto.latitude);
            var half = (carto.height / 40075016.686) * 180;
            return { west: lon - half, south: lat - half, east: lon + half, north: lat + half };
          }
          return {
            west: C.Math.toDegrees(rect.west), south: C.Math.toDegrees(rect.south),
            east: C.Math.toDegrees(rect.east), north: C.Math.toDegrees(rect.north),
          };
        }
      } catch (e) {}
      return null;
    }

    function applyExtent(map, ext, orient) {
      if (!ext) return false;
      orient = orient || {};
      try {
        var impl = map.getMapImpl();
        if (impl && typeof impl.getView === "function") {
          var view = impl.getView();
          var size = impl.getSize();
          var code = view.getProjection().getCode();
          var min = window.ol.proj.fromLonLat([ext.west, ext.south], code);
          var max = window.ol.proj.fromLonLat([ext.east, ext.north], code);
          var olExt = [
            Math.min(min[0], max[0]), Math.min(min[1], max[1]),
            Math.max(min[0], max[0]), Math.max(min[1], max[1]),
          ];
          // Solo fija zoom con fit si ya hay tamaño (durante la transición al
          // modo molde el iframe puede no estar dimensionado y "fit" dejaría el
          // centro null → mapa en blanco). En cualquier caso se garantiza centro.
          if (size && size[0] > 0 && size[1] > 0) {
            view.fit(olExt, { size: size, duration: 0, constrainResolution: false });
          }
          if (!view.getCenter()) {
            view.setCenter([(olExt[0] + olExt[2]) / 2, (olExt[1] + olExt[3]) / 2]);
          }
          // La rotación se aplica después del fit (fit no la toca).
          if (typeof orient.rotation === "number") view.setRotation(orient.rotation);
          return true;
        } else if (impl && impl.scene && impl.camera) {
          var C = window.Cesium;
          var rect = C.Rectangle.fromDegrees(ext.west, ext.south, ext.east, ext.north);
          var set = { destination: rect };
          // Si hay orientación remota, se aplica; si no, se conserva la actual.
          if (typeof orient.heading === "number" || typeof orient.pitch === "number") {
            set.orientation = {
              heading: (typeof orient.heading === "number") ? orient.heading : 0.0,
              pitch: (typeof orient.pitch === "number") ? orient.pitch : -C.Math.PI_OVER_TWO,
              roll: (typeof orient.roll === "number") ? orient.roll : 0.0,
            };
          }
          impl.camera.setView(set);
          return true;
        }
      } catch (e) {}
      return false;
    }

    function proyeccionActual(map) {
      try {
        var impl = map.getMapImpl();
        if (impl && typeof impl.getView === "function") {
          var view = impl.getView();
          return (view && view.getProjection && view.getProjection().getCode()) || null;
        }
      } catch (e) {}
      return null;
    }

    function factorProyeccion(view, punto) {
      try {
        if (!view || typeof view.getProjection !== "function") return null;
        var proyeccion = view.getProjection();
        if (!proyeccion) return null;
        var centro = (punto && isFinite(punto[0]) && isFinite(punto[1]))
          ? [Number(punto[0]), Number(punto[1])]
          : (typeof view.getCenter === "function" ? view.getCenter() : null);
        if (!centro || !isFinite(centro[0]) || !isFinite(centro[1])) return null;
        var mpu = (typeof proyeccion.getMetersPerUnit === "function") ? Number(proyeccion.getMetersPerUnit()) : 1;
        if (!isFinite(mpu) || mpu <= 0) return null;
        var delPunto;
        if (window.ol && window.ol.proj && typeof window.ol.proj.getPointResolution === "function") {
          delPunto = window.ol.proj.getPointResolution(proyeccion, 1 / mpu, centro, "m");
        } else if (typeof proyeccion.getPointResolutionFunc === "function") {
          delPunto = Number(proyeccion.getPointResolutionFunc()(1 / mpu, centro)) * mpu;
        } else {
          delPunto = 1 / mpu;
        }
        var factor = Number(delPunto) * mpu;
        return (isFinite(factor) && factor > 0) ? factor : null;
      } catch (e) { return null; }
    }

    function resolucionMaximaDeLaProyeccion(proyeccion) {
      if (!proyeccion) return null;
      try {
        var extent = proyeccion.extentPropio
          || ((typeof proyeccion.getExtent === "function") ? proyeccion.getExtent() : null);
        if (!extent || extent.length !== 4) return null;
        var ancho = Math.abs(Number(extent[2]) - Number(extent[0]));
        var alto = Math.abs(Number(extent[3]) - Number(extent[1]));
        var mayor = Math.max(ancho, alto);
        if (!isFinite(mayor) || mayor <= 0) return null;
        return mayor / 256;
      } catch (e) { return null; }
    }

    function rehacerPiramide(map) {
      try {
        var impl = map.getMapImpl();
        if (!impl || typeof impl.getView !== "function" || typeof impl.setView !== "function") return false;
        var vista = impl.getView();
        if (!vista || typeof vista.constructor !== "function") return false;
        var proyeccion = (typeof vista.getProjection === "function") ? vista.getProjection() : null;
        var maximo = resolucionMaximaDeLaProyeccion(proyeccion);
        if (maximo === null) return false;
        if (proyeccion && !proyeccion.extentPropio && typeof proyeccion.getExtent === "function") {
          var ext = proyeccion.getExtent();
          if (ext && ext.length === 4) proyeccion.extentPropio = [ext[0], ext[1], ext[2], ext[3]];
        }
        maximo = resolucionMaximaDeLaProyeccion(proyeccion) || maximo;
        var niveles = 29;
        try {
          var tope = Number(vista.getMaxZoom());
          var suelo = Number(vista.getMinZoom());
          if (isFinite(tope) && isFinite(suelo) && tope >= suelo) niveles = Math.round(tope - suelo) + 1;
        } catch (e) {}
        var minimo = maximo / Math.pow(2, niveles - 1);
        var resolucion = Number(vista.getResolution());
        var base = (typeof vista.getUpdatedOptions_ === "function") ? vista.getUpdatedOptions_({}) : {};
        var opciones = Object.assign({}, base, {
          resolutions: undefined,
          maxResolution: maximo,
          minResolution: minimo,
          projection: proyeccion,
          center: (typeof vista.getCenter === "function") ? vista.getCenter() : undefined,
          resolution: (isFinite(resolucion) && resolucion > 0) ? resolucion : undefined,
          rotation: (typeof vista.getRotation === "function") ? vista.getRotation() : undefined,
        });
        var nueva = new (vista.constructor)(opciones);
        impl.setView(nueva);
        if (isFinite(resolucion) && resolucion > 0) {
          try { nueva.setResolution(resolucion); } catch (e) {}
        }
        return true;
      } catch (e) { return false; }
    }

    function aplicarProyeccionEnMapa(map, code) {
      if (!code || IMPL !== "ol" || !map) return false;
      try {
        var impl = map.getMapImpl();
        if (!impl || typeof impl.getView !== "function") return false;
        var vista = impl.getView();
        var proyeccionVieja = vista && typeof vista.getProjection === "function" ? vista.getProjection() : null;
        var codigoViejo = proyeccionVieja && typeof proyeccionVieja.getCode === "function" ? proyeccionVieja.getCode() : null;
        if (codigoViejo === code) return true;
        var centro = (typeof vista.getCenter === "function") ? vista.getCenter() : null;
        var resolucion = (typeof vista.getResolution === "function") ? Number(vista.getResolution()) : NaN;
        var factorViejo = factorProyeccion(vista, centro);
        var sueloPorPx = (isFinite(resolucion) && resolucion > 0 && factorViejo) ? (resolucion * factorViejo) : null;

        if (typeof map.setProjection === "function") {
          map.setProjection(code);
        } else if (window.ol && window.ol.proj && typeof window.ol.proj.get === "function") {
          vista.setProjection(window.ol.proj.get(code));
        }

        rehacerPiramide(map);

        var vistaNueva = (typeof map.getMapImpl === "function" && map.getMapImpl().getView) ? map.getMapImpl().getView() : null;
        if (vistaNueva) {
          var nuevoCentro = null;
          if (centro && proyeccionVieja && window.ol && window.ol.proj && typeof window.ol.proj.transform === "function") {
            try { nuevoCentro = window.ol.proj.transform(centro, proyeccionVieja, vistaNueva.getProjection()); } catch (e) { nuevoCentro = null; }
          }
          if (!(nuevoCentro && isFinite(nuevoCentro[0]) && isFinite(nuevoCentro[1]))) nuevoCentro = null;
          if (sueloPorPx !== null) {
            var factorNuevo = factorProyeccion(vistaNueva, nuevoCentro || centro);
            if (factorNuevo && factorNuevo > 0) {
              try { vistaNueva.setResolution(sueloPorPx / factorNuevo); } catch (e) {}
            }
          }
          if (nuevoCentro && typeof vistaNueva.setCenter === "function") {
            try { vistaNueva.setCenter(nuevoCentro); } catch (e) {}
          }
        }
        wireContinuousSync();
        return true;
      } catch (e) {
        console.warn("[vista] No se pudo cambiar la proyección a " + code + ":", e);
        return false;
      }
    }

    function readCenterZoom(map) {
      try {
        var impl = map.getMapImpl();
        if (impl && typeof impl.getView === "function") {
          var view = impl.getView();
          var c = view.getCenter();
          var proj = view.getProjection();
          var codigoProj = (proj && typeof proj.getCode === "function") ? proj.getCode() : "";
          var ll = window.ol.proj.toLonLat(c, codigoProj);
          // La rotación 2D se incluye siempre (0 = north-up) para que el resto
          // de vistas puedan replicarla. La resolución se normaliza a METROS
          // REALES de terreno por píxel (misma métrica que la medida en Cesium).
          // En EPSG:3857 coincide con resolution * cos(lat), pero en otras
          // proyecciones (p.ej. EPSG:4326 en grados) ese coseno no sirve: se
          // pregunta a la proyección con getPointResolution.
          var resolucionM = undefined;
          if (typeof view.getResolution === "function") {
            var r0 = Number(view.getResolution());
            if (isFinite(r0) && r0 > 0) {
              try {
                if (window.ol && window.ol.proj &&
                    typeof window.ol.proj.getPointResolution === "function" && proj && c) {
                  resolucionM = Number(window.ol.proj.getPointResolution(proj, r0, c, "m"));
                } else {
                  resolucionM = r0 * Math.cos(ll[1] * Math.PI / 180);
                }
              } catch (e) {
                resolucionM = r0 * Math.cos(ll[1] * Math.PI / 180);
              }
              if (!(isFinite(resolucionM) && resolucionM > 0)) resolucionM = undefined;
            }
          }
          return {
            lon: ll[0], lat: ll[1],
            zoom: (typeof view.getZoom === "function") ? view.getZoom() : undefined,
            resolution: resolucionM,
            rotation: (typeof view.getRotation === "function") ? view.getRotation() : undefined,
          };
        } else if (impl && impl.scene && impl.camera) {
          var C = window.Cesium;
          // Centro de la vista: el punto del globo al que la cámara APUNTA en el
          // centro de la pantalla (look-at), no la posición de la cámara. Con la
          // cámara inclinada (pitch/roll, omega/phi) ambos puntos difieren y usar
          // la posición desplazaría la vista sincronizada lejos de donde se mira.
          var cam = impl.camera, scene = impl.scene;
          var lon, lat;
          try {
            var ss = new C.Cartesian2(Math.floor(scene.canvas.clientWidth / 2), Math.floor(scene.canvas.clientHeight / 2));
            var ray = cam.getPickRay(ss);
            var ip = ray ? scene.globe.pick(ray, scene) : undefined;
            if (ip) {
              var cc = C.Cartographic.fromCartesian(ip);
              lon = C.Math.toDegrees(cc.longitude);
              lat = C.Math.toDegrees(cc.latitude);
            }
          } catch (e) {}
          var carto = cam.positionCartographic;
          if (typeof lon !== "number") lon = C.Math.toDegrees(carto.longitude);
          if (typeof lat !== "number") lat = C.Math.toDegrees(carto.latitude);
          return {
            lon: lon, lat: lat,
            zoom: zoomForAltitude(carto.height),
            resolution: getCesiumCenterRes(impl),
            heading: cam.heading, pitch: cam.pitch, roll: cam.roll,
          };
        }
      } catch (e) {}
      return null;
    }

    // Coloca la cámara de Cesium de modo que (lon, lat) quede en el CENTRO de
    // la pantalla, que es lo que representa el encuadre de una vista (su punto
    // de mira, no la posición de la cámara). Con la cámara inclinada los dos
    // puntos no coinciden: colocarla SOBRE el punto de mira desplazaba el
    // encuadre en cada eco con la otra vista, y devolverla a la vertical para
    // evitarlo es el salto que se notaba al inclinar (medido: pitch -0,70 →
    // -1,5708 rad al mover la celda 2D). Con la cámara vertical esto es
    // exactamente el setView de antes (destino = lon/lat/alt).
    function cesiumLookAt(impl, lon, lat, alt, heading, pitch, roll) {
      var C = window.Cesium;
      var cam = impl.camera;
      var orient = { heading: heading, pitch: pitch, roll: roll };
      try {
        var gnd = cesiumGroundHeight(impl, lon, lat);
        var suelo = (typeof gnd === "number") ? gnd : 0;
        var objetivo = C.Cartesian3.fromDegrees(lon, lat, suelo);
        var sobreSuelo = Math.max(1, alt - suelo);
        // Seno de la inclinación: 1 con la cámara vertical (nadir) y menor
        // cuanto más se inclina. La distancia cámara→punto de mira es
        // alt/seno (con nadir, exactamente la altura).
        var seno = Math.sin(-pitch);
        if (C.Transforms && C.Matrix4 && seno > 1e-4) {
          var rango = sobreSuelo / seno;
          // Dirección de la mirada en el sistema local ENU del punto de mira.
          var dir = new C.Cartesian3(
            Math.cos(pitch) * Math.sin(heading),
            Math.cos(pitch) * Math.cos(heading),
            Math.sin(pitch));
          var destino = C.Cartesian3.subtract(
            objetivo,
            C.Cartesian3.multiplyByScalar(
              C.Matrix4.multiplyByPointAsVector(C.Transforms.eastNorthUpToFixedFrame(objetivo), dir, new C.Cartesian3()),
              rango, new C.Cartesian3()),
            new C.Cartesian3());
          // Dos correcciones que se repiten juntas:
          //  - la orientación de setView se mide en el ENU de la POSICIÓN de la
          //    cámara, no en el del punto de mira: esa diferencia de curvatura
          //    (~0,25 % de la distancia) hacía que el rayo no pasase por el
          //    punto de mira y el desvío se sumaba en cada eco (medido: +90 m
          //    de latitud por segundo con la cámara a -0,70 rad);
          //  - la altura elipsoidal no es la del plano del punto de mira: a 28
          //    km la curvatura se come ~36 m y la cámara quedaba más baja en
          //    cada eco (medido: -35,8 m por eco).
          for (var i = 0; i < 4; i++) {
            var enuP = C.Transforms.eastNorthUpToFixedFrame(destino);
            var dirP = C.Matrix4.multiplyByPointAsVector(enuP, dir, new C.Cartesian3());
            C.Cartesian3.normalize(dirP, dirP);
            destino = C.Cartesian3.subtract(
              objetivo,
              C.Cartesian3.multiplyByScalar(dirP, rango, new C.Cartesian3()),
              new C.Cartesian3());
            var hPos = C.Cartographic ? C.Cartographic.fromCartesian(destino).height : undefined;
            if (typeof hPos === "number") rango += (alt - hPos) / seno;
          }
          cam.setView({ destination: destino, orientation: orient });
          return;
        }
      } catch (e) {}
      cam.setView({ destination: C.Cartesian3.fromDegrees(lon, lat, alt), orientation: orient });
    }

    function applyView(map, v) {
      try {
        // Ignora encuadres sin coordenadas válidas (p.ej. un extent rechazado
        // que derivaría en lon/lat undefined y dejaría el centro del mapa null,
        // provocando que la vista quede en blanco).
        if (!v || typeof v.lon !== "number" || typeof v.lat !== "number") return false;
        var impl = map.getMapImpl();
        if (impl && typeof impl.getView === "function") {
          var view = impl.getView();
          var c = window.ol.proj.fromLonLat([v.lon, v.lat], view.getProjection().getCode());
          view.setCenter(c);
          // La resolución llega en METROS REALES de terreno por píxel (la
          // emisora la midió con getPointResolution en OL o con el globo en
          // Cesium). Para pasarla a unidades de la proyección de esta vista se
          // divide por el factor de la PROYECCIÓN en ese centro: no vale
          // cos(lat), que solo coincide en EPSG:3857 y en una UTM (25830) hacía
          // crecer/decrecer la escala en cada eco (bucle de zoom).
          if (typeof v.resolution === "number") {
            var factor = factorProyeccion(view, c);
            if (!(factor > 0) || !isFinite(factor)) factor = Math.cos(v.lat * Math.PI / 180);
            view.setResolution(v.resolution / (factor || 1));
          }
          else if (typeof v.zoom === "number") view.setZoom(v.zoom);
          // Rotación 2D del view remoto (0 = north-up).
          if (typeof v.rotation === "number") view.setRotation(v.rotation);
          return true;
        } else if (impl && impl.scene && impl.camera) {
          var C = window.Cesium;
          var cam = impl.camera;
          var curAlt = cam.positionCartographic.height;
          // Sin inclinación ni alabeo en el mensaje se CONSERVAN los de la
          // cámara: una vista 2D no los tiene, y poner el de serie (-PI/2)
          // devolvía a la vertical la vista 3D en cada eco de la 2D.
          var applyCam = function (alt) {
            var heading = (typeof v.heading === "number") ? v.heading
              : ((typeof v.rotation === "number") ? -v.rotation
                : ((typeof cam.heading === "number") ? cam.heading : 0.0));
            var pitch = (typeof v.pitch === "number") ? v.pitch
              : ((typeof cam.pitch === "number") ? cam.pitch : -C.Math.PI_OVER_TWO);
            var roll = (typeof v.roll === "number") ? v.roll
              : ((typeof cam.roll === "number") ? cam.roll : 0.0);
            cesiumLookAt(impl, v.lon, v.lat, alt, heading, pitch, roll);
          };
          // Altitud objetivo a partir de la resolución (m/px) remota, que es
          // la métrica de escala común con OL. La conversión exacta exige
          // medir la resolución actual del centro del terreno (robusta al FoV,
          // al canvas, a la inclinación y a la curvatura del globo). Si el
          // globo aún no puede medir (primer encuadre del arranque), usar la
          // última calibración res/altitud conocida o la conversión por zoom
          // como estimación, y REINTENTAR con la medición real en cuanto la
          // geometría esté lista para no quedarnos en el zoom descalibrado.
          //
          var curRes = getCesiumCenterRes(impl);
          // Guard anti-resync: el padre re-envía el encuadre de la activa
          // varias veces (_scheduleResync) durante el arranque. Si un
          // postRender-retry ya espera para esta resolución Y el globo aún
          // no puede medir (curRes <= 0), no reiniciar: cada intento caería
          // al fallback altitudeForZoom y pisaría al postRender que SÍ va a
          // converger. Si el globo YA puede medir (curRes > 0), dejar pasar
          // para que la rama de terreno aplique directamente.
          if (typeof v.resolution === "number" &&
              impl.__cmpvRetryRes === v.resolution &&
              !(curRes > 0)) {
            return true; // postRender convergerá cuando el globo esté listo
          }
          if (typeof v.resolution === "number" && curRes > 0) {
            // Terreno consciente: con terreno cargado la resolución es
            // proporcional a la ALTURA SOBRE EL TERRENO (alt − elevación), no a
            // la altitud elipsoidal; si no, se cae a la conversión lineal.
            impl.__cmpvRetryRes = undefined; // convergencia directa
            var gnd = cesiumGroundHeight(impl, v.lon, v.lat);
            var hAb = (typeof gnd === "number") ? (curAlt - gnd) : curAlt;
            impl.__cmpvCal = curRes / Math.max(1, hAb);
            impl.__cmpvGround = gnd;
            applyCam((typeof gnd === "number") ? (gnd + hAb * (v.resolution / curRes)) : (curAlt * (v.resolution / curRes)));
          } else if (typeof v.resolution === "number") {
            // El globo aún no puede medir: usar estimación inicial y DELEGAR
            // la convergencia real al listener de postRender, que comprueba
            // en cada frame si getCesiumCenterRes ya responde y ajusta la
            // altitud en cuanto lo haga (sin ventana fija de timeout).
            var altEst;
            var gEst = cesiumGroundHeight(impl);
            if (gEst === undefined) gEst = (typeof impl.__cmpvGround === "number") ? impl.__cmpvGround : 0;
            if (impl.__cmpvCal > 0) altEst = gEst + v.resolution / impl.__cmpvCal;
            else if (typeof v.zoom === "number") altEst = altitudeForZoom(v.zoom);
            else altEst = curAlt;
            applyCam(altEst);
            // Marcar para que el postRender converja cuando el globo esté listo.
            impl.__cmpvRetryRes = v.resolution;
            impl.__cmpvRetryView = {
              lon: v.lon, lat: v.lat,
              heading: v.heading, pitch: v.pitch, roll: v.roll,
            };
          } else if (typeof v.zoom === "number") {
            applyCam(altitudeForZoom(v.zoom));
          } else {
            applyCam(curAlt);
          }
          return true;
        }
      } catch (e) {}
      return false;
    }

    // --- postMessage con el padre ----------------------------------------
    function postToParent(msg) {
      try { window.parent.postMessage(Object.assign({ vpId: VP_ID, source: "cmpv-vista" }, msg), "*"); } catch (e) {}
    }

    var _map = null;
    var _prog = 0;
    // Modo de controles dentro del iframe: true (todos), false (ninguno) o
    // "minimo" (label + botón 2D/3D + plugins declarados en views[].plugins).
    var _controlsVisible = true;
    // Etiqueta con el nombre de la vista: independiente del nivel de controles.
    var _showLabels = true;
    // Nombres de los plugins declarados explícitamente en la config de esta
    // vista (views[].plugins): sus paneles son los únicos que siguen visibles
    // en el modo "minimo".
    var _declaredPluginNames = [];
    var _panelObserver = null;
    var _configApplied = false;
    var _parentSynced = false; // el padre ya envió cmpv:setView con resolución

    function onNativeChange() {
      if (_prog > 0) return;
      var msg = buildViewMsg();
      if (msg) postToParent(msg);
    }

    // Construye el mensaje cmpv:view con extent, centro/zoom y ORIENTACIÓN de
    // la cámara (rotación 2D y heading/pitch/roll 3D). Lo usan onNativeChange,
    // updateSize y el postRender de Cesium para que el lastView del padre
    // conserve siempre la rotación.
    function buildViewMsg() {
      var msg = { type: "cmpv:view" };
      var ext = readExtent(_map);
      if (ext) msg.extent = ext;
      var cz = readCenterZoom(_map);
      if (cz) {
        msg.lon = cz.lon; msg.lat = cz.lat; msg.zoom = cz.zoom;
        if (typeof cz.resolution === "number") msg.resolution = cz.resolution;
        msg.rotation = (typeof cz.rotation === "number") ? cz.rotation : undefined;
        msg.heading = (typeof cz.heading === "number") ? cz.heading : undefined;
        msg.pitch = (typeof cz.pitch === "number") ? cz.pitch : undefined;
        msg.roll = (typeof cz.roll === "number") ? cz.roll : undefined;
      }
      return (ext || cz) ? msg : null;
    }

    function wireContinuousSync() {
      var impl = _map.getMapImpl();
      if (impl && typeof impl.getView === "function") {
        var view = impl.getView();
        view.on("change:center", onNativeChange);
        view.on("change:resolution", onNativeChange);
        // La rotación 2D también debe sincronizarse.
        view.on("change:rotation", onNativeChange);
      } else if (impl && impl.scene && impl.camera) {
        impl.camera.percentageChanged = 0.001;
        impl.camera.changed.addEventListener(onNativeChange);
      }
    }

    // Reenvía clicks de la vista al host para que plugins como information funcionen
    // cuando el comparador está abierto (las vistas son iframes sobre el mapa host).
    function wireClickSync() {
      try {
        var impl = _map.getMapImpl();
        if (impl && typeof impl.on === "function" && typeof impl.getView === "function") {
          impl.on("singleclick", function (evt) {
            try {
              var coord = evt && evt.coordinate;
              var view = impl.getView();
              var code = (view && view.getProjection && view.getProjection().getCode && view.getProjection().getCode()) || "EPSG:3857";
              var ll = null;
              if (coord && window.ol && window.ol.proj && typeof window.ol.proj.toLonLat === "function") {
                ll = window.ol.proj.toLonLat(coord, code);
              }
              postToParent({ type: "cmpv:click", coord: coord, lonlat: ll, pixel: evt && evt.pixel });
            } catch (e) {}
          });
          var lastMove = 0;
          impl.on("pointermove", function (evt) {
            try {
              var now = Date.now();
              if (now - lastMove < 80) return;
              lastMove = now;
              var coord = evt && evt.coordinate;
              var view = impl.getView();
              var code = (view && view.getProjection && view.getProjection().getCode && view.getProjection().getCode()) || "EPSG:3857";
              var ll = null;
              if (coord && window.ol && window.ol.proj && typeof window.ol.proj.toLonLat === "function") {
                ll = window.ol.proj.toLonLat(coord, code);
              }
              postToParent({ type: "cmpv:pointer", coord: coord, lonlat: ll, pixel: evt && evt.pixel, dragging: !!(evt && evt.dragging) });
            } catch (e) {}
          });
        } else if (impl && impl.scene && impl.camera && window.Cesium) {
          var C = window.Cesium;
          var handler = new C.ScreenSpaceEventHandler(impl.scene.canvas);
          handler.setInputAction(function (movement) {
            try {
              var pos = movement && (movement.position || movement.endPosition);
              if (!pos) return;
              var cartesian = impl.scene.pickPosition(pos) || impl.camera.pickEllipsoid(pos, impl.scene.globe.ellipsoid);
              if (!cartesian) return;
              var carto = C.Cartographic.fromCartesian(cartesian);
              var lon = C.Math.toDegrees(carto.longitude);
              var lat = C.Math.toDegrees(carto.latitude);
              postToParent({ type: "cmpv:click", lonlat: [lon, lat], cartesian: { x: cartesian.x, y: cartesian.y, z: cartesian.z } });
            } catch (e) {}
          }, C.ScreenSpaceEventType.LEFT_CLICK);
          // Movimiento del puntero en 3D: el host (mapInfo) también debe ver
          // las coordenadas cuando el ratón pasa por una vista Cesium (sea o no
          // la principal). Se limita igual que en OL para no inundar el puente.
          var lastMove3d = 0;
          handler.setInputAction(function (movement) {
            try {
              var now = Date.now();
              if (now - lastMove3d < 80) return;
              lastMove3d = now;
              var pos = movement && movement.endPosition;
              if (!pos) return;
              var cartesian = impl.scene.pickPosition(pos) || impl.camera.pickEllipsoid(pos, impl.scene.globe.ellipsoid);
              if (!cartesian) return;
              var carto = C.Cartographic.fromCartesian(cartesian);
              var lon = C.Math.toDegrees(carto.longitude);
              var lat = C.Math.toDegrees(carto.latitude);
              postToParent({ type: "cmpv:pointer", lonlat: [lon, lat], pixel: [pos.x, pos.y] });
            } catch (e) {}
          }, C.ScreenSpaceEventType.MOUSE_MOVE);
        }
      } catch (e) {}
    }

    function handleParentMessage(ev) {
      var d = ev.data;
      if (!d || typeof d.type !== "string") return;
      if (d.type === "cmpv:setView") {
        // Si el padre envía resolución, marcar que la sincronización por
        // resolución ya está activa: applyInitial no debe machacar la altitud.
        if (typeof d.resolution === "number") _parentSynced = true;
        _prog += 1;
        // La sincronización es SIEMPRE centro + resolución (m/px) + orientación.
        // El extent no se usa: con la cámara rotada/inclinada (kappa/omega/phi)
        // es la caja que envuelve el área girada y encajarla no replica la
        // imagen. La resolución es la métrica de escala común con el emisor.
        applyView(_map, {
          lon: d.lon, lat: d.lat, zoom: d.zoom, resolution: d.resolution,
          rotation: d.rotation, heading: d.heading, pitch: d.pitch, roll: d.roll,
        });
        setTimeout(function () { _prog = Math.max(0, _prog - 1); }, 0);
        // El movimiento de camara que ha aplicado este encuadre ocurre con el
        // guard de eco (_prog) activo, asi que su reporte se descarta y el
        // padre se queda con el estado anterior (medido: la vista 3D seguia
        // informando 6367 m/px, el de la vista por defecto del globo, con el
        // mapa ya colocado). Al soltar el guard se reenvia el estado real.
        // Solo en Cesium: en OL los cambios son síncronos y este informe
        // diferido pillaba al padre DESPUÉS de su guard de 120 ms, provocando
        // un ping-pong entre vistas que las dejaba "trancadas" al moverse.
        if (IMPL === "cesium") {
          setTimeout(function () {
            try { var m = buildViewMsg(); if (m) postToParent(m); } catch (e) {}
          }, 500);
        }
      } else if (d.type === "cmpv:getView") {
        // Responder con el estado completo (extent + centro/zoom + orientación).
        var msg = buildViewMsg();
        if (msg) postToParent(msg);
      } else if (d.type === "cmpv:setControls") {
        if (typeof d.name === "string" && d.name && ETIQUETA) ETIQUETA.textContent = d.name;
        if (typeof d.showLabels === "boolean") applyLabelsVisibility(d.showLabels);
        applyControlsVisibility(d.visible);
      } else if (d.type === "cmpv:setConfig") {
        applyConfig(d.config, d.replace === true);
      } else if (d.type === "cmpv:setProjection") {
        if (d.code && IMPL === "ol") {
          _prog += 1;
          aplicarProyeccionEnMapa(_map, d.code);
          setTimeout(function () { _prog = Math.max(0, _prog - 1); }, 0);
          setTimeout(function () {
            try { var m = buildViewMsg(); if (m) postToParent(m); } catch (e) {}
          }, 100);
        }
      } else if (d.type === "cmpv:updateSize") {
        // El padre acaba de mostrar esta vista (o cambiar su tamaño). Forzar
        // que el mapa recalcule su viewport para que pinte correctamente.
        try {
          if (_map) {
            var impl = _map.getMapImpl();
            var isCesium = !!(impl && impl.scene && impl.camera);
            if (impl && typeof impl.updateSize === "function") impl.updateSize();        // OpenLayers
            else if (isCesium && typeof impl.resize === "function") impl.resize();       // Cesium
            // Después de redimensionar, enviar el extent ACTUAL al padre.
            // OpenLayers es síncrono (updateSize actualiza de inmediato), pero
            // Cesium renderiza de forma asíncrona: el globo necesita tiempo para
            // cargar teselas y actualizar la vista. Usamos un delay mayor para
            // Cesium y uno corto para OL.
            var delay = isCesium ? 300 : 0;
            setTimeout(function () {
              // Reusar buildViewMsg: incluye extent + centro/zoom + orientación.
              var msg = buildViewMsg();
              if (msg) postToParent(msg);
            }, delay);
          }
        } catch (e) {}
      }
    }

    // --- Reconciliación de capas -----------------------------------------
    //  Los cambios del mapa anfitrión (capas base, visibilidad, opacidad,
    //  catálogo) se propagan como configuraciones sucesivas. El iframe no
    //  puede limitarse a anadir capas una vez: debe reconciliar el estado
    //  deseado con sus capas vivas para reflejar altas, bajas y cambios.
    function esCapaInterna(layer) {
      var nombre = String((layer && (layer.legend || layer.name)) || "");
      return nombre.indexOf("__") === 0;
    }

    // Clave estable de emparejamiento: tipo + identificador (name/legend/url).
    // No usa idLayer porque se regenera en cada carga/implementación.
    function claveCapa(l) {
      if (!l) return "";
      if (typeof l === "string") return "string|" + l;
      if (l.kind === "string") return "string|" + l.def;
      if (l.kind === "object") {
        var p = l.params || {};
        return (l.type || "") + "|" + (p.name || "") + "|" + (p.legend || p.url || "");
      }
      var t = l.type;
      if (t && typeof t === "object" && t.type) t = t.type;
      return (t || "") + "|" + (l.name || "") + "|" + (l.legend || l.url || "");
    }

    // Aplanar grupos en Cesium: la build de Cesium de la API trae la fachada
    // LayerGroup con un impl vacio que lanza al anadir hijas. Para la vista
    // basta con mostrar sus hijas sueltas (minimo comun con OL).
    function aplanarParaCesium(lista) {
      if (IMPL !== "cesium") return lista;
      var out = [];
      (function recorrer(arr) {
        (arr || []).forEach(function (l) {
          if (!l) return;
          if (l.kind === "object" && l.type === "LayerGroup") {
            recorrer(l.layers || []);
          } else {
            out.push(l);
          }
        });
      })(lista);
      return out;
    }

    function aplicarEstadoCapa(capa, l) {
      if (!capa || typeof capa === "string" || !l || l.kind === "string") return;
      var p = l.params || {};
      try {
        if (typeof p.visible === "boolean" && typeof capa.setVisible === "function") {
          var vis = (typeof capa.isVisible === "function") ? !!capa.isVisible() : undefined;
          if (vis !== p.visible) capa.setVisible(p.visible);
        }
      } catch (e) {}
      try {
        if (typeof p.opacity === "number" && isFinite(p.opacity) && typeof capa.setOpacity === "function") {
          var op = (typeof capa.getOpacity === "function") ? Number(capa.getOpacity()) : NaN;
          if (!isFinite(op) || Math.abs(op - p.opacity) > 0.001) capa.setOpacity(p.opacity);
        }
      } catch (e) {}
      try {
        if (typeof p.isBase === "boolean" && !!capa.isBase !== p.isBase) capa.isBase = p.isBase;
      } catch (e) {}
    }

    // Comprueba si una capa viva coincide con la serializada (estado + hijas
    // en grupos). Si el estado no coincide, se aplica; si es un grupo con
    // hijas distintas, se rehace entero.
    function capaCoincide(viva, l) {
      if (!viva || !l) return false;
      if (claveCapa(viva) !== claveCapa(l)) return false;
      if (l.kind === "string") return true;
      var p = l.params || {};
      if (typeof p.visible === "boolean") {
        try { if (typeof viva.isVisible === "function" && (!!viva.isVisible()) !== p.visible) return false; } catch (e) {}
      }
      if (typeof p.opacity === "number" && isFinite(p.opacity)) {
        try {
          if (typeof viva.getOpacity === "function" && Math.abs(Number(viva.getOpacity()) - p.opacity) > 0.001) return false;
        } catch (e) {}
      }
      if (typeof p.isBase === "boolean" && !!viva.isBase !== p.isBase) return false;
      if (l.type === "LayerGroup") {
        var hijasVivas = [];
        try { if (typeof viva.getLayers === "function") hijasVivas = viva.getLayers() || []; } catch (e) {}
        var hijasDes = Array.isArray(l.layers) ? l.layers : [];
        if (hijasVivas.length !== hijasDes.length) return false;
        for (var i = 0; i < hijasDes.length; i++) {
          if (!capaCoincide(hijasVivas[i], hijasDes[i])) return false;
        }
      }
      return true;
    }

    // Construye una capa IDEE desde su forma serializada (o devuelve el string).
    function crearCapa(l) {
      if (!l) return null;
      if (l.kind === "string") return l.def;
      var IDEE = window.IDEE;
      if (l.kind === "object" && l.type && IDEE.layer && IDEE.layer[l.type]) {
        try {
          var capa = new IDEE.layer[l.type](l.params || {});
          if (l.type === "LayerGroup" && Array.isArray(l.layers) && typeof capa.addLayers === "function") {
            var hijas = [];
            l.layers.forEach(function (hl) {
              var h = crearCapa(hl);
              if (h) hijas.push(h);
            });
            if (hijas.length) capa.addLayers(hijas);
          }
          return capa;
        } catch (e) { console.warn("[vista] Layer " + l.type + " no reconstruible:", e); }
      }
      return null;
    }

    // Reafirma estado vivo en capas recién creadas (algunas constructoras no
    // aplican visible/opacidad/isBase hasta estar en el mapa).
    function reforzarEstado(capa, l) {
      aplicarEstadoCapa(capa, l);
      if (l && l.kind !== "string" && l.type === "LayerGroup") {
        var vivas = [];
        try { if (capa && typeof capa.getLayers === "function") vivas = capa.getLayers() || []; } catch (e) {}
        var des = Array.isArray(l.layers) ? l.layers : [];
        for (var i = 0; i < des.length && i < vivas.length; i++) {
          reforzarEstado(vivas[i], des[i]);
        }
      }
    }

    function reconciliarCapas(serializadas, exacto) {
      var deseadas = aplanarParaCesium(serializadas || []);
      var vivas = [];
      try {
        (_map.getLayers() || []).forEach(function (l) {
          if (l && !esCapaInterna(l)) vivas.push(l);
        });
      } catch (e) {}
      var porClave = {};
      vivas.forEach(function (l) {
        var k = claveCapa(l);
        if (k && !porClave[k]) porClave[k] = l;
      });
      var clavesDeseadas = {};
      var quitar = [];
      var agregar = [];
      var actualizar = [];
      deseadas.forEach(function (l) {
        if (!l) return;
        var k = claveCapa(l);
        if (!k) return;
        clavesDeseadas[k] = true;
        var viva = porClave[k];
        if (viva) {
          if (l.kind !== "string" && l.type === "LayerGroup") {
            // Grupo: si las hijas o el estado no cuadran, se rehace completo.
            if (!capaCoincide(viva, l)) {
              quitar.push(viva);
              agregar.push(l);
            }
          } else {
            actualizar.push([viva, l]);
          }
        } else {
          agregar.push(l);
        }
      });
      if (exacto) {
        vivas.forEach(function (l) {
          if (!clavesDeseadas[claveCapa(l)]) quitar.push(l);
        });
      }
      var vistos = [];
      quitar = quitar.filter(function (l) {
        if (vistos.indexOf(l) !== -1) return false;
        vistos.push(l);
        return true;
      });
      if (quitar.length && typeof _map.removeLayers === "function") {
        try { _map.removeLayers(quitar); } catch (e) { console.warn("[vista] Error quitando capas:", e); }
      }
      actualizar.forEach(function (par) { aplicarEstadoCapa(par[0], par[1]); });
      if (agregar.length) {
        var nuevas = [];
        agregar.forEach(function (l) {
          var c = crearCapa(l);
          if (c) nuevas.push({ capa: c, def: l });
        });
        if (nuevas.length) {
          try {
            _map.addLayers(nuevas.map(function (x) { return x.capa; }));
            nuevas.forEach(function (x) { reforzarEstado(x.capa, x.def); });
          } catch (e) { console.warn("[vista] Error añadiendo capas:", e); }
        }
      }
    }

    // Marca los paneles (.m-panel) que pertenecen a plugins declarados en
    // views[].plugins. En modo "minimo" solo esos paneles siguen visibles; el
    // resto (controles/plugins de la API duplicados del host) se ocultan por CSS.
    function marcarPanelesDeclarados() {
      if (!_declaredPluginNames.length) return;
      var panels = document.querySelectorAll(".m-panel");
      for (var i = 0; i < panels.length; i++) {
        var p = panels[i];
        if (p.classList && p.classList.contains("cmpv-plugin-declarado")) continue;
        var etiqueta = ((typeof p.className === "string" ? p.className : "") + " " + (p.id || "")).toLowerCase();
        for (var j = 0; j < _declaredPluginNames.length; j++) {
          var sufijo = String(_declaredPluginNames[j] || "").replace(/^miPlugin_/i, "").toLowerCase();
          if (sufijo && etiqueta.indexOf(sufijo) !== -1) {
            p.classList.add("cmpv-plugin-declarado");
            break;
          }
        }
      }
    }

    // Algunos plugins crean su panel de forma asíncrona (tras COMPLETED, tras
    // cargar datos...). Un observador vuelve a marcar los paneles nuevos.
    function vigilarPanelesDeclarados() {
      if (_panelObserver || typeof window.MutationObserver !== "function") return;
      try {
        _panelObserver = new window.MutationObserver(function () { marcarPanelesDeclarados(); });
        _panelObserver.observe(document.body, { childList: true, subtree: true });
      } catch (e) { _panelObserver = null; }
    }

    // Reconstruye capas/plugins/controles serializados con el IDEE del iframe.
    // Controles y plugins solo se aplican una vez (no cambian con el anfitrión);
    // las capas se reconcilian en cada envío para reflejar el estado actual.
    function applyConfig(cfg, reemplazar) {
      if (!cfg || !_map) return;
      var IDEE = window.IDEE;
      var exacto = (reemplazar === true);
      var primera = !_configApplied;
      _configApplied = true;
      if (primera) {
        try {
          if (cfg.controls && cfg.controls.length && _map.addControls) _map.addControls(cfg.controls.slice());
        } catch (e) { console.warn("[vista] Error añadiendo controles:", e); }
        try {
          (cfg.plugins || []).forEach(function (p) {
            if (!p || !p.name) return;
            _declaredPluginNames.push(p.name);
            var antes = [];
            try { antes = Array.prototype.slice.call(document.querySelectorAll(".m-panel")); } catch (e) {}
            if (IDEE.plugin && IDEE.plugin[p.name]) {
              try { _map.addPlugin(new IDEE.plugin[p.name](p.params || {})); }
              catch (e) { console.warn("[vista] Plugin " + p.name + " no reconstruible:", e); }
            } else { console.warn("[vista] Plugin no disponible en este iframe:", p.name); }
            // Lo que haya añadido el plugin se marca como declarado, aunque
            // su nombre de clase no siga la convención g-herramienta_<name>.
            try {
              var despues = document.querySelectorAll(".m-panel");
              for (var k = 0; k < despues.length; k++) {
                if (antes.indexOf(despues[k]) === -1) despues[k].classList.add("cmpv-plugin-declarado");
              }
            } catch (e) {}
            marcarPanelesDeclarados();
          });
          vigilarPanelesDeclarados();
        } catch (e) { console.warn("[vista] Error añadiendo plugins:", e); }
      }
      if (exacto || primera) {
        try { reconciliarCapas(cfg.layers || [], exacto); }
        catch (e) { console.warn("[vista] Error reconciliando capas:", e); }
      }
      applyControlsVisibility(_controlsVisible);
    }

    // Oculta/muestra el chrome del mapa (controles/plugins IDEE + botón 2D/3D).
    // Acepta true (todo), false (nada) o "minimo" (label de la vista, botón
    // 2D/3D y solo los plugins declarados en views[].plugins).
    function applyControlsVisibility(visible) {
      var modo = (visible === false) ? false : ((visible === "minimo") ? "minimo" : true);
      _controlsVisible = modo;
      var areas = document.querySelectorAll(".m-area");
      for (var i = 0; i < areas.length; i++) areas[i].style.display = (modo === false) ? "none" : "";
      if (modo === "minimo") marcarPanelesDeclarados();
      if (document.body) document.body.classList.toggle("cmpv-minimo", modo === "minimo");
      var camb = document.querySelector(".cmpv-cambimpl");
      if (camb) camb.style.display = (modo === false) ? "none" : "";
    }

    // Pinta u oculta la etiqueta con el nombre de la vista, con independencia
    // del nivel de controles elegido.
    function applyLabelsVisibility(mostrar) {
      _showLabels = (mostrar !== false);
      if (document.body) document.body.classList.toggle("cmpv-sin-etiquetas", !_showLabels);
    }

    // --- Arranque ---------------------------------------------------------
    (async function boot() {
      try { await loadApi(); }
      catch (e) { console.error("[vista] No se pudo cargar la API-IDEE (" + IMPL + "):", e); return; }
      var IDEE = window.IDEE;
      if (IMPL === "cesium") { try { IDEE.config.DPI = 25.4 / 0.28; } catch (e) {} }
      configBaseLayers();

      _map = IDEE.map({ container: "mapaDIV" });
      window._cmpvMap = _map;
      window.mapajs = _map;

      var applyInitial = function () {
        // Si el padre ya sincronizó con resolución (cmpv:setView), no machacar
        // la altitud que la convergencia de terreno está ajustando: el zoom
        // inicial (altitudeForZoom) es solo una estimación grosera que pisaría
        // la altitud real calculada a partir de la resolución m/px del emisor.
        if (_parentSynced) return;
        _prog += 1;
        try {
          if (INIT_EPSG && IMPL === "ol" && proyeccionActual(_map) !== INIT_EPSG) {
            if (typeof _map.setProjection === "function") _map.setProjection(INIT_EPSG);
            rehacerPiramide(_map);
          }
        } catch (e) {}
        applyView(_map, { lon: INIT_LON, lat: INIT_LAT, zoom: INIT_ZOOM });
        setTimeout(function () { _prog = Math.max(0, _prog - 1); }, 0);
      };
      try { _map.on(IDEE.evt.COMPLETED, applyInitial); } catch (e) {}
      setTimeout(applyInitial, 1200);

      waitFor(function () {
        try {
          var impl = _map.getMapImpl();
          return impl && ((typeof impl.getView === "function") || (impl.scene && impl.camera));
        } catch (e) { return false; }
      }, 12000).then(function () {
        applyInitial();
        wireContinuousSync();
        wireClickSync();
        if (SVGCarga) SVGCarga.hidden = true;
        buildCambioImplButton();
        postToParent({ type: "cmpv:ready", impl: IMPL });
        // Para Cesium: el globo carga teselas de forma asíncrona. El primer
        // cmpv:ready se envía cuando scene+camera existen, pero el globo puede
        // no estar texturizado aún. Escuchamos postRender para enviar el extent
        // REAL cuando Cesium haya terminado su primer render completo.
        if (IMPL === "cesium") {
          try {
            var impl = _map.getMapImpl();
            var firstReported = false;
            impl.scene.postRender.addEventListener(function () {
              // 1) Primer reporte: enviar el estado real al padre cuando el
              //    globo ya pueda medir resolución (tiles cargadas).
              if (!firstReported) {
                try {
                  var msg = buildViewMsg();
                  if (!msg || typeof msg.resolution !== "number") return;
                  firstReported = true;
                  postToParent(msg);
                } catch (e) {}
              }
              // 2) Convergencia diferida de resolución: applyView marcó una
              //    resolución objetivo (__cmpvRetryRes) porque el globo aún
              //    no podía medir cuando llegó el primer cmpv:setView del
              //    padre. En cada frame comprobamos si el globo ya responde;
              //    en cuanto lo haga, ajustamos la altitud de la cámara para
              //    igualar la resolución objetivo y limpiamos el marcador.
              //    Esto sustituye al retry por setTimeout que expiraba antes
              //    de que las teselas de terreno estuviesen listas.
              if (typeof impl.__cmpvRetryRes === "number") {
                try {
                  var cr = getCesiumCenterRes(impl);
                  if (cr > 0) {
                    var tgtRes = impl.__cmpvRetryRes;
                    impl.__cmpvRetryRes = undefined; // limpiar ANTES de mover
                    var cam = impl.camera;
                    var h = cam.positionCartographic.height;
                    var rv = impl.__cmpvRetryView || {};
                    var gnd = cesiumGroundHeight(impl,
                      rv.lon || window.Cesium.Math.toDegrees(cam.positionCartographic.longitude),
                      rv.lat || window.Cesium.Math.toDegrees(cam.positionCartographic.latitude));
                    impl.__cmpvGround = gnd;
                    var hAb = (typeof gnd === "number") ? (h - gnd) : h;
                    impl.__cmpvCal = cr / Math.max(1, hAb);
                    var a = (typeof gnd === "number")
                      ? (gnd + hAb * (tgtRes / cr))
                      : (h * (tgtRes / cr));
                    if (Math.abs(a - h) > 0.5) {
                      cesiumLookAt(impl,
                        rv.lon || window.Cesium.Math.toDegrees(cam.positionCartographic.longitude),
                        rv.lat || window.Cesium.Math.toDegrees(cam.positionCartographic.latitude),
                        a,
                        (typeof rv.heading === "number") ? rv.heading : cam.heading,
                        (typeof rv.pitch === "number") ? rv.pitch : cam.pitch,
                        (typeof rv.roll === "number") ? rv.roll : cam.roll);
                    }
                  }
                } catch (e) {}
              }
            });
          } catch (e) {}
        } else if (IMPL === "ol") {
          // El primer estado de OL NUNCA llega por eventos: applyInitial aplica
          // el encuadre con _prog>0 y onNativeChange lo descarta (guard), y sin
          // un postRender-equivalente no hay otro disparador. Si el padre no
          // recibe este primer cmpv:view, la ref (vista OL) queda con
          // _extentReported=false y la vista Cesium encolada en
          // _pendingSyncViews para siempre: en arranque frío Cesium se queda en
          // su altitud por defecto y las vistas NO se sincronizan (ratio ~2.11x).
          // Emitir el estado inicial explícitamente tras asentar el encuadre.
          // applyInitial pudo fallar en silencio (API-IDEE aún sin cargar del
          // todo) y el setView de configuración posterior llega con _prog>0
          // (descartado por onNativeChange): reintentar hasta producir un
          // mensaje con resolution antes de publicar una sola vez.
          var firstEmitTries = 0;
          (function emitFirstView() {
            var m = buildViewMsg();
            if (m && typeof m.resolution === "number") {
              postToParent(m);
              return;
            }
            firstEmitTries += 1;
            if (firstEmitTries <= 40) setTimeout(emitFirstView, 150);
          })();
        }
      }).catch(function () {
        if (SVGCarga) SVGCarga.hidden = true;
        buildCambioImplButton();
        postToParent({ type: "cmpv:ready", impl: IMPL, warning: "map-not-detected" });
      });

      window.addEventListener("message", handleParentMessage);
    })();

    // Botón 🌐 2D/3D. Ya NO recarga por location: emite cmpv:implChange y el
    // padre regenera el srcdoc del iframe con la otra implementación.
    function buildCambioImplButton() {
      if (document.getElementById("cmpv-cambimpl-btn")) return;
      var wrap = document.createElement("div");
      wrap.className = "cmpv-cambimpl m-herramienta-container_cambImpl";
      var btn = document.createElement("button");
      btn.id = "cmpv-cambimpl-btn";
      btn.className = "buttonHerramienta_cambImpl";
      btn.title = "Cambiar a " + (IMPL === "cesium" ? "2D (OpenLayers)" : "3D (Cesium)");
      if (IMPL === "cesium") btn.classList.add("activated");
      wrap.appendChild(btn);
      document.body.appendChild(wrap);
      btn.addEventListener("click", function () {
        var target = (IMPL === "cesium") ? "ol" : "cesium";
        var st = readCenterZoom(_map) || { lon: INIT_LON, lat: INIT_LAT, zoom: INIT_ZOOM };
        postToParent({
          type: "cmpv:implChange", impl: target,
          lon: st.lon, lat: st.lat, zoom: st.zoom,
          // Orientación actual para que el cambio 2D↔3D la preserve.
          rotation: st.rotation, heading: st.heading, pitch: st.pitch, roll: st.roll,
        });
      });
      applyControlsVisibility(_controlsVisible);
    }
  }

  // =====================================================================
  //  Documento de la VENTANA sincronizada (antes: ventana.html). Ahora se
  //  genera dinámicamente y se inyecta con document.write en una ventana
  //  about:blank abierta por window.open, para que el plugin sea
  //  AUTOCONTENIDO (no depende de ficheros en mapas/).
  //  --------------------------------------------------------------------
  //  _ventanaBoot es la lógica que corre DENTRO de la ventana. Se serializa
  //  con .toString() y se incrusta en el HTML generado. Lee sus parámetros
  //  de window.__CMPV_WINPARAMS (inyectados por el padre), NO de
  //  location.search (la ventana about:blank no tiene query string útil).
  //
  //  Transporte con el maestro (idéntico a ventana.html):
  //    - http(s): BroadcastChannel "cmpv-sync-<sid>".
  //    - file://: postMessage DIRECTO con window.opener (origen opaco impide
  //      BroadcastChannel). Todos los mensajes van marcados _sync:true para
  //      que el maestro los distinga de los de sus iframes internos.
  //  Emite/recibe: cmpvSync:hello, cmpvSync:state (snapshot), cmpvSync:view.
  // =====================================================================
  function _ventanaBoot() {
    "use strict";

    // Parámetros inyectados por el padre (equivalente a ?sid=&vid= de la
    // antigua ventana.html).
    var P = window.__CMPV_WINPARAMS || {};
    var SID = P.sid || "";
    var VID = P.vid || "";
    var IS_FILE = location.protocol === "file:";
    var BASE_HOST = "https://componentes.idee.es/api-idee";

    var svc = document.getElementById("cargaSVG");
    var aviso = document.getElementById("aviso");
    var etiqueta = document.getElementById("etiqueta");

    var _map = null;
    var _prog = 0;            // anti-eco: ignoramos los cambios que aplicamos
    var _receivedState = false;
    var _built = false;
    var _builtImpl = null;
    var _syncMode = "extent";
    var _showControls = true;
    var _showLabels = true;
    var _declaredPluginNames = [];

    function showAviso(txt) {
      if (aviso) { aviso.textContent = txt; aviso.style.display = "flex"; }
    }

    /* ---------- Utilidades de carga (igual que en las vistas) ---------- */
    function loadCSS(href) {
      return new Promise(function (resolve) {
        var l = document.createElement("link");
        l.rel = "stylesheet"; l.href = href;
        l.onload = function () { resolve(); };
        l.onerror = function () { resolve(); };
        document.head.appendChild(l);
      });
    }
    function loadJS(src) {
      return new Promise(function (resolve, reject) {
        var s = document.createElement("script");
        s.src = src;
        s.onload = function () { resolve(); };
        s.onerror = function () { reject(new Error("No se pudo cargar " + src)); };
        document.head.appendChild(s);
      });
    }
    function waitFor(cond, timeoutMs) {
      return new Promise(function (resolve, reject) {
        var t0 = Date.now();
        (function poll() {
          try { if (cond()) return resolve(); } catch (e) {}
          if (Date.now() - t0 > timeoutMs) return reject(new Error("timeout"));
          setTimeout(poll, 60);
        })();
      });
    }

    /* ---------- Capas base IGN ---------- */
    function configBaseLayers() {
      var IDEE = window.IDEE;
      try {
        var base = new IDEE.layer.TMS({
          url: "https://tms-ign-base.idee.es/1.0.0/IGNBaseTodo/{z}/{x}/{-y}.jpeg",
          legend: "IGNBaseTodo", visible: true, isBase: true, tileGridMaxZoom: 17,
          name: "IGNBaseTodo_cmpv",
          attribution: '<p><b>Mapa base</b>: <a style="color:#0000FF" href="https://www.scne.es" target="_blank">SCNE</a></p>',
        }, { crossOrigin: "anonymous", displayInLayerSwitcher: false });
        IDEE.addQuickLayers({ IGNBaseTodo_cmpv: base });
        IDEE.config("tms", { base: "QUICK*IGNBaseTodo_cmpv" });
        IDEE.config.backgroundlayers = [
          { id: "mapa", title: "Callejero", layers: ["QUICK*IGNBaseTodo_cmpv"] },
          { id: "imagen", title: "Imagen", layers: ["QUICK*BASE_PNOA_MA_TMS"] },
        ];
        IDEE.proxy(false);
      } catch (e) { /* usa config por defecto */ }
    }

    /* ---------- Conversión de encuadre (idéntica a _vistaBoot) ---------- */
    function altitudeForZoom(z) { var base = 40075016.686; return (base / Math.pow(2, z)) * 1.0; }
    function zoomForAltitude(alt) { var base = 40075016.686; return Math.log2(base / Math.max(1, alt)); }

    // Factor metros reales por unidad de resolución de OL en un punto (se
    // duplica de _vistaBoot porque cada documento serializa sus funciones).
    // En EPSG:3857 coincide con cos(lat); en una UTM (25830) ~1.
    function factorProyeccion(view, punto) {
      try {
        if (!view || typeof view.getProjection !== "function") return null;
        var proyeccion = view.getProjection();
        if (!proyeccion) return null;
        var centro = (punto && isFinite(punto[0]) && isFinite(punto[1]))
          ? [Number(punto[0]), Number(punto[1])]
          : (typeof view.getCenter === "function" ? view.getCenter() : null);
        if (!centro || !isFinite(centro[0]) || !isFinite(centro[1])) return null;
        var mpu = (typeof proyeccion.getMetersPerUnit === "function") ? Number(proyeccion.getMetersPerUnit()) : 1;
        if (!isFinite(mpu) || mpu <= 0) return null;
        var delPunto;
        if (window.ol && window.ol.proj && typeof window.ol.proj.getPointResolution === "function") {
          delPunto = window.ol.proj.getPointResolution(proyeccion, 1 / mpu, centro, "m");
        } else if (typeof proyeccion.getPointResolutionFunc === "function") {
          delPunto = Number(proyeccion.getPointResolutionFunc()(1 / mpu, centro)) * mpu;
        } else {
          delPunto = 1 / mpu;
        }
        var factor = Number(delPunto) * mpu;
        return (isFinite(factor) && factor > 0) ? factor : null;
      } catch (e) { return null; }
    }

    // Resolución efectiva (metros por píxel) en el CENTRO de la pantalla de una
    // vista Cesium (ver getCesiumCenterRes en _vistaBoot): distancia sobre el
    // globo entre el rayo del centro y el del píxel inmediatamente a su
    // izquierda. Métrica de escala común con OpenLayers (view.getResolution).
    // Punto de la elipsoide WGS84 al que apunta un rayo. A diferencia de
    // scene.globe.pick(), NO necesita las teselas de terreno, asi que sirve
    // para medir la resolucion desde el primer fotograma (medido: con
    // terreno 69,00 m/px y con elipsoide 68,99 m/px en el mismo punto, la
    // diferencia es la elevacion del terreno, despreciable a esa altitud).
    function pickElipsoide(ray) {
      try {
        var C = window.Cesium;
        var it = C.IntersectionTests.rayEllipsoid(ray, C.Ellipsoid.WGS84);
        if (!it) return undefined;
        var d = new C.Cartesian3();
        C.Cartesian3.multiplyByScalar(ray.direction, it.start, d);
        var p = new C.Cartesian3();
        C.Cartesian3.add(ray.origin, d, p);
        return p;
      } catch (e) { return undefined; }
    }
    function getCesiumCenterRes(impl) {
      try {

        var C = window.Cesium;
        var cam = impl.camera, scene = impl.scene;
        var W = scene.canvas.clientWidth, H = scene.canvas.clientHeight;
        // Lienzo sin medir: los dos pixeles cae en el mismo rayo y la
        // distancia entre ellos sale 0, que no es una resolucion.
        if (!(W > 50 && H > 50)) return null;
        var c = new C.Cartesian2(Math.floor(W / 2), Math.floor(H / 2));
        var l = new C.Cartesian2(Math.floor(W / 2) - 1, Math.floor(H / 2));
        var rc = cam.getPickRay(c), rl = cam.getPickRay(l);
        var pc = rc ? scene.globe.pick(rc, scene) : undefined;
        var pl = rl ? scene.globe.pick(rl, scene) : undefined;
        // Sin teselas de terreno todavia: se mide contra la elipsoide. Es lo
        // que permite aplicar el encuadre del padre al primer fotograma en vez
        // de esperar a que el globo termine de cargar el suelo.
        if (!pc || !pl) {
          pc = rc ? pickElipsoide(rc) : undefined;
          pl = rl ? pickElipsoide(rl) : undefined;
        }
        if (!pc || !pl) return null;
        // Con la camara todavia sin colocar, el rayo del centro puede dar en
        // un punto lejisimo (o en ninguno) y la medida sale disparada
        // (medido: 6263 m/px). Se compara con la distancia ESPERADA al punto
        // de mira, que con la camara inclinada es alt/sin(inclinacion) y no
        // alt: con el limite fijo alt..1,5*alt toda inclinacion de mas de ~42
        // grados se descartaba como si la camara no estuviera colocada y la
        // vista 3D dejaba de sincronizar (medido: a -0,70 rad la medida solo
        // pasaba con el terreno cargado, y a -0,40 rad ya daba null).
        var alt = cam.positionCartographic && cam.positionCartographic.height;
        if (typeof alt === "number" && alt > 0) {
          var d = C.Cartesian3.distance(cam.positionWC, pc);
          var inc = cam.pitch;
          var esperada = alt;
          if (typeof inc === "number" && isFinite(inc) && inc < -1e-4) {
            esperada = alt / Math.sin(-inc);
          }
          if (!(esperada > 0) || !isFinite(esperada)) esperada = alt;
          if (!(d > esperada * 0.5 && d < esperada * 1.5)) return null;
        }
        return C.Cartesian3.distance(pc, pl);
      } catch (e) { return null; }
    }

    // Elevación del terreno (m sobre el elipsoide) bajo la cámara (ver
    // cesiumGroundHeight en _vistaBoot): convierte resolución m/px ↔ altitud
    // descontando el terreno, porque la resolución de un píxel es proporcional
    // a la altura sobre el terreno (alt − elevación), no a la altitud
    // elipsoidal. undefined si el terreno aún no está cargado en ese punto.
    function cesiumGroundHeight(impl, lon, lat) {
      try {
        var C = window.Cesium;
        var cam = impl.camera, scene = impl.scene;
        var globe = scene && scene.globe;
        if (!globe || !cam || !cam.positionCartographic) return undefined;
        var carto = cam.positionCartographic;
        // Sin coordenadas se consulta bajo la cámara; con ellas, en ese punto:
        // la elevación del punto de mira no es la de debajo de la cámara y, al
        // colocar la cámara, esa diferencia desplazaba el encuadre (medido:
        // 62 m de latitud por eco con la cámara a -0,70 rad).
        var consulta = carto;
        if (typeof lon === "number" && typeof lat === "number" && typeof C.Cartographic.fromDegrees === "function") {
          consulta = C.Cartographic.fromDegrees(lon, lat);
        }
        var h;
        if (typeof globe.getHeight === "function") {
          h = globe.getHeight(new C.Cartographic(consulta.longitude, consulta.latitude));
        }
        if (typeof h !== "number") {
          // Fallback: elevación del punto del globo al que apunta el centro de
          // la pantalla (look-at), si getHeight no existe o el tile aún no está.
          var W = scene.canvas.clientWidth, H = scene.canvas.clientHeight;
          var ray = cam.getPickRay(new C.Cartesian2(Math.floor(W / 2), Math.floor(H / 2)));
          var ip = ray ? globe.pick(ray, scene) : undefined;
          if (ip) h = C.Cartographic.fromCartesian(ip).height;
        }
        // Sanidad: descartar valores espurios de un globo aún sin teselas
        // cargadas (p.ej. −45 524 m). Todo terreno real de la Tierra está
        // entre −500 m (fondo del mar Muerto) y +9 000 m (Everest); además
        // el suelo no puede estar POR ENCIMA de la cámara.
        if (typeof h !== "number" || !isFinite(h)) return undefined;
        if (h < -500 || h > 9000 || h >= carto.height) return undefined;
        return h;
      } catch (e) { return undefined; }
    }

    // ¿La cámara está rotada/inclinada? Con orientación no trivial el extent
    // visible NO es comparable entre vistas (es la caja que envuelve el área
    // girada): hay que sincronizar por centro + zoom + orientación.
    function isRotatedOrientation(o) {
      if (!o || typeof o !== "object") return false;
      // Normaliza un ángulo a su equivalente en (-PI, PI]: un giro de ±2*PI es
      // un giro nulo. OL/Cesium pueden reportar rotación como múltiplos de 2*PI
      // (p.ej. -6.2831 en vez de 0); sin normalizar, una cámara sin rotar se
      // consideraría "rotada" y el iframe descartaría el extent (la vista base
      // quedaría en blanco al recibir applyView sin centro).
      function norm(a) {
        var r = a % (2 * Math.PI);
        if (r > Math.PI) r -= 2 * Math.PI;
        if (r < -Math.PI) r += 2 * Math.PI;
        return r;
      }
      // Umbral de giro Kappa (rotation/heading): al volver a giro 0, OL deja un
      // ángulo residual NO múltiplo exacto de 2π que, si se considera "rotado",
      // fuerza la sincronización por centro+zoom (conversión zoom→altitud que
      // deja en Cesium ~2.18x más zoom). Con giro residual <3° el extent encaja
      // casi exacto, así que se relaja el umbral de Kappa a 3° (0.0524 rad) y se
      // mantiene estricto el de pitch (inclinación 3D, que sí rompe el extent).
      var KAPPA = 0.0524; // 3° en radianes
      return (typeof o.rotation === "number" && Math.abs(norm(o.rotation)) > KAPPA)
        || (typeof o.heading === "number" && Math.abs(norm(o.heading)) > KAPPA)
        || (typeof o.roll === "number" && Math.abs(norm(o.roll)) > 1e-4)
        || (typeof o.pitch === "number" && Math.abs(o.pitch - (-Math.PI / 2)) > 1e-4);
    }

    function readExtent(m) {
      try {
        var impl = m.getMapImpl();
        if (impl && typeof impl.getView === "function") {
          var view = impl.getView();
          var size = impl.getSize();
          if (!size || !size[0] || !size[1]) return null;
          var ext = view.calculateExtent(size);
          var code = view.getProjection().getCode();
          var sw = window.ol.proj.toLonLat([ext[0], ext[1]], code);
          var ne = window.ol.proj.toLonLat([ext[2], ext[3]], code);
          return { west: sw[0], south: sw[1], east: ne[0], north: ne[1] };
        } else if (impl && impl.scene && impl.camera) {
          var C = window.Cesium;
          var rect = impl.camera.computeViewRectangle(impl.scene.globe.ellipsoid);
          if (!rect) {
            var carto = impl.camera.positionCartographic;
            var lon = C.Math.toDegrees(carto.longitude);
            var lat = C.Math.toDegrees(carto.latitude);
            var half = (carto.height / 40075016.686) * 180;
            return { west: lon - half, south: lat - half, east: lon + half, north: lat + half };
          }
          return {
            west: C.Math.toDegrees(rect.west), south: C.Math.toDegrees(rect.south),
            east: C.Math.toDegrees(rect.east), north: C.Math.toDegrees(rect.north),
          };
        }
      } catch (e) {}
      return null;
    }

    function applyExtent(m, ext, orient) {
      if (!ext) return false;
      orient = orient || {};
      try {
        var impl = m.getMapImpl();
        if (impl && typeof impl.getView === "function") {
          var view = impl.getView();
          var size = impl.getSize();
          var code = view.getProjection().getCode();
          var min = window.ol.proj.fromLonLat([ext.west, ext.south], code);
          var max = window.ol.proj.fromLonLat([ext.east, ext.north], code);
          var olExt = [
            Math.min(min[0], max[0]), Math.min(min[1], max[1]),
            Math.max(min[0], max[0]), Math.max(min[1], max[1]),
          ];
          // Solo fija zoom con fit si ya hay tamaño (durante la transición al
          // modo molde el iframe puede no estar dimensionado y "fit" dejaría el
          // centro null → mapa en blanco). En cualquier caso se garantiza centro.
          if (size && size[0] > 0 && size[1] > 0) {
            view.fit(olExt, { size: size, duration: 0, constrainResolution: false });
          }
          if (!view.getCenter()) {
            view.setCenter([(olExt[0] + olExt[2]) / 2, (olExt[1] + olExt[3]) / 2]);
          }
          // La rotación se aplica después del fit (fit no la toca).
          if (typeof orient.rotation === "number") view.setRotation(orient.rotation);
          return true;
        } else if (impl && impl.scene && impl.camera) {
          var C = window.Cesium;
          var rect = C.Rectangle.fromDegrees(ext.west, ext.south, ext.east, ext.north);
          var set = { destination: rect };
          // Si hay orientación remota, se aplica; si no, se conserva la actual.
          if (typeof orient.heading === "number" || typeof orient.pitch === "number") {
            set.orientation = {
              heading: (typeof orient.heading === "number") ? orient.heading : 0.0,
              pitch: (typeof orient.pitch === "number") ? orient.pitch : -C.Math.PI_OVER_TWO,
              roll: (typeof orient.roll === "number") ? orient.roll : 0.0,
            };
          }
          impl.camera.setView(set);
          return true;
        }
      } catch (e) {}
      return false;
    }

    function readCenterZoom(m) {
      try {
        var impl = m.getMapImpl();
        if (impl && typeof impl.getView === "function") {
          var view = impl.getView();
          var c = view.getCenter();
          var ll = window.ol.proj.toLonLat(c, view.getProjection().getCode());
          // La rotación 2D se incluye siempre (0 = north-up). La resolución se
          // normaliza a METROS REALES de terreno por píxel (misma métrica que
          // la medida en Cesium): la resolución de OL está en unidades de la
          // PROYECCIÓN de la vista, así que se pregunta su factor con
          // getPointResolution (≈cos(lat) en 3857, ≈1 en una UTM como 25830).
          // Los accesos a la vista se protegen con typeof: un impl con getView
          // que NO sea un view de OpenLayers (p.ej. el de Cesium en API-CNIG)
          // no debe romper el reporte.
          var resolucionM = undefined;
          if (typeof view.getResolution === "function") {
            var r0 = Number(view.getResolution());
            if (isFinite(r0) && r0 > 0) {
              var factor = factorProyeccion(view, c);
              if (!(factor > 0) || !isFinite(factor)) factor = Math.cos(ll[1] * Math.PI / 180);
              resolucionM = r0 * (factor || 1);
              if (!(isFinite(resolucionM) && resolucionM > 0)) resolucionM = undefined;
            }
          }
          return {
            lon: ll[0], lat: ll[1],
            zoom: (typeof view.getZoom === "function") ? view.getZoom() : undefined,
            resolution: resolucionM,
            rotation: (typeof view.getRotation === "function") ? view.getRotation() : undefined,
          };
        } else if (impl && impl.scene && impl.camera) {
          var C = window.Cesium;
          // Centro de la vista: el punto del globo al que la cámara APUNTA en el
          // centro de la pantalla (look-at), no la posición de la cámara. Con la
          // cámara inclinada (pitch/roll, omega/phi) ambos puntos difieren y usar
          // la posición desplazaría la vista sincronizada lejos de donde se mira.
          var cam = impl.camera, scene = impl.scene;
          var lon, lat;
          try {
            var ss = new C.Cartesian2(Math.floor(scene.canvas.clientWidth / 2), Math.floor(scene.canvas.clientHeight / 2));
            var ray = cam.getPickRay(ss);
            var ip = ray ? scene.globe.pick(ray, scene) : undefined;
            if (ip) {
              var cc = C.Cartographic.fromCartesian(ip);
              lon = C.Math.toDegrees(cc.longitude);
              lat = C.Math.toDegrees(cc.latitude);
            }
          } catch (e) {}
          var carto = cam.positionCartographic;
          if (typeof lon !== "number") lon = C.Math.toDegrees(carto.longitude);
          if (typeof lat !== "number") lat = C.Math.toDegrees(carto.latitude);
          return {
            lon: lon, lat: lat,
            zoom: zoomForAltitude(carto.height),
            resolution: getCesiumCenterRes(impl),
            heading: cam.heading, pitch: cam.pitch, roll: cam.roll,
          };
        }
      } catch (e) {}
      return null;
    }

    // Coloca la cámara de Cesium de modo que (lon, lat) quede en el CENTRO de
    // la pantalla (el encuadre de una vista es su punto de mira, no la posición
    // de la cámara). Con la cámara inclinada ambos puntos no coinciden: ver
    // cesiumLookAt de la vista (aquí se duplica porque cada documento de la
    // comparación serializa sus propias funciones).
    function cesiumLookAt(impl, lon, lat, alt, heading, pitch, roll) {
      var C = window.Cesium;
      var cam = impl.camera;
      var orient = { heading: heading, pitch: pitch, roll: roll };
      try {
        var gnd = cesiumGroundHeight(impl, lon, lat);
        var suelo = (typeof gnd === "number") ? gnd : 0;
        var objetivo = C.Cartesian3.fromDegrees(lon, lat, suelo);
        var sobreSuelo = Math.max(1, alt - suelo);
        var seno = Math.sin(-pitch);
        if (C.Transforms && C.Matrix4 && seno > 1e-4) {
          var rango = sobreSuelo / seno;
          var dir = new C.Cartesian3(
            Math.cos(pitch) * Math.sin(heading),
            Math.cos(pitch) * Math.cos(heading),
            Math.sin(pitch));
          var destino = C.Cartesian3.subtract(
            objetivo,
            C.Cartesian3.multiplyByScalar(
              C.Matrix4.multiplyByPointAsVector(C.Transforms.eastNorthUpToFixedFrame(objetivo), dir, new C.Cartesian3()),
              rango, new C.Cartesian3()),
            new C.Cartesian3());
          // La orientación se mide en el ENU de la POSICIÓN de la cámara y la
          // altura elipsoidal no es la del plano del punto de mira: se corrige
          // la posición (rayo y altura) hasta que el punto queda en el centro
          // con la altitud pedida (ver cesiumLookAt de la vista).
          for (var i = 0; i < 4; i++) {
            var enuP = C.Transforms.eastNorthUpToFixedFrame(destino);
            var dirP = C.Matrix4.multiplyByPointAsVector(enuP, dir, new C.Cartesian3());
            C.Cartesian3.normalize(dirP, dirP);
            destino = C.Cartesian3.subtract(
              objetivo,
              C.Cartesian3.multiplyByScalar(dirP, rango, new C.Cartesian3()),
              new C.Cartesian3());
            var hPos = C.Cartographic ? C.Cartographic.fromCartesian(destino).height : undefined;
            if (typeof hPos === "number") rango += (alt - hPos) / seno;
          }
          cam.setView({ destination: destino, orientation: orient });
          return;
        }
      } catch (e) {}
      cam.setView({ destination: C.Cartesian3.fromDegrees(lon, lat, alt), orientation: orient });
    }

    function applyView(m, v) {
      try {
        // Ignora encuadres sin coordenadas válidas (p.ej. un extent rechazado
        // que derivaría en lon/lat undefined y dejaría el centro del mapa null,
        // provocando que la vista quede en blanco).
        if (!v || typeof v.lon !== "number" || typeof v.lat !== "number") return false;
        var impl = m.getMapImpl();
        if (impl && typeof impl.getView === "function") {
          var view = impl.getView();
          var c = window.ol.proj.fromLonLat([v.lon, v.lat], view.getProjection().getCode());
          view.setCenter(c);
          // La resolución llega en METROS REALES de terreno por píxel (la
          // emisora la midió con getPointResolution en OL o con el globo en
          // Cesium). Para pasarla a unidades de la proyección de esta vista se
          // divide por el factor de la PROYECCIÓN en ese centro: no vale
          // cos(lat), que solo coincide en EPSG:3857 y en una UTM (25830) hacía
          // crecer/decrecer la escala en cada eco (bucle de zoom).
          if (typeof v.resolution === "number") {
            var factor = factorProyeccion(view, c);
            if (!(factor > 0) || !isFinite(factor)) factor = Math.cos(v.lat * Math.PI / 180);
            view.setResolution(v.resolution / (factor || 1));
          }
          else if (typeof v.zoom === "number") view.setZoom(v.zoom);
          // Rotación 2D del view remoto (0 = north-up).
          if (typeof v.rotation === "number") view.setRotation(v.rotation);
          return true;
        } else if (impl && impl.scene && impl.camera) {
          var C = window.Cesium;
          var cam = impl.camera;
          var curAlt = cam.positionCartographic.height;
          // Sin inclinación ni alabeo en el mensaje se CONSERVAN los de la
          // cámara: una vista 2D no los tiene, y poner el de serie (-PI/2)
          // devolvía a la vertical la vista 3D en cada eco de la 2D.
          var applyCam = function (alt) {
            var heading = (typeof v.heading === "number") ? v.heading
              : ((typeof v.rotation === "number") ? -v.rotation
                : ((typeof cam.heading === "number") ? cam.heading : 0.0));
            var pitch = (typeof v.pitch === "number") ? v.pitch
              : ((typeof cam.pitch === "number") ? cam.pitch : -C.Math.PI_OVER_TWO);
            var roll = (typeof v.roll === "number") ? v.roll
              : ((typeof cam.roll === "number") ? cam.roll : 0.0);
            cesiumLookAt(impl, v.lon, v.lat, alt, heading, pitch, roll);
          };
          // Altitud objetivo a partir de la resolución (m/px) remota, que es
          // la métrica de escala común con OL. La conversión exacta exige
          // medir la resolución actual del centro del terreno (robusta al FoV,
          // al canvas, a la inclinación y a la curvatura del globo). Si el
          // globo aún no puede medir (primer encuadre del arranque), usar la
          // última calibración res/altitud conocida o la conversión por zoom
          // como estimación, y REINTENTAR con la medición real en cuanto la
          // geometría esté lista para no quedarnos en el zoom descalibrado.
          //
          // Guard anti-resync: el padre re-envía el encuadre de la activa
          // varias veces (_scheduleResync: 0/150/500/1200/2500 ms) durante el
          // arranque para cubrir la ventana de carga. Si un retry ya está
          // convergiendo hacia la MISMA resolución objetivo, no reiniciar:
          // cada reintento restartea getCesiumCenterRes que aún vale null y
          // cae al fallback altitudeForZoom → la cámara se queda enclavada
          // en el zoom descalibrado. Solo reiniciar si la resolución cambia.
          var curRes = getCesiumCenterRes(impl);
          // Guard anti-resync: el padre re-envía el encuadre de la activa
          // varias veces (_scheduleResync) durante el arranque. Si un
          // postRender-retry ya espera para esta resolución Y el globo aún
          // no puede medir (curRes <= 0), no reiniciar: cada intento caería
          // al fallback altitudeForZoom y pisaría al postRender que SÍ va a
          // converger. Si el globo YA puede medir (curRes > 0), dejar pasar
          // para que la rama de terreno aplique directamente.
          if (typeof v.resolution === "number" &&
              impl.__cmpvRetryRes === v.resolution &&
              !(curRes > 0)) {
            return true; // postRender convergerá cuando el globo esté listo
          }
          if (typeof v.resolution === "number" && curRes > 0) {
            // Terreno consciente: con terreno cargado la resolución es
            // proporcional a la ALTURA SOBRE EL TERRENO (alt − elevación), no a
            // la altitud elipsoidal; si no, se cae a la conversión lineal.
            impl.__cmpvRetryRes = undefined; // convergencia directa
            var gnd = cesiumGroundHeight(impl, v.lon, v.lat);
            var hAb = (typeof gnd === "number") ? (curAlt - gnd) : curAlt;
            impl.__cmpvCal = curRes / Math.max(1, hAb);
            impl.__cmpvGround = gnd;
            applyCam((typeof gnd === "number") ? (gnd + hAb * (v.resolution / curRes)) : (curAlt * (v.resolution / curRes)));
          } else if (typeof v.resolution === "number") {
            // El globo aún no puede medir: usar estimación inicial y DELEGAR
            // la convergencia real al listener de postRender, que comprueba
            // en cada frame si getCesiumCenterRes ya responde y ajusta la
            // altitud en cuanto lo haga (sin ventana fija de timeout).
            var altEst;
            var gEst = cesiumGroundHeight(impl);
            if (gEst === undefined) gEst = (typeof impl.__cmpvGround === "number") ? impl.__cmpvGround : 0;
            if (impl.__cmpvCal > 0) altEst = gEst + v.resolution / impl.__cmpvCal;
            else if (typeof v.zoom === "number") altEst = altitudeForZoom(v.zoom);
            else altEst = curAlt;
            applyCam(altEst);
            // Marcar para que el postRender converja cuando el globo esté listo.
            impl.__cmpvRetryRes = v.resolution;
            impl.__cmpvRetryView = {
              lon: v.lon, lat: v.lat,
              heading: v.heading, pitch: v.pitch, roll: v.roll,
            };
          } else if (typeof v.zoom === "number") {
            applyCam(altitudeForZoom(v.zoom));
          } else {
            applyCam(curAlt);
          }
          return true;
        }
      } catch (e) {}
      return false;
    }

    // Solo centro (modo sincronización "center": cada vista conserva su zoom).
    function applyCenterOnly(m, lon, lat, orient) {
      orient = orient || {};
      try {
        var impl = m.getMapImpl();
        if (impl && typeof impl.getView === "function") {
          var view = impl.getView();
          view.setCenter(window.ol.proj.fromLonLat([lon, lat], view.getProjection().getCode()));
          if (typeof orient.rotation === "number") view.setRotation(orient.rotation);
          return true;
        } else if (impl && impl.scene && impl.camera) {
          var cam = impl.camera;
          var heading = (typeof orient.heading === "number") ? orient.heading
            : ((typeof orient.rotation === "number") ? -orient.rotation
              : ((typeof cam.heading === "number") ? cam.heading : 0.0));
          var pitch = (typeof orient.pitch === "number") ? orient.pitch
            : ((typeof cam.pitch === "number") ? cam.pitch : -window.Cesium.Math.PI_OVER_TWO);
          var roll = (typeof orient.roll === "number") ? orient.roll
            : ((typeof cam.roll === "number") ? cam.roll : 0.0);
          cesiumLookAt(impl, lon, lat, cam.positionCartographic.height, heading, pitch, roll);
          return true;
        }
      } catch (e) {}
      return false;
    }

    /* ---------- Reconstrucción de capas/plugins/controles ---------- */
    function marcarPanelesDeclarados() {
      if (!_declaredPluginNames.length) return;
      var panels = document.querySelectorAll(".m-panel");
      for (var i = 0; i < panels.length; i++) {
        var p = panels[i];
        if (p.classList && p.classList.contains("cmpv-plugin-declarado")) continue;
        var etiqueta = ((typeof p.className === "string" ? p.className : "") + " " + (p.id || "")).toLowerCase();
        for (var j = 0; j < _declaredPluginNames.length; j++) {
          var sufijo = String(_declaredPluginNames[j] || "").replace(/^miPlugin_/i, "").toLowerCase();
          if (sufijo && etiqueta.indexOf(sufijo) !== -1) {
            p.classList.add("cmpv-plugin-declarado");
            break;
          }
        }
      }
    }
    function applyConfig(cfg) {
      if (!cfg || !_map) return;
      var IDEE = window.IDEE;
      try {
        var layers = [];
        (cfg.layers || []).forEach(function (l) {
          if (!l) return;
          if (l.kind === "string") { layers.push(l.def); }
          else if (l.kind === "object" && l.type && IDEE.layer && IDEE.layer[l.type]) {
            try { layers.push(new IDEE.layer[l.type](l.params || {})); }
            catch (e) { console.warn("[ventana] Layer " + l.type + " no reconstruible:", e); }
          }
        });
        if (layers.length) _map.addLayers(layers);
      } catch (e) { console.warn("[ventana] Error añadiendo capas:", e); }
      try {
        if (cfg.controls && cfg.controls.length && _map.addControls) _map.addControls(cfg.controls.slice());
      } catch (e) { console.warn("[ventana] Error añadiendo controles:", e); }
      try {
        (cfg.plugins || []).forEach(function (p) {
          if (!p || !p.name) return;
          if (_declaredPluginNames.indexOf(p.name) === -1) _declaredPluginNames.push(p.name);
          if (IDEE.plugin && IDEE.plugin[p.name]) {
            try { _map.addPlugin(new IDEE.plugin[p.name](p.params || {})); }
            catch (e) { console.warn("[ventana] Plugin " + p.name + " no reconstruible:", e); }
          } else { console.warn("[ventana] Plugin no disponible:", p.name); }
        });
        marcarPanelesDeclarados();
      } catch (e) { console.warn("[ventana] Error añadiendo plugins:", e); }
    }

    function applyControlsVisibility(visible) {
      _showControls = (visible === 'minimo') ? 'minimo' : (visible !== false && visible !== 'ninguno');
      var mostrar = (_showControls !== false);
      var areas = document.querySelectorAll(".m-area");
      for (var i = 0; i < areas.length; i++) areas[i].style.display = mostrar ? "" : "none";
      if (document.body) document.body.classList.toggle("cmpv-minimo", _showControls === "minimo");
      if (_showControls === "minimo") marcarPanelesDeclarados();
    }

    /* ---------- Sincronización de cámara con el maestro ---------- */
    function send(msg) {
      msg._sync = true;
      if (!IS_FILE) {
        if (window.bcSync) { try { window.bcSync.postMessage(msg); } catch (e) {} }
      } else if (window.opener) {
        try { window.opener.postMessage(msg, "*"); } catch (e) {}
      }
    }

    function onNativeChange() {
      if (_prog > 0) return;
      var msg = { type: "cmpvSync:view", viewId: VID };
      var ext = readExtent(_map);
      if (ext) msg.state = { extent: ext };
      var cz = readCenterZoom(_map);
      if (cz) {
        msg.state = msg.state || {};
        msg.state.lon = cz.lon; msg.state.lat = cz.lat; msg.state.zoom = cz.zoom;
        // Resolución (m/px reales): métrica de escala común con OL.
        msg.state.resolution = cz.resolution;
        // Orientación de la cámara: rotación 2D y heading/pitch/roll 3D.
        msg.state.rotation = cz.rotation;
        msg.state.heading = cz.heading;
        msg.state.pitch = cz.pitch;
        msg.state.roll = cz.roll;
      }
      if (msg.state) send(msg);
    }

    function wireContinuousSync() {
      var impl = _map.getMapImpl();
      if (impl && typeof impl.getView === "function") {
        var view = impl.getView();
        view.on("change:center", onNativeChange);
        view.on("change:resolution", onNativeChange);
        // La rotación 2D también debe sincronizarse.
        view.on("change:rotation", onNativeChange);
      } else if (impl && impl.scene && impl.camera) {
        impl.camera.percentageChanged = 0.001;
        impl.camera.changed.addEventListener(onNativeChange);
      }
    }

    // Aplica un encuadre recibido del maestro (respeta el modo de
    // sincronización de la sesión: "extent"/"full" o "center" solo centro).
    function applyRemote(state) {
      if (!_map || !state) return;
      _prog += 1;
      try {
        if (_syncMode === "center" && typeof state.lon === "number") {
          applyCenterOnly(_map, state.lon, state.lat, state);
        } else if (typeof state.lon === "number") {
          // La sincronización es SIEMPRE centro + resolución (m/px) + orientación.
          // El extent no se usa: con la cámara rotada/inclinada es la caja que
          // envuelve el área girada y encajarla no replica la imagen. La
          // resolución es la métrica de escala común con el emisor.
          applyView(_map, {
            lon: state.lon, lat: state.lat, zoom: state.zoom, resolution: state.resolution,
            rotation: state.rotation, heading: state.heading, pitch: state.pitch, roll: state.roll,
          });
        }
      } catch (e) {}
      setTimeout(function () { _prog = Math.max(0, _prog - 1); }, 0);
    }

    /* ---------- Construcción del mapa de la vista ---------- */
    function loadApi(impl) {
      var suf = (impl === "cesium") ? "cesium" : "ol";
      return loadCSS(BASE_HOST + "/assets/css/apiidee." + suf + ".min.css")
        .then(function () { return loadJS(BASE_HOST + "/vendor/browser-polyfill.js"); })
        .then(function () { return loadJS(BASE_HOST + "/js/apiidee." + suf + ".min.js"); })
        .then(function () { return loadJS(BASE_HOST + "/js/configuration.js"); })
        .then(function () {
          return waitFor(function () { return window.IDEE && window.IDEE.map; }, 8000);
        });
    }

    function build(v, impl) {
      _built = true;
      _builtImpl = impl;
      loadApi(impl).then(function () {
        var IDEE = window.IDEE;
        if (impl === "cesium") { try { IDEE.config.DPI = 25.4 / 0.28; } catch (e) {} }
        configBaseLayers();
        _map = IDEE.map({ container: "mapaDIV" });
        window._cmpvMap = _map;
        var applyInitial = function () { if (v.lastView) applyRemote(v.lastView); };
        try { _map.on(IDEE.evt.COMPLETED, applyInitial); } catch (e) {}
        waitFor(function () {
          try {
            var i = _map.getMapImpl();
            return i && ((typeof i.getView === "function") || (i.scene && i.camera));
          } catch (e) { return false; }
        }, 12000).then(function () {
          applyInitial();
          wireContinuousSync();
          applyConfig(v.config);
          applyControlsVisibility(_showControls);
          if (svc) svc.hidden = true;
          if (aviso) aviso.style.display = "none";
        }).catch(function () {
          if (svc) svc.hidden = true;
          applyConfig(v.config);
          applyControlsVisibility(_showControls);
          if (aviso) aviso.style.display = "none";
        });
      }).catch(function (err) {
        if (svc) svc.hidden = true;
        showAviso("No se pudo cargar la API-CNIG (" + impl + "): " + (err && err.message ? err.message : err));
      });
    }

    /* ---------- Recepción de mensajes del maestro ---------- */
    function onState(snap) {
      _receivedState = true;
      if (!snap || !snap.views) return;
      if (snap.syncMode === "center" || snap.syncMode === "extent") _syncMode = snap.syncMode;
      if (typeof snap.showLabels === "boolean") _showLabels = snap.showLabels;
      if (snap.showControls !== undefined) {
        // Si el mapa ya está construido, aplica el cambio en vivo (ocultar/
        // mostrar los controles/plugins). applyControlsVisibility también
        // guarda _showControls.
        if (_built) applyControlsVisibility(snap.showControls);
        else _showControls = (snap.showControls === 'minimo') ? 'minimo'
          : (snap.showControls !== false && snap.showControls !== 'ninguno');
      }

      var v = null;
      (snap.views || []).forEach(function (sv) { if (sv.id === VID) v = sv; });
      if (!v) {
        showAviso("La vista \"" + VID + "\" ya no existe en la comparación de la ventana principal.");
        return;
      }
      if (etiqueta) {
        etiqueta.textContent = v.name || VID;
        etiqueta.style.display = _showLabels ? "" : "none";
      }
      document.title = (v.name || VID) + " · sincronizada";

      var impl = (v.impl === "cesium") ? "cesium" : "ol";
      if (!_built) { build(v, impl); return; }
      if (impl !== _builtImpl) {
        // El maestro cambió la implementación 2D/3D: recargamos para que
        // esta página cargue el bundle correcto.
        location.reload();
        return;
      }
      if (v.lastView) applyRemote(v.lastView);
    }

    function handle(msg) {
      if (!msg || typeof msg.type !== "string") return;
      if (msg.type === "cmpvSync:state") onState(msg.snapshot);
      else if (msg.type === "cmpvSync:view" && msg.viewId === VID) applyRemote(msg.state);
    }

    // Conecta y saluda al maestro (con reintentos hasta recibir estado).
    function connect() {
      if (!IS_FILE && ("BroadcastChannel" in window)) {
        try {
          window.bcSync = new BroadcastChannel("cmpv-sync-" + SID);
          window.bcSync.onmessage = function (ev) { handle(ev.data); };
        } catch (e) { window.bcSync = null; }
      }
      if (IS_FILE || !window.bcSync) {
        window.addEventListener("message", function (ev) {
          var m = ev.data;
          if (m && m._sync === true) handle(m);
        });
      }
      var tries = 0;
      (function hello() {
        send({ type: "cmpvSync:hello" });
        if (!_receivedState && tries++ < 20) setTimeout(hello, 400);
      })();
    }

    connect();
  }

  class miPlugin_comparacionVistas {
    /**
     * @param {Object} options
     * @param {string} [options.id]
     *
     * El documento de cada vista (iframe) se genera dinámicamente vía srcdoc
     * (el plugin es autocontenido; ya no depende de vista.html/vista.js).
     *
     * --- Configuración de comparación INICIAL (arranca en cualquier modo) ---
     * @param {("single"|"swipe"|"mirror")} [options.mode="single"] Modo inicial.
     * @param {Object} [options.swipe] Cortinilla: { layout:"1x1"|"2x1"|"1x2"|"2x2" }.
     * @param {Object} [options.layout] Espejo: { type:"grid", rows, cols } o { type:"custom", spec:[1,3,1] }.
     * @param {boolean} [options.sync=true] Sincronizar encuadre entre vistas.
     * @param {boolean|string} [options.showControls=true] Controles en vistas:
     *   `true` (compat, solo vista principal con controles completos), `false`
     *   (ninguno) o `'minimo'` (etiqueta + botón 2D/3D en cada vista y solo los
     *   plugins declarados en `views[].plugins`).
     * @param {("tab"|"popup")} [options.windowKind="tab"] Cómo abrir la ventana
     *   sincronizada: "tab" (pestaña reutilizable) o "popup" (ventana nueva).
     *
     * --- Vistas iniciales (cada una con su config de mapa) ---
     * @param {Array<Object>} [options.views] Lista de vistas. Cada vista:
     *   {
     *     name?: string,
     *     implementation?: "2D"|"3D"|"ol"|"cesium",   // acepta ambos formatos
     *     center?: [lon,lat] | {lon,lat}, zoom?: number,
     *     isPrimary?: boolean,                         // vista principal (clonada al "Crear")
     *     layers?: Array<IDEE.layer.* | string>,       // objetos IDEE.layer o strings API
     *     plugins?: Array<IDEE.plugin.* | {name,params}>,
     *     controls?: Array<string>                     // p.ej. ["scale","panzoom"]
     *   }
     *   NOTA: no se aceptan objetos IDEE.map (el motor OL/Cesium es único por
     *   documento). Sí se aceptan IDEE.layer / IDEE.plugin: se serializan aquí y
     *   se reconstruyen dentro de cada iframe.
     *   Si una vista no trae configuración de mapa (sin `layers`), se resuelve
     *   con el mapa anfitrión: sus capas, su motor (si la vista no declara
     *   `implementation`) y su encuadre (si no declara `center`/`zoom`). Es el
     *   mapa que se está viendo, que es el que se quiere comparar.
     *   Si NO se declara `views`, TODAS las vistas se derivan del mapa anfitrión:
     *   se leen su implementación, su encuadre y sus capas (ver
     *   _capturarMapaVivo) y las celdas alternan ese motor con el otro (2D/3D).
     *   Es lo que hace un visualizador que ya configura su mapa en IDEE.map(): no
     *   repite aquí lo mismo.
     * @param {Array<number|string>} [options.slots] Qué vista ocupa cada slot
     *   inicial (por índice o id). Opcional.
     *
     * --- Retrocompatibilidad ---
     * @param {number} [options.lon] Centro inicial (lon). Def. -3.70
     * @param {number} [options.lat] Centro inicial (lat). Def. 40.42
     * @param {number} [options.zoom] Zoom inicial. Def. 12
     *
     * --- Colores (esquema comun del repositorio) ---
     * @param {string|Object} [options.color1] Color de fondo. Un color o un
     *   objeto {active, deactive}.
     * @param {string|Object} [options.color2] Color de borde. Un color o un
     *   objeto {active, deactive}.
     * @param {string|Object} [options.color3] Color de icono y texto. Un color o
     *   un objeto {active, deactive}.
     */
    constructor(options = {}) {
      this.name = "miPlugin_comparacionVistas";
      this.options = options || {};
      // Comportamiento ante comparacionVistas (transversal). Un comparador anidado
      // no tiene sentido dentro de otro comparador: por defecto 'ocultar'.
      this.compatibilidadComparador = this.options.compatibilidadComparador || 'ocultar';
      this.id = this.options.id || ("comparacionVistas-" + nextUid());
      this.initLon = (typeof this.options.lon === "number") ? this.options.lon : -3.70;
      this.initLat = (typeof this.options.lat === "number") ? this.options.lat : 40.42;
      this.initZoom = (typeof this.options.zoom === "number") ? this.options.zoom : 12;
      // ¿El constructor fijó el encuadre a mano? Los tres valores de arriba son
      // valores por defecto; esto distingue los puestos a propósito, que mandan
      // sobre el encuadre del mapa vivo en las vistas que no traen el suyo.
      this._encuadreDeclarado = {
        lon: (typeof this.options.lon === "number"),
        lat: (typeof this.options.lat === "number"),
        zoom: (typeof this.options.zoom === "number"),
      };

      // Colores configurables, con el mismo reparto y los mismos valores por
      // defecto que el resto de plugins del repositorio (color1 = fondo,
      // color2 = borde, color3 = icono y texto). Este plugin tiene ademas su
      // propia paleta --cmpv-* (comparacionVistas.css) para la barra de division
      // y su tirador, que el usuario cambia con sus propios selectores de color;
      // las variables de aqui son las del esquema comun, que se ponen en el
      // contenedor para que todo lo que las use tome el color del constructor.
      this.color1 = (options.color1 !== undefined) ? options.color1 : { active: '#ffffff', deactive: 'orangered' };
      this.color2 = (options.color2 !== undefined) ? options.color2 : { active: '#71A7D3', deactive: '#ffffff' };
      this.color3 = (options.color3 !== undefined) ? options.color3 : { active: '#71A7D3', deactive: '#ffffff' };

      // Icono del boton del mapa (ruta o URL de un SVG, igual que en
      // miPlugin_catalogo). Ese boton es la entrada al comparador: al
      // pulsarlo desaparece y aparece la barra.
      this.icon = options.icon || options.icono || options.svg || ICONO_COMPARACION || null;

      this.supra = null;
      // Barra propia y supraplugins anidados que se le cuelgan.
      this._supra = null;
      this._suprasAnidados = [];
      this._panelMapa = null;
      this._controlMapa = null;
      this._botonMapa = null;
      this.ui = null;
      // El sidenav se saca de this.ui y vive aparte (ver _sacarSidenavDeLaBarra).
      this._nav = null;
      this._workArea = null;
      // Lo leido del mapa anfitrion cuando el visualizador NO parametriza
      // vistas (ver _capturarMapaVivo). null = todavia sin capturar.
      this._mapaVivo = null;
      // Verdadero mientras setState() reabre el comparador tras un cambio
      // 2D/3D: la UI se monta sin repartir motores ni reaplicar la comparacion
      // inicial, porque las vistas ya vienen del snapshot.
      this._restaurando = false;

      // view = { id, name, impl:'ol'|'cesium', iframe, div, ready, lastView,
      //          _progUpdates, config:{layers,plugins,controls} }
      this.views = [];
      // Modo inicial (single/swipe/mirror/molde). Retrocompat: single.
      this.mode = (["single", "swipe", "mirror", "molde"].indexOf(this.options.mode) !== -1)
        ? this.options.mode : "single";
      this.sync = (this.options.sync !== false);
      this.syncMode = (this.options.syncMode === "center") ? "center" : "extent";
      // Controles dentro de cada vista: 'todos' (todos los plugins), 'minimo'
      // (etiqueta + 2D/3D y solo plugins declarados) o false (ninguno). Se
      // acepta el booleano true como retrocompat de 'todos'.
      var sc = this.options.showControls;
      this.showControls = (sc === false || sc === 'ninguno') ? false
        : (sc === 'minimo' ? 'minimo' : 'todos');
      // Etiqueta con el nombre de la vista: independiente de los controles.
      this.showLabels = (this.options.showLabels !== false);
      this.activeViewId = null;

      // Cortinilla: divisor vertical siempre presente (izq|der). Opcionalmente,
      // cada lado se subdivide con un divisor horizontal propio.
      //   "1x1" = 2 vistas:  izq | der
      //   "2x1" = 3 vistas:  izq | (der-arr / der-abj)
      //   "1x2" = 3 vistas:  (izq-arr / izq-abj) | der
      //   "2x2" = 4 vistas:  (izq-arr / izq-abj) | (der-arr / der-abj)
      // slots[] es un array plano de viewIds en orden:
      //   [izq (o izq-arr), izq-abj?, der (o der-arr), der-abj?]
      var sw = this.options.swipe || {};
      this.swipe = {
        layout: sw.layout || "1x1",       // "1x1"|"2x1"|"1x2"|"2x2"
        slots: [],                         // [viewId, ...]
        posV: 0.5,                         // posición divisor vertical (0..1)
        posHL: 0.5,                        // posición divisor horizontal izquierdo (0..1)
        posHR: 0.5,                        // posición divisor horizontal derecho (0..1)
      };

      // Estilo de los divisores (barras y tirador).
      this._divStyle = {
        visible: true,
        color: "#ffffff",
        width: 4,
        handleColor: "#f57105",
        handleSize: 32,
      };

      // Espejo: array de FILAS (cada fila = array de viewIds). Grid irregular
      // permitido. Se inicializa al entrar en modo espejo si está vacío.
      this.grid = [];
      // Tipo de disposición del espejo y su especificación inicial.
      var lay = this.options.layout || {};
      this.layoutType = (lay.type === "custom") ? "custom" : "grid";
      this._initGridRows = (typeof lay.rows === "number") ? lay.rows : 1;
      this._initGridCols = (typeof lay.cols === "number") ? lay.cols : 2;
      this.customSpec = Array.isArray(lay.spec) && lay.spec.length ? lay.spec.slice() : [1, 2];

      // Molde(s): vistas superpuestas; la SUPERIOR de cada molde se recorta con
      // una figura (SVG clip-path) y por la abertura se ve la vista BASE.
      //   molds[] = array de moldes; cada uno recorta SU PROPIA vista superior
      //   (topId) con su figura; la base es COMPARTIDA por todos (moldBaseId).
      //   moldSelId = molde activo en el panel de configuración
      //   cx/cy     = centro de la figura en % del stage
      //   radius    = radio de la figura en % del lado menor del stage
      //   angle     = rotación de la figura en grados
      var mo = this.options.mold;
      var moldList = Array.isArray(mo) ? mo : (mo ? [mo] : [{}]);
      this.molds = [];
      moldList.forEach(function (m, i) {
        this.molds.push({
          id: "m" + ((m && m.id != null) ? m.id : (i + 1)),
          shape: (m && m.shape) || "circle",  // circle|ellipse|rect|triangle|diamond|pentagon|hexagon|octagon|star|heart|duck
          topId: null,
          cx: (m && typeof m.cx === "number") ? m.cx : 50,
          cy: (m && typeof m.cy === "number") ? m.cy : 50,
          radius: (m && typeof m.radius === "number") ? m.radius : 25,
          angle: (m && typeof m.angle === "number") ? m.angle : 0,
          followPointer: !!(m && m.followPointer),  // el molde sigue al puntero del ratón
          zoom: (m && typeof m.zoom === "number" && m.zoom >= 1) ? m.zoom : 1,  // aumentos (1 = sin lupa)
        });
      }, this);
      if (!this.molds.length) {
        this.molds.push({ id: "m1", shape: "circle", topId: null, cx: 50, cy: 50, radius: 25, angle: 0, followPointer: false, zoom: 1 });
      }
      this._moldSeq = this.molds.length;   // ids únicos al añadir moldes en runtime
      this.moldBaseId = null;
      this.moldSelId = this.molds[0].id;

      // Config de vistas iniciales (serializada, lista para consumir en addTo).
      this._initialViews = this._normalizeInitialViews(this.options.views);
      this._initialSlots = Array.isArray(this.options.slots) ? this.options.slots.slice() : null;

      // Vistas que esperan sincronización inicial (la ref no ha reportado extent).
      this._pendingSyncViews = new Set();

      // ── Ventana sincronizada (BroadcastChannel) ──────────────────────
      // rol: "master" (ventana normal) | "child" (espejo abierto con 🔗).
      // El child recibe ?sync=child&sid=<sesión> en su URL y refleja la sesión
      // del maestro: estado estructural (vistas/modo/slots/molde) y encuadres.
      // Es BIDIRECCIONAL: cualquier ventana puede interactuar.
      var qp = new URLSearchParams(location.search);
      this.syncRole = (qp.get("sync") === "child") ? "child" : "master";
      this.syncSid = qp.get("sid") || null;
      this.syncViewId = null;   // vista elegida para las ventanas sincronizadas
      // Cómo se abre la ventana sincronizada: "tab" (pestaña reutilizable) o
      // "popup" (ventana nueva separada). Configurable en Opciones → Ventanas.
      this.syncWinKind = (this.options.windowKind === "popup") ? "popup" : "tab";
      this._syncChannel = null;
      this._applyingRemote = false;   // suprime republicación al aplicar estado remoto
      this._stateDirty = false;       // debounce de publicación de estado
      this._syncHelloTimer = null;
      this._remotePending = null;     // encuadres remotos para vistas aún no listas

      // Escucha global de mensajes de los iframes.
      var self = this;
      this._onMessage = function (ev) { self._handleViewMessage(ev); };
      window.addEventListener("message", this._onMessage);

      // Si el comparador está abierto, el botón global de cambioImpl debe actuar
      // sobre la vista activa (iframe), no sobre el mapa anfitrión oculto.
      this._onHostCambioImplClick = function (ev) {
        try {
          if (!self.barraVisible()) return;
          var t = ev.target;
          var btn = (t && t.closest) ? t.closest('#APIIDEE-herramienta-button,.buttonHerramienta_cambImpl') : null;
          if (!btn) return;
          var v = self.getView(self.activeViewId) || self.views[0];
          if (!v) return;
          ev.preventDefault();
          ev.stopPropagation();
          if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
          self.toggleImpl(v.id);
        } catch (e) {}
      };
      document.addEventListener('click', this._onHostCambioImplClick, true);

      // Cierra el canal al salir (evita ventanas espejo colgadas).
      this._onUnload = function () {
        if (self._syncChannel) { try { self._syncChannel.close(); } catch (e) {} }
        if (self._syncHelloTimer) clearTimeout(self._syncHelloTimer);
      };
      window.addEventListener("beforeunload", this._onUnload);
    }

    // =====================================================================
    //  Normalización / serialización de configuración
    // =====================================================================
    // Acepta "2D"/"3D" y "ol"/"cesium"; devuelve siempre "ol"|"cesium".
    _normalizeImpl(impl) {
      if (impl === "cesium" || impl === "3D" || impl === "3d") return "cesium";
      return "ol"; // "2D","ol" y cualquier otro -> ol
    }

    // Extrae {lon,lat} de center:[lon,lat] | {lon,lat}.
    _normalizeCenter(center) {
      if (Array.isArray(center) && center.length >= 2) {
        return { lon: Number(center[0]), lat: Number(center[1]) };
      }
      if (center && typeof center === "object" && typeof center.lon === "number") {
        return { lon: center.lon, lat: center.lat };
      }
      return null;
    }

    // Estado vivo de una capa (los setters de la API no actualizan
    // constructorParameters, así que la serialización debe leer el estado real
    // del mapa en cada sincronización).
    _estadoVivoCapa(layer) {
      var out = {};
      try {
        if (typeof layer.isVisible === "function") out.visible = !!layer.isVisible();
        else if (typeof layer.visible === "boolean") out.visible = layer.visible;
      } catch (e) {}
      try {
        if (typeof layer.getOpacity === "function") {
          var op = Number(layer.getOpacity());
          if (isFinite(op)) out.opacity = op;
        }
      } catch (e) {}
      try { if (typeof layer.isBase === "boolean") out.isBase = layer.isBase; } catch (e) {}
      return out;
    }

    // Serializa un layer para transportarlo al iframe y reconstruirlo allí.
    // Acepta: string (definición API-IDEE) u objeto IDEE.layer.* (usa su
    // constructorParameters). Devuelve { kind, ... } o null si no se puede.
    _serializeLayer(layer) {
      if (!layer) return null;
      if (typeof layer === "string") return { kind: "string", def: layer };
      // Ya serializado (viene de un JSON externo con configViewsJSON): devolver tal cual.
      if (layer.kind === "string" && layer.def) return layer;
      if (layer.kind === "object" && layer.type && layer.params) return layer;
      // Objeto plano { type, params } (formato abreviado para JSON externo):
      // equivale a { kind:"object", type, params }.
      if (typeof layer.type === "string" && typeof layer.params === "object" && !layer.constructorParameters) {
        try { return { kind: "object", type: layer.type, params: JSON.parse(JSON.stringify(layer.params)) }; }
        catch (e) { /* no serializable */ }
      }
      // Objeto IDEE.layer.*: type ("WMS","GeoJSON","TMS"...) + constructorParameters.
      try {
        var type = layer.type || (layer.constructorParameters && layer.constructorParameters.type);
        var cp = layer.constructorParameters;
        // Los grupos de capas traen sus hijas como objetos circulares en
        // constructorParameters (no JSON-serializables): se serializan aparte,
        // una a una, con su estado vivo.
        if (type === "LayerGroup" || (typeof layer.getLayers === "function" && typeof layer.addLayers === "function")) {
          var gu = (cp && (cp.userParameters || cp.parameters)) || {};
          var gp = {};
          ["name", "legend", "displayInLayerSwitcher", "collapsed", "group"].forEach(function (k) {
            if (gu[k] !== undefined) { try { gp[k] = JSON.parse(JSON.stringify(gu[k])); } catch (e) {} }
          });
          try { if (layer.name) gp.name = layer.name; } catch (e) {}
          try { if (layer.legend) gp.legend = layer.legend; } catch (e) {}
          var gst = this._estadoVivoCapa(layer);
          Object.keys(gst).forEach(function (k) { gp[k] = gst[k]; });
          var self = this;
          var hijos = [];
          try {
            hijos = (layer.getLayers() || []).map(function (h) { return self._serializeLayer(h); }).filter(Boolean);
          } catch (e) { hijos = []; }
          return { kind: "object", type: "LayerGroup", params: gp, layers: hijos };
        }
        if (type && cp) {
          // WMS usa {userParameters}, otros usan {parameters}. Unificamos.
          var params = cp.userParameters || cp.parameters || cp;
          // Sólo si es JSON-serializable (evita referencias a impl/map).
          var safe = JSON.parse(JSON.stringify(params));
          // Identificadores y estado vivos: los setters de la API no tocan
          // constructorParameters y los cambios de plugins (capas base,
          // visibilidad, opacidad) deben viajar a las vistas.
          try { if (layer.name) safe.name = layer.name; } catch (e) {}
          try { if (layer.legend) safe.legend = layer.legend; } catch (e) {}
          var st = this._estadoVivoCapa(layer);
          Object.keys(st).forEach(function (k) { safe[k] = st[k]; });
          return { kind: "object", type: type, params: safe };
        }
      } catch (e) { /* no serializable: se ignora abajo */ }
      console.warn("[comparacionVistas] Layer no serializable, se omite:", layer);
      return null;
    }

    // Serializa un plugin: acepta objeto IDEE.plugin.* (usa name + params/options)
    // o { name, params }. Devuelve { name, params } o null.
    _serializePlugin(plugin) {
      if (!plugin) return null;
      if (typeof plugin === "object" && plugin.name && !plugin.addTo) {
        // Ya es una definición { name, params }.
        try { return { name: plugin.name, params: JSON.parse(JSON.stringify(plugin.params || {})) }; }
        catch (e) { return { name: plugin.name, params: {} }; }
      }
      try {
        var name = plugin.name;
        var raw = plugin.options || plugin.params || {};
        var params = JSON.parse(JSON.stringify(raw));
        if (name) return { name: name, params: params };
      } catch (e) { /* no serializable */ }
      console.warn("[comparacionVistas] Plugin no serializable, se omite:", plugin);
      return null;
    }

    // Normaliza la lista de vistas del constructor a una forma interna estable:
    // [{ name?, impl, center?, zoom?, isPrimary, config:{layers,plugins,controls} }]
    _normalizeInitialViews(views) {
      var self = this;
      if (!Array.isArray(views) || !views.length) return null;
      var out = views.map(function (v, i) {
        v = v || {};
        var center = self._normalizeCenter(v.center);
        var layers = Array.isArray(v.layers)
          ? v.layers.map(function (l) { return self._serializeLayer(l); }).filter(Boolean) : [];
        var plugins = Array.isArray(v.plugins)
          ? v.plugins.map(function (p) { return self._serializePlugin(p); }).filter(Boolean) : [];
        var controls = Array.isArray(v.controls) ? v.controls.slice() : [];
        return {
          name: v.name || ("Vista " + (i + 1)),
          // ¿El visualizador eligió motor? Si no lo dijo, manda el del mapa vivo
          // (ver _adoptPrimaryView): una vista sin configuración de mapa es el
          // mapa activo, también en 2D/3D.
          implDeclarada: (v.implementation !== undefined && v.implementation !== null
            && v.implementation !== ""),
          impl: self._normalizeImpl(v.implementation),
          lon: center ? center.lon : undefined,
          lat: center ? center.lat : undefined,
          zoom: (typeof v.zoom === "number") ? v.zoom : undefined,
          isPrimary: !!v.isPrimary,
          config: { layers: layers, plugins: plugins, controls: controls },
        };
      });
      // Garantiza exactamente una principal: la marcada, o la primera.
      if (!out.some(function (v) { return v.isPrimary; })) out[0].isPrimary = true;
      return out;
    }

    // --- Contrato de item del supraplugin ----------------------------------
    // --- Ciclo del mapa: boton, barra y supraplugins anidados ----------------

    /**
     * Alta del plugin en el mapa: pinta su boton en el area.
     *
     *  El boton es la puerta al comparador. Al pulsarlo desaparece (lo esconde
     *  su propio panel) y aparece la barra, que es su interfaz de verdad. El
     *  escenario con los mapas vive aparte, en el contenedor del mapa, asi que
     *  ni la barra ni este boton lo mueven.
     *
     * @param {Object} map Mapa API-IDEE anfitrion.
     * @returns {Object} this
     */
    addTo(map) {
      var self = this;
      var IDEE = (typeof window !== "undefined") ? (window.IDEE || window.M) : null;
      this._map = map;
      // Vigila altas/bajas de capas del anfitrión para reflejarlas en las
      // vistas (los plugins de capas base/switcher/catálogo actúan sobre él).
      this._engancharVigilanciaCapasHost();
      // Precarga la dependencia de la barra (supraplugin) para que el primer
      // clic la tenga lista aunque la página no la haya incluido.
      cargarSupraplugin().catch(function () {});
      if (!IDEE || !IDEE.ui || !IDEE.ui.Panel) {
        console.warn("[comparacionVistas] la API no esta lista: el comparador se queda sin boton.");
        return this;
      }

      // Posición del botón: por defecto TL, como antes; si el visualizador pasa
      // "TL"/"TR"/"BL"/"BR" se respeta (la muestra y los tests de posiciones
      // construyen el plugin en las cuatro esquinas).
      var posicion =
        (this.options && this.options.position && IDEE.ui.position && IDEE.ui.position[this.options.position]) ||
        IDEE.ui.position.TL;

      var panel = new IDEE.ui.Panel("toolsExtra_comparacion", {
        collapsible: false,
        // El boton va DIRECTO en el area: false deja el panel sin boton
        // propio, que es justo lo que se quiere aqui (un mando, no un panel).
        className: "m-herramienta_comparacion",
        collapsedButtonClass: "m-tools",
        position: posicion
      });

      var control = new IDEE.Control(new IDEE.impl.Control(), "control_comparacion");
      control.createView = function () { return document.createElement("div"); };
      // Estricto a proposito: sin equals la API no puede retirar el control al
      // quitar el plugin (mismo motivo que en el resto de plugins del repo).
      control.equals = function (other) { return other === this; };
      panel.addControls(control);
      map.addPanels([panel]);
      this._panelMapa = panel;
      this._controlMapa = control;

      // MEDIDO: IDEE.ui.Panel no trae getElement(); el nodo se saca por el
      // camino real (campo _element o getButtonPanel), igual que en el resto
      // de plugins del repositorio.
      var div = this._elementoPanelMapa();
      var controles = div ? div.querySelector(".m-panel-controls") : null;
      if (controles) {
        controles.innerHTML =
          '<div class="m-control m-herramienta-container_comparacion">' +
          '  <button type="button" class="botonHerramienta_comparacion" title="Comparación de vistas"></button>' +
          '</div>';
        var btn = controles.querySelector(".botonHerramienta_comparacion");
        if (btn) {
          if (this.icon) {
            try { btn.style.setProperty("--g-plugin-icon-mask", this.urlDeIcono(this.icon)); }
            catch (e) { console.warn("[comparacionVistas] no se pudo aplicar el icono.", e); }
          }
          btn.addEventListener("click", function (evt) {
            evt.preventDefault();
            evt.stopPropagation();
            self.alternarBarra();
          });
          this._botonMapa = btn;
          // Los colores del constructor se ponen aqui: el panel los
          // aplica sobre la UI de la barra, que todavia no existe cuando
          // se monta el boton del mapa.
          try {
            var c1 = this.resolveColor(this.color1);
            var c2 = this.resolveColor(this.color2);
            var c3 = this.resolveColor(this.color3);
            btn.style.setProperty("--g-plugin-bg-color", c1.deactive);
            btn.style.setProperty("--g-plugin-bg-color-active", c1.active);
            btn.style.setProperty("--g-plugin-border-color", c2.deactive);
            btn.style.setProperty("--g-plugin-border-color-active", c2.active);
            btn.style.setProperty("--g-plugin-icon-color", c3.deactive);
            btn.style.setProperty("--g-plugin-icon-color-active", c3.active);
          } catch (e) {
            console.warn("[comparacionVistas] no se pudieron aplicar los colores al boton.", e);
          }
        }
      }
      control.activate && control.activate();
      return this;
    }

    /**
     * Abre o cierra la barra.
     * @returns {Object} this
     */
    alternarBarra() {
      return (this.barraVisible()) ? this.cerrarBarra() : this.abrirBarra();
    }

    /** @returns {boolean} Si la barra esta abierta. */
    barraVisible() {
      return !!(this._supra && this._supra.isVisible && this._supra.isVisible());
    }

    /**
     * Abre la barra: la construye la primera vez y esconde el boton del mapa.
     * @returns {Object} this
     */
    abrirBarra() {
      var self = this;
      if (!this._supra) {
        var API = (typeof window !== "undefined") ? (window.IDEE || window.M) : null;
        if (!API || !API.plugin || !API.plugin.miPlugin_supraplugin) {
          // Dependencia interna: carga supraplugin si la página no lo incluyó.
          cargarSupraplugin().then(function () { self.abrirBarra(); }).catch(function (e) {
            console.warn("[comparacionVistas] no hay miPlugin_supraplugin: el comparador no abre su barra.", e);
          });
          return this;
        }
        this._supra = new API.plugin.miPlugin_supraplugin({
          id: "supra-" + (this.options.id || "comparacion"),
          position: "top",
          title: this.options.tituloBarra || "Comparación de vistas",
          collapsed: false,
          pinned: true,
          // La aspa de la barra es la forma de volver al mapa sin boton.
          cerrar: true,
          onCerrar: function () { self.cerrarBarra(); }
        });
        // El comparador es el primer item de su propia barra, y los
        // supraplugins anidados se cuelgan de ella en cascada.
        this._supra.addItem(this);
        this._suprasAnidados.forEach(function (s) { self._supra.addSupraplugin(s); });
        if (this._map) this._supra.addTo(this._map);
      }
      this._supra.setVisible(true);
      this._mostrarEscenario(true);
      this._botonMapaOculto(true);
      this._sincronizarSupra();
      // Aplica a las vistas las capas actuales del anfitrión y vigila cambios
      // posteriores (visibilidad/opacidad no emiten evento de mapa).
      this._iniciarVigilanciaCapasHost();
      return this;
    }

    /**
     * Cierra la barra y vuelve a enseñar el boton del mapa.
     * @returns {Object} this
     */
    cerrarBarra() {
      // Consolidar estado al cerrar: el host recupera el encuadre de la vista
      // principal para que el mapa base quede coherente al volver.
      try {
        var principal = this.getPrincipalView();
        if (principal && principal.lastView) this._sincronizarHostDesdeVista(principal.lastView);
      } catch (e) { /* no bloquear el cierre */ }
      if (this._supra) this._supra.setVisible(false);
      this._mostrarEscenario(false);
      this._botonMapaOculto(false);
      this._detenerVigilanciaCapasHost();
      this._sincronizarSupra();
      this._emitActiveViewEvent(this.getPrincipalView());
      return this;
    }

    /**
     * Destapa o tapa el escenario con las vistas.
     *
     *  El escenario es un div a todo el ancho con los iframes de las vistas,
     *  colgado del contenedor del mapa por encima de este. Mientras el
     *  comparador esta cerrado tiene que estar oculto: si no, el mapa del
     *  visualizador queda debajo y no se ve (medido: al cerrar la barra se
     *  seguian viendo las dos vistas en vez de volver al mapa).
     */
    _mostrarEscenario(v) {
      // Por clase y NO tocando style.display: ese atributo lo gobierna el
      // reparto de celdas (display:grid en espejo), y ponerlo a "" lo
      // deshacia (medido: las vistas se apilaban y media pantalla se
      // quedaba en blanco).
      if (this._workArea) this._workArea.classList.toggle("cmpv-stage--oculto", !v);
      if (this._focusChip) this._focusChip.style.display = v ? "" : "none";
      // El panel de configuracion es de la barra: cerrado el comparador se
      // cierra tambien.
      if (!v && this._nav) this._nav.classList.remove("cmpv-sidenav--open");
      // Visibilidad de controles/plugins del mapa anfitrión: por defecto se
      // mantienen (showControls true). Solo se ocultan si la opción "Mostrar
      // controles" está a false. Al cerrar se restauran siempre.
      if (v) {
        this._aplicarControlesHost();
      } else {
        this._aplicarVisibilidadControlesHost(true);
        this._ajustarZIndexEscenario(false);
        this._aplicarCompatibilidadPluginsHost(false);
      }
      // El mapa de debajo lleva toda la vida con su tamaño, pero se le avisa
      // por si el navegador lo había recortado al estar tapado.
      try {
        if (this._map && typeof this._map.updateSize === "function") this._map.updateSize();
      } catch (e) { /* el mapa puede estar ya destruido */ }
      return this;
    }

    /** Aplica la opción showControls al mapa anfitrión y al apilamiento del escenario. */
    _aplicarControlesHost() {
      var mostrar = (this.showControls !== false);
      this._aplicarVisibilidadControlesHost(mostrar);
      // Cuando los controles están visibles, el escenario no debe taparlos.
      this._ajustarZIndexEscenario(mostrar);
      // Compatibilidad transversal por plugin/supraplugin.
      this._aplicarCompatibilidadPluginsHost(true);
      return this;
    }

    /** Muestra u oculta los paneles de controles/plugins del mapa anfitrión. */
    _aplicarVisibilidadControlesHost(visible) {
      // La UI de extensiones vive en el host (una sola) y debe quedar visible
      // por encima del escenario en TODOS los modos (single/swipe/mirror/molde).
      // Solo se oculta cuando "Mostrar controles" está en false. El modo
      // 'minimo' sigue mostrando la UI del host (dueño de extensiones).
      var mostrar = (visible !== false);
      var cont = (this._map && typeof this._map.getContainer === 'function') ? this._map.getContainer() : null;
      if (!cont) return this;
      var areas = cont.querySelectorAll('.m-areas');
      for (var i = 0; i < areas.length; i++) areas[i].style.display = mostrar ? '' : 'none';
      return this;
    }

    _elementoPanelDePlugin(plugin) {
      if (!plugin) return null;
      var candidates = [plugin._panel, plugin.panel, plugin.panel_, plugin._panel_];
      for (var i = 0; i < candidates.length; i++) {
        var pan = candidates[i];
        if (!pan) continue;
        try { if (pan._element) return pan._element; } catch (e) {}
        try { if (typeof pan.getElement === 'function') { var el = pan.getElement(); if (el) return el; } } catch (e) {}
        try {
          if (typeof pan.getButtonPanel === 'function') {
            var btn = pan.getButtonPanel();
            if (btn && btn.parentElement) return btn.parentElement;
          }
        } catch (e) {}
      }
      try {
        var name = String(plugin.name || '').replace(/^miPlugin_/i, '');
        if (name && this._map && typeof this._map.getContainer === 'function') {
          var cont = this._map.getContainer();
          var root = cont && cont.closest ? (cont.closest('.m-api-idee-container') || cont) : cont;
          if (root && root.querySelector) {
            var el2 = root.querySelector('.m-panel.m-plugin-' + name + ', .m-panel[class*="' + name + '"]');
            if (el2) return el2;
          }
        }
      } catch (e) {}
      return null;
    }

    _setPluginHostVisible(plugin, visible) {
      var el = this._elementoPanelDePlugin(plugin);
      if (el && el.style) {
        el.style.display = visible ? '' : 'none';
        return true;
      }
      // Fallback: botones montados en barra supraplugin.
      var tocado = false;
      try {
        if (plugin._supraBoton && plugin._supraBoton.style) {
          plugin._supraBoton.style.display = visible ? '' : 'none';
          tocado = true;
        }
        if (plugin._wrapSupraAjena && plugin._wrapSupraAjena.style) {
          plugin._wrapSupraAjena.style.display = visible ? '' : 'none';
          tocado = true;
        }
      } catch (e) {}
      return tocado;
    }

    /**
     * Aplica la taxonomía transversal de compatibilidad con el comparador.
     * - host (defecto): la UI del plugin permanece en el host.
     * - vista: la herramienta actúa sobre una vista concreta; se oculta su UI
     *   host mientras la comparación está activa.
     * - ocultar: no tiene sentido durante la comparación; se oculta su UI host.
     */
    _aplicarCompatibilidadPluginsHost(activa) {
      if (!this._map || typeof this._map.getPlugins !== 'function') return this;
      var self = this;
      var plugins = [];
      try { plugins = this._map.getPlugins() || []; } catch (e) { plugins = []; }
      plugins.forEach(function (p) {
        if (!p || p === self) return;
        var compat = (typeof p.compatibilidadComparador === 'string') ? p.compatibilidadComparador : 'host';
        if (compat !== 'vista' && compat !== 'ocultar') return;
        self._setPluginHostVisible(p, !activa);
      });
      return this;
    }
    _ajustarZIndexEscenario(mostrarControles) {
      var cont = (this._map && typeof this._map.getContainer === 'function') ? this._map.getContainer() : null;
      if (!cont) return this;
      var stage = this._workArea;
      // getContainer() puede devolver el propio overlaycontainer-stopevent (OL).
      var overlay = (cont.classList && cont.classList.contains('ol-overlaycontainer-stopevent'))
        ? cont
        : cont.querySelector('.ol-overlaycontainer-stopevent');
      if (!overlay && cont.closest) {
        var mapDiv = cont.closest('.m-api-idee-container');
        if (mapDiv) overlay = mapDiv.querySelector('.ol-overlaycontainer-stopevent');
      }
      if (mostrarControles) {
        // Los paneles (.m-areas, dentro de overlaycontainer-stopevent) quedan
        // por encima del escenario para seguir siendo usables durante la comparación.
        // El overlay tiene pointer-events:none y los paneles pointer-events:auto,
        // así que no bloquea la interacción con los iframes del escenario.
        if (stage) stage.style.zIndex = '0';
        if (overlay) overlay.style.zIndex = '10';
      } else {
        // Sin controles del host, el escenario puede ir por encima.
        if (stage) stage.style.zIndex = '5';
        if (overlay) overlay.style.zIndex = '';
      }
      return this;
    }

    /**
     * Mantiene el botón del mapa visible. Cuando la comparación está activa se
     * marca como activo; al cerrar vuelve a estado inactivo.
     */
    _botonMapaOculto(oculto) {
      var panel = this._elementoPanelMapa();
      if (panel) {
        panel.classList.remove("g-boton-oculto");
        panel.classList.toggle("cmpv-activo", !!oculto);
      }
      return this;
    }

    /**
     * MEDIDO: IDEE.ui.Panel no expone getElement(); trae getButtonPanel() y el
     * campo _element. Se van probando los dos caminos.
     */
    _elementoPanelMapa() {
      var pan = this._panelMapa;
      if (!pan) return null;
      try { if (pan._element) return pan._element; } catch (e) { /* sigue */ }
      try {
        var btn = (typeof pan.getButtonPanel === "function") ? pan.getButtonPanel() : null;
        if (btn && btn.parentElement) return btn.parentElement;
      } catch (e) { /* sigue */ }
      return null;
    }

    /**
     * Cuelga un supraplugin anidado: su boton sale en esta barra y, al
     * pulsarlo, su barra aparece debajo en cascada.
     *
     *  Se puede llamar antes o despues de que la barra exista: si todavia no
     *  esta construida, se guarda en la lista y se cuelga al abrirla.
     *
     * @param {Object} supra Instancia de miPlugin_supraplugin.
     * @returns {Object} this
     */
    addSupraplugin(supra) {
      if (!supra) return this;
      if (this._suprasAnidados.indexOf(supra) === -1) this._suprasAnidados.push(supra);
      if (this._supra) this._supra.addSupraplugin(supra);
      return this;
    }

    getSupraElement(supra) {
      // Item de OTRA barra (p. ej. la de herramientas del visualizador): lo
      // que se devuelve es su boton, que alterna la barra del comparador. La
      // UI completa (titulo, herramientas y panel) es la de la barra propia,
      // y se distingue porque su supraplugin es este mismo (_supra).
      if (supra && supra !== this._supra) {
        this.supra = supra;
        return this._construirBotonSupra(supra);
      }
      this.supra = supra;
      this._resolveWorkArea();
      this.ui = this._buildUI();
      this._sacarSidenavDeLaBarra();
      this._aplicarColores();
      // El mapa vivo se captura aquí y no antes a propósito: getSupraElement()
      // se llama al abrir la barra, que es cuando el mapa ya tiene sus capas
      // puestas (las del visualizador las añaden sus plugins después de
      // crearse). Se captura SIEMPRE, haya o no vistas declaradas: es el mapa
      // activo, y hace de configuración por defecto de las vistas que no traen
      // la suya (ver _adoptPrimaryView).
      if (!this._mapaVivo) this._mapaVivo = this._capturarMapaVivo();
      this._adoptPrimaryView();
      // Aplica la configuración de comparación INICIAL (modo + swipe/grid) y
      // reparte los motores entre las celdas (2D/3D). Al RESTAURAR tras un
      // cambio 2D/3D no se hace ninguna de las dos cosas: las vistas ya llegan
      // del snapshot con su motor y su encuadre, y el reparto volvía a
      // alternarlos aplicando el zoom de OL a la celda que pasa a Cesium, que
      // son escalas distintas (medido: la resolucion restaurada salia al doble,
      // 29,1 -> 57,25 m/px, que es el factor 1,98 de siempre entre motores).
      // Ver setState().
      if (!this._restaurando) {
        this._applyInitialComparison();
        this._alternarImplsSegunElMapaVivo();
      }
      this._refreshUI();
      return this.ui;
    }


    /**
     * Saca el sidenav de la barra del supraplugin y lo deja como elemento
     * independiente, hermano de la barra dentro del dock.
     *
     *  Lo que se devuelve al supraplugin en getSupraElement() se mete en su
     *  ranura, es decir DENTRO de `.supra-bar`, y allí el panel no podía ser un
     *  panel a lo largo del mapa: esa barra lleva `backdrop-filter` y eso la
     *  convierte en el contenedor de referencia de todo descendiente
     *  `position: fixed`. El `height: 100%` del sidenav se resolvía contra los
     *  70 px de la barra y no contra el viewport (medido: 361x70 en y=8, con
     *  todo el cuerpo de opciones por debajo sin verse), y el `top: 0` caía en
     *  el borde de la barra y no en el de la ventana.
     *
     *  El dock (hermano del mapa, no lleva transform ni filtro) sí sirve: allí
     *  el `fixed` se ancla al viewport (medido: 361x940 en y=0) y además lo
     *  borra entero el supraplugin al desmontar la barra (_teardownDom), que
     *  es justo lo que tiene que pasar con el panel. Sin supraplugin (uso
     *  suelto) se va al body y lo quita destroy().
     *
     * @returns {HTMLElement|null} El sidenav, ya movido, o null si no estaba.
     */
    _sacarSidenavDeLaBarra() {
      var nav = this.ui ? this.ui.querySelector('[data-role="sidenav"]') : null;
      if (!nav) return null;
      var destino = (this.supra && this.supra._dock) ? this.supra._dock : document.body;
      destino.appendChild(nav);
      this._nav = nav;
      return nav;
    }

  /**
   * Construye el boton con el que el comparador cuelga de una barra.
   *
   *  El comparador no es un plugin de boton y panel: su UI es una barra de
   *  herramientas mas un sidenav. Ninguno de los dos cabe en la ranura de un
   *  item de la barra, asi que lo que se devuelve aqui es un unico boton con
   *  su icono, que alterna el sidenav (que _sacarSidenavDeLaBarra dejo en el
   *  dock, hermano del mapa) igual que hace el boton "Opciones" de su propia
   *  barra de herramientas.
   *
   *  La barra de herramientas del comparador se esconde en este montaje: sus
   *  acciones (crear, cortinilla, espejo...) viven en el sidenav, al que se
   *  llega con este boton.
   *
   *  El icono sale de la opcion `icon` del constructor, pintado como mascara
   *  con el mismo mecanismo que usa miPlugin_catalogo.
   * @returns {HTMLElement} El nodo raiz para la ranura del item.
   */
  _construirBotonSupra(supra) {
    // Una sola vez: si la barra se remonta (cambio 2D/3D) se reutiliza el
    // mismo boton en vez de dejar varios en la ranura.
    if (this._wrapSupraAjena) { this._sincronizarSupra(); return this._wrapSupraAjena; }
    var self = this;
    var wrap = document.createElement("div");
    wrap.className = "cmpv-supra__wrap";

    var btn = document.createElement("button");
    btn.type = "button";
    // Con `conTexto` en la barra el boton lleva tambien su etiqueta; sin ella
    // es solo icono (y cuadrado, por --solo).
    var conTexto = !!(supra && supra.options && supra.options.conTexto);
    btn.className = "supra-bar__boton " + (conTexto ? "" : "supra-bar__boton--solo ") + "cmpv-supra__boton";
    var nombre = this.options.tituloBoton || "Comparacion de vistas";
    btn.title = nombre;
    btn.setAttribute("aria-label", nombre);
    btn.setAttribute("aria-pressed", "false");

    if (this.icon) {
      try { btn.style.setProperty("--g-plugin-icon-mask", this.urlDeIcono(this.icon)); }
      catch (e) { console.warn("[comparacionVistas] no se pudo aplicar el icono.", e); }
    }

    var icono = document.createElement("span");
    icono.className = "supra-bar__boton-icono cmpv-supra__icono";
    icono.setAttribute("aria-hidden", "true");
    btn.appendChild(icono);

    if (conTexto) {
      var texto = document.createElement("span");
      texto.className = "supra-bar__boton-texto";
      texto.textContent = nombre;
      btn.appendChild(texto);
    }

    wrap.appendChild(btn);
    this._wrapSupraAjena = wrap;
    this._supraBoton = btn;
    // En una barra el mando es su boton, no el del area: el del mapa se
    // esconde para siempre (no al cerrar la barra, como cuando va suelto).
    this._ocultarBotonDelMapa();

    // La barra de herramientas del comparador (crear, cortinilla, espejo,
    // molde...) no cabe en la ranura del item, pero sus acciones hacen falta,
    // asi que se mudan al sidenav, que es donde vive el resto de su interfaz.
    // El escenario con los mapas ya no esta aqui (lo mueve _resolveWorkArea al
    // contenedor del mapa), asi que this.ui solo lleva la toolbar.
    var nav = this._nav || (this.ui && this.ui.querySelector("[data-role=sidenav]"));
    if (this.ui && nav) {
      var tools = this.ui.querySelector(".cmpv-tools");
      var cuerpo = nav.querySelector(".cmpv-sidenav__body");
      if (tools && cuerpo) cuerpo.insertBefore(tools, cuerpo.firstChild);
    }

    btn.addEventListener("click", function (evt) {
      evt.preventDefault();
      // El gesto se queda aqui: la API cierra cosas al pulsar fuera.
      evt.stopPropagation();
      // Abre o cierra su propia barra, que sale en cascada debajo de la
      // que lo aloja; con el escenario a la vista.
      self.alternarBarra();
    });

    this._sincronizarSupra();
    return wrap;
  }

  /**
   * Sincroniza el boton de la barra con el estado del comparador: encendido
   * mientras su barra esta abierta (que es cuando se ve el escenario).
   */
  _sincronizarSupra() {
    if (!this._supraBoton) return;
    var abierto = this.barraVisible();
    this._supraBoton.classList.toggle("supra-bar__boton--activo", abierto);
    this._supraBoton.setAttribute("aria-pressed", abierto ? "true" : "false");
  }

  /**
   * Esconde el boton del mapa para siempre: el comparador vive en una barra
   * y alli su mando es el boton de esa barra. Es distinto de _botonMapaOculto,
   * que solo lo tapa mientras la barra esta abierta (para el uso suelto).
   */
  _ocultarBotonDelMapa() {
    this._enBarra = true;
    var panel = this._elementoPanelMapa();
    if (panel) panel.classList.add("g-en-barra");
  }

  // Version reducida de la urlDeIcono() de ext/catalogo y
  // ext/plantilla_plugin: acepta una ruta o una URL de SVG y la devuelve
  // lista para meterla en una variable CSS.
  urlDeIcono(icono) {
    if (typeof icono !== "string") return null;
    const limpio = icono.trim();
    if (!limpio) return null;
    const esUrl = /^(data:|https?:|blob:|file:|\/|\.\/|\.\.\/)/i.test(limpio)
      || /\.svg(?:[?#].*)?$/i.test(limpio);
    if (!esUrl) return null;
    return "url(\"" + limpio.replace(/"/g, "%22").replace(/\s/g, "%20") + "\")";
  }

    /**
     * Devuelve {active, deactive} a partir de un color simple o de un objeto.
     *
     *  Es el mismo traductor que usan los plugins que ya tenían esquema de colores,
     *  para que un color se pueda pasar como '#fff' o como {active: '#fff',
     *  deactive: '#eee'} indistintamente.
     * @param {string|Object} c Color u objeto de colores.
     * @returns {{active: string, deactive: string}} Los dos estados.
     */
  resolveColor(c) {
      return (typeof c === "object" && c !== null)
        ? { active: c.active, deactive: c.deactive }
        : { active: c, deactive: c };
    }

    /**
     * Vuelca los colores configurados a variables CSS del contenedor.
     *
     *  Las seis variables del esquema (reposo y activo de fondo, borde e icono) se
     *  ponen en línea sobre el contenedor del plugin, y las hojas que las lean
     *  toman el color del constructor. La barra de división y su tirador siguen con
     *  la paleta propia --cmpv-*, que el usuario cambia con sus selectores de color:
     *  son dos cosas distintas y no se mezclan.
     * @returns {boolean} true si se pudieron poner las variables.
     */
    _aplicarColores() {
      try {
        if (!this.ui || !this.ui.style) return false;
        const c1 = this.resolveColor(this.color1);
        const c2 = this.resolveColor(this.color2);
        const c3 = this.resolveColor(this.color3);
        this.ui.style.setProperty('--g-plugin-bg-color', c1.deactive);
        this.ui.style.setProperty('--g-plugin-bg-color-active', c1.active);
        this.ui.style.setProperty('--g-plugin-border-color', c2.deactive);
        this.ui.style.setProperty('--g-plugin-border-color-active', c2.active);
        this.ui.style.setProperty('--g-plugin-icon-color', c3.deactive);
        this.ui.style.setProperty('--g-plugin-icon-color-active', c3.active);
        return true;
      } catch (e) {
        console.warn("[" + this.name + "] no se pudieron aplicar los colores.", e);
        return false;
      }
    }

    // Aplica el modo inicial y su configuración específica (swipe/layout). Si el
    // constructor no indicó nada, equivale a arrancar en "single" (retrocompat).
    _applyInitialComparison() {
      // Ventana espejo: enlaza con el maestro por el canal y espera su snapshot.
      if (this.syncRole === "child") {
        this._startSyncChild();
        return;
      }
      if (this.mode === "mirror") {
        // Prepara el grid según el layout inicial antes de entrar en el modo.
        if (this.layoutType === "custom") {
          this._setGridCustom(this.customSpec);
        } else {
          this._setGridRegular(this._initGridRows, this._initGridCols);
        }
        this.setMode("mirror");
      } else if (this.mode === "swipe") {
        // swipe.layout ya viene del constructor.
        this.setMode("swipe");
      } else if (this.mode === "molde") {
        // mold.shape ya viene del constructor.
        this.setMode("molde");
      } else {
        this.setMode("single");
      }
    }

    // Área de trabajo: un stage que llena #mapaDIV y aloja los iframes de vistas.
    _resolveWorkArea() {
      var host = document.getElementById("mapaDIV") || document.getElementById("mapa");
      if (!host && this.supra && this.supra._host) host = this.supra._host;
      if (!host) return;
      var cs = window.getComputedStyle(host);
      if (cs.position === "static") host.style.position = "relative";
      host.style.overflow = "hidden";
      this._host = host;

      var stage = host.querySelector(":scope > .cmpv-stage");
      if (!stage) {
        stage = document.createElement("div");
        stage.className = "cmpv-stage";
        host.appendChild(stage);
      }
      this._workArea = stage;
      // Chip permanente de foco: indica sobre qué vista actúan las extensiones
      // del host y en qué motor está. Va en el host (no dentro del stage) para
      // quedar por encima del overlay/stage sin bloquear eventos.
      if (!this._focusChip) {
        var chip = document.createElement("div");
        chip.className = "cmpv-focus-chip";
        chip.setAttribute("data-role", "focus-chip");
        chip.textContent = "Actuando sobre: —";
        chip.style.display = "none";
        host.appendChild(chip);
        this._focusChip = chip;
      } else if (this._focusChip.parentNode !== host) {
        host.appendChild(this._focusChip);
      }
    }

    // La vista primaria también es un iframe (así todas son homogéneas y el 3D
    // por-vista funciona igual para todas). El mapa original de #mapaDIV no se usa
    // como vista: el comparador toma el control del área con sus iframes.
    //
    //  Si el constructor trae `views`, esas mandan. Si no, la primaria se deriva
    //  del mapa vivo (ver _capturarMapaVivo): es la fuente de la comparación,
    //  para que el visualizador no tenga que repetir aquí lo que ya puso en
    //  IDEE.map() y en IDEE.config.backgroundlayers.
    _adoptPrimaryView() {
      if (this.views.length) return;

      // Ventana espejo: no crea vistas propias; espera el snapshot del maestro.
      if (this.syncRole === "child") return;

      // Si el constructor trajo vistas iniciales, créalas todas con su config,
      // y cada una que NO traiga configuración de mapa (sin capas) se resuelve
      // con el mapa activo: es lo que se quiere comparar, así que se le dan sus
      // capas, su motor y su encuadre (ver _capturarMapaVivo). Sin esto, una
      // lista de vistas con nombre y motor pero sin capas dejaba celdas con el
      // fondo de la API en vez de con el mapa del visualizador (medido: solo
      // IGNBaseTodo, sin el PNOA ni el GeoJSON de barrios que sí tiene el mapa
      // de arriba).
      if (this._initialViews && this._initialViews.length) {
        var self = this;
        var vivo = this._mapaVivo;
        var firstPrimaryId = null;
        this._initialViews.forEach(function (vc) {
          var sinMapa = !vc.config || !Array.isArray(vc.config.layers) || !vc.config.layers.length;
          var deHost = !!(sinMapa && vivo);
          var config = deHost ? self._cloneConfig(vivo.config) : vc.config;
          var v = self._makeView({
            name: vc.name,
            impl: vc.implDeclarada ? vc.impl : (vivo ? vivo.impl : vc.impl),
            isPrimary: vc.isPrimary,
            hostSync: deHost,
            lon: (typeof vc.lon === "number") ? vc.lon
              : (self._encuadreDeclarado.lon ? self.initLon
                : ((vivo && typeof vivo.lon === "number") ? vivo.lon : self.initLon)),
            lat: (typeof vc.lat === "number") ? vc.lat
              : (self._encuadreDeclarado.lat ? self.initLat
                : ((vivo && typeof vivo.lat === "number") ? vivo.lat : self.initLat)),
            zoom: (typeof vc.zoom === "number") ? vc.zoom
              : (self._encuadreDeclarado.zoom ? self.initZoom
                : ((vivo && typeof vivo.zoom === "number") ? vivo.zoom : self.initZoom)),
            projection: vc.projection || (vivo ? vivo.projection : null),
            config: config,
          });
          if (vc.isPrimary && !firstPrimaryId) firstPrimaryId = v.id;
        });
        this.activeViewId = firstPrimaryId || (this.views[0] && this.views[0].id);
        return;
      }

      // Sin parametrización: la vista principal se deriva del mapa vivo.
      if (this._mapaVivo) {
        this._montarVistasDelMapaVivo(this._mapaVivo);
        return;
      }

      // Retrocompat: una sola vista OL con el encuadre lon/lat/zoom clásicos.
      var primary = this._makeView({
        name: "Vista 1",
        impl: "ol",
        isPrimary: true,
        lon: this.initLon, lat: this.initLat, zoom: this.initZoom,
      });
      this.activeViewId = primary.id;
    }

    /**
     * Lee del mapa anfitrión lo que las vistas necesitan: implementación,
     * encuadre y capas. Es el sustituto de la parametrización de mapa del
     * constructor cuando el visualizador no declara `views`.
     *
     *  Lo medido en la API (Visualizador2, con el mapa en 2D y en 3D tras
     *  el cambio de implementación):
     *    - getLayers() devuelve un Array síncrono en las dos.
     *    - getCenter() devuelve {x,y} en EPSG:3857 en 2D y ya en lon/lat
     *      (EPSG:4979) en 3D, así que solo hay que reproyectar en 2D.
     *    - getZoom() devuelve un número en 2D y una CADENA en 3D ("14").
     *    - El mapa trae una capa interna de la API, Vector/__draw__, que no
     *      se lleva a las vistas.
     *
     * @returns {Object|null} { impl, lon, lat, zoom, config } o null si no hay mapa.
     */
    _capturarMapaVivo() {
      var map = this._map;
      if (!map) return null;
      var IDEE = (typeof window !== "undefined") ? (window.IDEE || window.M) : null;
      var es3d = this._implEs3d(map);
      var cap = {
        impl: es3d ? "cesium" : "ol",
        lon: null, lat: null, zoom: null,
        projection: null,
        config: { layers: [], plugins: [], controls: [] },
      };

      // Encuadre.
      try {
        var c = (typeof map.getCenter === "function") ? map.getCenter() : null;
        if (c) {
          if (es3d) {
            cap.lon = Number(c.x); cap.lat = Number(c.y);
          } else if (IDEE && IDEE.utils && IDEE.utils.reproject) {
            var ll = IDEE.utils.reproject([Number(c.x), Number(c.y)], "EPSG:3857", "EPSG:4326");
            cap.lon = Number(ll[0]); cap.lat = Number(ll[1]);
          }
        }
        var z = (typeof map.getZoom === "function") ? map.getZoom() : null;
        if (z !== null && z !== undefined && isFinite(Number(z))) cap.zoom = Number(z);
        if (!es3d) cap.projection = this._proyeccionDeMapa(map);
      } catch (e) { /* sin encuadre: se usa el de serie */ }

      // Capas del mapa, menos las internas de la API. NO se copian los plugins
      // del mapa: el comparador y el propio cambio de implementación dentro de
      // una vista se traicionarían a sí mismos.
      try {
        var capas = (typeof map.getLayers === "function") ? map.getLayers() : null;
        if (Array.isArray(capas)) {
          var self = this;
          cap.config.layers = capas
            .filter(function (l) { return l && !self._capaInternaDeLaAPI(l); })
            .map(function (l) { return self._serializeLayer(l); })
            .filter(Boolean);
        }
      } catch (e) { /* sin capas: la vista sale con la de fondo de la API */ }

      return cap;
    }

    // ¿La implementación del mapa anfitrión es Cesium? El impl de OL no tiene
    // escena; el de Cesium sí (mismo criterio que checkImpl() en los visualizadores).
    _implEs3d(map) {
      try {
        var mi = (typeof map.getMapImpl === "function") ? map.getMapImpl() : null;
        return !!(mi && mi.scene && mi.scene.camera);
      } catch (e) { return false; }
    }

    _proyeccionDeMapa(map) {
      try {
        var mi = (typeof map.getMapImpl === "function") ? map.getMapImpl() : null;
        if (mi && typeof mi.getView === "function") {
          var view = mi.getView();
          var proj = view && typeof view.getProjection === "function" ? view.getProjection() : null;
          var code = proj && typeof proj.getCode === "function" ? proj.getCode() : null;
          if (code) return code;
        }
        if (map && typeof map.getProjection === "function") {
          var p = map.getProjection();
          if (p && typeof p === "object") return p.code || (typeof p.getCode === "function" ? p.getCode() : null);
          if (typeof p === "string") return p;
        }
      } catch (e) {}
      return null;
    }

    // Capas que son de la API y no del visualizador (la de dibujo, Vector/__draw__).
    _capaInternaDeLaAPI(layer) {
      var nombre = String(layer.legend || layer.name || "");
      return nombre.indexOf("__") === 0;
    }

    // =====================================================================
    //  Cambios del mapa anfitrión -> capas de las vistas
    //  --------------------------------------------------------------------
    //  Los plugins del visualizador (capas base, selector de capas, catálogo)
    //  modifican el mapa anfitrión, pero mientras el comparador está abierto
    //  lo que se ve son los iframes de las vistas. Sin esto, esos cambios se
    //  quedaban en un mapa tapado por el escenario y no se aplicaban a lo que
    //  el usuario tiene delante.
    // =====================================================================
    /** Capas no internas del mapa anfitrión, serializadas con su estado vivo. */
    _capturarCapasDelMapaHost() {
      var map = this._map;
      if (!map || typeof map.getLayers !== "function") return null;
      var self = this;
      try {
        return (map.getLayers() || [])
          .filter(function (l) { return l && !self._capaInternaDeLaAPI(l); })
          .map(function (l) { return self._serializeLayer(l); })
          .filter(Boolean);
      } catch (e) { return null; }
    }

    // Huella ligera del estado de capas del anfitrión: detecta altas, bajas,
    // cambios de visibilidad/opacidad/base y de contenido de grupos sin
    // reserializar capas completas en cada sondeo.
    _huellaCapasHost() {
      var map = this._map;
      if (!map || typeof map.getLayers !== "function") return "";
      var self = this;
      var una = function (l) {
        if (!l) return "";
        var vis = "";
        try { if (typeof l.isVisible === "function") vis = l.isVisible() ? "1" : "0"; } catch (e) {}
        var op = "";
        try { if (typeof l.getOpacity === "function") op = Number(l.getOpacity()).toFixed(3); } catch (e) {}
        var zi = "";
        try { if (typeof l.getZIndex === "function") zi = String(l.getZIndex()); } catch (e) {}
        var hijos = "";
        try {
          if (typeof l.getLayers === "function" && typeof l.addLayers === "function") {
            var ch = l.getLayers();
            if (Array.isArray(ch) && ch.length) hijos = "[" + ch.map(una).join(",") + "]";
          }
        } catch (e) {}
        return [l.idLayer || "", l.type || "", l.legend || "", l.name || "", vis, op, zi, l.isBase ? "1" : "0", hijos].join("|");
      };
      try {
        return (map.getLayers() || [])
          .filter(function (l) { return l && !self._capaInternaDeLaAPI(l); })
          .map(una).join("||");
      } catch (e) { return ""; }
    }

    /** Engancha los eventos de capas del mapa anfitrión (altas/bajas/grupos). */
    _engancharVigilanciaCapasHost() {
      var map = this._map;
      if (!map || this._hostVigilancia || typeof map.on !== "function") return this;
      var API = api();
      var self = this;
      var disparar = function () { self._programarSincronizarCapasHost(); };
      var eventos = [];
      if (API && API.evt) {
        ["ADDED_LAYER", "REMOVED_LAYER", "ADDED_LAYERGROUP",
         "ADDED_TO_LAYERGROUP", "REMOVED_FROM_LAYERGROUP", "REMOVED_FROM_MAP"
        ].forEach(function (k) { if (API.evt[k]) eventos.push(API.evt[k]); });
      }
      eventos.forEach(function (ev) {
        try { map.on(ev, disparar); } catch (e) { /* evento no soportado */ }
      });
      this._hostVigilancia = { map: map, eventos: eventos, handler: disparar };
      return this;
    }

    _desengancharVigilanciaCapasHost() {
      if (this._hostSyncTimer) {
        try { clearTimeout(this._hostSyncTimer); } catch (e) {}
        this._hostSyncTimer = null;
      }
      if (this._hostPollTimer) {
        try { clearInterval(this._hostPollTimer); } catch (e) {}
        this._hostPollTimer = null;
      }
      var v = this._hostVigilancia;
      if (v && v.map && typeof v.map.off === "function") {
        v.eventos.forEach(function (ev) {
          try { v.map.off(ev, v.handler); } catch (e) {}
        });
      }
      this._hostVigilancia = null;
      return this;
    }

    /** Debounce de la propagación de cambios del mapa anfitrión a las vistas. */
    _programarSincronizarCapasHost() {
      if (this._hostSyncTimer) return this;
      var self = this;
      this._hostSyncTimer = setTimeout(function () {
        self._hostSyncTimer = null;
        self._sincronizarCapasHost(false);
      }, 120);
      return this;
    }

    /**
     * Propaga las capas actuales del mapa anfitrión a las vistas que reflejan
     * su configuración (las derivadas de él o declaradas sin mapa propio).
     * @param {boolean} [forzar] Ignora la huella y reenvía siempre.
     */
    _sincronizarCapasHost(forzar) {
      if (!this._map || this._mapDestruido) return this;
      // Solo mientras la comparación está abierta: cerrada, las vistas están
      // ocultas y no hay por qué reenviar configuraciones.
      if (!this.barraVisible()) return this;
      var fp = this._huellaCapasHost();
      if (!forzar && fp === this._hostCapasFp) return this;
      var capas = this._capturarCapasDelMapaHost();
      if (capas === null) return this;
      this._hostCapasFp = fp;
      // Mantener el mapa vivo al día para vistas nuevas o restauraciones.
      if (this._mapaVivo) {
        var cfgVivo = { layers: capas, plugins: [], controls: [] };
        if (this._mapaVivo.config) this._mapaVivo.config.layers = this._cloneConfig(cfgVivo).layers;
        else this._mapaVivo.config = this._cloneConfig(cfgVivo);
      }
      // Solo a la vista activa: cada vista conserva sus propias capas para poder
      // comparar configuraciones distintas (base/superpuestas) entre vistas.
      var activa = this.getView(this.activeViewId) || this.views[0];
      if (activa && activa._hostSync && activa.config) {
        var copia = this._cloneConfig({ layers: capas, plugins: [], controls: [] });
        copia = this._configDeVista(copia, activa.impl);
        activa.config.layers = copia.layers;
        this._sendConfig(activa, true);
      }
      if (this._syncShares && this._syncShares()) this._schedulePublishState();
      return this;
    }

    /** Arranca el sondeo mientras la comparación está abierta (opacidad no emite evento). */
    _proyeccionHost() {
      if (!this._map || this._implEs3d(this._map)) return null;
      return this._proyeccionDeMapa(this._map);
    }

    _sendProjection(v, code) {
      if (!v || !code || !v.iframe || !v.iframe.contentWindow) return;
      if (v.impl === "cesium") return;
      try {
        v.iframe.contentWindow.postMessage({ type: "cmpv:setProjection", target: v.id, code: code }, "*");
      } catch (e) {}
    }

    _sincronizarHostDesdeVista(state) {
      if (!state || !this._map || this._mapDestruido) return;
      if (this._syncingHostFromView) return;
      this._syncingHostFromView = true;
      try {
        var map = this._map;
        var impl = (typeof map.getMapImpl === "function") ? map.getMapImpl() : null;
        if (impl && typeof impl.getView === "function" && window.ol && window.ol.proj) {
          var view = impl.getView();
          var code = (view && view.getProjection && view.getProjection().getCode && view.getProjection().getCode()) || "EPSG:3857";
          if (typeof state.lon === "number" && typeof state.lat === "number") {
            var center = window.ol.proj.fromLonLat([state.lon, state.lat], code);
            if (center && typeof view.setCenter === "function") view.setCenter(center);
          }
          if (typeof state.resolution === "number" && isFinite(state.resolution) && state.resolution > 0) {
            // state.resolution está en metros reales/píxel (convención comparacionVistas);
            // se pasa a unidades de la proyección de la vista del host con su
            // factor real (≈cos(lat) en 3857, ≈1 en una UTM como 25830).
            var factor = null;
            try {
              var projHost = (typeof view.getProjection === "function") ? view.getProjection() : null;
              var cHost = (typeof state.lon === "number" && typeof state.lat === "number")
                ? window.ol.proj.fromLonLat([state.lon, state.lat], code) : null;
              var mpu = (projHost && typeof projHost.getMetersPerUnit === "function")
                ? Number(projHost.getMetersPerUnit()) : 1;
              if (window.ol && window.ol.proj && typeof window.ol.proj.getPointResolution === "function" &&
                  projHost && cHost && isFinite(mpu) && mpu > 0) {
                factor = Number(window.ol.proj.getPointResolution(projHost, 1 / mpu, cHost, "m")) * mpu;
              }
            } catch (e2) {}
            if (!(factor > 0) || !isFinite(factor)) {
              var lat = (typeof state.lat === "number") ? state.lat : 0;
              factor = Math.cos(lat * Math.PI / 180);
            }
            var resProj = state.resolution / (factor || 1);
            if (isFinite(resProj) && resProj > 0 && typeof view.setResolution === "function") view.setResolution(resProj);
          } else if (typeof state.zoom === "number" && typeof view.setZoom === "function") {
            view.setZoom(state.zoom);
          }
          if (typeof state.rotation === "number" && typeof view.setRotation === "function") view.setRotation(state.rotation);
        }
      } catch (e) {}
      this._syncingHostFromView = false;
    }

    _sincronizarProyeccionHost(forzar) {
      if (!this._map || this._mapDestruido) return this;
      if (!this.barraVisible()) return this;
      if (this._implEs3d(this._map)) return this;
      var code = this._proyeccionHost();
      if (!code) return this;
      if (!forzar && code === this._hostProjCode) return this;
      this._hostProjCode = code;
      if (this._mapaVivo) this._mapaVivo.projection = code;
      var activa = this.getView(this.activeViewId) || this.views[0];
      if (activa) {
        activa.projection = code;
        if (activa.ready) this._sendProjection(activa, code);
      }
      return this;
    }

    _iniciarVigilanciaCapasHost() {
      this._engancharVigilanciaCapasHost();
      if (this._hostPollTimer) return this;
      var self = this;
      // Fallback de seguridad para cambios sin evento fiable (p. ej. opacidad).
      // Los cambios estructurales se capturan por eventos en _engancharVigilanciaCapasHost.
      this._hostPollTimer = setInterval(function () {
        self._sincronizarCapasHost(false);
        self._sincronizarProyeccionHost(false);
      }, 1500);
      this._sincronizarCapasHost(true);
      this._sincronizarProyeccionHost(true);
      return this;
    }

    _detenerVigilanciaCapasHost() {
      if (this._hostPollTimer) {
        try { clearInterval(this._hostPollTimer); } catch (e) {}
        this._hostPollTimer = null;
      }
      return this;
    }

    // Crea la vista principal a partir de lo capturado del mapa vivo. Las demás
    // las crea crearVista(), que ya clona la config de la principal.
    _montarVistasDelMapaVivo(cap) {
      var primary = this._makeView({
        name: "Mapa principal",
        impl: cap.impl,
        isPrimary: true,
        hostSync: true,
        lon: cap.lon, lat: cap.lat, zoom: cap.zoom,
        projection: cap.projection || null,
        config: this._cloneConfig(cap.config),
      });
      this.activeViewId = primary.id;
      return primary;
    }

    /**
     * Cuando las vistas se derivan del mapa vivo, alterna el motor entre
     * celdas: la primera conserva el del mapa y las demás van alternando al
     * otro. Es la comparación que ofrece el plugin (medido: mapa en 2D →
     * celdas 2D y 3D).
     *
     * @returns {number} Cuántos iframes hubo que recargar.
     */
    _alternarImplsSegunElMapaVivo() {
      var cap = this._mapaVivo;
      if (!cap || this._initialViews) return 0;
      var otro = (cap.impl === "cesium") ? "ol" : "cesium";
      var self = this;
      var cambios = 0;
      this.views.forEach(function (v, i) {
        var want = (i % 2 === 0) ? cap.impl : otro;
        if (v.impl === want) return;
        v.impl = want;
        v.ready = false;
        var cz = self._centerZoomFromState(v.lastView);
        self._setIframeDoc(v, want, cz.lon, cz.lat, cz.zoom, v.projection);
        cambios++;
      });
      return cambios;
    }

    // Devuelve la vista principal (isPrimary) o, en su defecto, la primera.
    _getPrimaryView() {
      for (var i = 0; i < this.views.length; i++) if (this.views[i].isPrimary) return this.views[i];
      return this.views[0] || null;
    }

    // El terreno solo se sabe construir en 3D: si el mapa estaba en Cesium lo
    // capturamos con la capa Terrain/MDT_Terrain (medido), y esa capa no vale
    // para una vista en OpenLayers, así que se quita al montar esa vista.
    _configDeVista(config, impl) {
      var cfg = config || { layers: [], plugins: [], controls: [] };
      if (impl !== "ol" || !Array.isArray(cfg.layers)) return cfg;
      cfg = this._cloneConfig(cfg);
      cfg.layers = cfg.layers.filter(function (l) { return !(l && l.type === "Terrain"); });
      return cfg;
    }

    // Crea el objeto vista + su iframe dentro del stage.
    _makeView(opts) {
      opts = opts || {};
      var id = opts.id || ("vista-" + nextUid());
      var div = document.createElement("div");
      div.className = "cmpv-view";
      div.id = "cmpv-view-" + id;

      var iframe = document.createElement("iframe");
      iframe.className = "cmpv-iframe";
      iframe.setAttribute("frameborder", "0");
      iframe.setAttribute("allow", "fullscreen");
      var lon = (typeof opts.lon === "number") ? opts.lon : this.initLon;
      var lat = (typeof opts.lat === "number") ? opts.lat : this.initLat;
      var zoom = (typeof opts.zoom === "number") ? opts.zoom : this.initZoom;
      var impl = (opts.impl === "cesium") ? "cesium" : "ol";
      var projection = (typeof opts.projection === "string" && opts.projection) ? opts.projection : ((typeof opts.epsg === "string" && opts.epsg) ? opts.epsg : null);
      div.appendChild(iframe);
      this._workArea.appendChild(div);
      // El iframe ya está en el DOM (about:blank): escribimos su documento.
      this._writeIframeDoc(iframe, id, impl, lon, lat, zoom, projection, opts.name || ("Vista " + (this.views.length + 1)));

      var view = {
        id: id,
        name: opts.name || ("Vista " + (this.views.length + 1)),
        impl: impl,
        iframe: iframe,
        div: div,
        isPrimary: !!opts.isPrimary,
        ready: false,
        lastView: { lon: lon, lat: lat, zoom: zoom },
        _progUpdates: 0,
        _extentReported: false,
        // Config de mapa de la vista (capas/plugins/controles serializados),
        // que se envía al iframe cuando esté listo y se clona al "Crear".
        config: this._configDeVista(opts.config, impl),
        // ¿Debe seguir el estado de capas del mapa anfitrión? Las vistas
        // derivadas de él se resincronizan cuando sus plugins cambian capas.
        _hostSync: !!opts.hostSync,
        // Proyección de la vista (OL). En 3D no aplica.
        projection: projection,
      };
      this.views.push(view);
      return view;
    }

    // Genera el documento COMPLETO de una vista para inyectarlo en iframe.srcdoc.
    // Antes esto era vista.html + vista.js; ahora el plugin es autocontenido.
    //  - <base href> apunta a la carpeta del plugin (PLUGIN_BASE), para que las
    //    rutas relativas (spinner ../../img, cambioImpl.css) resuelvan.
    //  - Los parámetros van en window.__CMPV_PARAMS (no en query string).
    //  - El script de la vista es _vistaBoot serializado con .toString().
    _buildVistaSrcdoc(vpId, impl, lon, lat, zoom, epsg, name) {
      var params = {
        impl: impl, vp: vpId,
        nombre: name || vpId,
        name: name || "",
        lon: Number(lon), lat: Number(lat), zoom: Number(zoom),
        epsg: (typeof epsg === "string" && epsg) ? epsg : undefined,
      };
      // IMPORTANTE: NO usamos <base href>. Un <base> rompe la carga de los Web
      // Workers de CesiumJS (resuelve mal sus rutas de worker/asset), dejando el
      // globo 3D en negro aunque las teselas se descarguen. En su lugar, TODAS
      // nuestras rutas de recursos se hacen ABSOLUTAS contra PLUGIN_BASE.
      // PLUGIN_BASE = .../ext/comparacionVistas/  →  resolvemos con new URL().
      var abs = function (rel) {
        try { return new URL(rel, PLUGIN_BASE || location.href).href; }
        catch (e) { return rel; }
      };
      var cssCambioImpl = abs("../cambioImpl/cambioImpl.css");   // ext/cambioImpl/
      var spinner = abs("../../img/iconos/gear-spinner.svg");    // img/iconos/
      return "" +
        "<!DOCTYPE html><html><head><meta charset=\"UTF-8\">" +
        "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=0\">" +
        "<meta http-equiv=\"X-UA-Compatible\" content=\"IE=edge\">" +
        "<meta name=\"cnig\" content=\"yes\">" +
        "<title>Vista (comparación)</title>" +
        // Estilo del botón 🌐 (reutiliza el del plugin cambioImpl), ruta absoluta.
        "<link type=\"text/css\" rel=\"stylesheet\" href=\"" + cssCambioImpl + "\">" +
        // Estilos de la vista (antes vista.css), ahora inline.
        "<style>" +
        "html,body{margin:0;padding:0;height:100%;width:100%;overflow:hidden}" +
        "#mapaDIV{width:100%;height:100%;position:relative}" +
        "#cargaSVG{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,.85);pointer-events:none}" +
        "#cargaSVG[hidden]{display:none}#cargaSVG img{width:64px;height:64px}" +
        ".cmpv-cambimpl{position:absolute;top:10px;left:10px;z-index:40}" +
        ".cmpv-cambimpl .buttonHerramienta_cambImpl{width:40px;height:40px;padding:0;cursor:pointer;display:flex;align-items:center;justify-content:center;line-height:1;box-sizing:border-box}" +
        ".cmpv-cambimpl .buttonHerramienta_cambImpl:before{display:block;line-height:1;margin:0}" +
        // Label de la vista (visible salvo que el selector de etiquetas lo oculte).
        ".cmpv-vista-label{display:block;position:absolute;top:10px;right:10px;z-index:35;max-width:calc(100% - 70px);padding:6px 10px;border-radius:6px;background:rgba(0,0,0,.62);color:#fff;font:600 13px/1.2 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none}" +
        "body.cmpv-sin-etiquetas .cmpv-vista-label{display:none}" +
        // Modo "minimo": oculta los paneles/controles de la API (duplicados del
        // host) salvo los de los plugins declarados en views[].plugins.
        "body.cmpv-minimo .m-panel:not(.cmpv-plugin-declarado){display:none !important}" +
        "</style></head><body>" +
        "<div id=\"cargaSVG\"><img src=\"" + spinner + "\"></div>" +
        "<div id=\"mapaDIV\"></div>" +
        "<div id=\"cmpv-vista-label\" class=\"cmpv-vista-label\"></div>" +
        "<script>window.__CMPV_PARAMS=" + JSON.stringify(params) + ";</scr" + "ipt>" +
        "<script>(" + _vistaBoot.toString() + ")();</scr" + "ipt>" +
        "</body></html>";
    }

    // Genera el documento HTML completo de la VENTANA sincronizada (la que
    // antes era fichero mapas/comparacionVistas/ventana.html). Se inyecta con
    // document.write en una ventana about:blank abierta con window.open, de
    // modo que el plugin es totalmente AUTOCONTENIDO.
    // Igual que en _buildVistaSrcdoc: NO usamos <base href> (rompería los Web
    // Workers de Cesium) y todas las rutas de recursos son ABSOLUTAS contra
    // PLUGIN_BASE. Los parámetros viajan en window.__CMPV_WINPARAMS (no hay
    // query string útil en about:blank).
    _buildVentanaSrcdoc(vid, impl, sid) {
      var params = { vid: vid, impl: impl, sid: sid };
      var spinner = (function (rel) {
        try { return new URL(rel, PLUGIN_BASE || location.href).href; }
        catch (e) { return rel; }
      })("../../img/iconos/gear-spinner.svg");
      return "" +
        "<!DOCTYPE html><html><head><meta charset=\"UTF-8\">" +
        "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=0\">" +
        "<meta http-equiv=\"X-UA-Compatible\" content=\"IE=edge\">" +
        "<title>Vista sincronizada</title>" +
        "<style>" +
        "html,body{margin:0;padding:0;height:100%;width:100%;overflow:hidden;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}" +
        "#mapaDIV{width:100%;height:100%;position:relative}" +
        "#cargaSVG{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,.85);pointer-events:none}" +
        "#cargaSVG[hidden]{display:none}#cargaSVG img{width:64px;height:64px}" +
        "#aviso{display:none;position:fixed;z-index:10000;left:20px;right:20px;bottom:20px;padding:12px 16px;background:#b00020;color:#fff;border-radius:8px;box-shadow:0 2px 12px rgba(0,0,0,.3);font-size:14px;align-items:center}" +
        "#etiqueta{display:none;position:fixed;z-index:10000;left:20px;top:20px;padding:8px 14px;background:rgba(0,0,0,.6);color:#fff;border-radius:6px;font-size:13px;pointer-events:none;box-shadow:0 2px 8px rgba(0,0,0,.3)}" +
        "body.cmpv-minimo .m-panel:not(.cmpv-plugin-declarado){display:none !important}" +
        "</style></head><body>" +
        "<div id=\"cargaSVG\"><img src=\"" + spinner + "\"></div>" +
        "<div id=\"aviso\"></div>" +
        "<div id=\"etiqueta\"></div>" +
        "<div id=\"mapaDIV\"></div>" +
        "<script>window.__CMPV_WINPARAMS=" + JSON.stringify(params) + ";</scr" + "ipt>" +
        "<script>(" + _ventanaBoot.toString() + ")();</scr" + "ipt>" +
        "</body></html>";
    }

    // Escribe el documento de la vista DENTRO de un iframe about:blank vía
    // document.write. Es el único mecanismo que cumple las 3 restricciones:
    //  - El iframe about:blank modificado por el padre HEREDA el origin real del
    //    padre (no "null" como srcdoc, no opaco como blob:). Esto es CRÍTICO:
    //    CesiumJS crea Web Workers para procesar la imaginería; con origin null
    //    u opaco los workers fallan en silencio → globo NEGRO. Con origin real
    //    funcionan y el globo se texturiza.
    //  - Hereda la URL base del padre, así las rutas relativas de datos del
    //    usuario (p.ej. ../../datos/x.geojson) resuelven correctamente.
    //  - Autocontenido: el HTML se genera aquí, sin ficheros externos.
    _writeIframeDoc(iframe, vpId, impl, lon, lat, zoom, epsg, name) {
      var html = this._buildVistaSrcdoc(vpId, impl, lon, lat, zoom, epsg, name);
      var write = function () {
        try {
          var doc = iframe.contentDocument || (iframe.contentWindow && iframe.contentWindow.document);
          if (!doc) return false;
          doc.open();
          doc.write(html);
          doc.close();
          return true;
        } catch (e) { return false; }
      };
      // El iframe recién insertado ya tiene un about:blank document listo.
      if (!write()) {
        // Respaldo defensivo: reintenta tras el load de about:blank.
        iframe.addEventListener("load", function onL() {
          iframe.removeEventListener("load", onL);
          write();
        });
      }
    }

    _viewByFrame(win) {
      for (var i = 0; i < this.views.length; i++) {
        if (this.views[i].iframe && this.views[i].iframe.contentWindow === win) return this.views[i];
      }
      return null;
    }
    getView(id) {
      for (var i = 0; i < this.views.length; i++) if (this.views[i].id === id) return this.views[i];
      return null;
    }

    getPrincipalView() {
      for (var i = 0; i < this.views.length; i++) if (this.views[i].isPrimary) return this.views[i];
      return this.getView(this.activeViewId) || this.views[0] || null;
    }

    _emitActiveViewEvent(view) {
      try {
        var v = view || this.getPrincipalView();
        var detail = {
          viewId: v ? v.id : this.activeViewId,
          name: v ? v.name : null,
          impl: v ? v.impl : null,
          mode: this.mode,
        };
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
          var Ev = window.CustomEvent;
          if (typeof Ev === 'function') {
            window.dispatchEvent(new Ev('cmpv:activeview', { detail: detail }));
          } else if (typeof document !== 'undefined' && document.createEvent) {
            var e = document.createEvent('CustomEvent');
            e.initCustomEvent('cmpv:activeview', false, false, detail);
            window.dispatchEvent(e);
          }
        }
      } catch (e) { /* no interrumpir la comparación */ }
    }

    setVistaPrincipal(id) {
      var next = this.getView(id);
      if (!next) return;
      this.views.forEach(function (v) { v.isPrimary = (v.id === id); });
      // El mapa principal es el que recibe cambios del host / alimenta mapInfo.
      this.activeViewId = id;
      // 1) Vista -> host: el host refleja primero la vista seleccionada para no
      //    pisar su estado con datos viejos del host (centro/resolución/rotación).
      try { this._syncingHostFromView = false; } catch (e) {}
      if (next.lastView) this._sincronizarHostDesdeVista(next.lastView);
      // 2) Host -> vista: proyección/capas. Para vistas _hostSync el host es la
      //    fuente de verdad de capas; para vistas con config propia no se fuerzan
      //    capas del host (ver _sincronizarCapasHost).
      try { this._hostCapasFp = this._huellaCapasHost(); } catch (e) {}
      try { this._hostProjCode = null; } catch (e) {}
      this._sincronizarProyeccionHost(true);
      this._sincronizarCapasHost(true);
      // 3) UI/controles y notificación.
      this._broadcastControls();
      this._refreshUI();
      this._emitActiveViewEvent(next);
      if (this._syncShares && this._syncShares()) this._schedulePublishState();
    }

    // =====================================================================
    //  Mensajería con los iframes (sincronización)
    // =====================================================================
    _handleViewMessage(ev) {
      var d = ev.data;
      if (!d || d.source !== "cmpv-vista" || typeof d.type !== "string") return;
      var v = this._viewByFrame(ev.source) || (d.vpId ? this.getView(d.vpId) : null);
      if (!v) return;

      // Una vista en Cesium reporta desde su vista por defecto (el globo
      // entero) mientras la API no la ha colocado donde se le pidio: medido,
      // 6263 m/px a 4632 km de altitud. Ese reporte no vale y, si se acepta,
      // el padre se queda con una escala inventada. Como no hay forma de
      // saberlo desde el iframe (la API recoloca la camara despues de
      // nuestro setView), el filtro es aqui: solo se acepta lo que llega
      // despues de haberle mandado el encuadre (ver _encuadreEnviado).
      if (d.type === "cmpv:view" && v.impl === "cesium" && !v._encuadreEnviado) return;

      if (d.type === "cmpv:ready") {
        v.ready = true;
        // El iframe informa de su implementación real al estar listo.
        if (d.impl === "ol" || d.impl === "cesium") v.impl = d.impl;
        // Si la vista activa está en 2D, la proyección del host manda (mapInfo).
        var hostProj = this._proyeccionHost();
        if (hostProj && v.id === (this.activeViewId || (this.views[0] && this.views[0].id)) && v.impl !== "cesium") {
          v.projection = hostProj;
          this._sendProjection(v, hostProj);
        } else if (v.projection && v.impl !== "cesium") {
          this._sendProjection(v, v.projection);
        }
        // Envía la config de mapa (capas/plugins/controles) para que el iframe
        // la reconstruya con su propio IDEE (antes del encuadre). Las vistas
        // derivadas del mapa anfitrión se reconcilian de forma exacta.
        this._sendConfig(v, !!v._hostSync);
        // Encuadre a aplicar cuando la vista queda lista. Si la sincronización
        // está activa, alineamos SIEMPRE con la vista de referencia (la activa),
        // no con el encuadre propio: así una vista que acaba de cargar (nueva, o
        // recargada por 2D/3D, o que estaba oculta) aparece YA sincronizada sin
        // necesidad de mover el mapa.
        //
        // Si la referencia NO ha reportado su extent aún (p.ej. es Cesium y el
        // globo aún carga tiles), NO sincronizamos: su lastView podría ser un
        // extent basado en dimensiones antiguas. En su lugar, encolamos la vista
        // y esperamos a que la ref reporte cmpv:view con el extent real.
        var deferred = false;
        if (this.sync) {
          var ref = this.getView(this.activeViewId) || this.views[0];
          if (ref && ref !== v && ref._extentReported && ref.lastView) {
            this._sendSetView(v, ref.lastView);
          } else if (ref && ref !== v && !ref._extentReported) {
            // La ref aún no ha reportado: encola para sincronizar después.
            this._pendingSyncViews.add(v.id);
            deferred = true;
          }
        }
        if (!deferred) {
          var stateToApply = v.lastView;
          if (stateToApply) this._sendSetView(v, stateToApply);
        }
        // Encuadre remoto pendiente (llegó de otra ventana antes de estar lista).
        if (this._remotePending && this._remotePending[v.id]) {
          this._sendSetView(v, this._remotePending[v.id]);
          delete this._remotePending[v.id];
        }
        // Aplica el estado actual de visibilidad de controles/plugins (para
        // vistas nuevas o recargadas tras un cambio 2D/3D).
        this._sendControls(v);
        this._refreshUI();
        return;
      }

      // El botón 🌐 dentro de la vista pidió cambiar su implementación (2D<->3D).
      // Con srcdoc, el iframe NO se recarga solo: lo regeneramos aquí con la otra
      // implementación, preservando el encuadre que nos envió.
      if (d.type === "cmpv:implChange") {
        var newImpl = (d.impl === "ol" || d.impl === "cesium") ? d.impl
          : ((v.impl === "cesium") ? "ol" : "cesium");
        v.impl = newImpl;
        if (typeof d.lon === "number") {
          v.lastView = {
            lon: d.lon, lat: d.lat, zoom: d.zoom,
            resolution: d.resolution,
            rotation: d.rotation, heading: d.heading, pitch: d.pitch, roll: d.roll,
          };
          this._normalizeOrientation(v.lastView);
        }
        v.ready = false;
        var cz = this._centerZoomFromState(v.lastView);
        this._setIframeDoc(v, newImpl, cz.lon, cz.lat, cz.zoom, v.projection);
        this._refreshUI();
        return;
      }

      if (d.type === "cmpv:view") {
        // Guardamos AMBOS formatos (extent y center+zoom) para que
        // _sendSetView pueda elegir según syncMode.
        v.lastView = {};
        if (d.extent) v.lastView.extent = d.extent;
        if (typeof d.lon === "number") { v.lastView.lon = d.lon; v.lastView.lat = d.lat; v.lastView.zoom = d.zoom; }
        // Resolución (m/px reales): métrica de escala común entre motores.
        v.lastView.resolution = d.resolution;
        // Orientación de la cámara: rotación 2D y heading/pitch/roll 3D.
        v.lastView.rotation = d.rotation;
        v.lastView.heading = d.heading;
        v.lastView.pitch = d.pitch;
        v.lastView.roll = d.roll;
        // Reconciliar 2D↔3D: si solo llega rotation (OL) o solo heading
        // (Cesium), rellenar el campo equivalente para que las vistas del
        // otro motor reciban la orientación (misma convención: radianes
        // positivos en el sentido horario desde el norte).
        this._normalizeOrientation(v.lastView);
        // Marcar que esta vista ya ha reportado su extent real. El primer
        // cmpv:view es el más importante: si hay vistas encoladas esperando
        // sincronizarse con esta, les enviamos el extent fresco AHORA.
        if (!v._extentReported) {
          v._extentReported = true;
          this._flushPendingSyncs(v);
        }
        // Si la vista que reporta es la base del modo molde y hay lupas activas,
        // re-encuadrar las vistas top para que sigan la nueva zona bajo el molde.
        if (v.id === this.moldBaseId) this._updateAllMagnifiers();

        // Mantener el mapa host sincronizado con la vista principal para que
        // plugins del host (mapInfo, etc.) reflejen la vista principal.
        var principal = this.getPrincipalView();
        if (principal && v.id === principal.id) this._sincronizarHostDesdeVista(v.lastView);

        if (!this.sync) return;
        if (v._progUpdates > 0) return;   // eco de un setView que enviamos: ignora
        // No propagar estados sin resolución medible (m/px reales): la
        // sincronización es SIEMPRE centro+zoom+resolución, y un view sin m/px
        // (p.ej. la cámara por defecto de Cesium antes del primer encuadre, o
        // el globo aún sin geometría) caería al fallback por zoom en la vista
        // receptora, descalibrándola (~2.11x más zoom en el arranque frío).
        if (!(v.lastView && v.lastView.resolution > 0)) return;
        // La vista top de un molde con aumentos está "bloqueada" (no debe
        // propagar su estado MAGNIFICADO como si fuera la referencia global),
        // pero si el usuario mueve la lupa sí debe desplazarse la base: se
        // re-centra la base para que el punto geográfico bajo el molde vuelva
        // a estar alineado con el centro de la lupa.
        if (v._moldLock) { this._recenterBaseFromLoupe(v); return; }
        this._broadcast(v, v.lastView);
        // Difunde el encuadre también a las ventanas espejo (BroadcastChannel).
        this._publishCamera(v);
        return;
      }

      // Click en una vista: reenviarlo al mapa anfitrión para que plugins del
      // host (p. ej. information) funcionen sobre la vista visible.
      if (d.type === "cmpv:click") {
        if (!this.barraVisible()) return;
        var principal = this.getPrincipalView();
        if (!principal || v.id !== principal.id) return;
        this._reenviarClickAlHost(d, v, "singleclick");
        return;
      }

      // Movimiento del puntero: reenviar al host para que mapInfo muestre coords.
      // Se acepta desde CUALQUIER vista: mapInfo debe leer las coordenadas
      // también cuando el ratón pasa por una vista que no es la principal.
      if (d.type === "cmpv:pointer") {
        if (!this.barraVisible()) return;
        this._reenviarClickAlHost(d, v, "pointermove");
        return;
      }
    }

    _reenviarClickAlHost(d, v, tipo) {
      try {
        var map = this._map;
        if (!map || !d) return;
        var tipoEv = tipo || "singleclick";
        var lonlat = (d.lonlat && d.lonlat.length >= 2) ? [Number(d.lonlat[0]), Number(d.lonlat[1])] : null;
        var coord = d.coord;
        var impl = (typeof map.getMapImpl === "function") ? map.getMapImpl() : null;
        if (!impl) return;

        // Evento genérico para plugins/consumidores externos (puente formal fase 2).
        this._emitHostPointerEvent(tipoEv, d, v, lonlat, coord);

        // Host en OL: despachar evento en la proyección del host.
        if (impl && typeof impl.getView === "function") {
          var view = impl.getView();
          var code = (view && view.getProjection && view.getProjection().getCode && view.getProjection().getCode()) || "EPSG:3857";
          var hostCoord = null;
          if (lonlat && isFinite(lonlat[0]) && isFinite(lonlat[1])) {
            if (window.ol && window.ol.proj && typeof window.ol.proj.fromLonLat === "function") {
              hostCoord = window.ol.proj.fromLonLat(lonlat, code);
            }
          }
          if (!hostCoord && Array.isArray(coord) && coord.length >= 2 && isFinite(Number(coord[0])) && isFinite(Number(coord[1]))) {
            hostCoord = [Number(coord[0]), Number(coord[1])];
          }
          if (!hostCoord) return;
          var pixel = null;
          try {
            if (typeof impl.getPixelFromCoordinate === "function") pixel = impl.getPixelFromCoordinate(hostCoord);
          } catch (e) {}
          if (!pixel || !isFinite(pixel[0]) || !isFinite(pixel[1])) {
            var size = (typeof impl.getSize === "function") ? impl.getSize() : null;
            pixel = (size && size.length >= 2) ? [size[0] / 2, size[1] / 2] : [0, 0];
          }
          try {
            if (typeof impl.dispatchEvent === "function") {
              impl.dispatchEvent({ type: tipoEv, coordinate: hostCoord, pixel: pixel, dragging: !!d.dragging, originalEvent: {} });
            }
          } catch (e) {}
          return;
        }

        // Host en Cesium: el click se despacha por capacidad (sin acoplar a un
        // nombre de plugin concreto) al contrato explícito o al método puntual
        // que usan plugins como information. El puntero salió ya en
        // _emitHostPointerEvent (cmpv:hostpointer), que es lo que escucha
        // mapInfo cuando el host está en 3D.
        if (impl && impl.scene && impl.camera && lonlat && tipoEv === "singleclick") {
          var payload = { lng: lonlat[0], lat: lonlat[1], coord: [lonlat[0], lonlat[1]], original: d, view: v };
          var cartesian = null;
          if (d.cartesian && window.Cesium && window.Cesium.Cartesian3) {
            cartesian = new window.Cesium.Cartesian3(Number(d.cartesian.x), Number(d.cartesian.y), Number(d.cartesian.z));
          }
          var plugins = [];
          try { plugins = (typeof map.getPlugins === 'function' && map.getPlugins()) || []; } catch (e) { plugins = []; }
          plugins.forEach(function (p) {
            if (!p) return;
            try {
              if (typeof p.handleCmpvClick === 'function') {
                p.handleCmpvClick(payload, cartesian);
                return;
              }
              if (p._active && typeof p._consultarEnPunto === 'function') {
                p._consultarEnPunto({ lng: lonlat[0], lat: lonlat[1] }, [lonlat[0], lonlat[1]], null, cartesian, false);
              }
            } catch (e) { /* un plugin no debe romper el despacho */ }
          });
        }
      } catch (e) {}
    }

    _emitHostPointerEvent(tipoEv, d, v, lonlat, coord) {
      try {
        var detail = {
          type: tipoEv,
          viewId: v ? v.id : null,
          lonlat: lonlat || null,
          coord: coord || null,
          dragging: !!(d && d.dragging),
          original: d || null,
        };
        if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
          window.dispatchEvent(new window.CustomEvent('cmpv:hostpointer', { detail: detail }));
        }
      } catch (e) { /* no interrumpir */ }
    }

    // Reconciliar orientación entre motores: OL usa `rotation` (2D, radianes,
    // POSITIVO EN SENTIDO HORARIO: con rotation>0 el mapa gira a la derecha en
    // pantalla) y Cesium usa `heading` (convención brújula: positivo hacia el
    // ESTE, por lo que con heading>0 la cámara mira al este y el norte queda a
    // la izquierda → giro antihorario aparente). Son SENTIDOS OPUESTOS en
    // pantalla, así que la conversión exige cambiar el signo:
    //   heading = -rotation   y   rotation = -heading
    // (verificable con el giro Kappa: sin el signo, la vista espejo rota al
    // revés).
    _normalizeOrientation(state) {
      if (!state || typeof state !== "object") return state;
      if (typeof state.rotation !== "number" && typeof state.heading === "number") {
        state.rotation = -state.heading;
      } else if (typeof state.heading !== "number" && typeof state.rotation === "number") {
        state.heading = -state.rotation;
      }
      return state;
    }

    // ¿La cámara está rotada/inclinada? Con orientación no trivial el extent
    // visible NO es comparable entre vistas (calculateExtent OL /
    // computeViewRectangle Cesium devuelven la caja que envuelve el área
    // girada): encajarla daría otra imagen y otro zoom. En ese caso hay que
    // sincronizar por centro + zoom + orientación.
    _isRotated(state) {
      if (!state || typeof state !== "object") return false;
      // Normaliza un ángulo a su equivalente en (-PI, PI]: un giro de ±2*PI es
      // un giro nulo. OL/Cesium pueden reportar rotación como múltiplos de 2*PI
      // (p.ej. -6.2831 en vez de 0); sin normalizar, una cámara sin rotar se
      // consideraría "rotada" y bloquearía la lupa del molde.
      function norm(a) {
        var r = a % (2 * Math.PI);
        if (r > Math.PI) r -= 2 * Math.PI;
        if (r < -Math.PI) r += 2 * Math.PI;
        return r;
      }
      // Umbral de giro Kappa (rotation/heading): al girar la vista y volver a
      // giro 0, OL deja un ángulo residual NO múltiplo exacto de 2π que, si se
      // considera "rotado", fuerza la sincronización por centro+zoom (conversión
      // zoom→altitud que deja en Cesium ~2.18x más zoom). Con giro residual <3°
      // el extent encaja casi exacto (error <0.2%), así que se relaja el umbral
      // de Kappa a 3° (0.0524 rad) y se mantiene estricto el de pitch (inclinación
      // 3D, que sí rompe el extent).
      var KAPPA = 0.0524; // 3° en radianes
      if (typeof state.rotation === "number" && Math.abs(norm(state.rotation)) > KAPPA) return true;
      if (typeof state.heading === "number" && Math.abs(norm(state.heading)) > KAPPA) return true;
      if (typeof state.roll === "number" && Math.abs(norm(state.roll)) > 1e-4) return true;
      if (typeof state.pitch === "number" && Math.abs(state.pitch - (-Math.PI / 2)) > 1e-4) return true;
      return false;
    }

    // Envía un encuadre a una vista (marcándolo como programático para que su
    // eco no vuelva a difundirse: el propio iframe ya ignora _prog, pero además
    // marcamos aquí para el caso de que el 'view' llegue antes de asentar).
    _sendSetView(v, state) {
      if (!v || !v.iframe || !v.iframe.contentWindow || !state) return;
      // Reconciliar orientación 2D↔3D antes de enviar: si solo viene uno de los
      // campos, derivar el otro con el signo correcto (heading = -rotation).
      this._normalizeOrientation(state);
      v._progUpdates += 1;
      try {
        var msg = { type: "cmpv:setView", target: v.id };
        // La sincronización es SIEMPRE centro + zoom + resolución (m/px). El
        // extent no se usa: con la cámara rotada/inclinada (kappa/omega/phi)
        // es la caja que envuelve el área girada y encajarla no replica la
        // imagen. La resolución es la métrica de escala común entre las vistas
        // (OL view.getResolution ↔ Cesium m/px en el centro de la pantalla).
        // "center": solo sincroniza el centro, cada vista conserva su zoom.
        if (this.syncMode === "center" && typeof state.lon === "number") {
          msg.lon = state.lon; msg.lat = state.lat;
          // NO enviamos zoom: cada vista mantiene el suyo.
        } else if (typeof state.lon === "number") {
          msg.lon = state.lon; msg.lat = state.lat; msg.zoom = state.zoom;
          if (typeof state.resolution === "number") {
            msg.resolution = state.resolution;
            // A partir de aqui el padre ya le ha dicho a esta vista donde
            // colocarse, asi que sus reportes sirven (ver _encuadreEnviado en
            // el manejador de cmpv:view).
            v._encuadreEnviado = true;
          }
        }
        // Orientación de la cámara: rotación 2D y heading/pitch/roll 3D.
        if (typeof state.rotation === "number") msg.rotation = state.rotation;
        if (typeof state.heading === "number") msg.heading = state.heading;
        if (typeof state.pitch === "number") msg.pitch = state.pitch;
        if (typeof state.roll === "number") msg.roll = state.roll;
        v.iframe.contentWindow.postMessage(msg, "*");
      } catch (e) {}
      // Libera el guard tras un margen (el iframe emite su 'view' de eco poco después).
      setTimeout(function () { v._progUpdates = Math.max(0, v._progUpdates - 1); }, 120);
    }

    // Difunde el encuadre de `src` a las demás vistas.
    _broadcast(src, state) {
      var self = this;
      this.views.forEach(function (v) {
        if (v === src) return;
        if (v._moldLock) return;   // vista bajo control de la lupa: no realinear
        self._sendSetView(v, state);
      });
    }

    // Re-sincroniza todas las vistas desde la activa (o la primera).
    _resyncFromActive() {
      if (!this.sync) return;
      var ref = this.getView(this.activeViewId) || this.views[0];
      if (!ref || !ref.lastView) return;
      this._broadcast(ref, ref.lastView);
    }

    // Envía el extent fresco de una vista a todas las vistas que estaban
    // esperando (encoladas en cmpv:ready porque la ref no había reportado).
    _flushPendingSyncs(sourceView) {
      if (!this._pendingSyncViews || !this._pendingSyncViews.size) return;
      var self = this;
      var ids = Array.from(this._pendingSyncViews);
      this._pendingSyncViews.clear();
      ids.forEach(function (id) {
        var v = self.getView(id);
        if (!v || !v.ready || !sourceView.lastView) return;
        // No auto-enviarse a sí mismo: si la vista que acaba de reportar es la
        // que estaba encolada esperando a la ref, este auto-envío subiría su
        // _progUpdates y el guard de _handleViewMessage (eco de un setView
        // nuestro) suprimiría el broadcast a las demás vistas: la ref NUNCA
        // recibiría el estado y el arranque frío quedaría sin sincronizar.
        if (v === sourceView) return;
        self._sendSetView(v, sourceView.lastView);
      });
    }

    // Envía a una vista su config de mapa (capas/plugins/controles serializados)
    // para que la reconstruya con su propio IDEE dentro del iframe.
    // `reemplazar` fuerza la reconciliación exacta de capas (quita las que ya no
    // estén en el anfitrión); sin él se mantiene el comportamiento aditivo de
    // las vistas con capas declaradas.
    _sendConfig(v, reemplazar) {
      if (!v || !v.iframe || !v.iframe.contentWindow || !v.config) return;
      var cfg = v.config;
      if (reemplazar !== true && !(cfg.layers && cfg.layers.length) &&
          !(cfg.plugins && cfg.plugins.length) &&
          !(cfg.controls && cfg.controls.length)) return; // nada que enviar
      try {
        v.iframe.contentWindow.postMessage(
          { type: "cmpv:setConfig", target: v.id, config: cfg, replace: reemplazar === true }, "*");
      } catch (e) {}
    }

    // Envía a una vista el estado de visibilidad de controles/plugins.
    //  - true (todas): todos los controles y plugins IDEE en esa vista.
    //  - false: ninguno (equivale a showControls = false/'ninguno').
    //  - 'minimo': botón 2D/3D y solo los plugins declarados explícitamente en
    //    views[].plugins (sin duplicados).
    // La etiqueta viaja aparte en showLabels, independiente del nivel.
    _sendControls(v) {
      if (!v || !v.iframe || !v.iframe.contentWindow) return;
      var mode;
      if (this.showControls === false) {
        mode = false;
      } else if (this.showControls === 'minimo') {
        mode = 'minimo';
      } else {
        mode = true;
      }
      try {
        v.iframe.contentWindow.postMessage(
          { type: "cmpv:setControls", target: v.id, visible: mode, name: v.name, showLabels: this.showLabels !== false }, "*");
      } catch (e) {}
    }

    // Difunde el estado de controles/plugins a TODAS las vistas.
    _broadcastControls() {
      var self = this;
      this.views.forEach(function (v) { self._sendControls(v); });
      // Aplica también al mapa anfitrión si la comparación está abierta.
      if (this._workArea && !this._workArea.classList.contains('cmpv-stage--oculto')) {
        this._aplicarControlesHost();
      }
      // Propaga también a las ventanas sincronizadas: el snapshot incluye
      // showControls y la ventana lo aplica en onState.
      if (this._syncShares()) this._publishState();
    }

    // Envía a una vista el aviso de que su contenedor cambió de tamaño y debe
    // recalcular el viewport del mapa (OpenLayers updateSize / Cesium resize).
    _sendUpdateSize(v) {
      if (!v || !v.iframe || !v.iframe.contentWindow) return;
      try { v.iframe.contentWindow.postMessage({ type: "cmpv:updateSize", target: v.id }, "*"); }
      catch (e) {}
    }

    // Avisa a TODAS las vistas visibles de que deben redimensionar su mapa.
    _broadcastUpdateSize() {
      var self = this;
      this.views.forEach(function (v) {
        if (v.div && v.div.style.display !== "none") self._sendUpdateSize(v);
      });
    }

    // =====================================================================
    //  UI (barra + sidenav) — estilo QGIS2API-IDEE
    // =====================================================================
    // =====================================================================
    //  Ventana sincronizada (BroadcastChannel)
    //  --------------------------------------------------------------------
    //  El botón 🔗 "Ventana" abre una segunda ventana (misma URL +
    //  ?sync=child&sid=<sesión>) que refleja ESTA sesión en tiempo real:
    //  - Estado estructural: vistas (con su 2D/3D y config), modo, slots de
    //    la cortinilla, grid del espejo, moldes y su geometría, con debounce.
    //  - Navegación: los encuadres (cmpv:view) se propagan al canal.
    //  Es BIDIRECCIONAL: da igual en qué ventana actúes, todas se actualizan.
    //  Los bucles de cámara los corta el anti-eco _progUpdates ya existente;
    //  los de estado, _applyingRemote (no se republica mientras se aplica).
    // =====================================================================
    _syncActive() {
      return !!(this._syncChannel
        || (this.syncRole === "child" && this._syncPeerWin)
        || (this._syncPeers && this._syncPeers.length));
    }

    // Abre el transporte de sincronización entre ventanas:
    //  - BroadcastChannel en http(s): el origen es real, todas las ventanas del
    //    canal se oyen entre sí (multi-ventana).
    //  - postMessage DIRECTO en file://: los orígenes file:// son opacos y
    //    BroadcastChannel (y localStorage) no propagan entre ventanas; pero la
    //    pareja maestro↔espejo SÍ puede hablarse por postMessage a través de la
    //    referencia window.open (el maestro guarda `win`; el espejo, `opener`).
    _openSyncChannel() {
      if (this._syncChannel || this._syncPeerWin || this._syncPeers) return;
      if (this.syncRole === "child" && !this.syncSid) return;
      var self = this;
      if (("BroadcastChannel" in window) && location.protocol !== "file:") {
        try {
          this._usingBroadcast = true;
          this._syncChannel = new BroadcastChannel("cmpv-sync-" + (this.syncSid || ("anon-" + Date.now())));
          this._syncChannel.onmessage = function (ev) { self._onSyncMessage(ev.data); };
          return;
        } catch (e) {
          this._usingBroadcast = false;
          this._syncChannel = null;
        }
      }
      // Transporte directo (file:// o navegador sin BroadcastChannel).
      this._usingBroadcast = false;
      if (this.syncRole === "child" && window.opener) {
        this._syncPeerWin = window.opener;
      } else {
        this._syncPeers = [];
      }
      if (!this._onSyncWinMsg) {
        this._onSyncWinMsg = function (ev) { self._handleSyncWinMessage(ev); };
        window.addEventListener("message", this._onSyncWinMsg);
      }
    }

    // Envía un mensaje por el transporte activo.
    _sendSyncMsg(msg) {
      if (!this._syncActive()) return;
      if (msg && typeof msg === "object") msg._sync = true;   // marca anti-colisión
      if (this._syncChannel) {
        try { this._syncChannel.postMessage(msg); } catch (e) {}
      }
      if (this._usingBroadcast && this._syncChannel) return;
      // Substitución directa entre las ventanas del par.
      try {
        if (this.syncRole === "child" && this._syncPeerWin) {
          this._syncPeerWin.postMessage(msg, "*");
        } else if (this._syncPeers) {
          this._syncPeers = this._syncPeers.filter(function (w) { return w && !w.closed; });
          this._syncPeers.forEach(function (w) { w.postMessage(msg, "*"); });
        }
      } catch (e) {}
    }

    // Receptor del transporte directo (mensajes con marca _sync entre ventanas).
    _handleSyncWinMessage(ev) {
      var m = ev.data;
      if (!m || m._sync !== true || typeof m.type !== "string") return;
      this._onSyncMessage(m);
    }

    // ¿Difunde estado a las ventanas espejo? No mientras se esté aplicando un
    // snapshot remoto (corta los bucles de realimentación de estado).
    _syncShares() {
      return this._syncActive() && !this._applyingRemote;
    }

    // Gestión de mensajes entrantes del canal.
    _onSyncMessage(msg) {
      if (!msg || typeof msg.type !== "string") return;
      if (msg.type === "cmpvSync:hello") {
        // Sólo el MAESTRO responde a los saludos: las ventanas espejo que
        // respondieran publicarían su snapshot obsoleto y harían que el
        // maestro se revirtiera a sí mismo (bug corregido).
        if (this.syncRole !== "master") return;
        this._openSyncChannel();
        this._publishState();
        return;
      }
      if (msg.type === "cmpvSync:state") {
        // El maestro es la única fuente de verdad del estado: NUNCA aplica
        // snapshots ajenos (evita que un espejo obsoleto lo revierta).
        // Sólo el rol espejo (plugin con ?sync=child) aplica estados.
        if (this.syncRole !== "child") return;
        if (this._applyingRemote) return;   // eco de un snapshot nuestro
        if (this._syncHelloTimer) { clearTimeout(this._syncHelloTimer); this._syncHelloTimer = null; }
        this._applySnapshot(msg.snapshot);
        return;
      }
      if (msg.type === "cmpvSync:view") {
        if (!this.sync) return;   // si el encuadre local no sincroniza, tampoco el remoto
        var lv = this.getView(msg.viewId);
        if (!lv) return;
        if (!lv.ready) {
          // Vista aún cargando: aplica el encuadre cuando emita cmpv:ready.
          this._remotePending = this._remotePending || {};
          this._remotePending[lv.id] = msg.state;
          return;
        }
        this._sendSetView(lv, msg.state);
        this._broadcast(lv, msg.state);
      }
    }

    // Ventana espejo: enlaza con el maestro y pide el estado.
    _startSyncChild() {
      var self = this;
      this._openSyncChannel();
      var tryHello = function () {
        if (!self._syncActive()) return;
        self._sendSyncMsg({ type: "cmpvSync:hello" });
        self._syncHelloTimer = setTimeout(tryHello, 400);
      };
      tryHello();
    }

    // =====================================================================
    //  Contrato de preservación de estado (EstadoPlugins / cambioImpl)
    // =====================================================================
    /**
     * Captura el estado serializable del comparador para preservarlo
     * entre cambios 2D/3D (contrato EstadoPlugins de cambioImpl).
     * @returns {Object|null} Estado puro (JSON-serializable)
     */
    getState() {
      try {
        return this._snapshot();
      } catch (e) {
        return null;
      }
    }

    /**
     * Restaura el estado previamente capturado tras un cambio 2D/3D.
     * Recrea vistas, re-aplica el modo de comparación, divisores y sincronización
     * de forma asíncrona/no bloqueante (fire-and-forget por postMessage).
     * @param {Object} state Estado devuelto por getState()
     * @param {Object} [map] Instancia del mapa anfitrión (opcional)
     */
    setState(state, map) {
      if (!state || typeof state !== "object") return;
      try {
        this._applySnapshot(state);
        // La barra vuelve como estaba. El escenario nace VISIBLE al montarse
        // (solo lo tapa _mostrarEscenario al cerrar la barra), asi que si el
        // comparador estaba cerrado hay que cerrarlo tambien aqui: si no, las
        // vistas se quedan encima del mapa con su barra cerrada y el boton del
        // area a la vista, que es justo lo que se veia al pasar a 3D en
        // Visualizador2. Abierto, se reabre con su barra y su panel.
        if (state.abierto) {
          // Reabrir sin repartir motores: el snapshot ya trae el de cada celda
          // y el reparto reaplicaba el zoom de OL sobre la celda Cesium (ver
          // getSupraElement).
          this._restaurando = true;
          try { this.abrirBarra(); } finally { this._restaurando = false; }
        } else {
          this.cerrarBarra();
        }
      } catch (e) {
        // Fallback defensivo: no interrumpir el flujo de restauración
      }
    }

    // Snapshot completo y serializable del estado de la sesión.
    _snapshot() {
      var self = this;
      return {
        v: 1,
        views: (this.views || []).map(function (v) {
          return {
            id: v.id,
            name: v.name,
            impl: v.impl,
            isPrimary: !!v.isPrimary,
            projection: v.projection || null,
            lastView: v.lastView ? {
              lon: v.lastView.lon,
              lat: v.lastView.lat,
              zoom: v.lastView.zoom,
              resolution: v.lastView.resolution,
              rotation: v.lastView.rotation,
              heading: v.lastView.heading,
              pitch: v.lastView.pitch,
              roll: v.lastView.roll,
              extent: v.lastView.extent ? {
                west: v.lastView.extent.west,
                south: v.lastView.extent.south,
                east: v.lastView.extent.east,
                north: v.lastView.extent.north,
              } : undefined,
            } : null,
            config: v.config ? self._cloneConfig(v.config) : null,
            hostSync: !!v._hostSync,
          };
        }),
        mode: this.mode || "single",
        // Si la barra estaba abierta (y con ella el escenario a la vista). Sin
        // este dato, la restauracion no puede distinguir el comparador cerrado
        // del abierto y deja las vistas encima del mapa (ver setState).
        abierto: this.barraVisible(),
        activeViewId: this.activeViewId,
        sync: Boolean(this.sync),
        syncMode: this.syncMode === "center" ? "center" : "extent",
        showControls: (this.showControls === false) ? false
          : (this.showControls === 'minimo' ? 'minimo' : 'todos'),
        showLabels: (this.showLabels !== false),
        swipe: {
          layout: (this.swipe && this.swipe.layout) ? this.swipe.layout : "1x1",
          slots: (this.swipe && Array.isArray(this.swipe.slots)) ? this.swipe.slots.slice() : [],
          posV: (this.swipe && typeof this.swipe.posV === "number") ? this.swipe.posV : 0.5,
          posHL: (this.swipe && typeof this.swipe.posHL === "number") ? this.swipe.posHL : 0.5,
          posHR: (this.swipe && typeof this.swipe.posHR === "number") ? this.swipe.posHR : 0.5,
        },
        grid: (this.grid || []).map(function (row) { return Array.isArray(row) ? row.slice() : []; }),
        layoutType: this.layoutType === "custom" ? "custom" : "grid",
        customSpec: Array.isArray(this.customSpec) ? this.customSpec.slice() : [1, 2],
        divStyle: this._divStyle ? Object.assign({}, this._divStyle) : null,
        mold: {
          baseId: this.moldBaseId,
          selId: this.moldSelId,
          seq: this._moldSeq || 0,
          molds: (this.molds || []).map(function (m) {
            return {
              id: m.id,
              shape: m.shape || "circle",
              topId: m.topId || null,
              cx: typeof m.cx === "number" ? m.cx : 50,
              cy: typeof m.cy === "number" ? m.cy : 50,
              radius: typeof m.radius === "number" ? m.radius : 25,
              angle: typeof m.angle === "number" ? m.angle : 0,
              followPointer: !!m.followPointer,
              zoom: typeof m.zoom === "number" ? m.zoom : 1,
            };
          }),
        },
        syncWinKind: this.syncWinKind === "popup" ? "popup" : "tab",
        syncViewId: this.syncViewId || null,
        syncSid: this.syncSid || null,
      };
    }

    // Publica el snapshot en el canal (todas las ventanas lo aplican).
    _publishState() {
      if (!this._syncActive()) return;
      this._sendSyncMsg({ type: "cmpvSync:state", snapshot: this._snapshot() });
    }

    // Debounce de la publicación: muchos cambios estructurales se encadenan
    // (p.ej. crear vista + relayout + refreshUI) y basta con el último.
    _schedulePublishState() {
      if (!this._syncShares() || this._stateDirty) return;
      this._stateDirty = true;
      var self = this;
      setTimeout(function () {
        self._stateDirty = false;
        self._publishState();
      }, 150);
    }

    // Difunde el encuadre de una vista a las ventanas espejo.
    _publishCamera(v) {
      if (!this._syncActive() || !v || !v.lastView) return;
      this._sendSyncMsg({ type: "cmpvSync:view", viewId: v.id, state: v.lastView });
    }

    // Abre una ventana sincronizada de la sesión. Ahora la ventana es una
    // página 100% INDEPENDIENTE (ventana.html, sin el supraplugin) que carga
    // la API-CNIG por sí sola y muestra la vista elegida (vid o la del
    // selector sync-view). Cada vista tiene SU ventana ("cmpv-sync-win-<vid>"):
    // reabrir la misma vista reutiliza su ventana en vez de duplicarla.
    abrirVentanaSincronizada(vid) {
      if (!this.syncSid) {
        this.syncSid = "cmpv-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
      }
      this._openSyncChannel();
      var target = vid || this.syncViewId || this.activeViewId || (this.views[0] && this.views[0].id);
      var v = this.getView(target);
      if (!v) { alert("No hay ninguna vista para sincronizar."); return; }
      // La ventana ya NO es un fichero (ventana.html): se genera su documento
      // completo desde el plugin y se inyecta con window.open about:blank +
      // document.write. Con window.open('', nombre) la nueva ventana recibe
      // window.opener (necesario para el transporte file://) y es 100%
      // AUTOCONTENIDA (no depende de ficheros en mapas/).
      var impl = (v.impl === "cesium") ? "cesium" : "ol";
      var html = this._buildVentanaSrcdoc(v.id, impl, this.syncSid);
      // Elige pestaña reutilizable o ventana nueva según syncWinKind (opción
      // "Abrir como"). Cada modo usa su propio nombre de target para que la
      // reutilización sea coherente y no colisionen al cambiar el selector.
      // En ambos casos window.open conserva window.opener (transporte file://).
      var kind = (this.syncWinKind === "popup") ? "popup" : "tab";
      var name = (kind === "popup") ? "cmpv-sync-pop-" + v.id : "cmpv-sync-win-" + v.id;
      var win = (kind === "popup")
        ? window.open("", name, "width=980,height=720,resizable=yes,scrollbars=yes")
        : window.open("", name);
      if (!win) {
        alert("El navegador bloqueó la apertura de la ventana. Permite los popups para esta página.");
        return;
      }
      win.document.open();
      win.document.write(html);
      win.document.close();
      if (!this._usingBroadcast) {
        // Transporte directo (file://): registra la ventana espejo como par.
        if (!this._syncPeers) this._syncPeers = [];
        if (this._syncPeers.indexOf(win) === -1) this._syncPeers.push(win);
      }
      // Refuerza el arranque de la ventana: además del handshake por hello,
      // reenvía el estado actual dos veces (el hello de la ventana puede
      // llegar antes de que esté lista para aplicar el snapshot).
      var self = this;
      setTimeout(function () { self._publishState(); }, 300);
      setTimeout(function () { self._publishState(); }, 1000);
    }

    // Aplica un snapshot remoto a esta ventana (rol espejo o bidireccional).
    _applySnapshot(s) {
      if (!s || typeof s !== "object") return;
      this._applyingRemote = true;
      var self = this;
      try {
        // El escenario (el div que aloja los iframes) solo se crea si hay
        // vistas que meter dentro: es un div a pantalla completa dentro del
        // contenedor del mapa y, aunque este vacio, se come sus eventos.
        // MEDIDO en Visualizador2: al cambiar a 3D con el comparador sin abrir
        // nunca, el snapshot llegaba con views vacio y esta restauracion
        // montaba un stage y una vista encima del mapa (el iframe tapaba la
        // pantalla y el comparador parecia activado).
        var hayVistasEnEstado = Array.isArray(s.views) && s.views.length > 0;
        if ((hayVistasEnEstado || this.views.length) && (!this._workArea || !this._workArea.parentNode)) {
          this._resolveWorkArea();
        }

        // 1) Reconciliar vistas: crea las que faltan, cambia impl si procede,
        //    elimina las sobrantes, actualiza nombre/encuadre/config.
        var ids = {};
        (s.views || []).forEach(function (sv) {
          if (!sv || !sv.id) return;
          ids[sv.id] = true;
          // Mantiene el contador de ids por encima de los remotos: el child
          // arranca su contador en 0 y así no colisiona al crear vistas.
          var vm = /^vista-(\d+)$/.exec(sv.id);
          if (vm) _uid = Math.max(_uid, parseInt(vm[1], 10));
          var lv = self.getView(sv.id);
          if (!lv) {
            var cz = self._centerZoomFromState(sv.lastView);
            lv = self._makeView({
              id: sv.id,
              name: sv.name || ("Vista " + (self.views.length + 1)),
              impl: sv.impl === "cesium" ? "cesium" : "ol",
              hostSync: !!sv.hostSync,
              lon: cz.lon, lat: cz.lat, zoom: cz.zoom,
              projection: sv.projection || sv.epsg || null,
              config: sv.config || undefined,
            });
            if (sv.isPrimary) lv.isPrimary = true;
            if (sv.lastView) lv.lastView = sv.lastView;
          } else {
            if (sv.name) lv.name = sv.name;
            if (typeof sv.isPrimary === "boolean") lv.isPrimary = sv.isPrimary;
            if (typeof sv.hostSync === "boolean") lv._hostSync = sv.hostSync;
            if (sv.lastView) lv.lastView = sv.lastView;
            if (sv.config) lv.config = sv.config;
            var want = sv.impl === "cesium" ? "cesium" : "ol";
            if (typeof sv.projection === "string" && sv.projection) lv.projection = sv.projection;
            if (want !== lv.impl) {
              lv.impl = want;
              lv.ready = false;
              var cz2 = self._centerZoomFromState(lv.lastView);
              self._setIframeDoc(lv, want, cz2.lon, cz2.lat, cz2.zoom, lv.projection);
            }
          }
        });
        this.views.slice().forEach(function (v) {
          if (!ids[v.id]) {
            v.isPrimary = false;
            self.eliminarVista(v.id);
          }
        });

        // 2) Estado global y sincronización.
        if (typeof s.sync === "boolean") this.sync = s.sync;
        if (s.syncMode === "center" || s.syncMode === "extent") this.syncMode = s.syncMode;
        if (s.showControls !== undefined) {
          this.showControls = (s.showControls === false || s.showControls === 'ninguno') ? false
            : (s.showControls === 'minimo' ? 'minimo' : 'todos');
        }
        if (typeof s.showLabels === "boolean") this.showLabels = s.showLabels;
        if (typeof s.activeViewId === "string" && this.getView(s.activeViewId)) {
          this.activeViewId = s.activeViewId;
        } else if (!this.getView(this.activeViewId) && this.views[0]) {
          this.activeViewId = this.views[0].id;
        }

        // Refleja el estado en los controles del panel si la UI existe. El
        // sidenav vive fuera de this.ui (en this._nav), así que se busca en la
        // raíz real del panel.
        var navUI = this._nav || this.ui;
        if (navUI) {
          var syncChk = navUI.querySelector('[data-role="sync"]');
          if (syncChk) syncChk.checked = !!this.sync;
          var syncModeField = navUI.querySelector('[data-role="sync-mode-field"]');
          if (syncModeField) syncModeField.style.display = this.sync ? "" : "none";
          var syncModeSel = navUI.querySelector('[data-role="sync-mode"]');
          if (syncModeSel && (this.syncMode === "center" || this.syncMode === "extent")) {
            syncModeSel.value = this.syncMode;
          }
          var ctrlChk = navUI.querySelector('[data-role="controls"]');
          if (ctrlChk) {
            if (ctrlChk.tagName === 'SELECT') {
              ctrlChk.value = (this.showControls === false) ? 'ninguno'
                : (this.showControls === 'minimo' ? 'minimo' : 'todos');
            } else {
              ctrlChk.checked = this.showControls !== false;
            }
          }
          var labelsChk = navUI.querySelector('[data-role="labels"]');
          if (labelsChk) labelsChk.checked = (this.showLabels !== false);
        }

        // 3) Estructuras de los modos.
        // Cortinilla
        if (s.swipe && typeof s.swipe === "object") {
          if (typeof s.swipe.layout === "string") this.swipe.layout = s.swipe.layout;
          if (typeof s.swipe.posV === "number") this.swipe.posV = s.swipe.posV;
          if (typeof s.swipe.posHL === "number") this.swipe.posHL = s.swipe.posHL;
          if (typeof s.swipe.posHR === "number") this.swipe.posHR = s.swipe.posHR;
          if (Array.isArray(s.swipe.slots)) {
            this.swipe.slots = s.swipe.slots.filter(function (id) { return self.getView(id); });
          }
          var swipeLayoutSel = this.ui && this.ui.querySelector('[data-role="swipe-layout"]');
          if (swipeLayoutSel && this.swipe.layout) swipeLayoutSel.value = this.swipe.layout;
        }

        // Espejo
        if (Array.isArray(s.grid)) {
          this.grid = s.grid
            .filter(function (row) { return Array.isArray(row); })
            .map(function (row) { return row.filter(function (id) { return self.getView(id); }); });
        }
        if (typeof s.layoutType === "string") this.layoutType = s.layoutType;
        if (Array.isArray(s.customSpec)) this.customSpec = s.customSpec.slice();
        if (this.ui) {
          var typeSel = this.ui.querySelector('[data-role="layout-type"]');
          if (typeSel && this.layoutType) typeSel.value = this.layoutType;
          if (typeof this._syncTypeUI === "function") this._syncTypeUI();
        }

        // Estilo de divisores
        if (s.divStyle && typeof s.divStyle === "object") {
          Object.assign(this._divStyle, s.divStyle);
          if (this.ui) {
            var divVis = this.ui.querySelector('[data-role="div-visible"]');
            if (divVis && typeof this._divStyle.visible === "boolean") divVis.checked = this._divStyle.visible;
            var divCol = this.ui.querySelector('[data-role="div-color"]');
            if (divCol && this._divStyle.color) divCol.value = this._divStyle.color;
            var divW = this.ui.querySelector('[data-role="div-width"]');
            var divWVal = this.ui.querySelector('[data-role="div-width-val"]');
            if (divW && typeof this._divStyle.width === "number") {
              divW.value = this._divStyle.width;
              if (divWVal) divWVal.textContent = String(this._divStyle.width);
            }
            var hCol = this.ui.querySelector('[data-role="handle-color"]');
            if (hCol && this._divStyle.handleColor) hCol.value = this._divStyle.handleColor;
            var hSize = this.ui.querySelector('[data-role="handle-size"]');
            var hSizeVal = this.ui.querySelector('[data-role="handle-size-val"]');
            if (hSize && typeof this._divStyle.handleSize === "number") {
              hSize.value = this._divStyle.handleSize;
              if (hSizeVal) hSizeVal.textContent = String(this._divStyle.handleSize);
            }
          }
        }

        // Moldes
        if (s.mold && typeof s.mold === "object") {
          if (typeof s.mold.seq === "number") this._moldSeq = s.mold.seq;
          if (Array.isArray(s.mold.molds)) {
            this.molds = s.mold.molds.map(function (m) {
              return {
                id: m.id || ("m" + (self._moldSeq + 1)),
                shape: m.shape || "circle",
                topId: m.topId || null,
                cx: (typeof m.cx === "number") ? m.cx : 50,
                cy: (typeof m.cy === "number") ? m.cy : 50,
                radius: (typeof m.radius === "number") ? m.radius : 25,
                angle: (typeof m.angle === "number") ? m.angle : 0,
                followPointer: !!m.followPointer,
                zoom: (typeof m.zoom === "number" && m.zoom >= 1) ? m.zoom : 1,
              };
            });
          }
          if (s.mold.baseId && this.getView(s.mold.baseId)) this.moldBaseId = s.mold.baseId;
          if (this.molds.length && this.molds.some(function (m) { return m.id === s.mold.selId; })) {
            this.moldSelId = s.mold.selId;
          }
        }

        // Ventana sincronizada
        if (typeof s.syncWinKind === "string") this.syncWinKind = s.syncWinKind;
        if (typeof s.syncViewId === "string") this.syncViewId = s.syncViewId;
        if (typeof s.syncSid === "string") this.syncSid = s.syncSid;

        // 4) Aplica el modo (relayout + refreshUI) y sincroniza encuadres.
        //    Solo con vistas: setMode() completa el modo creando las celdas que
        //    falten, y con un snapshot sin vistas (comparador que no se ha
        //    abierto) eso fabricaba una vista y su escenario (ver arriba).
        if (this.views.length) {
          if (typeof s.mode === "string" && ["single", "swipe", "mirror", "molde"].indexOf(s.mode) !== -1) {
            this.setMode(s.mode);
          } else {
            this._relayout();
            this._refreshUI();
          }
        }
        this._broadcastControls();
        this._resyncFromActive();
      } finally {
        this._applyingRemote = false;
      }
    }

    _buildUI() {
      var self = this;
      var root = document.createElement("div");
      root.className = "cmpv";

      root.innerHTML =
        '<div class="cmpv-tools" role="toolbar" aria-label="Comparación de vistas">' +
        '  <button type="button" class="cmpv-tool" data-act="crear" title="Crear una vista nueva">' +
        '    <span class="cmpv-ico">' + CMPV_ICONO.crear + '</span><span class="cmpv-lbl">Crear</span></button>' +
        '  <button type="button" class="cmpv-tool" data-act="single" title="Ver una sola vista">' +
        '    <span class="cmpv-ico">' + CMPV_ICONO.ver + '</span><span class="cmpv-lbl">Ver</span></button>' +
        '  <button type="button" class="cmpv-tool" data-act="cortinilla" title="Comparar con cortinilla">' +
        '    <span class="cmpv-ico">' + CMPV_ICONO.cortinilla + '</span><span class="cmpv-lbl">Cortinilla</span></button>' +
        '  <button type="button" class="cmpv-tool" data-act="espejo" title="Comparar en espejo">' +
        '    <span class="cmpv-ico">' + CMPV_ICONO.espejo + '</span><span class="cmpv-lbl">Espejo</span></button>' +
        '  <button type="button" class="cmpv-tool" data-act="molde" title="Comparar con molde (una figura recorta la vista superior)">' +
        '    <span class="cmpv-ico">' + CMPV_ICONO.molde + '</span><span class="cmpv-lbl">Molde</span></button>' +
        '  <button type="button" class="cmpv-tool" data-act="sync-win" title="Abrir una ventana sincronizada (ideal para dos pantallas)">' +
        '    <span class="cmpv-ico">' + CMPV_ICONO.ventana + '</span><span class="cmpv-lbl">Ventana</span></button>' +
        '  <button type="button" class="cmpv-tool cmpv-tool--cfg" data-act="opciones" title="Opciones / configuración">' +
        '    <span class="cmpv-ico">' + CMPV_ICONO.opciones + '</span><span class="cmpv-lbl">Opciones</span></button>' +
        '</div>' +
        '<div class="cmpv-sidenav" data-role="sidenav">' +
        '  <div class="cmpv-sidenav__resizer" data-role="sidenav-resizer" title="Arrastrar para cambiar el ancho"></div>' +
        '  <div class="cmpv-sidenav__header">' +
        '    <span>Configuración de la comparación</span>' +
        '    <button type="button" class="cmpv-sidenav__close" data-role="close-cfg" title="Cerrar">&times;</button>' +
        '  </div>' +
        '  <div class="cmpv-sidenav__body">' +
        // ── Acordeón: Opciones ──
        '    <div class="cmpv-accordion cmpv-accordion--collapsed" data-role="acc-opciones">' +
        '      <div class="cmpv-accordion__header" role="button" tabindex="0" aria-expanded="false">' +
        '        <span class="cmpv-sidenav__subtitle cmpv-accordion__title">Opciones</span>' +
        '        <span class="cmpv-accordion__chevron">▸</span>' +
        '      </div>' +
        '      <div class="cmpv-accordion__body">' +
        '        <label class="cmpv-field"><input type="checkbox" data-role="sync" checked> Sincronizar encuadre</label>' +
        '        <label class="cmpv-field" data-role="sync-mode-field" data-only="mirror">Tipo de sincronización' +
        '          <select class="cmpv-select" data-role="sync-mode">' +
        '            <option value="extent">Extensión (sincronización total)</option>' +
        '            <option value="center">Solo centro (zoom independiente)</option>' +
        '          </select></label>' +
        '        <label class="cmpv-field">Controles en vistas' +
        '          <select class="cmpv-select" data-role="controls">' +
        '            <option value="todos">Todos los plugins</option>' +
        '            <option value="minimo">Mínimos (etiqueta + 2D/3D)</option>' +
        '            <option value="ninguno">Ninguno</option>' +
        '          </select></label>' +
        '        <label class="cmpv-field"><input type="checkbox" data-role="labels" checked> Mostrar etiquetas de las vistas</label>' +
        '      </div>' +
        '    </div>' +
        '    <div class="cmpv-accordion cmpv-accordion--collapsed" data-role="acc-ventana">' +
        '      <div class="cmpv-accordion__header" role="button" tabindex="0" aria-expanded="false">' +
        '        <span class="cmpv-sidenav__subtitle cmpv-accordion__title">Ventana sincronizada</span>' +
        '        <span class="cmpv-accordion__chevron">▸</span>' +
        '      </div>' +
        '      <div class="cmpv-accordion__body">' +
        '        <label class="cmpv-field">Vista a mostrar' +
        '          <select class="cmpv-select" data-role="sync-view" title="Vista que se mostrará en la ventana sincronizada"></select></label>' +
        '        <label class="cmpv-field">Abrir como' +
        '          <select class="cmpv-select" data-role="sync-win-kind" title="Cómo se abre la ventana sincronizada: como pestaña reutilizable o como ventana nueva separada">' +
        '            <option value="tab">Pestaña</option>' +
        '            <option value="popup">Ventana nueva</option>' +
        '          </select></label>' +
        '        <button type="button" class="cmpv-moldbar__btn" data-act="open-sync-win" title="Abrir una ventana sincronizada con esa vista (ideal para dos pantallas)"><span class="cmpv-btnico">' + CMPV_ICONO.ventana + '</span>Abrir ventana</button>' +
        '      </div>' +
        '    </div>' +
        '    <div class="cmpv-accordion cmpv-accordion--collapsed" data-role="acc-divisores">' +
        '      <div class="cmpv-accordion__header" role="button" tabindex="0" aria-expanded="false">' +
        '        <span class="cmpv-sidenav__subtitle cmpv-accordion__title">Apariencia de los divisores</span>' +
        '        <span class="cmpv-accordion__chevron">▸</span>' +
        '      </div>' +
        '      <div class="cmpv-accordion__body">' +
        '        <label class="cmpv-field"><input type="checkbox" data-role="div-visible" checked> Mostrar barras de división</label>' +
        '        <label class="cmpv-field">Color barra <input type="color" data-role="div-color" value="#ffffff" class="cmpv-color"></label>' +
        '        <label class="cmpv-field">Ancho barra <input type="range" data-role="div-width" min="1" max="12" value="4" class="cmpv-range"> <span data-role="div-width-val">4</span>px</label>' +
        '        <label class="cmpv-field">Color tirador <input type="color" data-role="handle-color" value="#f57105" class="cmpv-color"></label>' +
        '        <label class="cmpv-field">Tamaño tirador <input type="range" data-role="handle-size" min="16" max="56" value="32" class="cmpv-range"> <span data-role="handle-size-val">32</span>px</label>' +
        '      </div>' +
        '    </div>' +
        // ── Acordeón: Mapas de comparación ──
        '    <div class="cmpv-accordion cmpv-accordion--collapsed" data-role="acc-comparacion">' +
        '      <div class="cmpv-accordion__header" role="button" tabindex="0" aria-expanded="false">' +
        '        <span class="cmpv-sidenav__subtitle cmpv-accordion__title">Mapas de comparación</span>' +
        '        <span class="cmpv-accordion__chevron">▸</span>' +
        '      </div>' +
        '      <div class="cmpv-accordion__body">' +
        '        <label class="cmpv-field" data-only="swipe">Disposición' +
        '          <select class="cmpv-select" data-role="swipe-layout">' +
        '            <option value="1x1">Izq | Der</option>' +
        '            <option value="2x1">Izq | Der ÷ 2</option>' +
        '            <option value="1x2">Izq ÷ 2 | Der</option>' +
        '            <option value="2x2">Izq ÷ 2 | Der ÷ 2</option>' +
        '          </select></label>' +
        '        <div class="cmpv-field cmpv-field--grid" data-only="mirror">' +
        '          <span class="cmpv-grid__title">Disposición (espejo)</span>' +
        '          <label class="cmpv-grid-type">Tipo' +
        '            <select class="cmpv-select" data-role="layout-type">' +
        '              <option value="grid">Filas × columnas</option>' +
        '              <option value="custom">Grid (irregular)</option>' +
        '            </select>' +
        '          </label>' +
        '          <div class="cmpv-grid-inputs" data-role="grid-inputs">' +
        '            <label>Filas <input type="number" class="cmpv-num" data-role="rows" min="1" max="6" value="1"></label>' +
        '            <label>Columnas <input type="number" class="cmpv-num" data-role="cols" min="1" max="6" value="2"></label>' +
        '          </div>' +
        '          <div class="cmpv-custom" data-role="custom-inputs" style="display:none">' +
        '            <div class="cmpv-custom__hint">Define cada fila y cuántas celdas (vistas) tiene. Cada fila reparte su ancho entre sus celdas.</div>' +
        '            <div class="cmpv-custom__rows" data-role="custom-rows"></div>' +
        '            <button type="button" class="cmpv-custom__add" data-role="add-row"><span class="cmpv-btnico">' + CMPV_ICONO.crear + '</span>Añadir fila</button>' +
        '          </div>' +
        '        </div>' +
        '        <div class="cmpv-field cmpv-field--grid" data-only="molde">' +
        '          <div class="cmpv-moldbar">' +
        '            <span class="cmpv-grid__title">Moldes</span>' +
        '            <div class="cmpv-moldbar__row">' +
        '              <select class="cmpv-select cmpv-moldbar__sel" data-role="mold-select" title="Molde activo"></select>' +
        '              <button type="button" class="cmpv-moldbar__btn" data-role="mold-add" title="Añadir molde"><span class="cmpv-btnico">' + CMPV_ICONO.crear + '</span>Añadir</button>' +
        '            </div>' +
        '            <button type="button" class="cmpv-moldbar__btn cmpv-moldbar__del" data-role="mold-del" title="Eliminar el molde activo"><span class="cmpv-btnico">' + CMPV_ICONO.papelera + '</span>Eliminar molde</button>' +
        '          </div>' +
        '          <span class="cmpv-grid__title">Figura del molde</span>' +
        '          <label class="cmpv-field">Figura' +
        '            <select class="cmpv-select" data-role="mold-shape">' +
        '              <option value="circle">Círculo</option>' +
        '              <option value="ellipse">Elipse</option>' +
        '              <option value="rect">Rectángulo</option>' +
        '              <option value="triangle">Triángulo</option>' +
        '              <option value="diamond">Rombo</option>' +
        '              <option value="pentagon">Pentágono</option>' +
        '              <option value="hexagon">Hexágono</option>' +
        '              <option value="octagon">Octágono</option>' +
        '              <option value="star">Estrella</option>' +
        '              <option value="heart">Corazón</option>' +
        '              <option value="duck">Patito de goma</option>' +
        '            </select>' +
        '          </label>' +
        '          <div class="cmpv-grid-inputs cmpv-grid-inputs--stack">' +
        '            <label>Tamaño <input type="range" class="cmpv-range" data-role="mold-size" min="8" max="60" value="25"> <span data-role="mold-size-val">25</span>%</label>' +
        '            <label>Giro <input type="range" class="cmpv-range" data-role="mold-angle" min="0" max="360" value="0"> <span data-role="mold-angle-val">0</span>°</label>' +
        '            <label>Aumentos <input type="range" class="cmpv-range" data-role="mold-zoom" min="1" max="5" step="0.5" value="1"> <span data-role="mold-zoom-val">1</span>×</label>' +
        '            <label class="cmpv-field"><input type="checkbox" data-role="mold-follow"> Seguir puntero</label>' +
        '          </div>' +
        '        </div>' +
        '        <div class="cmpv-slots__hint">Elige qué vista se muestra en cada mapa.</div>' +
        '        <div class="cmpv-slots" data-role="slots"></div>' +
        '      </div>' +
        '    </div>' +
        // ── Acordeón: Gestión de vistas ──
        '    <div class="cmpv-accordion cmpv-accordion--collapsed" data-role="acc-vistas">' +
        '      <div class="cmpv-accordion__header" role="button" tabindex="0" aria-expanded="false">' +
        '        <span class="cmpv-sidenav__subtitle cmpv-accordion__title">Gestión de vistas</span>' +
        '        <span class="cmpv-accordion__chevron">▸</span>' +
        '      </div>' +
        '      <div class="cmpv-accordion__body">' +
        '        <table class="cmpv-table">' +
        '          <thead><tr><th>Vista</th><th>Principal</th><th>Modo</th><th></th><th></th></tr></thead>' +
        '          <tbody data-role="lista"></tbody></table>' +
        '      </div>' +
        '    </div>' +
        '  </div>' +
        '</div>';

      root.querySelectorAll(".cmpv-tool").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var act = btn.getAttribute("data-act");
          if (act === "crear") self.crearVista();
          else if (act === "cortinilla") self.setMode("swipe");
          else if (act === "espejo") self.setMode("mirror");
          else if (act === "single") self.setMode("single");
          else if (act === "molde") self.setMode("molde");
          else if (act === "sync-win") self.abrirVentanaSincronizada();
          else if (act === "opciones") self.toggleOpciones();
        });
      });
      root.querySelector('[data-role="close-cfg"]').addEventListener("click", function () { self.toggleOpciones(false); });

      // Tirador para redimensionar el panel lateral de configuración.
      (function () {
        var nav = root.querySelector('[data-role="sidenav"]');
        var handle = root.querySelector('[data-role="sidenav-resizer"]');
        if (!nav || !handle) return;
        var startX = 0, startW = 0, dragging = false;
        var onMove = function (ev) {
          if (!dragging) return;
          var x = (ev.touches && ev.touches[0]) ? ev.touches[0].clientX : ev.clientX;
          var w = Math.max(280, Math.min(window.innerWidth * 0.9, startW + (startX - x)));
          nav.style.width = w + 'px';
          ev.preventDefault();
        };
        var onUp = function () {
          if (!dragging) return;
          dragging = false;
          nav.classList.remove('is-resizing');
          handle.classList.remove('is-dragging');
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
          document.removeEventListener('touchmove', onMove);
          document.removeEventListener('touchend', onUp);
        };
        var onDown = function (ev) {
          if (!nav.classList.contains('cmpv-sidenav--open')) return;
          dragging = true;
          startX = (ev.touches && ev.touches[0]) ? ev.touches[0].clientX : ev.clientX;
          startW = nav.getBoundingClientRect().width || 360;
          nav.classList.add('is-resizing');
          handle.classList.add('is-dragging');
          document.addEventListener('mousemove', onMove);
          document.addEventListener('mouseup', onUp);
          document.addEventListener('touchmove', onMove, { passive: false });
          document.addEventListener('touchend', onUp);
          ev.preventDefault();
        };
        handle.addEventListener('mousedown', onDown);
        handle.addEventListener('touchstart', onDown, { passive: false });
      })();
      var syncModeField = root.querySelector('[data-role="sync-mode-field"]');
      var syncModeSel = root.querySelector('[data-role="sync-mode"]');
      root.querySelector('[data-role="sync"]').addEventListener("change", function () {
        self.sync = this.checked;
        if (syncModeField) syncModeField.style.display = self.sync ? "" : "none";
        if (self.sync) self._resyncFromActive();
      });
      if (syncModeSel) syncModeSel.addEventListener("change", function () {
        self.syncMode = this.value;
        if (self.sync) self._resyncFromActive();
        // Propaga el modo de sincronización a las ventanas sincronizadas.
        if (self._syncShares()) self._publishState();
      });
      var controlsSel = root.querySelector('[data-role="controls"]');
      if (controlsSel) {
        controlsSel.value = (this.showControls === false) ? 'ninguno'
          : (this.showControls === 'minimo' ? 'minimo' : 'todos');
        controlsSel.addEventListener("change", function () {
          var v = this.value;
          self.showControls = (v === 'ninguno' || v === 'false') ? false
            : (v === 'minimo' ? 'minimo' : 'todos');
          self._broadcastControls();
          self._schedulePublishState();
        });
      }
      var labelsCb = root.querySelector('[data-role="labels"]');
      if (labelsCb) {
        labelsCb.checked = (this.showLabels !== false);
        labelsCb.addEventListener("change", function () {
          self.showLabels = this.checked;
          self._broadcastControls();
          self._schedulePublishState();
        });
      }

      // --- Disposición de la cortinilla: selector de layout ---
      var swipeLayoutSel = root.querySelector('[data-role="swipe-layout"]');
      if (swipeLayoutSel) swipeLayoutSel.addEventListener("change", function () {
        self.swipe.layout = this.value;
        if (self.mode === "swipe") {
          self._initSwipeSlots();
          self._relayout();
          self._refreshUI();
        }
      });

      // --- Disposición del espejo: selector de tipo (regular | irregular) ---
      var typeSel = root.querySelector('[data-role="layout-type"]');
      var gridInputs = root.querySelector('[data-role="grid-inputs"]');
      var customInputs = root.querySelector('[data-role="custom-inputs"]');
      var rowsInput = root.querySelector('[data-role="rows"]');
      var colsInput = root.querySelector('[data-role="cols"]');
      var addRowBtn = root.querySelector('[data-role="add-row"]');
      this._customRowsEl = root.querySelector('[data-role="custom-rows"]');

      // Aplica la disposición REGULAR (filas × columnas).
      var applyGrid = function () {
        var r = parseInt(rowsInput.value, 10) || 1;
        var c = parseInt(colsInput.value, 10) || 1;
        self._setGridRegular(r, c);
        self.setMode("mirror");   // aplica el layout y crea vistas si faltan
      };

      // Muestra los inputs del tipo activo (regular vs irregular) y, al pasar a
      // "custom", vuelca la disposición actual al editor de filas.
      var syncTypeUI = function () {
        var t = typeSel ? typeSel.value : "grid";
        self.layoutType = t;
        if (gridInputs) gridInputs.style.display = (t === "grid") ? "" : "none";
        if (customInputs) customInputs.style.display = (t === "custom") ? "" : "none";
        if (t === "custom") self._renderCustomEditor();
      };
      this._syncTypeUI = syncTypeUI;

      if (typeSel) typeSel.addEventListener("change", function () {
        syncTypeUI();
        if (typeSel.value === "custom") self._applyCustomFromEditor();
        else applyGrid();
      });
      if (rowsInput) rowsInput.addEventListener("change", applyGrid);
      if (colsInput) colsInput.addEventListener("change", applyGrid);
      if (addRowBtn) addRowBtn.addEventListener("click", function () {
        self._customSpecPush(1);        // añade una fila nueva con 1 celda
        self._renderCustomEditor();
        self._applyCustomFromEditor();
      });
      syncTypeUI();

      // --- Controles de apariencia de divisores ---
      var applyStyle = function () { self._applyDivisorStyle(); };
      var divVisibleCb = root.querySelector('[data-role="div-visible"]');
      var divColorIn = root.querySelector('[data-role="div-color"]');
      var divWidthIn = root.querySelector('[data-role="div-width"]');
      var divWidthVal = root.querySelector('[data-role="div-width-val"]');
      var handleColorIn = root.querySelector('[data-role="handle-color"]');
      var handleSizeIn = root.querySelector('[data-role="handle-size"]');
      var handleSizeVal = root.querySelector('[data-role="handle-size-val"]');

      if (divVisibleCb) divVisibleCb.addEventListener("change", function () {
        self._divStyle.visible = this.checked; applyStyle();
      });
      if (divColorIn) divColorIn.addEventListener("input", function () {
        self._divStyle.color = this.value; applyStyle();
      });
      if (divWidthIn) divWidthIn.addEventListener("input", function () {
        self._divStyle.width = parseInt(this.value, 10); if (divWidthVal) divWidthVal.textContent = this.value; applyStyle();
      });
      if (handleColorIn) handleColorIn.addEventListener("input", function () {
        self._divStyle.handleColor = this.value; applyStyle();
      });
      if (handleSizeIn) handleSizeIn.addEventListener("input", function () {
        self._divStyle.handleSize = parseInt(this.value, 10); if (handleSizeVal) handleSizeVal.textContent = this.value; applyStyle();
      });

      // --- Controles de la figura del molde ACTIVO ---
      var moldShapeSel = root.querySelector('[data-role="mold-shape"]');
      var moldSizeIn = root.querySelector('[data-role="mold-size"]');
      var moldSizeVal = root.querySelector('[data-role="mold-size-val"]');
      var moldAngleIn = root.querySelector('[data-role="mold-angle"]');
      var moldAngleVal = root.querySelector('[data-role="mold-angle-val"]');

      if (moldShapeSel) moldShapeSel.addEventListener("change", function () {
        var m = self._curMold();
        if (!m) return;
        m.shape = this.value;
        if (self.mode === "molde") self._applyMoldGeometry(m);
      });
      if (moldSizeIn) moldSizeIn.addEventListener("input", function () {
        var m = self._curMold();
        if (!m) return;
        m.radius = parseInt(this.value, 10);
        if (moldSizeVal) moldSizeVal.textContent = this.value;
        if (self.mode === "molde") self._applyMoldGeometry(m);
      });
      if (moldAngleIn) moldAngleIn.addEventListener("input", function () {
        var m = self._curMold();
        if (!m) return;
        m.angle = parseInt(this.value, 10);
        if (moldAngleVal) moldAngleVal.textContent = this.value;
        if (self.mode === "molde") self._applyMoldGeometry(m);
      });
      var moldZoomIn = root.querySelector('[data-role="mold-zoom"]');
      var moldZoomVal = root.querySelector('[data-role="mold-zoom-val"]');
      if (moldZoomIn) moldZoomIn.addEventListener("input", function () {
        var m = self._curMold();
        if (!m) return;
        m.zoom = parseFloat(this.value) || 1;
        if (moldZoomVal) moldZoomVal.textContent = this.value;
        if (self.mode === "molde") self._applyMoldGeometry(m);
      });
      var moldFollowCb = root.querySelector('[data-role="mold-follow"]');
      if (moldFollowCb) moldFollowCb.addEventListener("change", function () {
        var m = self._curMold();
        if (!m) return;
        m.followPointer = this.checked;
        self._updateMoldSelection();
      });

      // --- Moldbar: selector de molde activo / añadir / quitar ---
      var moldSelEl = root.querySelector('[data-role="mold-select"]');
      var moldAddBtn = root.querySelector('[data-role="mold-add"]');
      var moldDelBtn = root.querySelector('[data-role="mold-del"]');
      if (moldSelEl) moldSelEl.addEventListener("change", function () { self._selectMold(this.value); });
      if (moldAddBtn) moldAddBtn.addEventListener("click", function () { self._addMold(); });
      if (moldDelBtn) moldDelBtn.addEventListener("click", function () { self._removeMold(self._curMold()); });

      // --- Ventanas sincronizadas: selector de vista + botón de apertura ---
      var syncViewSel = root.querySelector('[data-role="sync-view"]');
      if (syncViewSel) syncViewSel.addEventListener("change", function () { self.syncViewId = this.value; });
      var syncWinKindSel = root.querySelector('[data-role="sync-win-kind"]');
      if (syncWinKindSel) syncWinKindSel.addEventListener("change", function () { self.syncWinKind = this.value; });
      var openSyncWinBtn = root.querySelector('[data-act="open-sync-win"]');
      if (openSyncWinBtn) openSyncWinBtn.addEventListener("click", function () { self.abrirVentanaSincronizada(); });

      // --- Toggle de todos los acordeones ---
      root.querySelectorAll(".cmpv-accordion").forEach(function (acc) {
        var hdr = acc.querySelector(".cmpv-accordion__header");
        if (!hdr) return;
        var toggle = function () {
          var collapsed = acc.classList.toggle("cmpv-accordion--collapsed");
          hdr.setAttribute("aria-expanded", String(!collapsed));
        };
        hdr.addEventListener("click", toggle);
        hdr.addEventListener("keydown", function (e) {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); }
        });
      });

      return root;
    }

    _actualizarChipFoco() {
      var chip = this._focusChip;
      if (!chip && this._workArea) {
        chip = this._workArea.querySelector('[data-role="focus-chip"]');
        this._focusChip = chip;
      }
      if (!chip) return;
      var v = this.getPrincipalView ? this.getPrincipalView() : null;
      // Señaliza la vista principal con un borde visible (además del chip).
      // Se marca solo la que devuelve getPrincipalView para que borde y chip
      // no puedan discrepar.
      var principalId = v ? v.id : null;
      (this.views || []).forEach(function (vv) {
        if (vv.div && vv.div.classList) {
          vv.div.classList.toggle("cmpv-view--primary", !!principalId && vv.id === principalId);
        }
      });
      if (!v) {
        chip.textContent = "Actuando sobre: —";
        chip.title = "Vista activa para las extensiones del host";
        return;
      }
      var motor = (v.impl === "cesium") ? "3D" : "2D";
      var nombre = v.name || v.id || "Vista";
      chip.textContent = "Actuando sobre: " + nombre + " · " + motor;
      chip.title = "Las extensiones del host actúan sobre esta vista (" + motor + ")";
    }

    _refreshUI() {
      if (!this.ui) return;
      var self = this;
      this.ui.querySelectorAll(".cmpv-tool[data-act]").forEach(function (btn) {
        var act = btn.getAttribute("data-act");
        var on = (act === "single" && self.mode === "single")
          || (act === "cortinilla" && self.mode === "swipe")
          || (act === "espejo" && self.mode === "mirror")
          || (act === "molde" && self.mode === "molde");
        btn.classList.toggle("cmpv-tool--active", on);
      });
      var self = this;
      var navUI = this._nav || this.ui;
      navUI.querySelectorAll("[data-only]").forEach(function (el) {
        el.style.display = (el.getAttribute("data-only") === self.mode) ? "" : "none";
      });
      this._renderSlotsComparacion();
      this._renderListaVistas();
      this._renderMoldSelect();
      this._renderSyncViewSelect();
      if (self.mode === "molde") this._selectMold(this.moldSelId);
      this._actualizarChipFoco();
      // Los cambios de estado se difunden a las ventanas espejo (con debounce).
      this._schedulePublishState();
    }

    toggleOpciones(force) {
      // El sidenav ya no cuelga de this.ui: lo movió _sacarSidenavDeLaBarra al
      // dock para poder ser fijo a lo largo del mapa. Se lee de this._nav y, por
      // si acaso, se cae a la búsqueda dentro de la UI.
      var nav = this._nav || (this.ui && this.ui.querySelector('[data-role="sidenav"]'));
      if (!nav) return;
      var open = (typeof force === "boolean") ? force : !nav.classList.contains("cmpv-sidenav--open");
      nav.classList.toggle("cmpv-sidenav--open", open);
      if (!open) { nav.style.width = ''; }
      var cfgBtn = this.ui.querySelector('.cmpv-tool--cfg');
      if (cfgBtn) cfgBtn.classList.toggle("cmpv-tool--active", open);
    }

    // =====================================================================
    //  Slots de comparación
    //  --------------------------------------------------------------------
    //  Un "slot" es una posición ESTABLE de la comparación (un mapa concreto
    //  que se está comparando): un lado del divisor en cortinilla, o una celda
    //  del grid en espejo. La vista que ocupa el slot es intercambiable.
    //
    //  _getSlots() devuelve la lista ORDENADA de slots del modo actual, cada
    //  uno con { label, viewId, set(newViewId) }. El setter muta la estructura
    //  interna correspondiente (this.swipe / this.grid) y re-aplica el layout.
    // =====================================================================
    _getSlots() {
      var self = this;
      var slots = [];
      if (this.mode === "swipe") {
        // Slots de la cortinilla: array plano de viewIds.
        var labels = { "1x1": ["Izquierda", "Derecha"],
          "2x1": ["Izquierda", "Derecha (arriba)", "Derecha (abajo)"],
          "1x2": ["Izquierda (arriba)", "Izquierda (abajo)", "Derecha"],
          "2x2": ["Izq. arriba", "Izq. abajo", "Der. arriba", "Der. abajo"] };
        var lbls = labels[self.swipe.layout] || labels["1x1"];
        (this.swipe.slots || []).forEach(function (viewId, i) {
          slots.push({
            label: lbls[i] || ("Mapa " + (i + 1)),
            viewId: viewId,
            _idx: i,
            set: function (newViewId) {
              self.swipe.slots[i] = newViewId;
              self._layoutSwipe();
              self._resyncFromActive();
            },
          });
        });
      } else if (this.mode === "mirror") {
        var n = 0;
        (this.grid || []).forEach(function (row, ri) {
          row.forEach(function (viewId, ci) {
            n += 1;
            slots.push({
              label: "Mapa " + n,
              viewId: viewId,
              _ri: ri, _ci: ci,
              set: function (newViewId) {
                self.grid[ri][ci] = newViewId;
                self._layoutMirror();
                self._resyncFromActive();
              },
            });
          });
        });
      } else if (this.mode === "molde") {
        // Base (compartida, se ve fuera de las figuras) + un slot por molde.
        // Slots EXCLUSIVOS: las vistas de base y moldes se superponen en el
        // mismo mapa, así que cada vista sólo puede ocupar un slot. _blocked
        // son las vistas ya ocupadas por OTROS slots (la propia vista del slot
        // se mantiene seleccionable para conservar el valor actual).
        var moldTopIds = this.molds.map(function (m) { return m.topId; });
        slots.push({
          label: "Base (abajo)",
          viewId: this.moldBaseId,
          _exclusive: true,
          _blocked: moldTopIds,
          set: function (newViewId) {
            self.moldBaseId = newViewId;
            self._layoutMold();
            self._resyncFromActive();
          },
        });
        this.molds.forEach(function (m, i) {
          slots.push({
            label: "Molde " + (i + 1) + " (arriba)",
            viewId: m.topId,
            _exclusive: true,
            _blocked: [self.moldBaseId].concat(
              moldTopIds.filter(function (id, j) { return j !== i; })
            ),
            set: function (newViewId) {
              m.topId = newViewId;
              self._layoutMold();
              self._resyncFromActive();
            },
          });
        });
      } else {
        // single: un único slot = la vista activa.
        slots.push({
          label: "Mapa 1",
          viewId: this.activeViewId || (this.views[0] && this.views[0].id),
          set: function (viewId) {
            self.activeViewId = viewId;
            self._layoutSingle();
            self._resyncFromActive();
          },
        });
      }
      return slots;
    }

    // Pinta la sección "Mapas de comparación": una fila por slot con un
    // selector de qué vista mostrar. Visible en cortinilla/espejo/molde.
    _renderSlotsComparacion() {
      var self = this;
      var cont = (this._nav || this.ui).querySelector('[data-role="slots"]');
      if (!cont) return;

      var show = (this.mode === "swipe" || this.mode === "mirror" || this.mode === "molde");
      if (!show) { cont.innerHTML = ""; return; }

      var slots = this._getSlots();
      cont.innerHTML = "";
      slots.forEach(function (slot) {
        var row = document.createElement("div");
        row.className = "cmpv-slot";

        var lbl = document.createElement("span");
        lbl.className = "cmpv-slot__lbl";
        lbl.textContent = slot.label;

        var sel = document.createElement("select");
        sel.className = "cmpv-select cmpv-slot__select";
        self.views.forEach(function (v) {
          // En slots exclusivos (molde): ocultar las vistas ocupadas por OTROS
          // slots; la propia vista del slot siempre queda seleccionable.
          if (slot._exclusive && v.id !== slot.viewId && slot._blocked.indexOf(v.id) !== -1) return;
          var opt = document.createElement("option");
          opt.value = v.id;
          opt.textContent = v.name + (v.impl === "cesium" ? " (3D)" : " (2D)");
          if (v.id === slot.viewId) opt.selected = true;
          sel.appendChild(opt);
        });
        sel.addEventListener("change", function () {
          slot.set(this.value);
          self._refreshUI();
        });

        row.appendChild(lbl);
        row.appendChild(sel);
        cont.appendChild(row);
      });
    }

    _renderListaVistas() {
      var self = this;
      // La tabla NO cuelga de this.ui: el sidenav entero (tabla incluida) lo
      // movió _sacarSidenavDeLaBarra al dock del supraplugin o al body, y su
      // referencia quedó en this._nav. Buscándolo en this.ui no se encontraba
      // nunca y la tabla se quedaba vacía (medido: 0 filas con 2 vistas).
      var raiz = this._nav || this.ui;
      var lista = raiz ? raiz.querySelector('[data-role="lista"]') : null;
      if (!lista) return;

      // La columna ojo (seleccionar vista activa) sólo aparece en modo "ver".
      var showEye = (this.mode === "single");

      // Actualiza la cabecera de la tabla según el modo.
      var thead = lista.closest("table").querySelector("thead tr");
      if (thead) {
        thead.innerHTML = "<th>Vista</th><th>Principal</th><th>Modo</th>" +
          (showEye ? "<th></th>" : "") +
          "<th></th>";
      }

      lista.innerHTML = "";
      this.views.forEach(function (v) {
        var row = document.createElement("tr");
        if (v.isPrimary) row.classList.add("cmpv-row--primary");

        var tdName = document.createElement("td");
        var name = document.createElement("input");
        name.type = "text"; name.className = "cmpv-vname"; name.value = v.name;
        name.title = v.isPrimary ? "Vista principal" : "Nombre de la vista";
        name.addEventListener("change", function () { v.name = this.value || v.name; self._refreshUI(); self._broadcastControls(); });
        tdName.appendChild(name);

        var tdPrimary = document.createElement("td");
        var pr = document.createElement("input");
        pr.type = "radio";
        pr.name = "cmpv-primary-view";
        pr.checked = !!v.isPrimary;
        pr.title = "Hacer esta vista la principal (los plugins del host actúan sobre ella)";
        pr.addEventListener("change", function () {
          if (this.checked) self.setVistaPrincipal(v.id);
        });
        tdPrimary.appendChild(pr);

        // Conmutador 2D/3D POR VISTA.
        var tdMode = document.createElement("td");
        var toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "cmpv-mode cmpv-mode--" + (v.impl === "cesium" ? "d3" : "d2");
        toggle.textContent = v.impl === "cesium" ? "3D" : "2D";
        toggle.title = "Cambiar entre 2D (OpenLayers) y 3D (Cesium)";
        toggle.addEventListener("click", function () { self.toggleImpl(v.id); });
        tdMode.appendChild(toggle);

        var tdDel = document.createElement("td");
        var del = document.createElement("button");
        del.type = "button"; del.className = "cmpv-vdel"; del.innerHTML = CMPV_ICONO.papelera;
        del.title = "Eliminar vista";
        del.disabled = v.isPrimary;
        del.addEventListener("click", function () { self.eliminarVista(v.id); });
        tdDel.appendChild(del);

        // Botón ojo: selecciona esta vista como activa (solo modo "ver").
        var tdEye = null;
        if (showEye) {
          tdEye = document.createElement("td");
          var eye = document.createElement("button");
          eye.type = "button";
          eye.className = "cmpv-eye" + (v.id === self.activeViewId ? " cmpv-eye--active" : "");
          eye.innerHTML = CMPV_ICONO.ojo;
          eye.title = "Mostrar esta vista";
          eye.addEventListener("click", function () { self.verVista(v.id); });
          tdEye.appendChild(eye);
        }

        row.appendChild(tdName);
        row.appendChild(tdPrimary);
        row.appendChild(tdMode);
        if (tdEye) row.appendChild(tdEye);
        row.appendChild(tdDel);
        lista.appendChild(row);
      });
    }

    // =====================================================================
    //  Herramientas
    // =====================================================================
    // Deriva un centro+zoom aproximado de un estado (que puede ser {extent} o
    // {lon,lat,zoom}). Se usa sólo para el ENCUADRE INICIAL de un iframe nuevo;
    // la sincronización fina posterior va por extent vía postMessage.
    _centerZoomFromState(state) {
      if (!state) return { lon: this.initLon, lat: this.initLat, zoom: this.initZoom };
      if (typeof state.lon === "number") {
        return { lon: state.lon, lat: state.lat, zoom: (typeof state.zoom === "number") ? state.zoom : this.initZoom };
      }
      if (state.extent) {
        var e = state.extent;
        var lon = (e.west + e.east) / 2;
        var lat = (e.south + e.north) / 2;
        // zoom aproximado a partir del ancho del extent (grados -> nivel tesela).
        var spanLon = Math.abs(e.east - e.west) || 0.01;
        var zoom = Math.log2(360 / spanLon);
        if (!isFinite(zoom)) zoom = this.initZoom;
        return { lon: lon, lat: lat, zoom: Math.max(1, Math.min(20, zoom)) };
      }
      return { lon: this.initLon, lat: this.initLat, zoom: this.initZoom };
    }

    crearVista(opts = {}) {
      if (!this._workArea) this._resolveWorkArea();
      // El encuadre se toma de la vista activa (o la primera) para no descuadrar.
      var ref = this.getView(this.activeViewId) || this.views[0];
      var cz = this._centerZoomFromState(ref && ref.lastView);
      // Las vistas creadas SIEMPRE clonan la config e implementación de la vista
      // PRINCIPAL (isPrimary): capas, plugins, controles y motor 2D/3D.
      var primary = this._getPrimaryView();
      var clonedConfig = primary && primary.config
        ? this._cloneConfig(primary.config)
        : { layers: [], plugins: [], controls: [] };
      var impl = opts.impl || (primary ? primary.impl : "ol");
      var view = this._makeView({
        name: opts.name || ("Vista " + (this.views.length + 1)),
        impl: impl,
        hostSync: !!(primary && primary._hostSync),
        lon: cz.lon, lat: cz.lat, zoom: cz.zoom,
        config: clonedConfig,
      });
      // Hereda el encuadre de la referencia (extent) para sincronizar al estar listo.
      if (ref && ref.lastView) view.lastView = ref.lastView;
      this._refreshUI();
      this._relayout();
      return view;
    }

    // Copia profunda (JSON) de una config de vista serializable.
    _cloneConfig(cfg) {
      try { return JSON.parse(JSON.stringify(cfg)); }
      catch (e) { return { layers: [], plugins: [], controls: [] }; }
    }

    verVista(id) {
      this.activeViewId = id;
      // Al cambiar de vista activa, tomar las capas actuales del host como base
      // para no pisar las capas propias de la vista recién activada.
      try { this._hostCapasFp = this._huellaCapasHost(); } catch (e) {}
      var v = this.getView(id);
      var hostProj = this._proyeccionHost();
      if (v && hostProj && v.impl !== "cesium") {
        v.projection = hostProj;
        if (v.ready) this._sendProjection(v, hostProj);
      }
      if (this.mode === "single") this._layoutSingle();
      this._refreshUI();
    }

    eliminarVista(id) {
      var v = this.getView(id);
      if (!v || v.isPrimary) return;
      if (v.div && v.div.parentNode) v.div.parentNode.removeChild(v.div);
      this.views = this.views.filter(function (x) { return x.id !== id; });
      if (this.activeViewId === id) this.activeViewId = this.views[0] && this.views[0].id;
      if (this.mode === "swipe") this._initSwipeSlots();
      this._relayout();
      this._refreshUI();
    }

    // Cambia el motor (2D/3D) de UNA vista: recarga su iframe con la otra
    // implementación, preservando el encuadre actual.
    toggleImpl(id) {
      var v = this.getView(id);
      if (!v) return;
      var newImpl = (v.impl === "cesium") ? "ol" : "cesium";
      v.impl = newImpl;
      v.ready = false;
      var cz = this._centerZoomFromState(v.lastView);
      // Regenera el documento del iframe con la nueva implementación y el encuadre
      // preservado. El nuevo documento emitirá cmpv:ready y el padre le reenviará
      // config + encuadre + estado de controles automáticamente.
      this._setIframeDoc(v, newImpl, cz.lon, cz.lat, cz.zoom, v.projection);
      this._refreshUI();
    }

    // Reescribe el documento del iframe de una vista (para cambiar 2D<->3D).
    // Recreamos el iframe para partir de un about:blank limpio (evita restos del
    // motor anterior en el mismo documento).
    _setIframeDoc(v, impl, lon, lat, zoom, epsg, name) {
      var old = v.iframe;
      var iframe = document.createElement("iframe");
      iframe.className = "cmpv-iframe";
      iframe.setAttribute("frameborder", "0");
      iframe.setAttribute("allow", "fullscreen");
      if (old && old.parentNode) old.parentNode.replaceChild(iframe, old);
      else if (v.div) v.div.appendChild(iframe);
      v.iframe = iframe;
      this._writeIframeDoc(iframe, v.id, impl, lon, lat, zoom, (epsg !== undefined ? epsg : (v && v.projection)), (name !== undefined ? name : (v && v.name)));
    }

    // =====================================================================
    //  Modos de comparación / layout
    // =====================================================================
    // Construye un grid REGULAR de rows×cols: crea las vistas que falten
    // (reutilizando las existentes) y rellena this.grid. Límite de seguridad 16.
    _setGridRegular(rows, cols) {
      rows = Math.max(1, Math.min(rows | 0, 6));
      cols = Math.max(1, Math.min(cols | 0, 6));
      var total = Math.min(rows * cols, 16);
      // Crea vistas hasta cubrir el total.
      while (this.views.length < total) this.crearVista();
      // Distribuye las primeras `total` vistas en la rejilla.
      var grid = [];
      var idx = 0;
      for (var r = 0; r < rows && idx < total; r++) {
        var row = [];
        for (var c = 0; c < cols && idx < total; c++) {
          row.push(this.views[idx].id);
          idx += 1;
        }
        grid.push(row);
      }
      this.grid = grid;
    }

    // ---- Grid IRREGULAR (editor por filas) --------------------------------
    // this.customSpec es un array con el nº de celdas por fila. Estos helpers
    // sanean, mutan y aplican esa especificación.
    _normalizeCustomSpec() {
      var spec = (this.customSpec || []).map(function (n) {
        n = parseInt(n, 10) || 1;
        return Math.max(1, Math.min(n, 6));   // 1..6 celdas por fila
      }).filter(function (n) { return n > 0; });
      if (!spec.length) spec = [1, 2];
      // Límite de seguridad: nº total de celdas <= 16.
      var acc = 0, out = [];
      for (var i = 0; i < spec.length; i++) {
        if (acc + spec[i] > 16) { var room = 16 - acc; if (room > 0) out.push(room); break; }
        out.push(spec[i]); acc += spec[i];
      }
      this.customSpec = out.length ? out : [1, 2];
      return this.customSpec;
    }

    _customSpecTotal() {
      return this._normalizeCustomSpec().reduce(function (a, b) { return a + b; }, 0);
    }

    _customSpecPush(cells) {
      this.customSpec = (this.customSpec || []).slice();
      this.customSpec.push(Math.max(1, Math.min(parseInt(cells, 10) || 1, 6)));
      this._normalizeCustomSpec();
    }

    _customSpecRemove(index) {
      this.customSpec = (this.customSpec || []).slice();
      if (this.customSpec.length > 1) this.customSpec.splice(index, 1);
      this._normalizeCustomSpec();
    }

    // Construye this.grid a partir de customSpec, creando/reutilizando vistas.
    _setGridCustom(spec) {
      if (spec) this.customSpec = spec.slice();
      var s = this._normalizeCustomSpec();
      var total = this._customSpecTotal();
      while (this.views.length < total) this.crearVista();
      var grid = [];
      var idx = 0;
      for (var r = 0; r < s.length && idx < total; r++) {
        var row = [];
        for (var c = 0; c < s[r] && idx < total; c++) {
          row.push(this.views[idx].id);
          idx += 1;
        }
        if (row.length) grid.push(row);
      }
      this.grid = grid;
    }

    // Pinta el editor de filas (un control por fila con su nº de celdas).
    _renderCustomEditor() {
      var self = this;
      var cont = this._customRowsEl;
      if (!cont) return;
      this._normalizeCustomSpec();
      cont.innerHTML = "";
      this.customSpec.forEach(function (cells, i) {
        var row = document.createElement("div");
        row.className = "cmpv-custom__row";

        var lbl = document.createElement("span");
        lbl.className = "cmpv-custom__lbl";
        lbl.textContent = "Fila " + (i + 1);

        var input = document.createElement("input");
        input.type = "number";
        input.className = "cmpv-num";
        input.min = "1"; input.max = "6";
        input.value = String(cells);
        input.setAttribute("aria-label", "Celdas de la fila " + (i + 1));
        input.addEventListener("change", function () {
          var v = Math.max(1, Math.min(parseInt(this.value, 10) || 1, 6));
          self.customSpec[i] = v;
          self._applyCustomFromEditor();
          self._renderCustomEditor();
        });

        var cellsLbl = document.createElement("span");
        cellsLbl.className = "cmpv-custom__unit";
        cellsLbl.textContent = "celdas";

        var del = document.createElement("button");
        del.type = "button";
        del.className = "cmpv-custom__del";
        del.innerHTML = CMPV_ICONO.papelera;
        del.title = "Eliminar fila";
        del.disabled = (self.customSpec.length <= 1);
        del.addEventListener("click", function () {
          self._customSpecRemove(i);
          self._renderCustomEditor();
          self._applyCustomFromEditor();
        });

        row.appendChild(lbl);
        row.appendChild(input);
        row.appendChild(cellsLbl);
        row.appendChild(del);
        cont.appendChild(row);
      });
    }

    // Aplica la especificación del editor al layout de espejo.
    _applyCustomFromEditor() {
      this._setGridCustom();
      this.setMode("mirror");
    }

    setMode(mode) {
      if (mode === "swipe") {
        this._initSwipeSlots();
      }
      if (mode === "mirror") {
        // Inicializa el grid si está vacío, respetando el tipo activo.
        if (!this.grid || !this.grid.length) {
          if (this.layoutType === "custom") {
            this._setGridCustom();
          } else {
            if (this.views.length < 2) this.crearVista();
            this.grid = [this.views.slice(0, 2).map(function (v) { return v.id; })];
          }
        }
      }
      if (mode === "molde") {
        // Necesita al menos 2 vistas: base (abajo) y una por molde (arriba).
        if (this.views.length < 2) this.crearVista();
        if (!this.getView(this.moldBaseId)) this.moldBaseId = this.views[0].id;
        var self = this;
        this.molds.forEach(function (m) {
          if (!self.getView(m.topId)) m.topId = self._nextMoldTopId();
        });
        if (!this.getMold(this.moldSelId)) this.moldSelId = this.molds[0].id;
      }
      this.mode = mode;
      this._relayout();
      this._refreshUI();
    }

    // Nº de vistas del layout actual.
    _swipeSlotCount() {
      var l = this.swipe.layout;
      if (l === "2x2") return 4;
      if (l === "2x1" || l === "1x2") return 3;
      return 2; // "1x1"
    }

    // Inicializa los slots de la cortinilla según el layout.
    // Crea las vistas que falten y rellena swipe.slots.
    _initSwipeSlots() {
      var total = this._swipeSlotCount();
      while (this.views.length < total) this.crearVista();
      // Reutiliza los slots existentes si son válidos; completa con vistas nuevas.
      var ids = this.views.map(function (v) { return v.id; });
      var slots = (this.swipe.slots || []).filter(function (id) { return ids.indexOf(id) !== -1; });
      var idx = 0;
      while (slots.length < total) {
        if (slots.indexOf(ids[idx]) === -1) slots.push(ids[idx]);
        idx += 1;
        if (idx >= ids.length) break;
      }
      this.swipe.slots = slots.slice(0, total);
    }

    _relayout() {
      if (this.mode === "single") this._layoutSingle();
      else if (this.mode === "swipe") this._layoutSwipe();
      else if (this.mode === "mirror") this._layoutMirror();
      else if (this.mode === "molde") this._layoutMold();
      // Tras mostrar/ocultar vistas, forzar que sus mapas recalcule el viewport
      // (OpenLayers updateSize / Cesium resize). Sin esto, un mapa que estaba
      // oculto (display:none) no pinta hasta que el usuario lo mueve.
      var self = this;
      setTimeout(function () { self._broadcastUpdateSize(); }, 50);
      // Tras dimensionar, reenvía el encuadre de la activa al resto. Con varios
      // reintentos escalonados porque las vistas nuevas/ocultas o las 3D (Cesium)
      // pueden tardar en estar listas; así no hace falta mover el mapa para que
      // se sincronicen. Cada vista, además, se realinea al emitir cmpv:ready.
      this._scheduleResync();
    }

    // Reenvía el encuadre de la vista activa al resto varias veces (0/150/500/
    // 1200/2500 ms). Cubre la ventana en la que las vistas terminan de cargar.
    _scheduleResync() {
      var self = this;
      if (this._resyncTimers) this._resyncTimers.forEach(function (t) { clearTimeout(t); });
      this._resyncTimers = [0, 150, 500, 1200, 2500].map(function (ms) {
        return setTimeout(function () { self._resyncFromActive(); }, ms);
      });
    }

    // Deja el stage en modo posicionamiento ABSOLUTO (single/swipe) y limpia
    // cualquier estilo de CSS Grid, tanto del stage como de las vistas.
    _resetViewDivs() {
      var stage = this._workArea;
      if (stage) {
        stage.style.display = "";           // vuelve a block (posición absoluta)
        stage.style.gridTemplateColumns = "";
        stage.style.gridTemplateRows = "";
        stage.style.gap = "";
        stage.style.background = "";
      }
      this.views.forEach(function (v) {
        var d = v.div;
        if (!d) return;
        d.classList.remove("cmpv-view--tile", "cmpv-view--overlay", "cmpv-view--cell");
        d.style.clipPath = ""; d.style.webkitClipPath = "";
        d.style.left = ""; d.style.top = ""; d.style.width = ""; d.style.height = "";
        d.style.gridColumn = ""; d.style.gridRow = "";
        d.style.zIndex = "";
        d.style.position = "absolute";
        d.style.inset = "0";
        d.style.display = "none";
      });
      this._removeDivisors();
      this._removeMolds();
    }

    _layoutSingle() {
      this._resetViewDivs();
      var active = this.getView(this.activeViewId) || this.views[0];
      this.views.forEach(function (v) {
        var show = (v === active);
        v.div.style.display = show ? "" : "none";
        v.div.style.zIndex = show ? "2" : "0";
      });
    }

    _layoutSwipe() {
      this._resetViewDivs();
      var self = this;
      var slots = this.swipe.slots || [];
      if (!slots.length) return;

      // Todas las vistas ocupan TODA la pantalla (absolute, inset:0).
      // Se recortan con clip-path según la posición de los divisores.
      slots.forEach(function (viewId) {
        var v = self.getView(viewId);
        if (!v || !v.div) return;
        v.div.style.display = "";
        v.div.style.zIndex = "2";
        v.div.classList.add("cmpv-view--overlay");
      });

      this._applySwipeClip();
      this._buildDivisors();
    }

    // Calcula el clip-path de cada slot de la cortinilla.
    // Todas las vistas ocupan inset:0 (pantalla completa) y se recortan.
    //
    // Modelo de árbol:
    //   "1x1" slots: [izq, der]
    //        izq  → inset(0  R%  0  0)     con R = 100-posV*100
    //        der  → inset(0  0   0  L%)    con L = posV*100
    //   "2x1" slots: [izq, der-arr, der-abj]
    //        izq      → inset(0  R%  0  0)
    //        der-arr  → inset(0  0   B%  L%)   con B = 100-posHR*100
    //        der-abj  → inset(T%  0  0   L%)   con T = posHR*100
    //   "1x2" slots: [izq-arr, izq-abj, der]
    //        izq-arr  → inset(0  R%  B%  0)    con B = 100-posHL*100
    //        izq-abj  → inset(T%  R%  0  0)    con T = posHL*100
    //        der      → inset(0  0   0  L%)
    //   "2x2" slots: [izq-arr, izq-abj, der-arr, der-abj]
    //        izq-arr  → inset(0     R%  B_L%  0)
    //        izq-abj  → inset(T_L%  R%  0     0)
    //        der-arr  → inset(0     0   B_R%  L%)
    //        der-abj  → inset(T_R%  0   0     L%)
    _applySwipeClip() {
      var self = this;
      var slots = this.swipe.slots || [];
      var lay = this.swipe.layout;
      var V = this.swipe.posV * 100;       // % del divisor vertical
      var HL = this.swipe.posHL * 100;     // % del divisor horizontal izquierdo
      var HR = this.swipe.posHR * 100;     // % del divisor horizontal derecho
      var L = V, R = 100 - V;             // left% y right-inset%

      // Calcula los límites (top%, right%, bottom%, left%) de cada slot.
      var rects = [];
      if (lay === "1x1") {
        rects = [
          [0, R, 0, 0],          // izq
          [0, 0, 0, L],          // der
        ];
      } else if (lay === "2x1") {
        rects = [
          [0, R, 0, 0],          // izq
          [0, 0, 100 - HR, L],   // der-arr
          [HR, 0, 0, L],         // der-abj
        ];
      } else if (lay === "1x2") {
        rects = [
          [0, R, 100 - HL, 0],   // izq-arr
          [HL, R, 0, 0],         // izq-abj
          [0, 0, 0, L],          // der
        ];
      } else if (lay === "2x2") {
        rects = [
          [0, R, 100 - HL, 0],   // izq-arr
          [HL, R, 0, 0],         // izq-abj
          [0, 0, 100 - HR, L],   // der-arr
          [HR, 0, 0, L],         // der-abj
        ];
      }

      rects.forEach(function (r, i) {
        var v = self.getView(slots[i]);
        if (!v || !v.div) return;
        var clip = "inset(" +
          r[0].toFixed(2) + "% " + r[1].toFixed(2) + "% " +
          r[2].toFixed(2) + "% " + r[3].toFixed(2) + "%)";
        v.div.style.clipPath = clip;
        v.div.style.webkitClipPath = clip;
      });

      this._positionDivisors();
    }

    // Crea los divisores arrastrables de la cortinilla:
    //  - Siempre 1 divisor VERTICAL que cruza toda la pantalla (posV).
    //  - Si el lado izquierdo está dividido ("1x2"|"2x2"): 1 divisor
    //    HORIZONTAL en la mitad izquierda (posHL), de 0 a posV.
    //  - Si el lado derecho está dividido ("2x1"|"2x2"): 1 divisor
    //    HORIZONTAL en la mitad derecha (posHR), de posV a 100%.
    _buildDivisors() {
      this._removeDivisors();
      var self = this;
      this._divisors = [];
      this._divisorCleanups = [];
      var lay = this.swipe.layout;

      function addDrag(div, onMove, stopProp) {
        var dragging = false;
        var start = function (e) { dragging = true; e.preventDefault(); if (stopProp) e.stopPropagation(); self._setIframePointerEvents(false); };
        var end = function () { if (dragging) { dragging = false; self._setIframePointerEvents(true); } };
        var move = function (e) {
          if (!dragging) return;
          var p = (e.touches && e.touches[0]) ? e.touches[0] : e;
          onMove(p.clientX, p.clientY);
        };
        div.addEventListener("mousedown", start);
        div.addEventListener("touchstart", start, { passive: false });
        window.addEventListener("mousemove", move);
        window.addEventListener("touchmove", move, { passive: false });
        window.addEventListener("mouseup", end);
        window.addEventListener("touchend", end);
        self._divisorCleanups.push(function () {
          window.removeEventListener("mousemove", move);
          window.removeEventListener("touchmove", move);
          window.removeEventListener("mouseup", end);
          window.removeEventListener("touchend", end);
        });
      }

      function makeDivisor(cls, axis) {
        var div = document.createElement("div");
        div.className = "cmpv-divisor " + cls;
        div.setAttribute("data-axis", axis);
        var handle = document.createElement("div");
        handle.className = "cmpv-divisor__handle";
        div.appendChild(handle);
        self._workArea.appendChild(div);
        self._divisors.push(div);
        return div;
      }

      // Divisor vertical (siempre): cruza toda la pantalla.
      // - Arrastrar la BARRA → solo mueve X (posV).
      // - Arrastrar el HANDLE (círculo naranja) → mueve X+Y (omnidireccional).
      var divV = makeDivisor("cmpv-divisor--vertical", "v");
      var handleV = divV.querySelector(".cmpv-divisor__handle");

      // Drag de la barra (solo X).
      addDrag(divV, function (x) {
        var rect = self._workArea.getBoundingClientRect();
        self.swipe.posV = Math.max(0.05, Math.min(0.95, (x - rect.left) / rect.width));
        self._applySwipeClip();
      });

      // Drag del handle (X + Y) — solo si hay horizontales.
      if (handleV && lay !== "1x1") {
        handleV.style.cursor = "move";
        addDrag(handleV, function (x, y) {
          var rect = self._workArea.getBoundingClientRect();
          var clamp = function (v) { return Math.max(0.05, Math.min(0.95, v)); };
          self.swipe.posV = clamp((x - rect.left) / rect.width);
          var posY = clamp((y - rect.top) / rect.height);
          if (lay === "1x2" || lay === "2x2") self.swipe.posHL = posY;
          if (lay === "2x1" || lay === "2x2") self.swipe.posHR = posY;
          self._applySwipeClip();
        }, true);
      }

      // Divisores horizontales: se crean para la línea visual, pero SIN
      // tirador propio — el arrastre se hace desde el tirador del vertical.
      // Siguen siendo arrastrables individualmente en Y como alternativa.
      if (lay === "1x2" || lay === "2x2") {
        var divHL = makeDivisor("cmpv-divisor--horizontal", "hl");
        addDrag(divHL, function (x, y) {
          var rect = self._workArea.getBoundingClientRect();
          self.swipe.posHL = Math.max(0.05, Math.min(0.95, (y - rect.top) / rect.height));
          self._applySwipeClip();
        });
      }

      if (lay === "2x1" || lay === "2x2") {
        var divHR = makeDivisor("cmpv-divisor--horizontal", "hr");
        addDrag(divHR, function (x, y) {
          var rect = self._workArea.getBoundingClientRect();
          self.swipe.posHR = Math.max(0.05, Math.min(0.95, (y - rect.top) / rect.height));
          self._applySwipeClip();
        });
      }

      this._positionDivisors();
      this._applyDivisorStyle();
    }

    // Posiciona los divisores visuales y sus tiradores (handles) en la
    // intersección entre el divisor vertical y los horizontales.
    _positionDivisors() {
      if (!this._divisors) return;
      var self = this;
      var lay = this.swipe.layout;
      var pV = this.swipe.posV;
      var pHL = this.swipe.posHL;
      var pHR = this.swipe.posHR;

      // Posición Y del handle del divisor vertical: en la intersección.
      var handleY;
      if (lay === "2x2") handleY = ((pHL + pHR) / 2 * 100).toFixed(2) + "%";
      else if (lay === "1x2") handleY = (pHL * 100).toFixed(2) + "%";
      else if (lay === "2x1") handleY = (pHR * 100).toFixed(2) + "%";
      else handleY = "50%";

      this._divisors.forEach(function (div) {
        var axis = div.getAttribute("data-axis");
        var handle = div.querySelector(".cmpv-divisor__handle");
        if (axis === "v") {
          div.style.left = (pV * 100).toFixed(2) + "%";
          div.style.top = "0";
          div.style.width = "";
          div.style.height = "100%";
          // Tirador en la intersección con los horizontales.
          if (handle) handle.style.top = handleY;
        } else if (axis === "hl") {
          div.style.top = (pHL * 100).toFixed(2) + "%";
          div.style.left = "0";
          div.style.width = (pV * 100).toFixed(2) + "%";
          // Tirador en el extremo derecho (donde toca el vertical).
          if (handle) { handle.style.left = "100%"; handle.style.display = "none"; }
        } else if (axis === "hr") {
          div.style.top = (pHR * 100).toFixed(2) + "%";
          div.style.left = (pV * 100).toFixed(2) + "%";
          div.style.width = ((1 - pV) * 100).toFixed(2) + "%";
          // Tirador en el extremo izquierdo (donde toca el vertical).
          if (handle) { handle.style.left = "0%"; handle.style.display = "none"; }
        }
      });
    }

    // Durante el arrastre del divisor, desactiva los eventos de puntero de los
    // iframes para que el ratón no lo capture el mapa de dentro.
    _setIframePointerEvents(on) {
      this.views.forEach(function (v) {
        if (v.iframe) v.iframe.style.pointerEvents = on ? "" : "none";
      });
    }

    // Aplica el estilo visual (color, ancho, visibilidad, tirador) a todos
    // los divisores existentes en el DOM y al gap del grid espejo.
    _applyDivisorStyle() {
      var s = this._divStyle;
      // --- Divisores de la cortinilla ---
      if (this._divisors) this._divisors.forEach(function (div) {
        var axis = div.getAttribute("data-axis");
        var isV = (axis === "v");
        // Barra: color, ancho, visibilidad.
        div.style.background = s.visible ? s.color : "transparent";
        div.style.boxShadow = s.visible ? "0 0 4px rgba(0,0,0,0.5)" : "none";
        if (isV) { div.style.width = s.width + "px"; div.style.transform = "translateX(-" + (s.width / 2) + "px)"; }
        else { div.style.height = s.width + "px"; div.style.transform = "translateY(-" + (s.width / 2) + "px)"; }
        // Tirador (handle): oculto si las barras no son visibles.
        var handle = div.querySelector(".cmpv-divisor__handle");
        if (handle) {
          handle.style.background = s.handleColor;
          handle.style.width = s.handleSize + "px";
          handle.style.height = s.handleSize + "px";
          if (handle.style.display !== "none") {
            handle.style.visibility = s.visible ? "" : "hidden";
          }
        }
      });
      // --- Grid espejo: gap + background del stage ---
      var stage = this._workArea;
      if (stage && this.mode === "mirror") {
        var gap = s.visible ? s.width + "px" : "0";
        stage.style.gap = gap;
        stage.style.background = s.visible ? s.color : "";
      }
      // --- Molde(s): contorno (barra) + tirador (solo el activo lo muestra) ---
      if (this.mode === "molde") {
        var self = this;
        this.molds.forEach(function (m) {
          if (!m.vis) return;
          m.vis.style.stroke = s.visible ? s.color : "transparent";
          m.vis.style.strokeWidth = s.visible ? s.width + "px" : "0px";
          // Zona de agarre: siempre algo más ancha que el trazo visible.
          m.hit.style.strokeWidth = (s.width + 14) + "px";
          m.hit.style.display = s.visible ? "" : "none";
          if (m.handle) {
            m.handle.style.fill = s.handleColor;
            m.handle.style.stroke = s.visible ? "#fff" : "transparent";
            var hs = s.handleSize;
            m.handle.setAttribute("r", (hs / 2) + "px");
          }
        });
      }
    }

    _removeDivisors() {
      if (this._divisorCleanups) {
        this._divisorCleanups.forEach(function (fn) { try { fn(); } catch (e) {} });
        this._divisorCleanups = [];
      }
      if (this._divisors) {
        this._divisors.forEach(function (d) { if (d && d.parentNode) d.parentNode.removeChild(d); });
        this._divisors = [];
      }
    }

    // =====================================================================
    //  MODO MOLDE
    //  --------------------------------------------------------------------
    //  Vistas superpuestas: la INFERIOR (base) se ve a través de las FIGURAS
    //  (SVG clip-path) que recortan a las SUPERIORES (moldes). Cada molde
    //  recorta SU PROPIA vista superior con SU figura; todos comparten la
    //  misma base. El contorno de la figura es arrastrable (mover) y un
    //  tirador en su esquina inferior-derecha la escala y rota.
    // =====================================================================

    getMold(id) {
      var found = null;
      this.molds.forEach(function (m) { if (m.id === id) found = m; });
      return found;
    }

    // Molde activo: el que controlan el panel y el tirador visible.
    _curMold() {
      return this.getMold(this.moldSelId) || this.molds[0];
    }

    // Vista libre para un molde nuevo: distinta de la base y de los topId en
    // uso; crea una vista nueva si todas están ocupadas.
    _nextMoldTopId() {
      var used = {};
      if (this.moldBaseId) used[this.moldBaseId] = true;
      var self = this;
      this.molds.forEach(function (m) { if (m.topId) used[m.topId] = true; });
      var free = null;
      this.views.forEach(function (v) { if (!used[v.id] && !free) free = v.id; });
      if (!free) { this.crearVista(); free = this.views[this.views.length - 1].id; }
      return free;
    }

    // Selecciona un molde: sincroniza el selector del panel, los sliders de
    // forma/tamaño/giro y el tirador visible en el stage.
    _selectMold(id) {
      var m = this.getMold(id);
      if (!m) return;
      this.moldSelId = m.id;
      var self = this;
      var navUI = this._nav || this.ui;
      if (!navUI) return;
      var selEl = navUI.querySelector('[data-role="mold-select"]');
      if (selEl) selEl.value = m.id;
      var shapeSel = navUI.querySelector('[data-role="mold-shape"]');
      if (shapeSel) shapeSel.value = m.shape;
      var sizeIn = navUI.querySelector('[data-role="mold-size"]');
      if (sizeIn) sizeIn.value = m.radius;
      var sizeVal = navUI.querySelector('[data-role="mold-size-val"]');
      if (sizeVal) sizeVal.textContent = m.radius;
      var angIn = navUI.querySelector('[data-role="mold-angle"]');
      if (angIn) angIn.value = m.angle;
      var angVal = navUI.querySelector('[data-role="mold-angle-val"]');
      if (angVal) angVal.textContent = m.angle;
      var zoomIn = navUI.querySelector('[data-role="mold-zoom"]');
      if (zoomIn) zoomIn.value = m.zoom || 1;
      var zoomVal = navUI.querySelector('[data-role="mold-zoom-val"]');
      if (zoomVal) zoomVal.textContent = m.zoom || 1;
      var followCb = navUI.querySelector('[data-role="mold-follow"]');
      if (followCb) followCb.checked = !!m.followPointer;
      this._updateMoldSelection();
    }

    // Resalta el molde activo: el tirador solo se muestra en él (los demás
    // moldes conservan su contorno arrastrable; arrastrar también selecciona).
    _updateMoldSelection() {
      var self = this;
      this.molds.forEach(function (m) {
        var sel = (m.id === self.moldSelId);
        if (m.svg) m.svg.classList.toggle("cmpv-mold--sel", sel);
        if (m.handle) m.handle.style.display = sel ? "" : "none";
      });
    }

    // Puebla el selector de moldes del panel (y el estado del botón quitar).
    _renderMoldSelect() {
      var selEl = (this._nav || this.ui) && (this._nav || this.ui).querySelector('[data-role="mold-select"]');
      if (!selEl) return;
      selEl.innerHTML = "";
      var self = this;
      this.molds.forEach(function (m, i) {
        var opt = document.createElement("option");
        opt.value = m.id;
        opt.textContent = "Molde " + (i + 1);
        selEl.appendChild(opt);
      });
      selEl.value = (this.getMold(this.moldSelId) ? this.moldSelId : this.molds[0].id);
      var delBtn = (this._nav || this.ui).querySelector('[data-role="mold-del"]');
      if (delBtn) delBtn.disabled = (this.molds.length <= 1);
    }

    // Puebla el selector de vista para las ventanas sincronizadas. Mantiene la
    // selección previa si esa vista sigue existiendo; si no, usa la vista
    // activa (o la primera). Refleja el resultado en this.syncViewId.
    _renderSyncViewSelect() {
      var navUI = this._nav || this.ui;
      var selEl = navUI && navUI.querySelector('[data-role="sync-view"]');
      if (!selEl) return;
      var prev = selEl.value;
      selEl.innerHTML = "";
      var self = this;
      this.views.forEach(function (v) {
        var opt = document.createElement("option");
        opt.value = v.id;
        opt.textContent = v.name + (v.impl === "cesium" ? " (3D)" : " (2D)");
        selEl.appendChild(opt);
      });
      // La selección guardada (syncViewId) manda sobre lo que hubiera pintado
      // el select; si esa vista ya no existe, se cae a la que mostraba el
      // select, a la activa o a la primera.
      var keep = this.getView(this.syncViewId) ? this.syncViewId : prev;
      var def = (this.getView(keep) && keep)
        || (this.getView(this.activeViewId) && this.activeViewId)
        || (this.views[0] && this.views[0].id)
        || "";
      selEl.value = def;
      this.syncViewId = def;

      // Refleja el modo de apertura (pestaña/ventana) seleccionado.
      var kindEl = navUI.querySelector('[data-role="sync-win-kind"]');
      if (kindEl) kindEl.value = (this.syncWinKind === "popup") ? "popup" : "tab";
    }

    // Añade un molde nuevo (con una vista libre para recortar) y lo activa.
    _addMold() {
      this._moldSeq += 1;
      var m = {
        id: "m" + this._moldSeq,
        shape: "circle",
        topId: this._nextMoldTopId(),
        cx: 50,
        cy: 50,
        radius: 25,
        angle: 0,
        followPointer: false,
        zoom: 1,
      };
      this.molds.push(m);
      this.moldSelId = m.id;
      if (this.mode === "molde") {
        this._layoutMold();
        this._refreshUI();
      }
      this._selectMold(m.id);
    }

    // Datos de la figura en espacio normalizado (centro 0,0, radio ~100):
    // { d: path-data, maxX, maxY, gx, gy } — maxX/maxY = extensión del bbox;
    // (gx,gy) = punto SOBRE el contorno donde se coloca el tirador (esquina
    // inferior-derecha de la propia figura, no del bbox).
    _moldPathData(shape) {
      var R = 105;
      function poly(n, r, startDeg, innerR) {
        var pts = [];
        for (var i = 0; i < n; i++) {
          var a = (startDeg + i * 360 / n) * Math.PI / 180;
          var rr = (innerR && (i % 2 === 1)) ? innerR : r;
          pts.push(rr * Math.cos(a), rr * Math.sin(a));
        }
        return pts;
      }
      function toD(pts) {
        var s = "M " + pts[0].toFixed(2) + " " + pts[1].toFixed(2);
        for (var i = 2; i < pts.length; i += 2) s += " L " + pts[i].toFixed(2) + " " + pts[i + 1].toFixed(2);
        return s + " Z";
      }
      var pts, d;
      switch (shape) {
        case "ellipse":
          d = "M 140 0 A 140 80 0 1 1 -140 0 A 140 80 0 1 1 140 0 Z";
          return { d: d, maxX: 140, maxY: 80, gx: 99, gy: 56.6 };
        case "rect":
          d = "M 110 58 A 12 12 0 0 1 98 70 L -98 70 A 12 12 0 0 1 -110 58 L -110 -58 A 12 12 0 0 1 -98 -70 L 98 -70 A 12 12 0 0 1 110 -58 Z";
          return { d: d, maxX: 110, maxY: 70, gx: 98, gy: 58 };
        case "triangle":
          return { d: toD(poly(3, 120, -90)), maxX: 104, maxY: 60, gx: 104, gy: 60 };
        case "diamond":
          return { d: toD(poly(4, 130, -90)), maxX: 95, maxY: 130, gx: 47.5, gy: 65 };
        case "pentagon":
          return { d: toD(poly(5, R, -90)), maxX: 100, maxY: 105, gx: 61.7, gy: 84.9 };
        case "hexagon":
          return { d: toD(poly(6, R, -90)), maxX: 91, maxY: 105, gx: 90.9, gy: 52.5 };
        case "octagon":
          return { d: toD(poly(8, R, -67.5)), maxX: 97, maxY: 97, gx: 97, gy: 40.2 };
        case "star": {
          pts = [];
          for (var i = 0; i < 5; i++) {
            var o = (-90 + i * 72) * Math.PI / 180;
            var inn = (o + 36 * Math.PI / 180); // punto interior en el punto medio del arco (estrella simétrica)
            pts.push(105 * Math.cos(o), 105 * Math.sin(o));
            pts.push(42 * Math.cos(inn), 42 * Math.sin(inn));
          }
          return { d: toD(pts), maxX: 100, maxY: 105, gx: 61.7, gy: 84.9 };
        }
        case "heart":
          d = "M 0 40 C 0 0 -20 -45 -55 -45 C -90 -45 -95 -10 -95 25 C -95 65 -55 95 0 140 C 55 95 95 65 95 25 C 95 -10 90 -45 55 -45 C 20 -45 0 0 0 40 Z";
          return { d: d, maxX: 95, maxY: 140, gx: 75, gy: 70 };
        case "duck":
          // Patito de goma de perfil (cabeza y pico a la derecha, cola arriba
          // a la izquierda). Trazado normalizado: bbox ~ -84..88 x, -88..78 y.
          d = "M -72 -46 C -80 -34 -84 -20 -82 -4 C -80 18 -70 48 -40 64 " +
            "C -12 78 28 78 50 62 C 68 48 70 24 64 2 C 60 -14 54 -24 52 -34 " +
            "C 51 -42 52 -50 62 -54 C 76 -58 86 -60 88 -66 C 88 -74 78 -76 64 -78 " +
            "C 52 -80 44 -86 34 -88 C 20 -88 8 -80 4 -68 C 0 -58 2 -50 -6 -42 " +
            "C -14 -34 -34 -30 -58 -34 C -64 -35 -68 -40 -72 -46 Z";
          return { d: d, maxX: 88, maxY: 88, gx: 66, gy: 35 };
        default: // circle
          return { d: "M 100 0 A 100 100 0 1 1 -100 0 A 100 100 0 1 1 100 0 Z", maxX: 100, maxY: 100, gx: 70.7, gy: 70.7 };
      }
    }

    // Construye el recorte (clip-path) y el contorno arrastrable de UN molde.
    // Se re-aplica en cada movimiento/escala/rotación actualizando atributos
    // SVG (barato), sin recrear nodos. Cada molde tiene SU PROPIO SVG y su
    // propio clipPath (id único), por lo que puede recortar una vista distinta.
    _applyMoldGeometry(m) {
      var self = this;
      var stage = this._workArea;
      var top = this.getView(m.topId);
      if (!stage || !top || !top.div) return;
      var W = stage.clientWidth, H = stage.clientHeight;
      if (!W || !H) return;
      var minDim = Math.min(W, H);

      var g = this._moldPathData(m.shape);
      var k = (m.radius / 100 * minDim) / 100;  // escala: radio normalizado ~100
      var ang = m.angle;

      // Centro en px, recortado para que la figura no se salga del stage.
      function clampToFit(c, half, max) {
        if (half >= max / 2) return max / 2;
        return Math.max(half, Math.min(max - half, c));
      }
      var cxPx = clampToFit(m.cx / 100 * W, g.maxX * k, W);
      var cyPx = clampToFit(m.cy / 100 * H, g.maxY * k, H);

      var trans = "translate(" + cxPx.toFixed(1) + " " + cyPx.toFixed(1) +
        ") rotate(" + ang + ") scale(" + k.toFixed(3) + ")";

      var SVGNS = "http://www.w3.org/2000/svg";
      if (!m.svg) {
        var svg = document.createElementNS(SVGNS, "svg");
        svg.setAttribute("class", "cmpv-mold");
        svg.setAttribute("xmlns", SVGNS);
        // Defs con el clipPath (misma geometría que el contorno).
        var defs = document.createElementNS(SVGNS, "defs");
        var clp = document.createElementNS(SVGNS, "clipPath");
        var clipId = this.id + "-moldshape-" + m.id;
        clp.setAttribute("id", clipId);
        clp.setAttribute("clipPathUnits", "userSpaceOnUse");
        var clipPathEl = document.createElementNS(SVGNS, "path");
        clp.appendChild(clipPathEl);
        defs.appendChild(clp);
        svg.appendChild(defs);
        // Ruta "gorda" transparente: zona de agarre para MOVER el molde.
        var hit = document.createElementNS(SVGNS, "path");
        hit.setAttribute("class", "cmpv-mold__hit");
        svg.appendChild(hit);
        // Ruta visible: contorno (color/ancho = apariencia de divisores).
        var vis = document.createElementNS(SVGNS, "path");
        vis.setAttribute("class", "cmpv-mold__vis");
        vis.setAttribute("fill", "none");
        svg.appendChild(vis);
        // Tirador: esquina inferior-derecha del bbox (escala + rota).
        var handle = document.createElementNS(SVGNS, "circle");
        handle.setAttribute("class", "cmpv-mold__handle");
        svg.appendChild(handle);
        stage.appendChild(svg);

        m.svg = svg;
        m.clipId = clipId;
        m.clipEl = clipPathEl;
        m.hit = hit;
        m.vis = vis;
        m.handle = handle;

        // ---- Drag: mover el molde arrastrando el contorno ----
        // Geometría FRESCA en cada evento (el estado puede cambiar por el
        // slider o por otro drag: nunca usar capturas de la primera llamada).
        var getGeom = function () {
          var st = self._workArea;
          var W = st.clientWidth, H = st.clientHeight;
          var minDim = Math.min(W, H);
          var k = (m.radius / 100 * minDim) / 100;
          var g = self._moldPathData(m.shape);
          // Mismo recorte que el render (clampToFit): el tirador renderizado
          // usa cxPx/cyPx recortados, así el punto de agarre coincide.
          function clampToFit(c, half, max) {
            if (half >= max / 2) return max / 2;
            return Math.max(half, Math.min(max - half, c));
          }
          return {
            W: W, H: H,
            minDim: minDim,
            k: k,
            g: g,
            ang: m.angle,
            cx: clampToFit(m.cx / 100 * W, g.maxX * k, W),
            cy: clampToFit(m.cy / 100 * H, g.maxY * k, H),
          };
        };
        var moving = false;
        var sCx, sCy, sPX, sPY;
        var startMove = function (e) {
          self._selectMold(m.id);   // arrastrar un molde también lo activa
          moving = true;
          e.preventDefault();
          var p = (e.touches && e.touches[0]) ? e.touches[0] : e;
          sCx = m.cx; sCy = m.cy; sPX = p.clientX; sPY = p.clientY;
          self._setIframePointerEvents(false);
        };
        var moveMove = function (e) {
          if (!moving) return;
          var p = (e.touches && e.touches[0]) ? e.touches[0] : e;
          m.cx = Math.max(0, Math.min(100, sCx + (p.clientX - sPX) / stage.clientWidth * 100));
          m.cy = Math.max(0, Math.min(100, sCy + (p.clientY - sPY) / stage.clientHeight * 100));
          self._applyMoldGeometry(m);
        };
        var endMove = function () { if (moving) { moving = false; self._setIframePointerEvents(true); } };
        hit.addEventListener("mousedown", startMove);
        hit.addEventListener("touchstart", startMove, { passive: false });
        window.addEventListener("mousemove", moveMove);
        window.addEventListener("touchmove", moveMove, { passive: false });
        window.addEventListener("mouseup", endMove);
        window.addEventListener("touchend", endMove);

        // ---- Drag: tirador (escala + rotación) ----
        var siz = false;
        var sDist, sK, sAng, sPX0, sPY0;
        var startSize = function (e) {
          self._selectMold(m.id);
          siz = true;
          e.preventDefault();
          e.stopPropagation();
          var p = (e.touches && e.touches[0]) ? e.touches[0] : e;
          var gm = getGeom();
          sPX0 = p.clientX; sPY0 = p.clientY;
          // Referencia estable: distancia del puntero al CENTRO (el centro no
          // se mueve al escalar; el agarre sí, lo que realimentaba el cálculo).
          sDist = Math.hypot(sPX0 - gm.cx, sPY0 - gm.cy) || 1;
          sK = gm.k; sAng = gm.ang;
          self._setIframePointerEvents(false);
        };
        var moveSize = function (e) {
          if (!siz) return;
          var p = (e.touches && e.touches[0]) ? e.touches[0] : e;
          var gm = getGeom();
          // Distancia del puntero al CENTRO: crece/shrink radial y de forma
          // estable al arrastrar hacia fuera/dentro (sin realimentación).
          var dist = Math.hypot(p.clientX - gm.cx, p.clientY - gm.cy) || 1;
          var kNew = sK * (dist / sDist);
          m.radius = Math.max(8, Math.min(60, kNew * 10000 / gm.minDim));
          // Rotación: delta angular del puntero alrededor del CENTRO.
          var a0 = Math.atan2(sPY0 - gm.cy, sPX0 - gm.cx);
          var a1 = Math.atan2(p.clientY - gm.cy, p.clientX - gm.cx);
          m.angle = (sAng + (a1 - a0) * 180 / Math.PI + 360) % 360;
          self._applyMoldGeometry(m);
        };
        var endSize = function () { if (siz) { siz = false; self._setIframePointerEvents(true); } };
        handle.addEventListener("mousedown", startSize);
        handle.addEventListener("touchstart", startSize, { passive: false });
        window.addEventListener("mousemove", moveSize);
        window.addEventListener("touchmove", moveSize, { passive: false });
        window.addEventListener("mouseup", endSize);
        window.addEventListener("touchend", endSize);

        // Redimensionar el stage (ventana) re-cuadra la geometría.
        m.onResize = function () { if (self.mode === "molde") self._applyMoldGeometry(m); };
        window.addEventListener("resize", m.onResize);
        m.cleanups = [
          function () {
            window.removeEventListener("mousemove", moveMove);
            window.removeEventListener("touchmove", moveMove);
            window.removeEventListener("mouseup", endMove);
            window.removeEventListener("touchend", endMove);
            window.removeEventListener("mousemove", moveSize);
            window.removeEventListener("touchmove", moveSize);
            window.removeEventListener("mouseup", endSize);
            window.removeEventListener("touchend", endSize);
            if (m.onResize) window.removeEventListener("resize", m.onResize);
          },
        ];
      }

      // El clipPath recorta la vista top a la figura del molde. Se aplica
      // directamente sobre top.div (ya no hay wrapper: la lupa hace zoom real
      // en el mapa, no escala píxeles, así que no hace falta separar niveles).
      top.div.style.clipPath = "url(#" + m.clipId + ")";
      top.div.style.webkitClipPath = "url(#" + m.clipId + ")";

      // Lupa: zoom REAL en el mapa de la vista top (mayor resolución sin
      // pixelado) centrado en el punto geográfico bajo el centro del molde.
      this._applyMoldZoom(m);

      // Actualiza geometría (posición en px del tirador, con rotación).
      var rad = ang * Math.PI / 180;
      var cos = Math.cos(rad), sin = Math.sin(rad);
      var hx = cxPx + k * (g.gx * cos - g.gy * sin);
      var hy = cyPx + k * (g.gx * sin + g.gy * cos);

      m.svg.setAttribute("viewBox", "0 0 " + W + " " + H);
      m.svg.style.width = W + "px";
      m.svg.style.height = H + "px";
      m.clipEl.setAttribute("d", g.d);
      m.clipEl.setAttribute("transform", trans);
      m.hit.setAttribute("d", g.d);
      m.hit.setAttribute("transform", trans);
      m.vis.setAttribute("d", g.d);
      m.vis.setAttribute("transform", trans);
      m.handle.setAttribute("cx", hx.toFixed(1));
      m.handle.setAttribute("cy", hy.toFixed(1));

      this._applyDivisorStyle();
      this._updateMoldSelection();
    }

    // Lupa del molde con ZOOM REAL: en vez de escalar los píxeles del div (que
    // se ve borroso), hace zoom en el mapa OL/Cesium de la vista top (mayor
    // resolución) centrado en el punto geográfico bajo el centro del molde.
    //
    // Mientras la lupa está activa, la vista top queda marcada con _moldLock
    // para que la sincronización (broadcast / resync / eco cmpv:view) no la
    // realinee con la base ni propague su estado magnificado.
    _applyMoldZoom(m) {
      var top = this.getView(m.topId);
      var base = this.getView(this.moldBaseId);
      if (!top || !base) return;

      var active = (typeof m.zoom === "number" && m.zoom > 1);
      if (!active) {
        // Lupa apagada: liberar la vista y restaurar EXACTAMENTE el encuadre
        // de la base (centro+zoom), en vez de un fit de extent que podría
        // recalcular un zoom distinto según el viewport interno de la vista.
        if (top._moldLock) {
          delete top._moldLock;
          var bc = base.lastView;
          if (bc && typeof bc.lon === "number" && typeof bc.zoom === "number") {
            top._progUpdates += 1;
            try {
              top.iframe.contentWindow.postMessage({
                type: "cmpv:setView", target: top.id,
                lon: bc.lon, lat: bc.lat, zoom: bc.zoom,
                rotation: bc.rotation, heading: bc.heading,
                pitch: bc.pitch, roll: bc.roll,
              }, "*");
            } catch (e) {}
            setTimeout(function () { top._progUpdates = Math.max(0, top._progUpdates - 1); }, 120);
          }
        }
        return;
      }

      // Con la cámara rotada/inclinada la interpolación lineal del centro no es
      // válida (el extent es la caja que envuelve el área girada): se desactiva
      // la lupa para no enfocar una coordenada equivocada.
      if (this._isRotated(base.lastView)) return;

      var ext = base.lastView && base.lastView.extent;
      if (!ext) return;

      var stage = this._workArea;
      if (!stage) return;
      var W = stage.clientWidth, H = stage.clientHeight;
      if (!W || !H) return;

      // Centro del molde en píxeles del stage (origen Y arriba: cy crece hacia
      // abajo, de norte a sur).
      var mx = (m.cx / 100) * W;
      var my = (m.cy / 100) * H;

      // Coordenada geográfica bajo el centro del molde (en la base).
      var moldLon = ext.west + (mx / W) * (ext.east - ext.west);
      var moldLat = ext.north - (my / H) * (ext.north - ext.south);

      // Resolución de la base (grados por px) en cada eje.
      var rBaseLon = (ext.east - ext.west) / W;
      var rBaseLat = (ext.north - ext.south) / H;
      // La lupa amplía la vista top: su resolución es la de la base / m.zoom.
      var rTopLon = rBaseLon / m.zoom;
      var rTopLat = rBaseLat / m.zoom;

      // Desplazamiento (px) del centro del molde respecto al CENTRO del lienzo.
      var dx = mx - W / 2;
      var dy = my - H / 2;

      // Con la lupa la vista top ocupa todo el stage y su cámara centra la zona
      // ampliada en el CENTRO del lienzo. Para que el clip-path del molde (que
      // está descentrado) muestre EXACTAMENTE la zona ampliada bajo el molde, la
      // cámara debe apuntar al punto desplazado tal que:
      //   cameraLon + dx*rTopLon = moldLon  →  cameraLon = moldLon - dx*rTopLon
      //   cameraLat - dy*rTopLat = moldLat  →  cameraLat = moldLat + dy*rTopLat
      var camLon = moldLon - dx * rTopLon;
      var camLat = moldLat + dy * rTopLat;

      // El extent visible de la vista top: el área de la base bajo el molde
      // ampliada m.zoom veces, centrada en la cámara corregida. Se envía como
      // EXTENT (no como centro+zoom) porque así el iframe de destino lo encaja
      // con applyExtent (fit OL / Rectangle Cesium), que SIEMPRE produce el área
      // visible correcta. Un centro+zoom OL→Cesium depende de la conversión
      // zoom↔altitud, que no es biunívoca y desencajaba la lupa cuando la vista
      // top es Cesium 3D.
      var halfW = ((ext.east - ext.west) / 2) / m.zoom;
      var halfH = ((ext.north - ext.south) / 2) / m.zoom;

      // Enviamos SIEMPRE un extent (con independencia del syncMode),
      // conservando la orientación/cámara de la base. No usamos _sendSetView
      // porque en modo "center" ese método omite el extent.
      top._moldLock = true;
      top._progUpdates += 1;
      try {
        var msg = {
          type: "cmpv:setView", target: top.id,
          extent: {
            west: camLon - halfW,
            east: camLon + halfW,
            south: camLat - halfH,
            north: camLat + halfH,
          },
          rotation: base.lastView.rotation,
          heading: base.lastView.heading,
          pitch: base.lastView.pitch,
          roll: base.lastView.roll,
        };
        top.iframe.contentWindow.postMessage(msg, "*");
      } catch (e) {}
      setTimeout(function () { top._progUpdates = Math.max(0, top._progUpdates - 1); }, 120);
    }

    // Re-encuadra la lupa de todos los moldes con zoom activo. Se invoca cuando
    // la base se mueve para que la lupa siga la nueva zona bajo cada molde.
    _updateAllMagnifiers() {
      var self = this;
      this.molds.forEach(function (m) {
        if (typeof m.zoom === "number" && m.zoom > 1) self._applyMoldZoom(m);
      });
    }

    // Cuando el usuario mueve la lupa (vista top de un molde con aumentos),
    // la base debe seguirlo: se calcula el punto geográfico que ahora queda bajo
    // el centro del molde en la vista top y se re-centra la base para que ese
    // mismo punto vuelva a quedar bajo el molde en el mapa base (conservando el
    // nivel de zoom de la base). El eco de la base (line 1663) re-encuadra
    // después todas las lupas vía _updateAllMagnifiers.
    _recenterBaseFromLoupe(top) {
      var base = this.getView(this.moldBaseId);
      if (!base || !top || !top.lastView || !base.lastView) return;
      var ext = top.lastView.extent;
      var bExt = base.lastView.extent;
      if (!ext || !bExt) return;
      var stage = this._workArea;
      if (!stage) return;
      var W = stage.clientWidth, H = stage.clientHeight;
      if (!W || !H) return;
      var mold = null;
      for (var i = 0; i < this.molds.length; i++) {
        if (this.molds[i].topId === top.id && typeof this.molds[i].zoom === "number" && this.molds[i].zoom > 1) {
          mold = this.molds[i]; break;
        }
      }
      if (!mold) return;
      var mx = (mold.cx / 100) * W;
      var my = (mold.cy / 100) * H;
      // Punto geográfico bajo el centro del molde en la vista top (tras el
      // arrastre en la lupa).
      var tpLon = ext.west + (mx / W) * (ext.east - ext.west);
      var tpLat = ext.north - (my / H) * (ext.north - ext.south);
      // Resolución de la base (grados por px).
      var rBaseLon = (bExt.east - bExt.west) / W;
      var rBaseLat = (bExt.north - bExt.south) / H;
      // Centro de la base tal que el punto bajo el molde coincida con el de la
      // lupa: bCtr + (mx - W/2)*rBase = tp.
      var bCtrLon = tpLon - (mx - W / 2) * rBaseLon;
      var bCtrLat = tpLat + (my - H / 2) * rBaseLat;
      var b = base.lastView;
      base._progUpdates += 1;
      try {
        base.iframe.contentWindow.postMessage({
          type: "cmpv:setView", target: base.id,
          lon: bCtrLon, lat: bCtrLat, zoom: (typeof b.zoom === "number") ? b.zoom : undefined,
          rotation: b.rotation, heading: b.heading, pitch: b.pitch, roll: b.roll,
        }, "*");
      } catch (e) {}
      setTimeout(function () { base._progUpdates = Math.max(0, base._progUpdates - 1); }, 120);
    }

    // Suelta los nodos SVG, drags y el clip-path de UN molde (sin tocar la lista).
    _teardownMold(m) {
      if (!m) return;
      if (m.cleanups) {
        m.cleanups.forEach(function (fn) { try { fn(); } catch (e) {} });
        m.cleanups = null;
      }
      var top = this.getView(m.topId);
      // Limpiar clip-path de lupa (ya no hay wrapper ni transform de escala).
      if (top && top.div && m.clipId) {
        top.div.style.clipPath = "";
        top.div.style.webkitClipPath = "";
      }
      // Liberar el bloqueo de lupa: la vista vuelve a participar en la
      // sincronización (la re-alineación con la base la hace _resyncFromActive
      // al final, o el _scheduleResync al cambiar de modo).
      if (top && top._moldLock) {
        delete top._moldLock;
        if (this.sync) this._resyncFromActive();
      }
      if (m.svg && m.svg.parentNode) m.svg.parentNode.removeChild(m.svg);
      m.svg = null;
      m.clipId = null; m.clipEl = null; m.hit = null; m.vis = null; m.handle = null;
      m.onResize = null;
    }

    // Teardown de TODOS los moldes (al resetear el layout / salir del modo).
    _removeMolds() {
      var self = this;
      this.molds.forEach(function (m) { self._teardownMold(m); });
      // Limpia el listener global de seguir puntero.
      if (this._moldFollowFn) {
        var stage = this._workArea;
        if (stage) stage.removeEventListener("mousemove", this._moldFollowFn);
        this._moldFollowFn = null;
      }
    }

    // Elimina un molde de la lista y reconstruye el layout (botón "Quitar").
    _removeMold(m) {
      if (!m || this.molds.length <= 1) return;
      var idx = this.molds.indexOf(m);
      this._teardownMold(m);
      if (idx !== -1) this.molds.splice(idx, 1);
      if (this.moldSelId === m.id) {
        this.moldSelId = this.molds[Math.max(0, idx - 1)].id;
      }
      if (this.mode === "molde") {
        this._layoutMold();
        this._refreshUI();
      }
      this._selectMold(this.moldSelId);
    }

    _layoutMold() {
      this._resetViewDivs();
      var base = this.getView(this.moldBaseId);
      if (!base) return;

      // La vista base ocupa toda la pantalla (se ve FUERA de las figuras);
      // cada molde superpone SU vista recortada por su figura.
      base.div.style.display = "";
      base.div.style.zIndex = "1";
      base.div.classList.add("cmpv-view--overlay");

      var self = this;
      this.molds.forEach(function (m) {
        var top = self.getView(m.topId);
        if (!top) return;

        top.div.style.display = "";
        top.div.style.zIndex = "2";
        top.div.classList.add("cmpv-view--overlay");
        self._applyMoldGeometry(m);
      });

      // ── Seguir puntero: un solo listener en el stage para TODOS los moldes.
      if (!this._moldFollowFn) {
        var stage = this._workArea;
        this._moldFollowFn = function (e) {
          var cur = self._curMold();
          if (!cur || !cur.followPointer) return;
          var rect = stage.getBoundingClientRect();
          cur.cx = Math.max(0, Math.min(100, (e.clientX - rect.left) / rect.width * 100));
          cur.cy = Math.max(0, Math.min(100, (e.clientY - rect.top) / rect.height * 100));
          self._applyMoldGeometry(cur);
        };
        stage.addEventListener("mousemove", this._moldFollowFn);
      }
    }

    // Distribuye las vistas con CSS GRID nativo según this.grid (array de FILAS;
    // cada fila es un array de viewIds = celdas). Soporta grid IRREGULAR: el
    // stage usa un nº de columnas = mínimo común múltiplo de las longitudes de
    // fila, y cada celda ocupa (mcm / nºceldas) columnas con grid-column: span.
    // Así cada fila reparte su ancho entre sus celdas aunque tengan distinto nº.
    _layoutMirror() {
      this._resetViewDivs();
      var self = this;
      var rows = (this.grid || []).filter(function (r) { return r && r.length; });
      if (!rows.length) return;

      // Nº de columnas base del grid = mcm de las longitudes de fila.
      var lengths = rows.map(function (r) { return r.length; });
      var baseCols = lengths.reduce(function (a, b) { return lcm(a, b); }, 1);

      var stage = this._workArea;
      stage.style.display = "grid";
      stage.style.gridTemplateColumns = "repeat(" + baseCols + ", 1fr)";
      stage.style.gridTemplateRows = "repeat(" + rows.length + ", 1fr)";

      rows.forEach(function (row, ri) {
        var span = baseCols / row.length;  // columnas que ocupa cada celda de esta fila
        row.forEach(function (viewId, ci) {
          var v = self.getView(viewId);
          if (!v || !v.div) return;
          v.div.style.display = "";
          v.div.style.position = "";       // el grid gestiona la posición
          v.div.style.inset = "";
          v.div.style.gridRow = (ri + 1) + " / span 1";
          v.div.style.gridColumn = (ci * span + 1) + " / span " + span;
          v.div.style.zIndex = "2";
          v.div.classList.add("cmpv-view--cell");
        });
      });

      this._applyDivisorStyle();
    }

    getHelp() {
      var IDEE = api();
      return {
        title: "Comparación de vistas",
        content: new Promise(function (success) {
          var html =
            "<div><p>Compara varias <strong>vistas</strong> del territorio. Cada vista " +
            "es un mapa independiente y puede estar en <strong>2D</strong> (OpenLayers) o " +
            "<strong>3D</strong> (Cesium), incluso a la vez.</p>" +
            "<ul><li><strong>Crear</strong>: nueva vista con el encuadre actual.</li>" +
            "<li><strong>Cortinilla</strong>: divisor arrastrable entre dos vistas.</li>" +
            "<li><strong>Espejo</strong>: vistas lado a lado sincronizadas.</li>" +
            "<li><strong>Molde</strong>: una o varias figuras (círculo, estrella, patito de goma...) recortan vistas distintas sobre la base.</li>" +
            "<li><strong>Opciones</strong>: renombrar/eliminar vistas y cambiar 2D/3D por vista.</li></ul></div>";
          try { html = IDEE.utils.stringToHtml(html); } catch (e) {}
          success(html);
        }),
      };
    }

    /**
     * Destruccion del item.
     *
     * A diferencia del resto de plugins, este no se registra con
     * map.addPlugin(): es un ITEM de un miPlugin_supraplugin, así que no lo
     * exige la API. Se implementa igualmente porque quitar el item debe soltar
     * de verdad lo que vive FUERA del DOM: los tres oyentes en window
     * ("message" de los iframes, "message" de la ventana espejo y
     * "beforeunload"), el BroadcastChannel de sincronización y su temporizador.
     * Borrar el HTML no los quita, y se quedan escuchando en una vista ya
     * eliminada.
     *
     * La llama miPlugin_supraplugin._teardownDom(true) al desmontar la barra.
     */
    destroy() {
      // Vigilancia de capas del mapa anfitrión y temporizadores de sincronización.
      try { this._desengancharVigilanciaCapasHost(); } catch (e) { /* ignora */ }
      // Oyentes de window.
      if (this._onMessage) {
        try { window.removeEventListener("message", this._onMessage); } catch (e) { /* ignora */ }
        this._onMessage = null;
      }
      if (this._onHostCambioImplClick) {
        try { document.removeEventListener("click", this._onHostCambioImplClick, true); } catch (e) { /* ignora */ }
        this._onHostCambioImplClick = null;
      }
      if (this._onSyncWinMsg) {
        try { window.removeEventListener("message", this._onSyncWinMsg); } catch (e) { /* ignora */ }
        this._onSyncWinMsg = null;
      }
      if (this._onUnload) {
        try { window.removeEventListener("beforeunload", this._onUnload); } catch (e) { /* ignora */ }
        this._onUnload = null;
      }
      // Canal de sincronización y temporizador de saludo.
      if (this._syncChannel) {
        try { this._syncChannel.close(); } catch (e) { /* ignora */ }
        this._syncChannel = null;
      }
      if (this._syncHelloTimer) {
        try { clearTimeout(this._syncHelloTimer); } catch (e) { /* ignora */ }
        this._syncHelloTimer = null;
      }
      // Ventanas espejo abiertas por este item.
      if (this._syncPeerWin && !this._syncPeerWin.closed) {
        try { this._syncPeerWin.close(); } catch (e) { /* ignora */ }
      }
      this._syncPeerWin = null;
      this._remotePending = null;
      this._vistas = null;
      this._root = null;
      // El sidenav vive fuera de la UI que devuelve el supraplugin. Si se
      // montó en el dock lo borra la barra entera al desmontarse, y si cayó en
      // el body (uso sin supraplugin) lo quita esta misma línea; hacer las dos
      // cosas no molesta: quitar un nodo ya desligado es un no-op.
      if (this._nav && this._nav.parentNode) this._nav.parentNode.removeChild(this._nav);
      this._nav = null;
      if (this._focusChip && this._focusChip.parentNode) this._focusChip.parentNode.removeChild(this._focusChip);
      this._focusChip = null;
      // La barra la lleva el comparador, asi que también es suya: se desmonta
      // entera antes de soltar la referencia, o se queda colgando en el host
      // cuando el mapa se destruye (por ejemplo al cambiar 2D/3D).
      if (this._supra) {
        try { this._supra.remove(); } catch (e) { /* ignora */ }
      }
      this._supra = null;
      this._suprasAnidados = [];
      this._panelMapa = null;
      this._controlMapa = null;
      this._botonMapa = null;
    }
  }

  if (typeof window !== "undefined") {
    window.IDEE = window.IDEE || {};
    window.IDEE.plugin = window.IDEE.plugin || {};
    window.IDEE.plugin.miPlugin_comparacionVistas = miPlugin_comparacionVistas;
    window.M = window.M || {};
    window.M.plugin = window.M.plugin || {};
    window.M.plugin.miPlugin_comparacionVistas = miPlugin_comparacionVistas;
    window.miPlugin_comparacionVistas = miPlugin_comparacionVistas;
  }
})();
