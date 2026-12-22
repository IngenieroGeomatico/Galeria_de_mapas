/*
 * maplibreLayer: da soporte 3D a `IDEE.layer.MapLibre`.
 *
 * QUÉ HACE Y POR QUÉ HACE FALTA
 *
 * En 2D la capa la implementa OpenLayers y funciona. En Cesium el bundle deja
 * el módulo de implementación vacío (`6149:()=>{}`), así que el constructor de
 * la fachada lanza siempre:
 *
 *   «La implementación usada no puede crear capas MapLibre»
 *
 * No es que falte registrarla: la fachada del bundle pide la implementación a
 * `n(6149)`, que en la build de Cesium es un stub, y `__webpack_require__` no
 * se expone en la ventana (igual que pasa con MVT, ver ext/MVTLayer). Por eso
 * aquí se sustituye la fachada `IDEE.layer.MapLibre` por una propia que hereda
 * de la MISMA clase base que la del bundle y le pasa una implementación que sí
 * pinta. El visualizador no cambia nada: sigue escribiendo
 * `new IDEE.layer.MapLibre(...)`.
 *
 *
 * CÓMO LO RESUELVE OPENLAYERS (medido en apiidee-1.2.0.ol.min.js)
 *
 * OL no mete las teselas vectoriales en una capa de OL: monta un
 * `maplibregl.Map` propio (MapLibre GL JS va embebido en esa build) dentro de
 * un div absoluto y lo deja sincronizado con la vista en cada frame:
 *
 *   - crea el mapa con `container` = div 100% x 100%, `attributionControl:
 *     false`, `interactive: false` y `trackResize: false`, o sea, sin capturar
 *     eventos ni gestionar su tamaño: los dos los lleva el mapa de fuera;
 *   - en `renderFrame(viewState)` hace
 *       jumpTo({ center: toLonLat(viewState.center), zoom: zoomOL - 1,
 *                bearing: -viewState.rotation })
 *     (el `-1` es porque MapLibre cuenta con teselas de 512 px y OL de 256) y
 *     devuelve el contenedor de MapLibre para que OL lo pinte en su sitio;
 *   - la opacidad de la capa se aplica al canvas (`canvas.style.opacity`);
 *   - `disableBackgroundColor` pone la capa `background` del estilo en
 *     `transparent` (true) o en `#f2f2f2` (false).
 *
 *
 * Y CON EL MAPA EN OTRA PROYECCIÓN
 *
 * MapLibre solo pinta Web Mercator, y la capa de la librería entrega su canvas
 * para que OL lo componga tal cual (el elemento que devuelve `renderFrame`
 * acaba en el div `.ol-layers`). Al cambiar el SRS del mapa
 * (`map.setProjection`) el centro se convierte con `toLonLat`, pero ni la
 * escala ni la forma son las de la vista, así que el contenido se queda en
 * mercator. Medido en Madrid con `setProjection('EPSG:25830')`: el canvas se
 * quedaba a zoom 3,13 con el centro en -9,98 / 59,50, en mitad del Atlántico.
 *
 * Aquí se reproyecta de verdad (ver `pintarReproyectado`). En cada frame, y
 * solo fuera de mercator:
 *
 *   1. Se lleva MapLibre a la vista mercator que CUBRE lo que se ve (centro y
 *      zoom del rectángulo mercator de las cuatro esquinas de la pantalla),
 *      sin rumbo ni inclinación, y se pinta en el acto (`redraw`, el mismo
 *      truco que en Cesium).
 *   2. El canvas de MapLibre se vuelve a pintar en un canvas propio troceado
 *      en una rejilla de 6×6, cada trozo con la transformación afín que lleva
 *      su esquina de pantalla al píxel correspondiente de MapLibre. Mercator,
 *      UTM y las geográficas son proyecciones suaves: dentro de un trozo la
 *      transformación es casi afín y el error se queda por debajo del píxel
 *      (ver `TROZOS_REPROYECCION`).
 *   3. Ese canvas es el que se devuelve a OL, que lo compone como cualquier
 *      otro elemento de capa. El contenedor de MapLibre se cuelga oculto del
 *      nuestro: así tiene tamaño —MapLibre mide su canvas con el contenedor— y
 *      no se ve mercator sin reproyectar por los huecos.
 *
 * Las transformaciones de la rejilla se guardan y solo se recalculan cuando
 * cambia la vista: si lo único que pasa es que llegan teselas nuevas, se
 * repinta con las mismas.
 *
 *
 * LO MISMO, EN CESIUM
 *
 * Cesium no tiene un "renderer de capa" al que devolver un DOM, así que el
 * equivalente es un overlay: el mismo div absoluto, colgado del contenedor del
 * widget de Cesium (encima del canvas del globo y por debajo de la interfaz de
 * la API) y con `pointer-events: none` para que Cesium siga recibiendo el ratón.
 * La vista se sincroniza en `scene.preRender` (antes de que Cesium pinte el
 * frame), no en `postRender`: medido con un vuelo de cámara, la posición de la
 * cámara ya es la definitiva en `preRender`, así que el overlay se actualiza un
 * frame antes. Y se pinta **en el acto** (`map._render()`, ver
 * `pintarMapaLibre_`): MapLibre repinta en su propio `requestAnimationFrame`,
 * que llega después de este `preRender`, así que sin eso el canvas —y con él la
 * textura del drape— va un frame por detrás (medido: 4,5 px de retraso con un
 * desplazamiento de 4 px/frame).
 *
 * Las cuentas no son las de OL (`viewState` no existe aquí) y están medidas:
 *
 *   - CENTRO: intersección del rayo del centro de pantalla con el terreno
 *     (`scene.globe.pick`, con el elipsoide como reserva). En la capa se usa su
 *     longitud/latitud.
 *   - ZOOM: con el campo de vista vertical del frustum de Cesium y la distancia
 *     al centro se obtiene el metro/píxel en el centro:
 *     mpp = 2 · d · tan(fovy / 2) / alto. Es exacto para una cámara perspectiva
 *     y no depende del terreno que toque un rayo lateral (medido: a 50° de
 *     inclinación coincidía con el método anterior y evitaba el salto de escala
 *     que daba el rayo derecho a 70°). Con `78271.51696399994`
 *     (circunferencia / 512) sale el zoom de MapLibre:
 *     zoom = log2(78271.51696399994 · cos(lat) / mpp).
 *   - RUMBO: la dirección de la parte de arriba de la pantalla es el vector
 *     `camera.up` proyectado sobre el plano tangente del centro; su acimut es
 *     el `bearing` de MapLibre. Incluye el alabeo (`roll`) y no necesita un
 *     tercer rayo. Si la proyección es degenerada se usa `camera.heading`.
 *   - INCLINACIÓN: `90 + pitch` de Cesium (nadir -90° = 0 en MapLibre), con el
 *     límite `maxPitch` de MapLibre (85 por defecto en esta implementación).
 *   - CAMPO DE VISTA: se iguala el `fovy` de MapLibre al del frustum de Cesium
 *     (`setVerticalFieldOfView`). Medido a 50° de inclinación: el error máximo
 *     baja de 10 px a 4,8 px; a 80° (pitch 80) baja de 127 px a 31 px.
 *
 * CUÁNTO CUADRA (medido comparando `map.project()` con el punto de terreno bajo
 * cada píxel, `scene.globe.pick`): 0-1 px en vista vertical y 0-5 px con 50° de
 * inclinación, en puntos de hasta 7 km del centro. A inclinaciones muy altas
 * (pitch de MapLibre > 60°) el overlay plano ya no puede reproducir la
 * curvatura del globo: a 70° el error vertical en los bordes llega a ~100 px.
 * Al medir hay que tener en cuenta la ALTURA: los puntos de comparación van
 * sobre el MDT (`globe.getHeight`) y no a altura 0, porque el terreno de Madrid
 * está a ~650 m y esa paralaje sale como un 3,4 % de error de escala si se
 * compara contra el elipsoide.
 *
 * DRAPE SOBRE EL MDT
 *
 * El overlay plano no conoce el relieve: se pinta también sobre el cielo y las
 * lomas no lo tapan. Por eso, cuando la escena lo permite, se añade a la escena
 * un comando de pantalla completa propio (quad) en el pase
 * `TERRAIN_CLASSIFICATION` que pinta el canvas de MapLibre **sobre el terreno
 * visible** y antes de las entidades y capas superpuestas (ver `crearDrape_` y
 * `SHADER_DRAPE`). Para cada píxel:
 *
 *   1. Lee la profundidad del globo y reconstruye la posición del terreno en el
 *      marco de la escena (ECEF en 3D; en los modos planos, ver más abajo).
 *      La textura entra por un uniform propio (`u_globeDepth`) y no por el
 *      automático `czm_globeDepthTexture`: medido, `uniformState.globeDepthTexture`
 *      NO existe durante los primeros ~12 frames (la escena aún no ha hecho la
 *      copia de profundidad) y el sampler automático sin enlazar tumbaba el
 *      render entero ("Rendering has stopped"). Con uniform propio se devuelve
 *      una textura de 1×1 a cero hasta que hay profundidad, y el shader se limita
 *      a no pintar nada esos frames. Además, el `depthTexture` que documenta
 *      Cesium no sirve aquí: en esta build no está enlazado y devuelve 1.0.
 *      La reconstrucción **no** usa `czm_inverseView`: sus tres primeras
 *      columnas (los ejes de la cámara en ECEF) y el vector cámara−origen entran
 *      por uniforms en doble precisión, porque la traslación de esa matriz va en
 *      float32 sobre coordenadas de 6,4e6 m, se lleva ~0,5 m y deja el drape 2 px
 *      desplazado a zoom 18 (con el filtrado LINEAR, además difuminado).
 *   2. Pasa del marco de la escena a mercator por dos caminos, conmutados por
 *      zoom (ver `ZOOM_DRAPE_EXACTO`):
 *      - **Zoom alto (lo normal)**: **sin funciones trascendentes**. Web Mercator
 *        es conforme, así que en el entorno del centro de la vista basta con medir
 *        el desplazamiento en este y norte (producto escalar con los ejes de la
 *        base geodésica del centro) y escalarlo. Las referencias (origen, ejes y
 *        paso de metro a mercator) las calcula `referenciaDrape_` en JavaScript,
 *        en doble precisión, y entran por uniforms. Medido: con la fórmula exacta
 *        en el shader (`atan`/`tan`/`log` y 3 iteraciones de Bowring) los drivers
 *        se desvían ~1e-6 en mercator —unos 40 m— y el drape se va de sitio: el
 *        píxel central de una vista cenital caía 39 m al este y 63 m al norte de
 *        su vertical. Con la linealización el error a 10 km del centro es ~6 m.
 *      - **Zoom bajo (globo entero)**: la linealización deja de valer porque su
 *        error crece con el cuadrado de la distancia. Medido con una rejilla de
 *        pantalla contra `map.project`: 0 px a 900 m y 5 km, 7 px a 300 km, 43 px
 *        a 1.500 km, 235 px a 5.000 km y 853 px a 20.000 km, con la UV saliéndose
 *        del canvas (eso era el "recorte" al mirar el globo). Ahí se usa la
 *        fórmula exacta sobre la mercator **absoluta** (`atan`/`log`), donde la
 *        cuantización de float32 ya no importa porque las entradas de la matriz
 *        también son pequeñas (a zoom 11 el ULP vale 0,03 px, frente a los 4 px de
 *        zoom 18). La mercator X se lleva a la copia del mundo más cercana al
 *        centro, que si no el antimeridiano se va a la copia de al lado.
 *        El corte se pone en zoom 11, donde los dos caminos se equivocan ≤0,7 px
 *        y el salto al conmutar es invisible (medido en el entorno: 60 km → 0 px,
 *        40 km → 0,1 px, 30 km → 0,7 px, 15 km → 0,4 px).
 *   3. La proyecta con la MISMA matriz que usa MapLibre para pintar
 *      (`map.transform.mercatorMatrix`), de donde sale la UV del canvas. Pero la
 *      mercator que se le pasa es la **relativa al centro**: la absoluta (~0,4)
 *      tiene un ULP de 3e-8 en float32 y, multiplicada por los 2,3e8 de esa
 *      matriz, ese último bit vale ~4 px. Medido: con la mercator absoluta el
 *      drape salía a bloques de 4×4 px en una vista cenital; con la relativa (el
 *      clip del centro lo calcula `referenciaDrape_` en doble) la UV avanza
 *      exactamente un texel por píxel, el centro cae en (0,500, 0,500) y el
 *      resultado tiene la misma nitidez que el canvas original.
 *
 * COBERTURA DEL CANVAS
 *
 * El zoom de MapLibre sale de la escala en el centro, pero el canvas solo
 * contiene `alto / (512 · 2^zoom)` de mercator en vertical. Al ver el globo
 * entero la pantalla abarca más: medido a 20.000 km, la UV llegaba al canvas
 * hasta lat 73° y el casquete polar se quedaba sin capa (un borde recto de unos
 * 30 px). `zoomConCobertura_` baja el zoom lo justo para que el canvas cubra el
 * mercator visible (las esquinas son las que más latitud piden) y nunca más de
 * `MAX_NIVELES_COBERTURA`. La correspondencia no cambia —la UV sale de la matriz
 * con la que MapLibre ha pintado—, solo se pierde resolución: 1,73 → 0,35 a
 * 20.000 km, 1,73 → 0,73 a 10.000 km, 3,72 → 3,16 a 5.000 km, y nada por debajo
 * de 2.000 km. Medido con la misma rejilla: de 6/68 puntos fuera a 20.000 km y
 * 22/209 a 5.000 km, a **0** en todas las alturas, con error ≤0,1 px.
 *
 * Con eso el contenido cae en su coordenada (no en su píxel): el cielo y lo que
 * tapa una loma desaparecen solos, y a 70° de inclinación ya no hay error de
 * curvatura porque la posición en pantalla la pone el terreno de Cesium. Medido:
 * la matriz reproduce `map.project` con 0 px de error (0°, 60° y 75° con rumbo),
 * y la posición reconstruida coincide con `globe.pick` (32.052 m frente a
 * 32.052 m; latitud geodésica 40,42491° frente a 40,42462°). El canvas se sube
 * a una textura de Cesium por frame: 0,29 ms de media a 1280x649.
 *
 * Se apaga con `vendorOptions.mapLibreOptions.drape: false` o cuando la escena no
 * lo permite (WebGL1 sin `depthTexture`, sin `createViewportQuadCommand`...); en
 * ese caso se queda el overlay plano de siempre. También se apaga en caliente
 * cuando la vista no es representable en 2D (`drapeUtilizable_`): zoom por
 * encima del `maxZoom` de MapLibre (a pie de calle el canvas se queda corto) o
 * inclinación de MapLibre por encima de `MAX_INCLINACION_DRAPE` (casi horizonte, donde la
 * proyección 2D estira el contenido). Mientras no hay profundidad de globo real
 * el div sigue visible, así que el cambio de una representación a otra no deja
 * hueco.
 *
 * MODOS PLANOS DE CESIUM (COLUMBUS_VIEW / SCENE2D)
 *
 * Al elegir EPSG:3857 el selector de S.C.R. deja la escena en COLUMBUS_VIEW
 * (modo 1), que no va en ECEF: Cesium pinta el plano de `scene.mapProjection`,
 * medido una plate carrée escalada por el radio del elipsoide, con el mundo en
 * (altura, λ·R, φ·R) —el plano está en x = 0 y sus coordenadas son (y, z)—.
 * Medido: `mapProjection.project(-3,55°, 40,61°)` = (-395.184, 4.520.685, 0) y
 * la cámara en (32.704, -413.064, 4.500.049).
 *
 * El drape funciona igual: la reconstrucción de la profundidad no cambia (la
 * copia de profundidad del globo existe también ahí, medido 1280×649) y solo hay
 * que convertir el punto a mercator en ese marco. `referenciaDrape_` pone el
 * origen y los ejes en el plano (`este = (0,1,0)`, `norte = (0,0,1)`) y el paso a
 * mercator en `1/(2π·R)` y `−1/(2π·R·cos φ)`; el camino exacto del shader lee el
 * punto como (altura, λ·R, φ·R) y saca λ y φ dividiendo por R (`u_plano` y
 * `u_radProy`). El canvas se pinta con la misma vista en perspectiva que el
 * overlay (`vistaDesdeCamaraPlana_`), de modo que abarca justo la pantalla y la
 * capa sale a la misma escala que en 3D; el muestreo por mercator sigue siendo
 * exacto porque la UV sale de la matriz de MapLibre para cada punto del terreno.
 * Con la cámara inclinada la capa sigue el relieve y se recorta con él, como en
 * 3D.
 *
 * Queda el overlay plano como reserva (`vistaDesdeCamaraPlana_` +
 * `aplicarTransformacionPlana_`), para cuando el drape no está disponible
 * (WebGL1 sin `depthTexture`, comando del drape que no se pudo montar, zoom por
 * encima del máximo de MapLibre o una proyección que no es plate carrée). Ahí sí hay que
 * compensar que MapLibre pinta Mercator y el plano es una plate carrée: el
 * lienzo se recoloca con una homografía por frame, y como la homografía lleva la
 * pantalla a un cuadrilátero del lienzo, el contenedor se agranda un 30 %
 * alrededor del centro (`ajustarTamanoOverlay_`). Sin eso, en Madrid la capa
 * sale un 31 % más estrecha que la base de Cesium.
 *
 * Lo que no hace: no atiende clics (`interactive: false`, igual que en OL); como
 * el div no captura el ratón, Cesium sigue recibiendo todo.
 *
 * La librería no viene en la build de Cesium (medido: allí solo queda el
 * nombre de la clase `maplibregl-canvas` en el helper de impresión), así que se
 * trae de jsDelivr bajo demanda, como el resto de dependencias del proyecto.
 */

(function () {
  'use strict';

  var VERSION = '1.0.0';

  /* ------------------------------------------------------------------ *
   * La librería
   * ------------------------------------------------------------------ */

  const VERSION_MAPLIBRE = '5.24.0';
  const URL_MAPLIBRE_JS = 'https://cdn.jsdelivr.net/npm/maplibre-gl@' + VERSION_MAPLIBRE + '/dist/maplibre-gl.js';
  const URL_MAPLIBRE_CSS = 'https://cdn.jsdelivr.net/npm/maplibre-gl@' + VERSION_MAPLIBRE + '/dist/maplibre-gl.css';

  let promesaMaplibre = null;

  /**
   * Deja MapLibre GL JS disponible en `window.maplibregl`, cargándolo la
   * primera vez. La promesa se comparte entre todas las capas.
   * @returns {Promise<Object>} El namespace `maplibregl`.
   */
  function cargarMaplibre() {
    if (promesaMaplibre) return promesaMaplibre;

    promesaMaplibre = new Promise((resolve, reject) => {
      if (window.maplibregl) {
        resolve(window.maplibregl);
        return;
      }

      if (!document.querySelector('link[data-maplibre-gl]')) {
        const enlace = document.createElement('link');
        enlace.rel = 'stylesheet';
        enlace.href = URL_MAPLIBRE_CSS;
        enlace.setAttribute('data-maplibre-gl', VERSION_MAPLIBRE);
        (document.head || document.documentElement).appendChild(enlace);
      }

      const script = document.createElement('script');
      script.src = URL_MAPLIBRE_JS;
      script.async = true;
      script.onload = () => {
        if (window.maplibregl) resolve(window.maplibregl);
        else reject(new Error('maplibre-gl no ha dejado window.maplibregl'));
      };
      script.onerror = () => reject(new Error('no se pudo cargar ' + URL_MAPLIBRE_JS));
      (document.head || document.documentElement).appendChild(script);
    });

    // Si falla (sin red, CDN caído...) se permite reintentar en la siguiente capa.
    promesaMaplibre.catch(() => { promesaMaplibre = null; });
    return promesaMaplibre;
  }

  /* ------------------------------------------------------------------ *
   * Constantes de la sincronización
   * ------------------------------------------------------------------ */

  // Metros por píxel a zoom 0 y ecuador con teselas de 512 px:
  // 40075016.685578488 / 512. Es la misma constante que usa MapLibre.
  const METROS_POR_PIXEL_ZOOM_0 = 78271.51696399994;

  // Separación (px) de los dos rayos al elipsoide con los que se mide la escala
  // cuando el frustum de Cesium no expone un campo de vista vertical.
  const PIXELES_MEDIDA = 100;

  // Tolerancias para no llamar a `jumpTo` si la cámara no se ha movido.
  const EPS_POSICION = 1e-3;     // metros
  const EPS_ANGULO = 1e-6;       // radianes
  const EPS_FOV = 0.01;          // grados
  const EPS_GRADOS = 0.01;       // grados (rumbo e inclinación)

  // Tope de MapLibre: por encima de 85° su proyección deja de ser utilizable.
  // Cesium puede inclinarse más, pero el overlay plano no.
  const MAX_PITCH_MAPLIBRE = 85;

  // Inclinación mínima (radianes) que se supone a la cámara plana. `pitch` mide
  // el ángulo con el horizonte, así que cerca de 0 el rayo central sale casi
  // paralelo al plano y su corte se va al infinito (y `sin β` a cero): se acota
  // en 5°, que es justo el máximo de MapLibre (85° desde la vertical).
  const MIN_BETA_PLANO = 5 * Math.PI / 180;

  // Frames que se reintenta el centro de la vista cuando `globe.pick` todavía
  // no devuelve terreno (justo después de un salto de cámara las teselas aún
  // están cargando). Medido: sin reintento la vista se queda congelada en el
  // zoom anterior para siempre, porque la cámara ya no vuelve a cambiar.
  const REINTENTOS_SUELO = 90;

  // Por encima de esta inclinación (grados de MapLibre, 0 = vertical) el drape
  // deja de ser fiable: la proyección 2D no puede seguir la perspectiva del
  // globo y el contenido sale estirado. Medido: a 78° se ve una mancha.
  const MAX_INCLINACION_DRAPE = 76;

  // Zoom por debajo del cual el drape usa la mercator exacta en vez de la
  // linealización local. La linealización es lineal en la longitud (exacta) y de
  // primer orden en la latitud: su error crece con el cuadrado de la distancia.
  // Medido (error máximo de la UV contra `map.project` en una rejilla de
  // pantalla): 0 px a 900 m y 5 km, 7 px a 300 km, 43 px a 1.500 km, 235 px a
  // 5.000 km y 853 px a 20.000 km —y a esas alturas la UV se sale del canvas, que
  // es el recorte que se veía al mirar el globo entero—. El corte se pone en el
  // zoom 11 (unos 50 km de altura con este frustum), donde los dos caminos se
  // equivocan ≤0,2 px y el salto al conmutar es invisible.
  const ZOOM_DRAPE_EXACTO = 11;

  // Margen del contenedor de MapLibre en los modos planos. El estiramiento del
  // plano es una matriz que no deja el rectángulo del contenedor sobre sí mismo:
  // con la vista girada, la pantalla se sale por las esquinas y se ve la base de
  // Cesium por debajo. Medido (1280x649): hace falta agrandar un 15 % a rumbo 30°
  // con el factor de Madrid y un 31 % al llegar a 60° de latitud; 1,3 cubre el
  // rango normal pagando 1,7 veces más píxeles de MapLibre solo en el plano.
  const MARGEN_OVERLAY_PLANO = 1.3;

  // Latitud límite de Web Mercator (la proyección no llega a los polos) y tope
  // de niveles de zoom que se permite bajar al ajustar la cobertura.
  const MAX_LAT_MERCATOR = 85;
  const MAX_NIVELES_COBERTURA = 2;

  /* ------------------------------------------------------------------ *
   * Shader del drape
   *
   * Toma la profundidad del globo, reconstruye el punto de terreno de cada
   * píxel y muestrea el canvas de MapLibre por la coordenada de ese punto.
   * Las tres piezas están medidas contra la build real (ver cabecera).
   * ------------------------------------------------------------------ */

  const SHADER_DRAPE = [
    // No se lee `colorTexture`: el drape se dibuja como un comando propio en el
    // pase TERRAIN_CLASSIFICATION (después del globo y antes de las entidades y
    // capas superpuestas) y se mezcla con el color ya pintado por blending.
    'uniform sampler2D u_overlay;',
    'uniform sampler2D u_globeDepth;',
    'uniform mat4 u_mapMatrix;',
    'uniform float u_opacity;',
    // Paso del ojo al mundo sin `czm_inverseView`: sus tres primeras columnas
    // (los ejes de la cámara en ECEF) y el vector cámara - origen, todo en
    // doble precisión desde JavaScript. Medido: la traslación de
    // `czm_inverseView` es float32 sobre coordenadas de 6,4e6 m, se lleva
    // ~0,5 m de error y deja el drape 2 px desplazado (y difuminado por el
    // filtrado LINEAR) en una vista de zoom 18.
    'uniform vec3 u_derecha;',
    'uniform vec3 u_arriba;',
    'uniform vec3 u_atras;',
    'uniform vec3 u_desdeOrigen;',
    // Referencia de proyección del centro de la vista, calculada en CPU en
    // doble precisión: ejes este/norte y escalas a mercator.
    'uniform vec3 u_este;',
    'uniform vec3 u_norte;',
    'uniform vec2 u_escala;',
    // Clip del centro de la vista (matriz de MapLibre por su mercator), en
    // JavaScript y en doble: la mercator normalizada (~0,4) tiene un ULP de
    // 3e-8 en float32 y, con los 2,3e8 de la matriz, ese último bit vale ~4 px.
    'uniform vec4 u_clipCentro;',
    // Camino exacto (zoom bajo): centro de la vista en el marco de la escena
    // (ECEF o el plano), mercator X del centro (para elegir la copia del mundo)
    // y conmutador.
    'uniform vec3 u_origen;',
    'uniform float u_mercCentroX;',
    'uniform float u_global;',
    // Marco de la escena plana (COLUMBUS_VIEW / SCENE2D): allí el mundo no va
    // en ECEF sino en (altura, λ·R, φ·R), con R el radio de la proyección.
    // `u_plano` conmuta la conversión a mercator y `u_radProy` lleva R.
    'uniform float u_plano;',
    'uniform float u_radProy;',
    'in vec2 v_textureCoordinates;',
    '',
    'void main() {',
    '  // 1. Punto de terreno bajo este píxel. La profundidad del globo solo existe',
    '  // donde hay terreno: el cielo y el fondo se dejan como estaban.',
    '  vec2 uvPantalla = gl_FragCoord.xy / czm_viewport.zw;',
    '  float profundidad = czm_unpackDepth(texture(u_globeDepth, uvPantalla));',
    '  if (profundidad <= 0.0 || profundidad >= 1.0) {',
    '    discard;',
    '  }',
    '  vec4 ojo = czm_windowToEyeCoordinates(gl_FragCoord.xy, profundidad);',
    '  // Vector cámara -> terreno: los ejes del ojo son unitarios y el vector es',
    '  // pequeño (~1e3 m), así que float32 aquí no pierde precisión utilizable.',
    '  vec3 relativo = ojo.xyz / ojo.w;',
    '  vec3 delta = u_derecha * relativo.x + u_arriba * relativo.y',
    '             + u_atras * relativo.z + u_desdeOrigen;',
    '',
    '  // 2. Mercator del punto, por dos caminos.',
    '  //',
    '  //  - Zoom alto (lo normal): SIN funciones trascendentes. La proyección es',
    '  //    conforme, así que en el entorno del centro basta con desplazar en',
    '  //    este/norte y escalar. Medido: calcularlo aquí con atan/tan/log (aunque',
    '  //    sea la fórmula exacta) se desvía ~1e-6 en mercator (unos 40 m) por la',
    '  //    precisión de los drivers, y el drape se va de sitio. Las referencias',
    '  //    vienen de `referenciaDrape_`, calculadas en JavaScript con doble.',
    '  //  - Zoom bajo (globo entero): fórmula exacta sobre la mercator ABSOLUTA.',
    '  //    Ahí la linealización ya no vale (medido: 7 px a 300 km, 43 px a',
    '  //    1.500 km, 853 px a 20.000 km, con la UV saliéndose del canvas), y la',
    '  //    cuantización de la mercator normalizada en float32 deja de importar',
    '  //    porque las entradas de la matriz también son pequeñas (a zoom 11 el ULP',
    '  //    vale 0,03 px, frente a los 4 px de zoom 18).',
    '  vec4 clip;',
    '  if (u_global > 0.5) {',
    '    vec3 p = delta + u_origen;',
    '    float mercX;',
    '    float mercY;',
    '    if (u_plano > 0.5) {',
    '      // Escena plana: p = (altura, λ·R, φ·R) y la escena pinta una plate',
    '      // carrée, así que la mercator sale directa de p.y y p.z.',
    '      float tanPhiPlano = tan(p.z / u_radProy);',
    '      mercY = 0.5 - log(tanPhiPlano + sqrt(tanPhiPlano * tanPhiPlano + 1.0)) / (2.0 * czm_pi);',
    '      mercX = (p.y / u_radProy + czm_pi) / (2.0 * czm_pi);',
    '    } else {',
    '      float rho = sqrt(p.x * p.x + p.y * p.y);',
    '      float tanPhi = p.z / ((1.0 - 0.00669437999014) * rho);',
    '      mercY = 0.5 - log(tanPhi + sqrt(tanPhi * tanPhi + 1.0)) / (2.0 * czm_pi);',
    '      mercX = (atan(p.y, p.x) + czm_pi) / (2.0 * czm_pi);',
    '    }',
    '    // Copia del mundo más cercana al centro: sin esto, al cruzar el',
    '    // antimeridiano el punto se va a la copia de al lado y no se pinta.',
    '    mercX += floor(u_mercCentroX - mercX + 0.5);',
    '    clip = u_mapMatrix * vec4(mercX, mercY, 0.0, 1.0);',
    '  } else {',
    '    vec2 mercRel = vec2(dot(delta, u_este) * u_escala.x,',
    '                        dot(delta, u_norte) * u_escala.y);',
    '    // El centro se resta en JavaScript y en doble (`u_clipCentro`): quedarse',
    '    // con la mercator normalizada no vale, porque su ULP en float32',
    '    // (3e-8 sobre ~0,4) multiplicado por los 2,3e8 de la matriz son ~4 px.',
    '    clip = u_mapMatrix * vec4(mercRel, 0.0, 0.0) + u_clipCentro;',
    '  }',
    '  if (clip.w <= 0.0) {',
    '    discard;',
    '  }',
    // Medido: Cesium sube el canvas SIN voltear la Y (el texel v=0 es la fila
    // inferior del canvas), así que esta UV es ya la de la textura y no se toca.
    '  vec2 uv = clip.xy / clip.w * 0.5 + 0.5;',
    '  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {',
    '    discard;',
    '  }',
    '',
    '  // Medido: el canvas de MapLibre tiene el alfa premultiplicado, pero al',
    '  // subirlo a la textura con UNPACK_PREMULTIPLY_ALPHA_WEBGL=false el',
    '  // navegador lo entrega sin premultiplicar, así que se premultiplica aquí.',
    '  vec4 capa = texture(u_overlay, uv);',
    '  float alfa = capa.a * u_opacity;',
    '  // Salida premultiplicada: el blending ONE / ONE_MINUS_SRC_ALPHA la compone',
    '  // sobre el globo sin tocar las entidades, que se pintan en pases posteriores.',
    '  out_FragColor = vec4(capa.rgb * alfa, alfa);',
    '}'
  ].join('\n');

  /* ------------------------------------------------------------------ *
   * La implementación
   *
   * Hereda de la implementación base de Cesium (la de la que cuelga
   * `IDEE.impl.layer.Vector`), que es la que trae el contrato de capa:
   * `setVisible`, `setOpacity`, `destroy`, el emisor de eventos, etc.
   * ------------------------------------------------------------------ */

  /**
   * @param {Function} BaseImpl Implementación base de Cesium.
   * @returns {Function} Clase de implementación de la capa MapLibre.
   */
  function crearImplementacion(BaseImpl) {
    return class MapLibreImplCesium extends BaseImpl {
      constructor(parameters, options, vendorOptions) {
        super(options || {}, vendorOptions || {});

        const p = parameters || {};
        const o = options || {};

        this.url = p.url;
        this.maplibrestyle = p.maplibrestyle;
        this.estilo = leerEstilo(p.style);
        this.extract = p.extract === undefined ? true : p.extract;
        this.template = p.template;
        this.projection_ = p.projection || 'EPSG:3857';
        this.disableBackgroundColor = o.disableBackgroundColor !== undefined
          ? o.disableBackgroundColor
          : p.disableBackgroundColor;

        // La API llama `visible` al parámetro de la capa; la base de Cesium mira
        // `visibility`. Se respetan los dos.
        if (p.visible === false || o.visible === false) this.visibility = false;

        this.overlay_ = null;
        this.mapLibre_ = null;
        this.viewer_ = null;
        this.escuchaRender_ = null;
        this.camaraPrevia_ = null;
        this.fovyPrevio_ = null;
        this.ultimaVista_ = null;
        this.sinSuelo_ = false;
        this.sueloEsTerreno_ = false;
        this.reintentosSuelo_ = 0;

        // Drape sobre el MDT (ver `crearDrape_`).
        this.drape_ = null;
        this.drapeSucia_ = true;
        this.drapeError_ = false;
        this.drapeListo_ = false;
        this.temporizadorDrape_ = null;

        // Transformación del overlay en los modos planos (ver
        // `aplicarTransformacionPlana_`). Vacía en 3D.
        this.matrizPlana_ = '';
        // Tamaño del contenedor de MapLibre (en el plano va con margen).
        this.anchoOverlay_ = 0;
        this.altoOverlay_ = 0;
      }

      // ── Ciclo de vida ────────────────────────────────────────────────────

      addTo(map) {
        this.map = map;
        cargarMaplibre()
          .then(() => this.crearMapa_())
          .catch((e) => console.error('maplibreLayer: no se pudo crear la capa', e));
      }

      destroy() {
        if (this.escuchaRender_) {
          try { this.escuchaRender_(); } catch (e) { /* defensivo */ }
          this.escuchaRender_ = null;
        }
        this.destruirDrape_();
        if (this.temporizadorDrape_) {
          clearTimeout(this.temporizadorDrape_);
          this.temporizadorDrape_ = null;
        }
        if (this.mapLibre_) {
          try { this.mapLibre_.remove(); } catch (e) { /* defensivo */ }
          this.mapLibre_ = null;
        }
        if (this.overlay_ && this.overlay_.parentNode) {
          this.overlay_.parentNode.removeChild(this.overlay_);
        }
        this.overlay_ = null;
        this.viewer_ = null;
        this.camaraPrevia_ = null;
        this.fovyPrevio_ = null;
        this.ultimaVista_ = null;
        this.sinSuelo_ = false;
        this.sueloEsTerreno_ = false;
        this.reintentosSuelo_ = 0;
        this.drapeSucia_ = true;
        this.drapeError_ = false;
        this.matrizPlana_ = '';
        this.anchoOverlay_ = 0;
        this.altoOverlay_ = 0;
        this.map = null;
      }

      // ── Construcción del overlay ─────────────────────────────────────────

      /**
       * Crea el div y el mapa de MapLibre. Es async porque la librería se carga
       * bajo demanda; cuando llega aquí ya está en `window.maplibregl`.
       */
      crearMapa_() {
        if (this.mapLibre_ || !this.map) return;

        const viewer = this.map.getMapImpl();
        if (!viewer || !viewer.cesiumWidget || !viewer.cesiumWidget.container) {
          console.warn('maplibreLayer: el mapa no es Cesium, no se crea el overlay');
          return;
        }
        this.viewer_ = viewer;

        // Antes de crear nada se comprueba que hay estilo: sin él, MapLibre
        // lanza. Se hace aquí para no dejar un div colgado si falta.
        const estilo = this.estiloMapaLibre_();
        if (!estilo) {
          console.warn('maplibreLayer: la capa no tiene estilo (url, maplibrestyle o vendorOptions.mapLibreOptions.style)');
          return;
        }

        // El overlay va dentro del contenedor del widget (encima del canvas del
        // globo, debajo de `.m-areas`, que cuelga del contenedor del mapa) y no
        // captura el ratón: Cesium tiene que seguir recibiendo clics, rueda y
        // arrastre.
        const div = document.createElement('div');
        div.className = 'm-maplibre-cesium';
        div.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;'
          + 'pointer-events:none;z-index:2;';
        viewer.cesiumWidget.container.appendChild(div);
        this.overlay_ = div;

        this.mapLibre_ = new window.maplibregl.Map(this.opcionesMapaLibre_(estilo));
        this.mapLibre_.on('style.load', () => this.aplicarFondo_());
        // Cada vez que MapLibre vuelve a pintar hay que resubir su canvas a la
        // textura del drape (la primera vez y en cada frame de movimiento).
        this.mapLibre_.on('render', () => { this.drapeSucia_ = true; });

        // Sincronización con la cámara. `preRender` se dispara en cada frame,
        // antes de que Cesium pinte, y la cámara ya está actualizada (medido:
        // mismo position/heading/pitch en preRender y postRender). El trabajo
        // pesado solo se hace cuando la cámara ha cambiado. El drape va después
        // para que use la vista ya sincronizada de este frame.
        this.escuchaRender_ = viewer.scene.preRender.addEventListener(() => {
          this.sincronizar_();
          this.pintarMapaLibre_();
          this.actualizarDrape_();
        });

        // La primitiva del drape se añade FUERA del render: medido, añadir el
        // comando en `preRender` deja el frame a medio montar y revienta en
        // `_setUniforms` (el sampler automático del globo todavía no está enlazado).
        this.programarDrape_();

        this.setOpacity(this.opacity_);
        this.setVisible(this.visibility === undefined ? true : this.visibility);
      }

      /**
       * Estilo de la capa: el de `vendorOptions.mapLibreOptions` si lo trae, si no
       * la URL, el estilo ya resuelto (`maplibrestyle`) o el estilo serializado
       * que la API usa en los enlaces compartidos. Igual que en 2D.
       * @returns {string|Object|undefined}
       */
      estiloMapaLibre_() {
        const vendor = (this.vendorOptions_ && this.vendorOptions_.mapLibreOptions) || {};
        return vendor.style || this.url || this.maplibrestyle || this.estilo;
      }

      /**
       * Opciones del `maplibregl.Map`.
       * @param {string|Object} estilo Estilo ya resuelto.
       * @returns {Object}
       */
      opcionesMapaLibre_(estilo) {
        const vendor = Object.assign({}, (this.vendorOptions_ && this.vendorOptions_.mapLibreOptions) || {});
        // `drape` es una opción nuestra, no de MapLibre.
        delete vendor.drape;
        const opciones = Object.assign({}, vendor, {
          container: this.overlay_,
          style: estilo,
          interactive: false,
          attributionControl: false,
          trackResize: false
        });
        // El overlay tiene que poder inclinarse todo lo que Cesium. MapLibre
        // se queda en 60° por defecto y ahí se pierden las inclinaciones
        // fuertes; 85 es su máximo.
        if (opciones.maxPitch === undefined) opciones.maxPitch = MAX_PITCH_MAPLIBRE;
        if (opciones.minPitch === undefined) opciones.minPitch = 0;
        // Para subir el canvas a una textura de Cesium hace falta que el buffer
        // no se descarte al terminar el frame. MapLibre 5 lo expone en
        // `canvasContextAttributes` (medido: se fusiona con sus valores por
        // defecto; la clave antigua de nivel superior ya no se usa).
        if (this.drapeHabilitado_()) {
          opciones.canvasContextAttributes = Object.assign(
            {},
            vendor.canvasContextAttributes,
            { preserveDrawingBuffer: true }
          );
        }
        return opciones;
      }

      // ── Sincronización con la cámara de Cesium ───────────────────────────

      /**
       * Da al contenedor de MapLibre el tamaño de la escena o, en los modos
       * planos, uno mayor.
       *
       * La homografía del plano (`aplicarTransformacionPlana_`) lleva el
       * lienzo a la pantalla y, al no ser una semejanza, la preimagen de la
       * pantalla es un cuadrilátero del lienzo, no el rectángulo entero: con la
       * vista girada se sale por las esquinas y asoma la base de Cesium (medido
       * a rumbo 30°: una cuña de ~47 px). Se agranda alrededor del centro, que
       * sigue siendo el centro de la vista, y el cuadrilátero queda dentro.
       *
       * No cambia la escala: el zoom de MapLibre se mide contra el canvas de
       * Cesium (`ancho`/`alto`), no contra este contenedor; solo se pinta más
       * área de la que se ve.
       * @param {number} ancho Ancho del canvas de Cesium en píxeles CSS.
       * @param {number} alto Alto del canvas de Cesium en píxeles CSS.
       * @param {boolean} plana Si la escena es un modo plano de Cesium.
       */
      ajustarTamanoOverlay_(ancho, alto, plana) {
        const div = this.overlay_;
        if (!div) return;
        const factor = plana ? MARGEN_OVERLAY_PLANO : 1;
        const w = Math.round(ancho * factor);
        const h = Math.round(alto * factor);
        if (w === this.anchoOverlay_ && h === this.altoOverlay_) return;
        this.anchoOverlay_ = w;
        this.altoOverlay_ = h;
        div.style.width = w + 'px';
        div.style.height = h + 'px';
        div.style.left = Math.round((w - ancho) / -2) + 'px';
        div.style.top = Math.round((h - alto) / -2) + 'px';
      }

      /**
       * Ajusta el mapa de MapLibre a la vista de Cesium.
       * @param {boolean} [forzar] Si es true no se comprueba si la cámara cambió.
       */
      sincronizar_(forzar) {
        const map = this.mapLibre_;
        const viewer = this.viewer_;
        if (!map || !viewer) return;
        if (this.visibility === false) return;

        const lienzo = viewer.canvas;
        const ancho = lienzo.clientWidth;
        const alto = lienzo.clientHeight;
        if (!ancho || !alto) return;

        // En los modos planos, el contenedor se agranda para que el
        // cuadrilátero que ocupa la pantalla en el lienzo siga cabiendo; en el
        // drape hace el mismo papel: el lienzo cubre un 30 % más que la pantalla
        // a la misma escala, y así ningún punto de terreno cae fuera de él.
        const plana = this.vistaPlana_(viewer);
        const overlay = plana && !this.usaDrape_();
        const anchoPrevio = this.anchoOverlay_;
        const altoPrevio = this.altoOverlay_;
        this.ajustarTamanoOverlay_(ancho, alto, plana);
        const tamCambio = anchoPrevio !== this.anchoOverlay_
          || altoPrevio !== this.altoOverlay_;

        // MapLibre no gestiona su tamaño (`trackResize: false`), así que se le
        // avisa cuando cambia (redimensionar la ventana o el modo de escena).
        const lienzoLibre = map.getCanvas();
        const anchoOverlay = this.anchoOverlay_ || ancho;
        const altoOverlay = this.altoOverlay_ || alto;
        if (lienzoLibre.clientWidth !== anchoOverlay || lienzoLibre.clientHeight !== altoOverlay) {
          map.resize();
          this.pintarSincrono_ = true;
        }

        const camara = viewer.camera;

        // El campo de vista de Cesium cambia al redimensionar (su frustum es
        // horizontal). MapLibre usa un FOV vertical propio; si no se igualan,
        // el overlay se separa del terreno al inclinar. Medido a 50°: el error
        // máximo pasa de 10 px a 4,8 px.
        const fovy = this.campoVistaVertical_(camara);
        const fovyCambio = fovy !== null
          && (this.fovyPrevio_ === null || Math.abs(fovy - this.fovyPrevio_) > EPS_FOV);
        if (fovyCambio) {
          try {
            if (typeof map.setVerticalFieldOfView === 'function') {
              map.setVerticalFieldOfView(fovy);
            }
          } catch (e) { /* MapLibre se queda con su FOV */ }
          this.fovyPrevio_ = fovy;
        }

        const posicion = camara.position;
        const previa = this.camaraPrevia_;
        const cambiaCamara = !previa || fovyCambio
          || Math.abs(posicion.x - previa.x) >= EPS_POSICION
          || Math.abs(posicion.y - previa.y) >= EPS_POSICION
          || Math.abs(posicion.z - previa.z) >= EPS_POSICION
          || Math.abs(camara.heading - previa.heading) >= EPS_ANGULO
          || Math.abs(camara.pitch - previa.pitch) >= EPS_ANGULO
          || Math.abs(camara.roll - previa.roll) >= EPS_ANGULO;

        // Si la última sincronización no encontró suelo se reintenta unos
        // frames aunque la cámara ya no se mueva: el terreno puede estar
        // cargando y, sin esto, el overlay se queda con el zoom anterior.
        const pendienteSuelo = this.sinSuelo_ === true
          && (this.reintentosSuelo_ || 0) < REINTENTOS_SUELO;
        if (!forzar && !cambiaCamara && !pendienteSuelo && !tamCambio) return;

        this.camaraPrevia_ = {
          x: posicion.x,
          y: posicion.y,
          z: posicion.z,
          heading: camara.heading,
          pitch: camara.pitch,
          roll: camara.roll
        };
        this.reintentosSuelo_ = cambiaCamara ? 0 : (this.reintentosSuelo_ || 0) + 1;

        // En los modos planos (COLUMBUS_VIEW / SCENE2D) la cámara no se traduce
        // igual: no hay globo que cortar y el plano va en la proyección de la
        // escena. La vista en perspectiva es la misma para el drape y para el div
        // (`vistaDesdeCamaraPlana_`); lo único que cambia es quién pinta el
        // lienzo (el drape o el div) y que con drape no se recoloca con la
        // homografía.
        const vista = plana
          ? this.vistaDesdeCamaraPlana_(viewer, ancho, alto)
          : this.vistaDesdeCamara_(viewer, ancho, alto);
        if (!plana && !this.sinSuelo_) this.reintentosSuelo_ = 0;
        if (!vista
          || !Number.isFinite(vista.lon)
          || !Number.isFinite(vista.lat)
          || !Number.isFinite(vista.zoom)) return;

        const ultima = this.ultimaVista_;
        if (!forzar && !tamCambio && ultima
          && Math.abs(vista.lon - ultima.lon) < 1e-9
          && Math.abs(vista.lat - ultima.lat) < 1e-9
          && Math.abs(vista.zoom - ultima.zoom) < 1e-4
          && Math.abs(vista.rumbo - ultima.rumbo) < EPS_GRADOS
          && Math.abs(vista.inclinacion - ultima.inclinacion) < EPS_GRADOS) {
          return;
        }
        this.ultimaVista_ = vista;

        map.jumpTo({
          center: [vista.lon, vista.lat],
          zoom: vista.zoom,
          bearing: vista.rumbo,
          pitch: vista.inclinacion
        });
        // La homografía se calcula DESPUÉS del salto: se apoya en `map.project`,
        // que hasta aquí devolvía la vista anterior. Si se calcula antes, la
        // transformación se queda un paso por detrás y la capa se ve despegada
        // del plano (medido: 28 px a `pitch` -50° y 466 px al cambiar el rumbo).
        this.aplicarTransformacionPlana_(overlay, viewer, ancho, alto);
        this.pintarSincrono_ = true;
      }

      /**
       * Aplica al overlay la transformación que lo lleva del lienzo de MapLibre
       * a la pantalla de Cesium cuando la escena es plana.
       *
       * El plano de Cesium se dibuja con la proyección del `Viewer`: medido,
       * `GeographicProjection`, que enseña los grados de longitud y de latitud
       * con el mismo tamaño. MapLibre pinta Web Mercator, que a latitud φ estira
       * la vertical 1/cos φ respecto de la horizontal; por eso, en el plano, el
       * contenido de MapLibre sale `cos φ` más estrecho que la base de Cesium y
       * las dos vistas no coinciden (medido en Madrid, 1/cos 40,42° = 1,31).
       *
       * La relación entre las dos cartas NO es un simple estiramiento en cuanto
       * la cámara se inclina (y la inclinación llega aquí: al pasar de globo a
       * 3857 `mapInfo` conserva el `pitch`). Un `scaleX` en pantalla se queda
       * corto arriba y largo abajo —±24 px en los bordes con `pitch` -50°,
       * medido—, que es justo lo que se ve como si la capa «volara».
       *
       * Lo que sí encaja es una homografía (la relación entre las dos cartas,
       * vistas en perspectiva, es proyectiva): se monta con cuatro puntos de la
       * pantalla, cada uno con su geográfico del rayo de Cesium y su punto de
       * `map.project`, y se aplica con `matrix3d`. Medido contra
       * `getPickRay` + `map.project`: error máximo 0,2 px a plomo, 0,7 px a
       * `pitch` -50° y rumbo 40°, y 0,2 px a -70°. A plomo la homografía sale,
       * como es de esperar, el `rotate(-rumbo)·scaleX(1/cos φ)·rotate(rumbo)` de
       * antes (`[1.3136, 0, -452.9; 0, 1, -97.3]` en Madrid con 1280x649).
       *
       * En 3D no se toca: el drape muestrea por coordenada geográfica y ya
       * coincide.
       *
       * Ojo: la transformación no es un capricho de estilo; sin ella, cualquier
       * capa de Cesium que quede debajo (o una capa MapLibre con transparencias)
       * se ve desplazada.
       * @param {boolean} plana Si la escena es un modo plano de Cesium.
       * @param {Object} viewer El `Cesium.Viewer`.
       * @param {number} ancho Ancho del canvas de Cesium en píxeles CSS.
       * @param {number} alto Alto del canvas de Cesium en píxeles CSS.
       */
      aplicarTransformacionPlana_(plana, viewer, ancho, alto) {
        const div = this.overlay_;
        if (!div) return;

        const matriz = plana ? this.homografiaPlana_(viewer, ancho, alto) : null;
        const clave = matriz ? matriz.map((v) => v.toFixed(9)).join(',') : '';
        if (clave === this.matrizPlana_) return;
        this.matrizPlana_ = clave;

        // `matrix3d` se aplica en coordenadas del propio div, así que el origen
        // de la transformación es su esquina.
        div.style.transformOrigin = '0 0';
        if (!matriz) {
          div.style.transform = '';
          return;
        }

        // El div está desplazado `left`/`top` respecto de la esquina de la
        // escena y la homografía lleva a coordenadas de pantalla: hay que
        // restarle ese desplazamiento con el producto completo `T(-d)·H`. Ojo:
        // la fila de la perspectiva (g, h, i) entra en los seis coeficientes, no
        // solo en la traslación; dejarla fuera desvía la capa 14 px en el centro
        // y 25 px en la esquina (medido a `pitch` -50°).
        const izq = parseFloat(div.style.left) || 0;
        const arr = parseFloat(div.style.top) || 0;
        const g = matriz[6];
        const h = matriz[7];
        const i = matriz[8];
        const a = matriz[0] - izq * g;
        const b = matriz[1] - izq * h;
        const c = matriz[2] - izq * i;
        const d = matriz[3] - arr * g;
        const e = matriz[4] - arr * h;
        const f = matriz[5] - arr * i;
        // `matrix3d` de CSS es por columnas; la fila (g, h, i) es la que hace la
        // división de perspectiva.
        div.style.transform = 'matrix3d(' + [
          a, d, 0, g,
          b, e, 0, h,
          0, 0, 1, 0,
          c, f, 0, i
        ].join(',') + ')';
      }

      /**
       * Homografía lienzo de MapLibre → pantalla de Cesium.
       *
       * Cada punto de la pantalla se lleva al plano de la escena por el rayo de
       * la cámara y de ahí a geográficas con `scene.mapProjection.unproject` (en
       * la escena plana el mundo va en (altura, x del plano, y del plano): el
       * plano está en x = 0 y sus coordenadas son (y, z)). El mismo geográfico,
       * pasado por `map.project`, da su punto en el lienzo.
       *
       * Con la cámara inclinada las esquinas de arriba pueden mirar por encima
       * del horizonte y no cortar el plano; entonces se prueba un juego de
       * puntos de la mitad de abajo, que también sirve: la homografía es la
       * misma para todo el plano.
       * @param {Object} viewer El `Cesium.Viewer`.
       * @param {number} ancho Ancho del canvas de Cesium en píxeles CSS.
       * @param {number} alto Alto del canvas de Cesium en píxeles CSS.
       * @returns {number[]|null} Matriz 3x3 por filas, o null si no hay plano.
       */
      homografiaPlana_(viewer, ancho, alto) {
        const Cesium = window.Cesium;
        const map = this.mapLibre_;
        const escena = viewer && viewer.scene;
        const camara = viewer && viewer.camera;
        if (!Cesium || !map || !escena || !camara || !(ancho > 0) || !(alto > 0)) {
          return null;
        }

        const juegos = [
          [[0, 0], [ancho, 0], [ancho, alto], [0, alto]],
          [[ancho * 0.1, alto * 0.5], [ancho * 0.9, alto * 0.5],
            [ancho * 0.9, alto * 0.95], [ancho * 0.1, alto * 0.95]]
        ];
        for (let k = 0; k < juegos.length; k++) {
          const pantalla = juegos[k];
          const lienzo = [];
          let vale = true;
          for (let j = 0; j < pantalla.length; j++) {
            const x = pantalla[j][0];
            const y = pantalla[j][1];
            let punto = null;
            try {
              const rayo = camara.getPickRay(new Cesium.Cartesian2(x, y));
              const t = rayo && Math.abs(rayo.direction.x) > 1e-9
                ? -rayo.origin.x / rayo.direction.x
                : 0;
              if (t > 0) {
                const p = Cesium.Ray.getPoint(rayo, t);
                const carto = escena.mapProjection.unproject(
                  new Cesium.Cartesian2(p.y, p.z)
                );
                if (carto
                  && Number.isFinite(carto.longitude)
                  && Number.isFinite(carto.latitude)) {
                  punto = [
                    Cesium.Math.toDegrees(carto.longitude),
                    Cesium.Math.toDegrees(carto.latitude)
                  ];
                }
              }
            } catch (e) {
              punto = null;
            }
            if (!punto) {
              vale = false;
              break;
            }
            const q = map.project(punto);
            if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.y)) {
              vale = false;
              break;
            }
            lienzo.push([q.x, q.y]);
          }
          if (!vale) continue;
          const matriz = this.homografiaCuatroPuntos_(lienzo, pantalla);
          if (matriz) return matriz;
        }
        return null;
      }

      /**
       * Homografía exacta que lleva cuatro puntos a otros cuatro.
       *
       * Resuelve el sistema lineal de 8 incógnitas (el noveno coeficiente se
       * fija a 1) por eliminación de Gauss con pivote parcial.
       * @param {Array<Array<number>>} origen Cuatro puntos `[x, y]` de partida.
       * @param {Array<Array<number>>} destino Cuatro puntos `[x, y]` de llegada.
       * @returns {number[]|null} Matriz 3x3 por filas o null si degenera.
       */
      homografiaCuatroPuntos_(origen, destino) {
        if (!origen || !destino || origen.length !== 4 || destino.length !== 4) {
          return null;
        }
        const A = [];
        const b = [];
        for (let i = 0; i < 4; i++) {
          const X = origen[i][0];
          const Y = origen[i][1];
          const x = destino[i][0];
          const y = destino[i][1];
          A.push([X, Y, 1, 0, 0, 0, -x * X, -x * Y]);
          b.push(x);
          A.push([0, 0, 0, X, Y, 1, -y * X, -y * Y]);
          b.push(y);
        }
        const n = 8;
        for (let i = 0; i < n; i++) {
          let pivote = i;
          for (let k = i + 1; k < n; k++) {
            if (Math.abs(A[k][i]) > Math.abs(A[pivote][i])) pivote = k;
          }
          if (!(Math.abs(A[pivote][i]) > 1e-12)) return null;
          if (pivote !== i) {
            const fila = A[i];
            A[i] = A[pivote];
            A[pivote] = fila;
            const valor = b[i];
            b[i] = b[pivote];
            b[pivote] = valor;
          }
          const divisor = A[i][i];
          for (let j = i; j < n; j++) A[i][j] /= divisor;
          b[i] /= divisor;
          for (let k = 0; k < n; k++) {
            if (k === i) continue;
            const factor = A[k][i];
            if (!factor) continue;
            for (let j = i; j < n; j++) A[k][j] -= factor * A[i][j];
            b[k] -= factor * b[i];
          }
        }
        for (let i = 0; i < n; i++) {
          if (!Number.isFinite(b[i])) return null;
        }
        return [b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], 1];
      }

      /**
       * Fuerza a MapLibre a pintar en el acto, dentro del `preRender` de Cesium.
       *
       * MapLibre repinta en su propio `requestAnimationFrame`, que llega después
       * de este `preRender`, así que sin forzarlo el canvas —y con él la textura
       * del drape— va un frame por detrás de la cámara. Medido con la cámara
       * desplazándose 4 px por frame: el contenido iba 4,5 px retrasado; con el
       * pintado síncrono, 0. Se usa `redraw()` porque además **aborta** el
       * repintado ya programado: con `_render()` a secas MapLibre pintaba dos
       * veces por frame (medido 1,9 renders/frame) y el mapa bajaba de 19 a 14
       * fps. Con `try/catch`: si falla queda el repintado asíncrono de siempre.
       */
      pintarMapaLibre_() {
        if (!this.pintarSincrono_) return;
        this.pintarSincrono_ = false;
        const map = this.mapLibre_;
        if (!map) return;
        try {
          if (typeof map.redraw === 'function') map.redraw();
          else if (typeof map._render === 'function') map._render(performance.now());
        } catch (e) { /* se queda el pintado asíncrono */ }
      }

      // ── Drape sobre el MDT ───────────────────────────────────────────────

      /**
       * ¿Se drapea el overlay sobre el terreno? Se apaga con
       * `vendorOptions.mapLibreOptions.drape: false`.
       * @returns {boolean}
       */
      drapeHabilitado_() {
        const vendor = (this.vendorOptions_ && this.vendorOptions_.mapLibreOptions) || {};
        return vendor.drape !== false;
      }

      /**
       * Monta el drape: una textura con el canvas de MapLibre y un comando
       * propio de Cesium (quad de pantalla completa) que la pinta sobre el
       * terreno visible.
       *
       * El comando va en el pase `TERRAIN_CLASSIFICATION`: después del globo
       * (y de la copia de profundidad que usa el shader) y antes de las capas
       * de teselas y de las entidades (pases OPAQUE/TRANSLUCENT). Así el
       * blending compone la base sobre el globo y las capas superpuestas se
       * dibujan encima; un `PostProcessStage` se aplicaría al final del frame y
       * repintaría también los píxeles de las entidades.
       *
       * Se hace en el primer frame con tamaño, no al crear el mapa. Si la escena
       * no lo permite (WebGL1 sin `depthTexture`, sin `createViewportQuadCommand`,
       * sin `Matrix4`...) se marca el error y se queda el overlay plano de siempre.
       *
       * @returns {boolean} `true` si el drape queda montado.
       */
      crearDrape_() {
        if (this.drape_) return true;
        if (!this.drapeHabilitado_() || this.drapeError_) return false;

        const Cesium = window.Cesium;
        const escena = this.viewer_ && this.viewer_.scene;
        if (!Cesium || !Cesium.Texture || !Cesium.Matrix4
          || !Cesium.RenderState || !Cesium.BlendFunction || !Cesium.BlendEquation
          || !escena || !escena.primitives || !escena.context
          || typeof escena.context.createViewportQuadCommand !== 'function'
          || !escena.context.depthTexture || !this.mapLibre_) {
          this.drapeError_ = true;
          return false;
        }

        const lienzo = this.mapLibre_.getCanvas();
        const ancho = lienzo && lienzo.width;
        const alto = lienzo && lienzo.height;
        if (!ancho || !alto) return false;   // aún sin tamaño: se reintenta

        try {
          const textura = this.crearTexturaDrape_(escena, ancho, alto);
          const nula = this.crearTexturaNulaDrape_(escena);
          const matriz = new Cesium.Matrix4();
          // Referencia de proyección (ver `referenciaDrape_`): se reutilizan los
          // objetos y se reescriben en cada frame, así Cesium sube siempre el
          // valor vigente sin crear basura.
          const ref = {
            origen: new Cesium.Cartesian3(),
            derecha: new Cesium.Cartesian3(),
            arriba: new Cesium.Cartesian3(),
            atras: new Cesium.Cartesian3(),
            desdeOrigen: new Cesium.Cartesian3(),
            este: new Cesium.Cartesian3(),
            norte: new Cesium.Cartesian3(),
            mercCentro: new Cesium.Cartesian2(),
            escala: new Cesium.Cartesian2(),
            clipCentro: new Cesium.Cartesian4(),
            // Conmutador y mercator X del centro para el camino exacto.
            mercCentroX: 0,
            global: 0,
            // Marco de la escena plana: 1 si el shader debe leer el punto como
            // (altura, λ·R, φ·R) y R de la proyección.
            plano: 0,
            radProy: 6378137
          };
          const capa = this;
          const uniforms = {
            u_overlay: () => (capa.drape_ && capa.drape_.textura) || nula,
            // La copia de profundidad del globo no existe en los primeros
            // frames: se devuelve la textura nula y el shader no pinta.
            u_globeDepth: () => {
              const profundidad = escena.context.uniformState.globeDepthTexture;
              if (profundidad) capa.drapeListo_ = true;
              return profundidad || nula;
            },
            u_mapMatrix: () => matriz,
            u_opacity: () => capa.opacidad_(),
            u_derecha: () => ref.derecha,
            u_arriba: () => ref.arriba,
            u_atras: () => ref.atras,
            u_desdeOrigen: () => ref.desdeOrigen,
            u_este: () => ref.este,
            u_norte: () => ref.norte,
            u_escala: () => ref.escala,
            u_clipCentro: () => ref.clipCentro,
            u_origen: () => ref.origen,
            u_mercCentroX: () => ref.mercCentroX,
            u_global: () => ref.global,
            u_plano: () => ref.plano,
            u_radProy: () => ref.radProy
          };
          // La salida del shader va premultiplicada (ONE / ONE_MINUS_SRC_ALPHA)
          // y el canal alfa se deja como estaba en el framebuffer.
          const renderState = Cesium.RenderState.fromCache({
            depthTest: { enabled: false },
            depthMask: false,
            cull: { enabled: false },
            blending: {
              enabled: true,
              equationRgb: Cesium.BlendEquation.FUNC_ADD,
              equationAlpha: Cesium.BlendEquation.FUNC_ADD,
              functionSourceRgb: Cesium.BlendFunction.ONE,
              functionDestinationRgb: Cesium.BlendFunction.ONE_MINUS_SRC_ALPHA,
              functionSourceAlpha: Cesium.BlendFunction.ZERO,
              functionDestinationAlpha: Cesium.BlendFunction.ONE
            }
          });
          const comando = escena.context.createViewportQuadCommand(SHADER_DRAPE, {
            renderState: renderState,
            uniformMap: uniforms,
            pass: (Cesium.Pass && Cesium.Pass.TERRAIN_CLASSIFICATION) || 3
          });
          // Primitiva mínima: Cesium la actualiza antes de montar los pases del
          // frame y el comando cae en el pase indicado. Solo se añade en el
          // render (no en picking, para no ensuciar la selección).
          const primitiva = {
            show: true,
            activa: true,
            update: (frameState) => {
              if (!primitiva.activa || !frameState || !frameState.passes) return;
              if (!frameState.passes.render || frameState.passes.pick || frameState.passes.pickVoxel) return;
              frameState.commandList.push(comando);
            },
            isDestroyed: () => false,
            destroy: () => { primitiva.activa = false; }
          };
          escena.primitives.add(primitiva);

          this.drape_ = {
            textura: textura,
            nula: nula,
            matriz: matriz,
            ref: ref,
            primitiva: primitiva,
            ancho: ancho,
            alto: alto,
            // ¿Se ha subido el canvas a la textura alguna vez? Hasta entonces el
            // div no se oculta. `fallos` cuenta subidas seguidas fallidas.
            copiado: false,
            fallos: 0
          };
          this.drapeSucia_ = true;
          return true;
        } catch (e) {
          this.drapeError_ = true;
          this.drape_ = null;
          if (this.overlay_) this.overlay_.style.visibility = '';
          console.warn('maplibreLayer: no se pudo montar el drape sobre el MDT', e);
          return false;
        }
      }

      /**
       * Textura de Cesium del tamaño del canvas de MapLibre.
       * @param {Object} escena La escena de Cesium.
       * @param {number} ancho Ancho en píxeles del drawing buffer.
       * @param {number} alto Alto en píxeles del drawing buffer.
       * @returns {Object} `Cesium.Texture`.
       */
      crearTexturaDrape_(escena, ancho, alto) {
        const Cesium = window.Cesium;
        const opciones = {
          context: escena.context,
          width: ancho,
          height: alto,
          pixelFormat: Cesium.PixelFormat.RGBA,
          pixelDatatype: Cesium.PixelDatatype.UNSIGNED_BYTE
        };
        // Se rellena a cero al crearla: entre la creación y la primera subida del
        // canvas, una textura sin fuente enseña memoria sin inicializar.
        try {
          opciones.source = {
            width: ancho,
            height: alto,
            arrayBufferView: new Uint8Array(ancho * alto * 4)
          };
        } catch (e) { /* sin fuente; se rellena en la primera subida */ }
        if (Cesium.Sampler && Cesium.TextureMinificationFilter && Cesium.TextureMagnificationFilter) {
          opciones.sampler = new Cesium.Sampler({
            minificationFilter: Cesium.TextureMinificationFilter.LINEAR,
            magnificationFilter: Cesium.TextureMagnificationFilter.LINEAR
          });
        }
        return new Cesium.Texture(opciones);
      }

      /**
       * Textura 1×1 a cero para el uniform de profundidad mientras la escena no
       * ha hecho la copia de profundidad del globo (los primeros frames). El
       * shader la lee como 0 y no pinta nada, que es lo correcto.
       * @param {Object} escena La escena de Cesium.
       * @returns {Object} `Cesium.Texture`.
       */
      crearTexturaNulaDrape_(escena) {
        const Cesium = window.Cesium;
        const opciones = {
          context: escena.context,
          width: 1,
          height: 1,
          pixelFormat: Cesium.PixelFormat.RGBA,
          pixelDatatype: Cesium.PixelDatatype.UNSIGNED_BYTE
        };
        try {
          return new Cesium.Texture(Object.assign({}, opciones, {
            source: { width: 1, height: 1, arrayBufferView: new Uint8Array(4) }
          }));
        } catch (e) {
          return new Cesium.Texture(opciones);
        }
      }

      /**
       * Quita la primitiva y la textura del drape y devuelve el div a la vista.
       */
      destruirDrape_() {
        const drape = this.drape_;
        this.drape_ = null;
        this.drapeListo_ = false;
        if (drape) {
          try {
            if (drape.primitiva) drape.primitiva.activa = false;
            if (drape.primitiva && this.viewer_ && this.viewer_.scene
              && this.viewer_.scene.primitives) {
              this.viewer_.scene.primitives.remove(drape.primitiva);
            }
          } catch (e) { /* defensivo */ }
          try {
            if (drape.textura) drape.textura.destroy();
          } catch (e) { /* defensivo */ }
          try {
            if (drape.nula) drape.nula.destroy();
          } catch (e) { /* defensivo */ }
        }
        if (this.overlay_) this.overlay_.style.visibility = '';
      }

      /**
       * Opacidad normalizada a [0, 1] (la base de Cesium la pasa a veces como
       * cadena, y al principio puede no estar definida).
       * @returns {number}
       */
      opacidad_() {
        const valor = typeof this.opacity_ === 'string' ? Number(this.opacity_) : this.opacity_;
        if (!Number.isFinite(valor)) return 1;
        return Math.max(0, Math.min(1, valor));
      }

      /**
       * Intenta montar el drape fuera del render (con reintentos mientras el
       * canvas de MapLibre no tenga tamaño).
       */
      programarDrape_() {
        const intentar = (intentos) => {
          this.temporizadorDrape_ = null;
          if (this.drape_ || this.drapeError_ || !this.overlay_) return;
          if (this.crearDrape_()) return;
          if (intentos < 60 && this.overlay_) {
            this.temporizadorDrape_ = setTimeout(() => intentar(intentos + 1), 100);
          }
        };
        if (this.temporizadorDrape_) clearTimeout(this.temporizadorDrape_);
        this.temporizadorDrape_ = setTimeout(() => intentar(0), 0);
      }

      /**
       * Mantiene el drape al día: tamaño de la textura, matriz de MapLibre y
       * subida del canvas cuando MapLibre ha vuelto a pintar.
       */
      actualizarDrape_() {
        const drape = this.drape_;
        if (!drape) return;
        // En los modos planos el drape también vale: la copia de profundidad del
        // globo existe igual (medido en COLUMBUS_VIEW: 1280×649) y
        // `referenciaDrape_` reconstruye el punto en el marco del plano. Solo se
        // renuncia a él si la escena no es una plate carrée (`usaDrape_`), y
        // entonces manda el overlay plano.
        const utilizable = this.usaDrape_();
        drape.primitiva.activa = this.visibility !== false && utilizable;
        if (!utilizable && this.overlay_ && this.overlay_.style.visibility === 'hidden') {
          this.overlay_.style.visibility = '';
        }
        if (!drape.primitiva.activa) return;

        // El div se oculta solo cuando el drape ya ha pintado con profundidad
        // real y con el canvas subido al menos una vez; antes no hay copia de
        // profundidad (o la textura aún está a cero) y el drape no pinta, así que
        // se deja el overlay a la vista.
        if (this.drapeListo_ && drape.copiado
          && this.overlay_ && this.overlay_.style.visibility !== 'hidden') {
          this.overlay_.style.visibility = 'hidden';
        }

        const map = this.mapLibre_;
        if (!map) return;
        const lienzo = map.getCanvas();
        if (!lienzo || !lienzo.width || !lienzo.height) return;

        // Ventana redimensionada: la textura tiene que seguir al canvas.
        if (lienzo.width !== drape.ancho || lienzo.height !== drape.alto) {
          try {
            drape.textura.destroy();
          } catch (e) { /* defensivo */ }
          try {
            drape.textura = this.crearTexturaDrape_(this.viewer_.scene, lienzo.width, lienzo.height);
            drape.ancho = lienzo.width;
            drape.alto = lienzo.height;
            this.drapeSucia_ = true;
          } catch (e) {
            this.drapeError_ = true;
            this.destruirDrape_();
            return;
          }
        }

        // Matriz de MapLibre (mercator normalizado -> clip). Es la que usa para
        // pintar, así que la correspondencia es exacta.
        const transform = map.transform;
        const matriz = transform && transform.mercatorMatrix;
        if (matriz && matriz.length >= 16) this.copiarMatrizDrape_(matriz, drape.matriz);
        this.referenciaDrape_(drape, matriz);

        if (this.drapeSucia_) {
          try {
            drape.textura.copyFrom({ source: lienzo });
            drape.copiado = true;
            drape.fallos = 0;
            this.drapeSucia_ = false;
          } catch (e) {
            // Se reintenta en el siguiente frame; si no hay manera, se apaga el
            // drape y manda el overlay (que sigue visible hasta la primera copia).
            drape.fallos = (drape.fallos || 0) + 1;
            if (drape.fallos >= 30) {
              this.drapeError_ = true;
              drape.primitiva.activa = false;
              const capa = this;
              setTimeout(() => {
                if (capa.drape_) capa.destruirDrape_();
              }, 0);
            }
          }
        }
      }

      /**
       * Calcula el paso del marco de la escena a mercator en el entorno del
       * centro de la vista.
       *
       * El shader no puede hacerlo: con `atan`/`tan`/`log` (la fórmula exacta)
       * los drivers se desvían ~1e-6 en mercator, que son unos 40 m en el
       * terreno, y el drape se va de sitio (medido: el píxel central caía 39 m
       * al este y 63 m al norte de su sitio). Como Web Mercator es conforme,
       * alrededor del centro vale la linealización: metros al este y al norte,
       * multiplicados por el paso de mercator en ese punto:
       *
       *   mercX = mercX₀ + este  / (2π·N·cos φ)
       *   mercY = mercY₀ − norte / (2π·M·cos φ)
       *
       * con `N` y `M` los radios de curvatura del elipsoide (el este recorre un
       * paralelo y el norte un meridiano). El error es de segundo orden: unos
       * 6 m a 10 km del centro y centímetros en las vistas normales.
       *
       * Todo se calcula en JavaScript, en doble precisión, y se reescribe en los
       * objetos de `drape.ref`, que son los que leen los uniforms.
       * @param {Object} drape Estado del drape.
       * @param {Float64Array} [matriz] `mercatorMatrix` de MapLibre, para el clip
       *   del centro.
       */
      referenciaDrape_(drape, matriz) {
        const vista = this.ultimaVista_;
        if (!drape || !drape.ref || !vista
          || !Number.isFinite(vista.lon) || !Number.isFinite(vista.lat)) {
          return;
        }
        const RAD = Math.PI / 180;
        const lon = vista.lon * RAD;
        const lat = vista.lat * RAD;
        const senLat = Math.sin(lat);
        const cosLat = Math.cos(lat);
        const senLon = Math.sin(lon);
        const cosLon = Math.cos(lon);

        // Radios de curvatura (WGS84) y altura del elipsoide en el centro.
        const A = 6378137;
        const E2 = 0.00669437999014;
        const w = 1 - E2 * senLat * senLat;
        const raiz = Math.sqrt(w);
        const N = A / raiz;                        // radio del primer vertical
        const M = A * (1 - E2) / (w * raiz);       // radio meridiano

        const ref = drape.ref;

        // Marco de la escena. En 3D el punto reconstruido es ECEF y el origen es
        // el elipsoide en el centro. En COLUMBUS_VIEW / SCENE2D la escena pinta
        // el plano de `scene.mapProjection`: medido, una plate carrée escalada
        // por su radio, con el mundo en (altura, λ·R, φ·R) —el plano está en
        // x = 0 y sus coordenadas son (y, z)—. Allí el origen es el centro del
        // plano y la base son los ejes del propio plano.
        const escena = this.viewer_ && this.viewer_.scene;
        const plana = this.vistaPlana_(this.viewer_);
        const marco = plana ? this.marcoPlano_(escena) : null;
        ref.plano = plana && marco ? 1 : 0;
        ref.radProy = marco ? marco.radio : A;

        if (ref.plano) {
          ref.origen.x = 0;
          ref.origen.y = lon * marco.radio;
          ref.origen.z = lat * marco.radio;
          ref.este.x = 0;
          ref.este.y = 1;
          ref.este.z = 0;
          ref.norte.x = 0;
          ref.norte.y = 0;
          ref.norte.z = 1;
          // Plate carrée -> mercator: en el plano el norte es z = φ·R, así que
          // el paso al mercator es 1/(2π·R·cos φ) (y el este, 1/(2π·R)).
          ref.escala.x = 1 / (2 * Math.PI * marco.radio);
          ref.escala.y = -1 / (2 * Math.PI * marco.radio * cosLat);
        } else {
          ref.origen.x = N * cosLat * cosLon;
          ref.origen.y = N * cosLat * senLon;
          ref.origen.z = N * (1 - E2) * senLat;

          // Base este/norte (geodésica) del centro, en ECEF.
          ref.este.x = -senLon;
          ref.este.y = cosLon;
          ref.este.z = 0;
          ref.norte.x = -senLat * cosLon;
          ref.norte.y = -senLat * senLon;
          ref.norte.z = cosLat;
          // Paso de metros de terreno a mercator (el este recorre un paralelo y
          // el norte un meridiano).
          ref.escala.x = 1 / (2 * Math.PI * N * cosLat);
          ref.escala.y = -1 / (2 * Math.PI * M * cosLat);
        }

        // Ejes de la cámara en el marco de la escena (columnas 0-2 de
        // `inverseViewMatrix`, en doble precisión) y vector cámara - origen. El
        // shader los usa en vez de la traslación de `czm_inverseView`, que va en
        // float32 y arrastra ~0,5 m de error sobre coordenadas de 6,4e6 m:
        // medido, eso dejaba el drape 2 px desplazado a zoom 18 y el filtrado
        // LINEAR lo difuminaba.
        const camara = this.viewer_ && this.viewer_.scene && this.viewer_.scene.camera;
        const inv = camara && camara.inverseViewMatrix;
        if (inv) {
          ref.derecha.x = inv[0];
          ref.derecha.y = inv[1];
          ref.derecha.z = inv[2];
          ref.arriba.x = inv[4];
          ref.arriba.y = inv[5];
          ref.arriba.z = inv[6];
          ref.atras.x = inv[8];
          ref.atras.y = inv[9];
          ref.atras.z = inv[10];
          const pos = camara.positionWC;
          ref.desdeOrigen.x = pos.x - ref.origen.x;
          ref.desdeOrigen.y = pos.y - ref.origen.y;
          ref.desdeOrigen.z = pos.z - ref.origen.z;
        }

        // Mercator del centro.
        ref.mercCentro.x = (lon + Math.PI) / (2 * Math.PI);
        ref.mercCentro.y = 0.5 - Math.log(Math.tan(Math.PI / 4 + lat / 2)) / (2 * Math.PI);

        // Conmutador del camino exacto del shader (ver `ZOOM_DRAPE_EXACTO`).
        ref.mercCentroX = ref.mercCentro.x;
        ref.global = Number.isFinite(vista.zoom) && vista.zoom < ZOOM_DRAPE_EXACTO ? 1 : 0;

        // Clip del centro: matriz de MapLibre por (mercCentro, 0, 1), en doble.
        // El shader le suma la parte lineal aplicada al mercator RELATIVO, así la
        // mercator absoluta (ULP de 3e-8 en float32) no llega a la GPU y el UV no
        // se cuantiza a bloques de 4 px.
        if (matriz && matriz.length >= 16) {
          const cx = ref.mercCentro.x;
          const cy = ref.mercCentro.y;
          ref.clipCentro.x = matriz[0] * cx + matriz[4] * cy + matriz[12];
          ref.clipCentro.y = matriz[1] * cx + matriz[5] * cy + matriz[13];
          ref.clipCentro.z = matriz[2] * cx + matriz[6] * cy + matriz[14];
          ref.clipCentro.w = matriz[3] * cx + matriz[7] * cy + matriz[15];
        }
      }

      /**
       * Indica si el drape es utilizable con la vista actual.
       *
       * - Si el zoom que pide la cámara pasa del máximo de MapLibre, el canvas
       *   se queda corto y la correspondencia se rompe (vistas a pie de calle).
       * - Casi al horizonte la proyección 2D de MapLibre no puede seguir la
       *   perspectiva del globo y el contenido se estira en exceso.
       *
       * En ambos casos se deja el overlay plano, que se ve coherente.
       * @returns {boolean}
       */
      drapeUtilizable_() {
        const map = this.mapLibre_;
        const ultima = this.ultimaVista_;
        if (!map || !ultima) return true;
        const maxZoom = typeof map.getMaxZoom === 'function' ? map.getMaxZoom() : null;
        if (Number.isFinite(maxZoom) && Number.isFinite(ultima.zoom)
          && ultima.zoom > maxZoom + 0.01) {
          return false;
        }
        if (Number.isFinite(ultima.inclinacion) && ultima.inclinacion > MAX_INCLINACION_DRAPE) {
          return false;
        }
        return true;
      }

      /**
       * Indica si la capa se pinta con el drape (y no con el div).
       *
       * En 3D basta con tenerlo montado y que la vista lo permita. En los modos
       * planos también vale: la copia de profundidad del globo existe igual
       * (medido en COLUMBUS_VIEW: 1280×649) y `referenciaDrape_` reconstruye el
       * punto en el marco del plano, así que la capa cae sobre el terreno y se
       * recorta con el relieve como en 3D. Solo se renuncia a él si la escena
       * plana no es una plate carrée (`marcoPlano_`), y entonces manda el
       * overlay con homografía.
       * @returns {boolean}
       */
      usaDrape_() {
        const drape = this.drape_;
        if (!drape || !drape.primitiva) return false;
        const escena = this.viewer_ && this.viewer_.scene;
        // Con el globo translúcido Cesium ejecuta el pase TERRAIN_CLASSIFICATION
        // en un framebuffer de clasificación; el quad del drape iría ahí y no
        // compondría sobre el globo. En ese caso se usa el overlay plano.
        if (escena && escena.globe && escena.globe.translucency
          && escena.globe.translucency.enabled) return false;
        if (this.vistaPlana_(this.viewer_)) {
          if (!this.marcoPlano_(escena)) return false;
        }
        return this.drapeUtilizable_();
      }

      /**
       * Copia la matriz de MapLibre (column-major) a la de Cesium.
       * @param {Float64Array} origen Matriz de 16 valores de `map.transform`.
       * @param {Object} destino `Cesium.Matrix4` del uniform.
       */
      copiarMatrizDrape_(origen, destino) {
        const Matrix4 = window.Cesium.Matrix4;
        try {
          if (typeof Matrix4.fromColumnMajorArray === 'function') {
            Matrix4.fromColumnMajorArray(origen, destino);
          } else {
            Matrix4.fromArray(origen, 0, destino);
          }
        } catch (e) { /* se queda la matriz del frame anterior */ }
      }

      /**
       * Baja el zoom de MapLibre cuando su canvas no llega a cubrir el mercator
       * que abarca la pantalla.
       *
       * El zoom sale de la escala en el centro, que es lo que da nitidez, pero el
       * canvas solo contiene `alto / (512 · 2^zoom)` de mercator en vertical: al
       * ver el globo entero la pantalla abarca más y las latitudes altas se
       * quedaban sin textura (medido a 20.000 km: el drape llegaba hasta lat 73° y
       * el casquete polar se veía sin capa, que era el "recorte" del globo).
       *
       * Se baja el zoom lo justo y nunca más de `MAX_NIVELES_COBERTURA`. La
       * correspondencia no cambia —la UV sale de la matriz de MapLibre, que es la
       * que ha pintado el canvas—, solo se pierde resolución, y solo en las vistas
       * en las que el canvas no llegaba.
       * @param {Object} viewer El `Cesium.Viewer`.
       * @param {number} zoom Zoom pedido por la escala del centro.
       * @param {number} ancho Ancho del canvas en píxeles.
       * @param {number} alto Alto del canvas en píxeles.
       * @returns {number} Zoom corregido.
       */
      zoomConCobertura_(viewer, zoom, ancho, alto) {
        if (!(zoom < ZOOM_DRAPE_EXACTO) || !(alto > 0)) return zoom;
        const Cesium = window.Cesium;
        const escena = viewer && viewer.scene;
        const camara = viewer && viewer.camera;
        const elipsoide = escena && escena.globe && escena.globe.ellipsoid;
        if (!Cesium || !camara || !elipsoide || !Cesium.IntersectionTests) return zoom;

        // Latitud del punto del elipsoide bajo un píxel del canvas. Sin corte
        // (cielo o globo entero) devuelve null.
        const latBorde = (px, py) => {
          try {
            const rayo = camara.getPickRay(new Cesium.Cartesian2(px, py));
            const corte = rayo && Cesium.IntersectionTests.rayEllipsoid(rayo, elipsoide);
            if (!corte) return null;
            const t = corte.start > 0 ? corte.start : corte.stop;
            if (!(t > 0)) return null;
            const punto = Cesium.Ray.getPoint(rayo, t);
            return Cesium.Math.toDegrees(Cesium.Cartographic.fromCartesian(punto).latitude);
          } catch (e) {
            return null;
          }
        };
        // Las esquinas están más lejos del centro de la pantalla que los bordes,
        // así que son las que piden más latitud; se miran también los centros de
        // los bordes por si el horizonte está arriba.
        const muestras = [
          [0, 0], [ancho, 0], [0, alto], [ancho, alto],
          [ancho / 2, 0], [ancho / 2, alto]
        ];
        let arriba = -90;
        let abajo = 90;
        let conGlobo = 0;
        for (let i = 0; i < muestras.length; i++) {
          const lat = latBorde(muestras[i][0], muestras[i][1]);
          if (!Number.isFinite(lat)) continue;
          conGlobo++;
          if (lat > arriba) arriba = lat;
          if (lat < abajo) abajo = lat;
        }
        // Algún borde es cielo: el limbo del globo está dentro de la pantalla, así
        // que se pide el mundo entero (es cuando más se nota el recorte).
        if (conGlobo < muestras.length) {
          arriba = MAX_LAT_MERCATOR;
          abajo = -MAX_LAT_MERCATOR;
        }
        if (!(arriba > abajo) || arriba === -90) return zoom;

        // Mercator visible (fórmula exacta) y mercator que cubre el canvas al zoom
        // pedido (píxeles por mundo = 512 · 2^zoom, la misma cuenta de MapLibre).
        const RAD = Math.PI / 180;
        const mercY = (lat) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)) / (2 * Math.PI);
        const necesario = mercY(abajo) - mercY(arriba);
        const cubierto = alto / (512 * Math.pow(2, zoom));
        if (!(necesario > 0) || !(cubierto > 0) || necesario <= cubierto) return zoom;

        const bajada = Math.min(Math.log2(necesario / cubierto), MAX_NIVELES_COBERTURA);
        return zoom - bajada;
      }

      /**
       * ¿Está la escena en un modo plano de Cesium?
       *
       * En COLUMBUS_VIEW y en SCENE2D la escena se dibuja sobre el plano de la
       * proyección (`scene.mapProjection`), así que la cámara y los rayos van en
       * ese marco y no en ECEF. Lo usan la sincronización de la cámara, el
       * overlay con homografía y el marco del drape (`marcoPlano_`).
       * @param {Object} viewer El `Cesium.Viewer`.
       * @returns {boolean}
       */
      vistaPlana_(viewer) {
        const Cesium = window.Cesium;
        const escena = viewer && viewer.scene;
        if (!Cesium || !escena || !Number.isFinite(escena.mode)) return false;
        const modo3D = Cesium.SceneMode && Cesium.SceneMode.SCENE3D !== undefined
          ? Cesium.SceneMode.SCENE3D
          : 3;
        return escena.mode !== modo3D;
      }

      /**
       * Marco de la escena plana, para el drape.
       *
       * En COLUMBUS_VIEW / SCENE2D Cesium pinta el mundo sobre el plano de
       * `scene.mapProjection`. Medido con la escena del selector de S.C.R.: es
       * una plate carrée escalada por el radio del elipsoide, de modo que el
       * mundo va en `(altura, λ·R, φ·R)` —el plano está en x = 0 y sus
       * coordenadas son (y, z)— y `unproject(y, z)` devuelve la geográfica. El
       * shader del drape necesita justo eso: el radio de la proyección.
       *
       * Si el visor se montara con otra proyección (p. ej. `WebMercatorProjection`,
       * que para 45° daría un 12 % más de ordenada) las cuentas no valen, así
       * que se devuelve null y se queda el overlay plano.
       * @param {Object} escena La escena de Cesium.
       * @returns {Object|null} `{radio}` o null.
       */
      marcoPlano_(escena) {
        const Cesium = window.Cesium;
        const proyeccion = escena && escena.mapProjection;
        if (!Cesium || !proyeccion || typeof proyeccion.project !== 'function') {
          return null;
        }
        try {
          const RAD = Math.PI / 180;
          // A 45° la plate carrée da φ·R y Web Mercator ln(tan(π/4+φ/2))·R.
          const p = proyeccion.project(new Cesium.Cartographic(0, 45 * RAD, 0));
          if (!p || !Number.isFinite(p.y) || !(Math.abs(p.y) > 0)) return null;
          const radio = p.y / (45 * RAD);
          const esperado = escena.globe && escena.globe.ellipsoid
            ? escena.globe.ellipsoid.maximumRadius
            : 6378137;
          if (!(radio > 0) || Math.abs(radio - esperado) > esperado * 0.01) {
            return null;
          }
          return { radio: radio };
        } catch (e) {
          return null;
        }
      }

      /**
       * Traduce la cámara a la vista de MapLibre en los modos planos de Cesium.
       *
       * El plano de Cesium se ve en perspectiva, como el de MapLibre: las dos
       * son cámaras de pinhole sobre un plano, así que basta con llevar centro,
       * rumbo, inclinación y escala. Y no siempre mira de arriba abajo: al pasar
       * de globo a 3857 `mapInfo` conserva el rumbo **y la inclinación**, así que
       * la escena plana puede quedar con `pitch` -50°.
       *
       * - **Centro**: el punto del plano que cae bajo el centro de la pantalla.
       *   Con la cámara inclinada no es su vertical (medido a -50°: 0,25° al
       *   norte, 27 km); usar `positionCartographic` deja la capa volando.
       * - **Inclinación**: Cesium mide el `pitch` desde el horizonte y MapLibre
       *   desde la vertical, así que el de MapLibre es `90° − β` con `β = -pitch`.
       * - **Escala**: la pantalla abarca `2·h·tan(fovy/2)` a la altura de la
       *   cámara, pero el punto central está a `h/sin β` del ojo, así que la
       *   huella crece `1/sin β` respecto de la vista a plomo.
       *
       * Sin inclinación todo se reduce al caso de siempre (`β = 90°`).
       * @param {Object} viewer El `Cesium.Viewer`.
       * @param {number} ancho Ancho del canvas en píxeles CSS.
       * @param {number} alto Alto del canvas en píxeles CSS.
       * @returns {Object|null} `{lon, lat, zoom, rumbo, inclinacion}` o null.
       */
      vistaDesdeCamaraPlana_(viewer, ancho, alto) {
        const Cesium = window.Cesium;
        const camara = viewer && viewer.camera;
        const cartografica = camara && camara.positionCartographic;
        if (!Cesium || !cartografica) return null;

        // Ángulo entre el eje de la vista y el plano (90° = a plomo).
        const beta = Math.max(MIN_BETA_PLANO, Math.min(Math.PI / 2, -camara.pitch));
        const inclinacion = Math.min(
          MAX_PITCH_MAPLIBRE,
          Math.max(0, (Math.PI / 2 - beta) * 180 / Math.PI)
        );

        let lon = Cesium.Math.toDegrees(cartografica.longitude);
        let lat = Cesium.Math.toDegrees(cartografica.latitude);
        try {
          const rayo = camara.getPickRay(new Cesium.Cartesian2(ancho / 2, alto / 2));
          if (rayo && Math.abs(rayo.direction.x) > 1e-9) {
            // En la escena plana el mundo va en (altura, x del plano, y del
            // plano): el plano está en x = 0 y sus coordenadas son (y, z).
            const t = -rayo.origin.x / rayo.direction.x;
            if (t > 0) {
              const punto = Cesium.Ray.getPoint(rayo, t);
              const carto = viewer.scene.mapProjection.unproject(
                new Cesium.Cartesian2(punto.y, punto.z)
              );
              if (carto
                && Number.isFinite(carto.longitude)
                && Number.isFinite(carto.latitude)) {
                lon = Cesium.Math.toDegrees(carto.longitude);
                lat = Cesium.Math.toDegrees(carto.latitude);
              }
            }
          }
        } catch (e) { /* si no hay corte, se queda la vertical de la cámara */ }

        const fovy = this.campoVistaVerticalRad_(camara);

        let zoom = null;
        const altura = Math.abs(cartografica.height);
        if (fovy > 0 && altura > 0 && alto > 0) {
          const metrosPorPixel = 2 * altura * Math.tan(fovy / 2) / (alto * Math.sin(beta));
          if (metrosPorPixel > 0) {
            zoom = Math.log2(
              METROS_POR_PIXEL_ZOOM_0 * Math.cos(lat * Math.PI / 180) / metrosPorPixel
            );
          }
        }
        if (!Number.isFinite(zoom)) {
          const ultima = this.ultimaVista_;
          zoom = ultima && Number.isFinite(ultima.zoom) ? ultima.zoom : 2;
        }

        // En el plano no hay terreno que esperar: el reintento de `sincronizar_`
        // solo tiene sentido en 3D.
        this.sinSuelo_ = false;
        this.sueloEsTerreno_ = false;

        return {
          lon: lon,
          lat: lat,
          zoom: zoom,
          // El `up` de la cámara en el plano es el norte y `heading` se mide
          // igual que el bearing de MapLibre (horario desde el norte).
          rumbo: this.normalizarRumbo_(Cesium.Math.toDegrees(camara.heading)),
          inclinacion: inclinacion
        };
      }

      /**
       * Traduce la cámara de Cesium a los parámetros de `jumpTo`.
       * @param {Object} viewer El `Cesium.Viewer`.
       * @param {number} ancho Ancho del canvas en píxeles CSS.
       * @param {number} alto Alto del canvas en píxeles CSS.
       * @returns {Object|null} `{lon, lat, zoom, rumbo, inclinacion}` o null.
       */
      vistaDesdeCamara_(viewer, ancho, alto) {
        const Cesium = window.Cesium;
        if (!Cesium) return null;

        const escena = viewer.scene;
        const camara = viewer.camera;
        const centro = this.puntoSuelo_(escena, camara, ancho / 2, alto / 2);
        // Se anota si el rayo central dio terreno de verdad: `sincronizar_`
        // reintenta mientras siga sin haberlo (ver `REINTENTOS_SUELO`). El
        // corte con el elipsoide no cuenta: sin teselas cae demasiado lejos.
        this.sinSuelo_ = !centro || this.sueloEsTerreno_ === false;

        let lon = null;
        let lat = null;
        let zoom = null;
        if (centro) {
          const c0 = Cesium.Cartographic.fromCartesian(centro);
          lon = Cesium.Math.toDegrees(c0.longitude);
          lat = Cesium.Math.toDegrees(c0.latitude);
          zoom = this.zoomDesdeEscala_(escena, camara, centro, ancho, alto);
          zoom = this.zoomConCobertura_(viewer, zoom, ancho, alto);
        }

        // Mirando al horizonte o al cielo el rayo central puede no tocar el
        // globo. En vez de congelar el overlay se conserva el último centro
        // válido y se siguen actualizando rumbo e inclinación.
        const ultima = this.ultimaVista_;
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
          if (ultima && Number.isFinite(ultima.lon) && Number.isFinite(ultima.lat)) {
            lon = ultima.lon;
            lat = ultima.lat;
          } else {
            const posicion = camara.positionCartographic
              || Cesium.Cartographic.fromCartesian(camara.position);
            lon = Cesium.Math.toDegrees(posicion.longitude);
            lat = Cesium.Math.toDegrees(posicion.latitude);
          }
        }
        if (!Number.isFinite(zoom)) {
          zoom = ultima && Number.isFinite(ultima.zoom) ? ultima.zoom : 2;
        }

        const pitchCes = Cesium.Math.toDegrees(camara.pitch);
        const inclinacion = Number.isFinite(pitchCes)
          ? Math.max(0, Math.min(this.maxPitch_(), pitchCes + 90))
          : 0;

        return {
          lon: lon,
          lat: lat,
          zoom: zoom,
          rumbo: this.rumboDesdeCamara_(camara, centro, escena.globe.ellipsoid),
          inclinacion: inclinacion
        };
      }

      /**
       * Zoom de MapLibre a partir de la escala en el centro de la pantalla.
       * Se usa el campo de vista vertical del frustum de Cesium; si no está
       * disponible, se mide con dos rayos al elipsoide.
       * @param {Object} escena La escena de Cesium.
       * @param {Object} camara La cámara de Cesium.
       * @param {Object} centro Punto (terreno o elipsoide) bajo el centro.
       * @param {number} ancho Ancho del canvas en píxeles CSS.
       * @param {number} alto Alto del canvas en píxeles CSS.
       * @returns {number|null} Zoom de MapLibre o null.
       */
      zoomDesdeEscala_(escena, camara, centro, ancho, alto) {
        const Cesium = window.Cesium;
        if (!Cesium) return null;

        const fovy = this.campoVistaVerticalRad_(camara);
        let metrosPorPixel = null;

        if (fovy > 0) {
          const distancia = Cesium.Cartesian3.distance(camara.position, centro);
          if (distancia > 0) {
            metrosPorPixel = 2 * distancia * Math.tan(fovy / 2) / alto;
          }
        }

        if (!(metrosPorPixel > 0)) {
          const k = Math.max(20, Math.min(PIXELES_MEDIDA, Math.floor(Math.min(ancho, alto) / 4)));
          const derecha = this.puntoElipsoide_(escena, camara, ancho / 2 + k, alto / 2);
          if (derecha) {
            const c0 = Cesium.Cartographic.fromCartesian(centro);
            const c1 = Cesium.Cartographic.fromCartesian(derecha);
            const distancia = new Cesium.EllipsoidGeodesic(c0, c1).surfaceDistance;
            if (distancia > 0) metrosPorPixel = distancia / k;
          }
        }

        if (!(metrosPorPixel > 0)) return null;
        const c0 = Cesium.Cartographic.fromCartesian(centro);
        const lat = Cesium.Math.toDegrees(c0.latitude);
        return Math.log2(
          METROS_POR_PIXEL_ZOOM_0 * Math.cos(lat * Math.PI / 180) / metrosPorPixel
        );
      }

      /**
       * Campo de vista vertical del frustum de Cesium, en radianes.
       * @param {Object} camara La cámara de Cesium.
       * @returns {number|null}
       */
      campoVistaVerticalRad_(camara) {
        const frustum = camara && camara.frustum;
        if (!frustum) return null;
        let fovy = frustum.fovy;
        if (!(fovy > 0) && frustum.fov > 0 && frustum.aspectRatio > 0) {
          fovy = 2 * Math.atan(Math.tan(frustum.fov / 2) / frustum.aspectRatio);
        }
        return fovy > 0 ? fovy : null;
      }

      /**
       * Campo de vista vertical en grados (el que espera MapLibre).
       * @param {Object} camara La cámara de Cesium.
       * @returns {number|null}
       */
      campoVistaVertical_(camara) {
        const Cesium = window.Cesium;
        const fovy = this.campoVistaVerticalRad_(camara);
        return fovy > 0 && Cesium ? Cesium.Math.toDegrees(fovy) : null;
      }

      /**
       * Rumbo (bearing) a partir de la dirección de la parte superior de la
       * pantalla (`camera.up`) proyectada sobre el plano tangente del centro.
       * Incluye el alabeo y no depende de que un rayo auxiliar toque tierra.
       * @param {Object} camara La cámara de Cesium.
       * @param {Object|null} centro Punto bajo el centro de la pantalla.
       * @param {Object} elipsoide Elipsoide del globo.
       * @returns {number} Grados entre 0 y 360.
       */
      rumboDesdeCamara_(camara, centro, elipsoide) {
        const Cesium = window.Cesium;
        const heading = Cesium.Math.toDegrees(camara.heading);
        if (!centro) return this.normalizarRumbo_(heading);

        const normal = elipsoide.geodeticSurfaceNormal(centro);
        const arriba = camara.up;
        const proyeccion = Cesium.Cartesian3.subtract(
          arriba,
          Cesium.Cartesian3.multiplyByScalar(
            normal,
            Cesium.Cartesian3.dot(arriba, normal),
            new Cesium.Cartesian3()
          ),
          new Cesium.Cartesian3()
        );
        if (!(Cesium.Cartesian3.magnitude(proyeccion) > 1e-12)) {
          return this.normalizarRumbo_(heading);
        }

        const c0 = Cesium.Cartographic.fromCartesian(centro);
        const lon = c0.longitude;
        const lat = c0.latitude;
        const este = new Cesium.Cartesian3(-Math.sin(lon), Math.cos(lon), 0);
        const norte = new Cesium.Cartesian3(
          -Math.sin(lat) * Math.cos(lon),
          -Math.sin(lat) * Math.sin(lon),
          Math.cos(lat)
        );
        const angulo = Math.atan2(
          Cesium.Cartesian3.dot(proyeccion, este),
          Cesium.Cartesian3.dot(proyeccion, norte)
        );
        return this.normalizarRumbo_(Cesium.Math.toDegrees(angulo));
      }

      /**
       * @param {number} grados Rumbo en grados.
       * @returns {number} Rumbo normalizado a [0, 360).
       */
      normalizarRumbo_(grados) {
        if (!Number.isFinite(grados)) return 0;
        const rumbo = grados % 360;
        return rumbo < 0 ? rumbo + 360 : rumbo;
      }

      /**
       * Tope de inclinación de MapLibre (85 por defecto, o el que fije la capa).
       * @returns {number}
       */
      maxPitch_() {
        const max = this.mapLibre_ && typeof this.mapLibre_.getMaxPitch === 'function'
          ? this.mapLibre_.getMaxPitch()
          : MAX_PITCH_MAPLIBRE;
        return Math.max(0, Math.min(MAX_PITCH_MAPLIBRE, max));
      }

      /**
       * Punto del terreno (o del elipsoide) bajo un píxel.
       * @param {Object} escena La escena de Cesium.
       * @param {Object} camara La cámara de Cesium.
       * @param {number} x Píxel horizontal.
       * @param {number} y Píxel vertical.
       * @returns {Object|null} `Cesium.Cartesian3` o null si el rayo no toca.
       */
      puntoSuelo_(escena, camara, x, y) {
        const Cesium = window.Cesium;
        const ventana = new Cesium.Cartesian2(x, y);
        let punto = null;
        try {
          punto = escena.globe.pick(camara.getPickRay(ventana), escena);
        } catch (e) {
          punto = null;
        }
        if (this.puntoVisible_(camara, punto) && this.terrenoEnRango_(camara, punto)) {
          this.sueloEsTerreno_ = true;
          return punto;
        }
        // Sin teselas del terreno el rayo solo corta el elipsoide, que a poca
        // altura y con inclinación cae mucho más lejos que el suelo real. Se
        // usa como respaldo, pero se anota para reintentar cuando el terreno
        // esté cargado (si no, el zoom se queda congelado en ese valor).
        this.sueloEsTerreno_ = false;
        try {
          punto = camara.pickEllipsoid(ventana, escena.globe.ellipsoid);
        } catch (e) {
          punto = null;
        }
        return this.puntoVisible_(camara, punto) ? punto : null;
      }

      /**
       * Descarta lecturas de terreno más lejanas que el corte con el elipsoide:
       * mirando al suelo el rayo no puede ir más allá, así que un punto más
       * lejano es una lectura mala (la cara opuesta, o el elipsoide cuando aún
       * no hay teselas) y dejaba el zoom congelado en un valor absurdo. Se mide
       * con el pitch de la cámara porque `puntoSuelo_` solo se usa en el centro
       * de la pantalla, donde el rayo va en la dirección de la vista.
       * @param {Object} camara La cámara de Cesium.
       * @param {Object} punto `Cesium.Cartesian3` candidato.
       * @returns {boolean}
       */
      terrenoEnRango_(camara, punto) {
        if (!punto) return false;
        const altura = camara.positionCartographic
          ? camara.positionCartographic.height
          : 0;
        const seno = Math.abs(Math.sin(camara.pitch || 0));
        if (!(altura > 0) || seno < 1e-4) return true;
        const distancia = window.Cesium.Cartesian3.distance(camara.position, punto);
        return distancia <= (altura / seno) * 1.15 + 1000;
      }

      /**
       * Descarta intersecciones que no sirven para centrar el overlay: detrás
       * de la cámara o en la cara opuesta del elipsoide (cuando el rayo pasa
       * por encima del horizonte, `pickEllipsoid` puede devolver un punto a
       * miles de kilómetros).
       * @param {Object} camara La cámara de Cesium.
       * @param {Object|null} punto `Cesium.Cartesian3` candidato.
       * @returns {boolean}
       */
      puntoVisible_(camara, punto) {
        if (!punto) return false;
        const Cesium = window.Cesium;
        const posicion = camara.position;
        const dx = punto.x - posicion.x;
        const dy = punto.y - posicion.y;
        const dz = punto.z - posicion.z;
        const distancia = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (!(distancia > 0)) return false;

        const delante = dx * camara.direction.x
          + dy * camara.direction.y
          + dz * camara.direction.z;
        if (delante <= 0) return false;

        const altura = camara.positionCartographic
          ? camara.positionCartographic.height
          : 0;
        const horizonte = Math.sqrt(
          Math.max(0, 2 * 6378137 * Math.max(0, altura) + altura * altura)
        );
        return distancia <= Math.max(100000, horizonte * 2 + 50000);
      }

      /**
       * Punto del elipsoide bajo un píxel (sin consultar el terreno). Se usa
       * como reserva para medir la escala cuando el frustum no da el FOV.
       * @param {Object} escena La escena de Cesium.
       * @param {Object} camara La cámara de Cesium.
       * @param {number} x Píxel horizontal.
       * @param {number} y Píxel vertical.
       * @returns {Object|null} `Cesium.Cartesian3` o null si el rayo no toca.
       */
      puntoElipsoide_(escena, camara, x, y) {
        const Cesium = window.Cesium;
        const elipsoide = escena.globe && escena.globe.ellipsoid
          ? escena.globe.ellipsoid
          : Cesium.Ellipsoid.WGS84;
        try {
          const punto = camara.pickEllipsoid(new Cesium.Cartesian2(x, y), elipsoide);
          return this.puntoVisible_(camara, punto) ? punto : null;
        } catch (e) {
          return null;
        }
      }

      // ── Visibilidad, opacidad y orden ────────────────────────────────────

      setVisible(visible) {
        const estaba = this.visibility;
        this.visibility = visible;
        if (this.overlay_) this.overlay_.style.display = visible ? 'block' : 'none';
        // Con drape, el div está oculto con `visibility` (para no pintar dos
        // veces) y quien manda es la primitiva; también en los modos planos, donde
        // el drape cae sobre el terreno igual que en 3D (ver `usaDrape_`).
        if (this.drape_ && this.drape_.primitiva) {
          this.drape_.primitiva.activa = visible !== false && this.usaDrape_();
        }
        // Al volver a mostrarla hay que ponerse al día: mientras estaba oculta
        // no se ha llamado a `jumpTo`.
        if (visible && !estaba) {
          this.drapeSucia_ = true;
          this.sincronizar_(true);
        }
      }

      isVisible() {
        return this.visibility;
      }

      setOpacity(opacidad) {
        const valor = typeof opacidad === 'string' ? Number(opacidad) : opacidad;
        this.opacity_ = valor;
        // El drape lee la opacidad del uniform en cada frame (`opacidad_`); el
        // canvas se sigue ajustando para el modo plano.
        if (this.mapLibre_) this.mapLibre_.getCanvas().style.opacity = String(valor);
      }

      getOpacity() {
        return this.opacity_;
      }

      // El overlay no está en `imageryLayers`: el orden lo da el DOM (la capa
      // que se añade después queda encima). Se guarda el valor y no se toca nada
      // para que `setZIndex` de la base no intente recolocar una capa que no
      // existe.
      setZIndex(zindex) {
        this.zIndex_ = zindex;
      }

      getZIndex() {
        return this.zIndex_;
      }

      // ── Estilo ───────────────────────────────────────────────────────────

      /**
       * Aplica `disableBackgroundColor` a la capa `background` del estilo, igual
       * que la implementación de OpenLayers: `true` deja el fondo transparente
       * (para pintar sobre el mapa de Cesium) y `false` lo pone opaco (la capa
       * funciona como capa base).
       *
       * Si el estilo no tiene capa `background` no se hace nada. Medido: el estilo
       * de BTN Completa no la tiene (0 capas de fondo de 337), y en 2D eso le
       * revienta a la implementación de OpenLayers, que hace
       * `getStyle().layers.find(l => l.type === 'background').id` sin comprobar el
       * resultado (TypeError: no se puede leer 'id' de undefined, en
       * apiidee-1.2.0.ol.min.js). Aquí se comprueba.
       */
      aplicarFondo_() {
        if (!this.mapLibre_ || this.disableBackgroundColor === undefined) return;
        let capaFondo = null;
        try {
          capaFondo = (this.mapLibre_.getStyle().layers || []).find((l) => l.type === 'background');
        } catch (e) {
          return;
        }
        if (!capaFondo) return;

        const color = this.disableBackgroundColor === true ? 'transparent' : '#f2f2f2';
        try {
          this.mapLibre_.setPaintProperty(capaFondo.id, 'background-color', color);
        } catch (e) { /* el estilo aún no está listo */ }
      }

      setStyleMap(estilo) {
        if (!this.mapLibre_) return;
        try {
          this.mapLibre_.setStyle(estilo);
        } catch (e) {
          console.warn('maplibreLayer: no se pudo aplicar el estilo', e);
        }
      }

      getMapLibreStyleFromId(ids) {
        if (!this.mapLibre_) return [];
        const capas = (this.mapLibre_.getStyle() || {}).layers || [];
        return (ids && ids.length) ? capas.filter((c) => ids.indexOf(c.id) !== -1) : capas;
      }

      setPaintProperty(capa, propiedad, valor) {
        if (!this.mapLibre_) return;
        try { this.mapLibre_.setPaintProperty(capa, propiedad, valor); } catch (e) { /* defensivo */ }
      }

      setLayoutProperty(capa, propiedad, valor) {
        if (!this.mapLibre_) return;
        try { this.mapLibre_.setLayoutProperty(capa, propiedad, valor); } catch (e) { /* defensivo */ }
      }

      // ── Consultas ────────────────────────────────────────────────────────

      getProjection() {
        return this.projection_;
      }

      /**
       * Entidades pintadas ahora mismo. Filtra las capas internas de MapLibre
       * (como 'background', 'hillshade' o 'place_label') para no devolver ruido.
       * @param {Array<string>} [soloCapas] Opcional: nombres de capas permitidas.
       * @returns {Array}
       */
            /**
       * Entidades pintadas ahora mismo. Filtra las capas internas de MapLibre
       * para no devolver ruido, a menos que se indique explícitamente que se quieren.
       * @param {Array<string>} [soloCapas] Opcional: nombres de capas permitidas (sourceLayer).
       * @param {boolean} [incluirInternas=false] Opcional: si true, no filtra las internas.
       * @returns {Array}
       */
      getFeatures(soloCapas, incluirInternas = false) {
        if (!this.mapLibre_) return [];
        try {
          const features = this.mapLibre_.queryRenderedFeatures();
          return features.filter((f) => {
            const layer = f.layer;
            if (!layer) return false;
            
            const sourceLayer = layer.source_layer || f.sourceLayer;
            const layerId = layer.id;
            
            // Si no se pide incluir internas, descartamos capas de sistema
            if (!incluirInternas) {
              if (layerId === 'background' || layerId === 'background-fade' || layerId.includes('hillshade') || layerId.includes('contour')) return false;
            }
            
            // Si el usuario especifica un filtro (soloCapas es un Array), lo aplicamos
            if (soloCapas && Array.isArray(soloCapas)) {
               return soloCapas.includes(sourceLayer);
            }
            
            return true;
          });
        } catch (e) { return []; }
      }

      getFeatureById(id) {
        return this.getFeatures().filter((f) => f && ((f.properties && f.properties.id === id) || f.id === id));
      }
    };
  }

  /**
   * Estilo serializado (base64) que la API usa en los enlaces compartidos.
   * @param {string} estilo Texto en base64.
   * @returns {Object|null} El estilo, o null si no hay o no se puede leer.
   */
  function leerEstilo(estilo) {
    if (typeof estilo !== 'string' || !estilo) return null;
    try {
      return JSON.parse(decodeURIComponent(escape(window.atob(estilo.replace(' ', '+')))));
    } catch (e) {
      return null;
    }
  }

  /* ------------------------------------------------------------------ *
   * La fachada
   *
   * Sustituye a `IDEE.layer.MapLibre`. Hereda de la MISMA clase base que la
   * fachada del bundle (para no perder nada del contrato de capa) y replica sus
   * miembros públicos, que son los que usan los visualizadores y la propia API.
   * ------------------------------------------------------------------ */

  /**
   * @param {Function} Base Clase base de la fachada del bundle.
   * @param {Function} Impl Implementación creada con `crearImplementacion`.
   * @returns {Function} Clase que se registra como `IDEE.layer.MapLibre`.
   */
  function crearFachada(Base, Impl) {
    class FachadaMapLibre extends Base {
      constructor(parameters, options, vendorOptions) {
        const params = Object.assign({}, parameters || {}, options || {});
        params.type = 'MapLibre';
        if (params.maxExtent) {
          params.maxExtent = undefined;
          console.warn('La propiedad maxExtent no está soportada en las capas MapLibre');
        }

        const impl = new Impl(params, options || {}, vendorOptions || {});
        super(params, impl);
        impl.facade = this;

        this.constructorParameters = { parameters: parameters, options: options, vendorOptions: vendorOptions };
        this.infoEventType = params.infoEventType || 'click';
        this.disableBackgroundColor = options && options.disableBackgroundColor !== undefined
          ? options.disableBackgroundColor
          : undefined;

        // Los setters de la fachada escriben en la implementación.
        this.extract = params.extract === undefined ? true : params.extract;
        this.template = params.template;
        this.maplibrestyle = params.maplibrestyle;

        this.minZoom = (options && options.minZoom) || Number.NEGATIVE_INFINITY;
        this.maxZoom = (options && options.maxZoom) || Number.POSITIVE_INFINITY;
      }

      get extract() {
        return this.getImpl().extract;
      }

      set extract(valor) {
        // Mismo trato que la fachada del bundle: sin valor, `true`; y los textos
        // ('true'/'false') se convierten, porque los parámetros pueden venir de
        // atributos HTML.
        if (valor === undefined) {
          this.getImpl().extract = true;
        } else if (typeof valor === 'string') {
          this.getImpl().extract = valor.trim() === 'true';
        } else {
          this.getImpl().extract = valor;
        }
      }

      get template() {
        return this.getImpl().template;
      }

      set template(valor) {
        this.getImpl().template = valor;
      }

      get maplibrestyle() {
        return this.getImpl().maplibrestyle;
      }

      set maplibrestyle(valor) {
        if (valor === undefined) return;
        this.getImpl().maplibrestyle = valor;
        if (this.getImpl().getLayer && this.getImpl().getLayer()) this.getImpl().setStyleMap(valor);
      }

      get url() {
        return this.getImpl().url;
      }

      set url(valor) {
        if (valor === undefined) return;
        this.getImpl().url = valor;
        if (this.getImpl().getLayer && this.getImpl().getLayer()) this.getImpl().setStyleMap(valor);
      }

      getStyle() {
        return undefined;
      }

      setMaxExtent() { /* no soportado */ }

      setFilter() { /* no soportado */ }

      addFeatures() { /* no soportado */ }

      removeFeatures() { /* no soportado */ }

      refresh() { /* no soportado */ }

      redraw() { /* no soportado */ }

      toGeoJSON() { /* no soportado */ }

      getFeatureById(id) {
        return this.getImpl().getFeatureById(id);
      }

      setMapLibreStyleFromId(lista) {
        if (!Array.isArray(lista)) return;
        lista.forEach(({ id, paint, layout }) => {
          if (paint) paint.forEach(({ property, value }) => this.setPaintProperty(id, property, value));
          if (layout) layout.forEach(({ property, value }) => this.setLayoutProperty(id, property, value));
        });
      }

      getMapLibreStyleFromId(ids) {
        return this.getImpl().getMapLibreStyleFromId(ids || []);
      }

      setPaintProperty(capa, propiedad, valor) {
        this.getImpl().setPaintProperty(capa, propiedad, valor);
      }

      setLayoutProperty(capa, propiedad, valor) {
        this.getImpl().setLayoutProperty(capa, propiedad, valor);
      }

      getProjection() {
        return this.getImpl().getProjection();
      }

      getGeometryType() {
        return null;
      }

      getFeatures() {
        return this.getImpl().getFeatures();
      }

      equals(otra) {
        let igual = false;
        if (otra instanceof FachadaMapLibre) {
          igual = this.url === otra.url;
          igual = igual && this.name === otra.name;
          igual = igual && this.idLayer === otra.idLayer;
          igual = igual && this.template === otra.template;
        }
        return igual;
      }
    }

    return FachadaMapLibre;
  }

  /* ------------------------------------------------------------------ *
   * Instalación
   *
   * Es un parche de arranque, no un plugin: tiene que estar puesto antes de que
   * `mapa()` cree capas (las capas base y las rápidas se resuelven ahí). Se
   * aplica al cargar el script, se reintenta cada 10 ms mientras la build de
   * Cesium no exista y se re-aplica cuando termina de ejecutarse el <script> de
   * la build (el cambio 2D/3D la recarga y `window.IDEE` es un objeto nuevo).
   * ------------------------------------------------------------------ */

  let fachadaInstalada = null;

  /**
   * ¿Es una capa MapLibre de las nuestras? Por tipo (el de la API) o por clase.
   * @param {Object} capa Facade de capa.
   * @returns {boolean}
   */
  function esCapaMapLibre(capa) {
    if (!capa) return false;
    if (fachadaInstalada && capa instanceof fachadaInstalada) return true;
    return capa.type === 'MapLibre';
  }

  /**
   * ¿Casa una capa MapLibre con el filtro que recibe `getUnknowLayers_`?
   *
   * El impl de Cesium devuelve TODAS las capas de tipo desconocido aunque se le
   * pase un filtro, y de ahí cuelga un efecto colateral medido: al cambiar de
   * capa base, `facade.removeLayers(base)` hace `getLayers(base)` y ese listado
   * incluye las MapLibre; la base se lleva por delante la capa de la página.
   * Aquí se replica el filtro de la API (capa, objeto con name/type/legend,
   * idLayer o cadena) para poder descartar las que no casen.
   *
   * @param {Object} capa Capa MapLibre.
   * @param {*} filtro Filtro recibido por `getUnknowLayers_`.
   * @returns {boolean}
   */
  function capaCoincideFiltro(capa, filtro) {
    if (filtro === undefined || filtro === null) return true;
    if (Array.isArray(filtro)) {
      if (!filtro.length) return true;
      return filtro.some((f) => capaCoincideFiltro(capa, f));
    }
    if (typeof filtro === 'string') {
      return capa.name === filtro || capa.idLayer === filtro || capa.legend === filtro;
    }
    if (typeof filtro !== 'object') return true;
    if (filtro === capa) return true;
    if (filtro.idLayer && capa.idLayer === filtro.idLayer) return true;

    let tieneCriterio = false;
    if (filtro.name) {
      tieneCriterio = true;
      if (capa.name !== filtro.name) return false;
    }
    if (filtro.type) {
      tieneCriterio = true;
      if (capa.type !== filtro.type) return false;
    }
    if (filtro.legend) {
      tieneCriterio = true;
      if (capa.legend !== filtro.legend) return false;
    }
    if (tieneCriterio) return true;
    // Solo venía idLayer y no ha casado antes: no es esta capa.
    return !filtro.idLayer;
  }

  /**
   * Parchea la implementación del mapa para que sepa qué hacer con una capa
   * `MapLibre`.
   *
   * Medido: `IDEE.impl.Map.addLayers` mira el tipo y solo tiene rama para WMS,
   * WMTS, KML, WFS, OGCAPIFeatures, MBTiles, XYZ, TMS, Tiles3D y Terrain; para
   * el resto hace `know(tipo) || (addUnknowLayers_ + facadeMap_.addUnknowLayers_)`,
   * y en la lista de `know` del módulo de tipos están MVT y MapLibre... pero sin
   * rama. O sea que una capa `MapLibre` se ignora EN SILENCIO: no se anade, no
   * aparece en `getLayers()` y no dispara el `addTo` de su implementación.
   * (`Vector` no está en `know`, y por eso las capas de ext/MVTLayer sí entran
   * por la vía de las no clasificadas.)
   *
   * Aquí se hace lo mismo que hace el propio impl con las capas que no conoce:
   * `addUnknowLayers_` la mete en `layers_` y llama a `getImpl().addTo()`, y
   * `facadeMap_.addUnknowLayers_` dispara el evento de capa anadida. Lo mismo en
   * la retirada, porque `removeLayers` reparte por tipo y tampoco tiene rama para
   * `MapLibre`: sin esto la capa se quedaría en el mapa.
   *
   * Y como `getUnknowLayers_` filtra por `!know(tipo)`, la capa entraría en
   * `layers_` pero no saldría en `getLayers()` (que arma la lista con los getters
   * por tipo más ese cajón): se parchea también para que la incluya.
   *
   * @param {Function} ImplMap Implementación del mapa de Cesium.
   */
  function parchearMapaImpl(ImplMap) {
    if (!ImplMap || !ImplMap.prototype) return;
    const proto = ImplMap.prototype;
    if (proto.__maplibreLayerParche) return;

    const addLayersOriginal = proto.addLayers;
    const removeLayersOriginal = proto.removeLayers;
    const getUnknowLayersOriginal = proto.getUnknowLayers_;
    if (typeof addLayersOriginal !== 'function' || typeof removeLayersOriginal !== 'function'
      || typeof getUnknowLayersOriginal !== 'function') return;

    proto.addLayers = function (capas) {
      const lista = Array.isArray(capas) ? capas : (capas === undefined ? [] : [capas]);
      const nuestras = lista.filter(esCapaMapLibre);
      const resto = lista.filter((c) => nuestras.indexOf(c) === -1);

      nuestras.forEach((capa) => {
        try {
          this.addUnknowLayers_([capa]);
          this.facadeMap_.addUnknowLayers_(capa);
        } catch (e) {
          console.warn('maplibreLayer: no se pudo anadir la capa al mapa', e);
        }
      });

      if (resto.length) addLayersOriginal.call(this, resto);
      return this;
    };

    proto.removeLayers = function (capas) {
      const lista = Array.isArray(capas) ? capas : (capas === undefined ? [] : [capas]);
      const nuestras = lista.filter(esCapaMapLibre);

      if (nuestras.length) {
        try {
          this.removeUnknowLayers_(nuestras);   // quita de `layers_` y llama a `destroy()`
        } catch (e) {
          console.warn('maplibreLayer: no se pudo quitar la capa del mapa', e);
        }
      }

      // Se le pasa la lista entera para que la API dispare sus eventos con
      // todas las capas; de las nuestras ya no queda nada que quitar.
      return removeLayersOriginal.call(this, lista);
    };

    proto.getUnknowLayers_ = function (filtro) {
      const lista = getUnknowLayersOriginal.call(this, filtro) || [];
      // El impl devuelve todas las de tipo desconocido aunque se le pase un
      // filtro. Se descartan las MapLibre que no casen para que getLayers() y
      // removeLayers() por otra capa no se las lleven por delante.
      const resultado = lista.filter((capa) => !esCapaMapLibre(capa) || capaCoincideFiltro(capa, filtro));
      (this.layers_ || []).forEach((capa) => {
        if (!esCapaMapLibre(capa) || resultado.indexOf(capa) !== -1) return;
        if (!capaCoincideFiltro(capa, filtro)) return;
        resultado.push(capa);
      });
      return resultado;
    };

    proto.__maplibreLayerParche = true;
  }

  /* ------------------------------------------------------------------ *
   * 2D: el mapa en una proyección que no es Web Mercator
   *
   * La capa de la API entrega el canvas de MapLibre como elemento y OL lo
   * compone tal cual, así que fuera de mercator hay que repintarlo. Ver el
   * apartado «Y CON EL MAPA EN OTRA PROYECCIÓN» de la cabecera.
   * ------------------------------------------------------------------ */

  // Trozos por lado de la rejilla con la que se reproyecta. Mercator, UTM y las
  // geográficas son proyecciones suaves, así que dentro de un trozo la
  // transformación es casi afín: con 6×6 el error de la aproximación se queda
  // por debajo del píxel incluso con el globo entero en pantalla (ver README).
  const TROZOS_REPROYECCION = 6;

  // Códigos de Web Mercator, la única proyección que pinta MapLibre. Los alias
  // son la misma proyección y se aceptan para no reproyectar de más.
  const CODIGOS_MERCATOR = ['EPSG:3857', 'EPSG:900913', 'EPSG:102100', 'EPSG:3785'];

  const RADIANES = Math.PI / 180;
  const RADIO_ESFERA_MERCATOR = 6378137;
  const MUNDO_MERCATOR = 2 * Math.PI * RADIO_ESFERA_MERCATOR;

  /**
   * ¿La proyección de la vista es Web Mercator? Es la única que MapLibre pinta
   * tal cual; con cualquier otra hay que reproyectar.
   * @param {Object} proyeccion Proyección de OL (`ol.proj.Projection`).
   * @returns {boolean}
   */
  function esProyeccionMercator(proyeccion) {
    let codigo = '';
    try {
      codigo = (proyeccion && typeof proyeccion.getCode === 'function')
        ? proyeccion.getCode()
        : ((proyeccion && proyeccion.code) || '');
    } catch (e) {
      codigo = '';
    }
    return CODIGOS_MERCATOR.indexOf(String(codigo).toUpperCase()) !== -1;
  }

  /**
   * Aplica una matriz de `ol/transform` (las de `frameState`) a un punto.
   * @param {Array<number>} transform Matriz de 6 valores.
   * @param {number} x Coordenada X.
   * @param {number} y Coordenada Y.
   * @returns {Array<number>} Punto transformado.
   */
  function transformarPunto(transform, x, y) {
    return [
      transform[0] * x + transform[2] * y + transform[4],
      transform[1] * x + transform[3] * y + transform[5]
    ];
  }

  /**
   * Longitud y latitud de una coordenada en la proyección de la vista.
   *
   * Se usa la transformación de OpenLayers (la misma que usa la capa de la
   * librería con `toLonLat`) y, si no está expuesta, la de la API. Devuelve
   * `null` si no se puede transformar.
   * @param {Array<number>} coordenada Coordenada en la proyección de la vista.
   * @param {Object} proyeccion Proyección de OL.
   * @returns {Array<number>|null} `[longitud, latitud]` en grados.
   */
  function lonLatDeCoordenada(coordenada, proyeccion) {
    try {
      const ol = window.ol;
      if (ol && ol.proj && typeof ol.proj.toLonLat === 'function') {
        const lonlat = ol.proj.toLonLat(coordenada, proyeccion);
        if (lonlat && isFinite(lonlat[0]) && isFinite(lonlat[1])) return lonlat;
      }
      const IDEE = window.IDEE || window.M;
      const codigo = proyeccion && ((proyeccion.getCode && proyeccion.getCode()) || proyeccion.code);
      if (IDEE && IDEE.utils && typeof IDEE.utils.reproject === 'function' && codigo) {
        const lonlat = IDEE.utils.reproject(
          [coordenada[0], coordenada[1]], String(codigo), 'EPSG:4326',
        );
        if (lonlat && isFinite(lonlat[0]) && isFinite(lonlat[1])) return lonlat;
      }
    } catch (e) {
      /* sin transformación no se reproyecta: se queda el canvas de MapLibre */
    }
    return null;
  }

  /**
   * Longitud y latitud a Web Mercator (metros), la proyección de MapLibre.
   * @param {number} lon Longitud en grados.
   * @param {number} lat Latitud en grados.
   * @returns {Array<number>} `[x, y]` en metros.
   */
  function mercatorDeLonLat(lon, lat) {
    const fi = Math.max(-MAX_LAT_MERCATOR, Math.min(MAX_LAT_MERCATOR, lat)) * RADIANES;
    return [
      RADIO_ESFERA_MERCATOR * lon * RADIANES,
      RADIO_ESFERA_MERCATOR * Math.log(Math.tan(Math.PI / 4 + fi / 2))
    ];
  }

  /**
   * Web Mercator (metros) a longitud y latitud.
   * @param {number} x X en metros.
   * @param {number} y Y en metros.
   * @returns {Array<number>} `[longitud, latitud]` en grados.
   */
  function lonLatDeMercator(x, y) {
    return [
      (x / RADIO_ESFERA_MERCATOR) / RADIANES,
      (2 * Math.atan(Math.exp(y / RADIO_ESFERA_MERCATOR)) - Math.PI / 2) / RADIANES
    ];
  }

  /**
   * Desenvuelve una longitud para que quede a menos de media vuelta de otra.
   * Sin esto, una vista a caballo del antimeridiano daría un rectángulo mercator
   * de 360° y MapLibre se iría al zoom 0.
   * @param {number} lon Longitud en grados.
   * @param {number} referencia Longitud de referencia en grados.
   * @returns {number} Longitud equivalente, desenvuelta.
   */
  function desenvolverLongitud(lon, referencia) {
    return lon + 360 * Math.round((referencia - lon) / 360);
  }

  /**
   * Contenedor que se le da a OL con la capa ya reproyectada.
   *
   * Es un div como el de MapLibre (`position: absolute`, 100%×100%), porque OL
   * compone los elementos de capa en el div `.ol-layers` y reutiliza el
   * contenedor de la capa anterior cuando la clase coincide: devolver un canvas
   * pelado haría que otra capa de imagen pintara encima.
   * @param {Object} renderer Renderer de la capa MapLibre.
   * @returns {HTMLElement} Contenedor con el canvas de la reproyección.
   */
  function cajaReproyectada(renderer) {
    if (renderer.__maplibreCaja) return renderer.__maplibreCaja;

    const caja = document.createElement('div');
    caja.className = 'g-maplibreLayer-reproyectado';
    caja.style.position = 'absolute';
    caja.style.width = '100%';
    caja.style.height = '100%';
    // El mapa tiene que seguir recibiendo el ratón.
    caja.style.pointerEvents = 'none';

    const lienzo = document.createElement('canvas');
    lienzo.className = 'g-maplibreLayer-reproyectado-canvas';
    lienzo.style.position = 'absolute';
    lienzo.style.left = '0';
    lienzo.style.top = '0';
    caja.appendChild(lienzo);

    renderer.__maplibreCaja = caja;
    return caja;
  }

  /**
   * Vista de MapLibre (en mercator) que cubre lo que se ve, y los datos para
   * pasar de mercator a píxeles del canvas de MapLibre.
   *
   * El encuadre se pide «cubriendo»: el zoom es el del lado de pantalla que más
   * aprieta, para que el rectángulo mercator de las esquinas quepa entero y no
   * falte contenido en ninguna. Si el centro o el zoom los recorta MapLibre
   * (`minZoom`/`maxZoom`, latitud límite), se leen de vuelta y se usan esos.
   *
   * @param {Object} renderer Renderer de la capa.
   * @param {Object} mapLibre Mapa de MapLibre de la capa.
   * @param {Object} frameState Estado del frame de OL.
   * @returns {Object|null} Encuadre, o `null` si no se puede calcular.
   */
  function encuadrarMapLibre(renderer, mapLibre, frameState) {
    const ancho = frameState.size[0];
    const alto = frameState.size[1];
    const transform = frameState.pixelToCoordinateTransform;
    const proyeccion = frameState.viewState.projection;
    if (!transform || !ancho || !alto) return null;

    const centro = lonLatDeCoordenada(transformarPunto(transform, ancho / 2, alto / 2), proyeccion);
    if (!centro) return null;

    let xmin = Infinity;
    let xmax = -Infinity;
    let ymin = Infinity;
    let ymax = -Infinity;
    const esquinas = [[0, 0], [ancho, 0], [0, alto], [ancho, alto]];
    for (let i = 0; i < esquinas.length; i++) {
      const lonlat = lonLatDeCoordenada(
        transformarPunto(transform, esquinas[i][0], esquinas[i][1]), proyeccion,
      );
      if (!lonlat) return null;
      const merc = mercatorDeLonLat(desenvolverLongitud(lonlat[0], centro[0]), lonlat[1]);
      if (!isFinite(merc[0]) || !isFinite(merc[1])) return null;
      if (merc[0] < xmin) xmin = merc[0];
      if (merc[0] > xmax) xmax = merc[0];
      if (merc[1] < ymin) ymin = merc[1];
      if (merc[1] > ymax) ymax = merc[1];
    }

    const anchoMercator = xmax - xmin;
    const altoMercator = ymax - ymin;
    if (!(anchoMercator > 0) || !(altoMercator > 0)) return null;

    // Píxeles por metro que se pueden gastar en cada eje; el que menos deja es
    // el que manda para que el rectángulo entre entero.
    const zoom = Math.log2(METROS_POR_PIXEL_ZOOM_0
      * Math.min(ancho / anchoMercator, alto / altoMercator));
    const centroMercator = [(xmin + xmax) / 2, (ymin + ymax) / 2];
    const centroLonLat = lonLatDeMercator(centroMercator[0], centroMercator[1]);
    if (!isFinite(zoom) || !isFinite(centroLonLat[0]) || !isFinite(centroLonLat[1])) return null;

    const clave = [zoom, centroLonLat[0], centroLonLat[1], ancho, alto].join('|');
    if (renderer.__maplibreEncuadre !== clave) {
      renderer.__maplibreEncuadre = clave;
      // Sin rumbo ni inclinación: la rotación de la vista la mete la rejilla al
      // reproyectar, y así MapLibre no rota ni recorta nada.
      mapLibre.jumpTo({ center: centroLonLat, zoom, bearing: 0, pitch: 0 });
      // MapLibre repinta en su propio `requestAnimationFrame`, que llega
      // después de este frame de OL: sin forzarlo se compondría el canvas del
      // frame anterior (el mismo problema que en Cesium, ver `pintarMapaLibre_`).
      try {
        if (typeof mapLibre.redraw === 'function') mapLibre.redraw();
        else if (typeof mapLibre._render === 'function') mapLibre._render(performance.now());
      } catch (e) {
        /* se queda el repintado asíncrono */
      }
    }

    // La vista REAL: MapLibre recorta el zoom a su `minZoom`/`maxZoom` y la
    // latitud a ±85°.
    let centroReal = null;
    let zoomReal = null;
    try {
      centroReal = mapLibre.getCenter();
      zoomReal = mapLibre.getZoom();
    } catch (e) {
      return null;
    }
    if (!centroReal || !isFinite(zoomReal)) return null;
    const mercatorReal = mercatorDeLonLat(centroReal.lng, centroReal.lat);
    if (!isFinite(mercatorReal[0]) || !isFinite(mercatorReal[1])) return null;

    // El centro puede venir envuelto a [-180, 180] y las esquinas no: se lleva
    // al mismo «mundo» que el rectángulo.
    const cx = mercatorReal[0]
      + MUNDO_MERCATOR * Math.round((centroMercator[0] - mercatorReal[0]) / MUNDO_MERCATOR);
    const cy = mercatorReal[1];
    const centroUsado = lonLatDeMercator(cx, cy);

    const lienzo = mapLibre.getCanvas();
    const anchoCss = (lienzo && lienzo.clientWidth) || ancho;
    const altoCss = (lienzo && lienzo.clientHeight) || alto;
    if (!anchoCss || !altoCss || !lienzo.width || !lienzo.height) return null;

    return {
      cx,
      cy,
      // Metros de terreno por píxel de MapLibre (teselas de 512 px).
      mpp: METROS_POR_PIXEL_ZOOM_0 / Math.pow(2, zoomReal),
      anchoCss,
      altoCss,
      // Píxeles de canvas por píxel CSS (el `devicePixelRatio` de MapLibre,
      // que no tiene por qué ser el de OL).
      fx: lienzo.width / anchoCss,
      fy: lienzo.height / altoCss,
      lonRef: centroUsado[0],
      clave
    };
  }

  /**
   * Píxel de pantalla (CSS) a píxel del canvas de MapLibre.
   * @param {Object} frameState Estado del frame de OL.
   * @param {number} px X en píxeles CSS de pantalla.
   * @param {number} py Y en píxeles CSS de pantalla.
   * @param {Object} encuadre Encuadre devuelto por `encuadrarMapLibre`.
   * @returns {Array<number>|null} `[x, y]` en píxeles del canvas de MapLibre.
   */
  function pixelFuente(frameState, px, py, encuadre) {
    const lonlat = lonLatDeCoordenada(
      transformarPunto(frameState.pixelToCoordinateTransform, px, py),
      frameState.viewState.projection,
    );
    if (!lonlat) return null;
    const merc = mercatorDeLonLat(desenvolverLongitud(lonlat[0], encuadre.lonRef), lonlat[1]);
    if (!isFinite(merc[0]) || !isFinite(merc[1])) return null;
    return [
      ((merc[0] - encuadre.cx) / encuadre.mpp + encuadre.anchoCss / 2) * encuadre.fx,
      ((encuadre.cy - merc[1]) / encuadre.mpp + encuadre.altoCss / 2) * encuadre.fy
    ];
  }

  /**
   * Transformación afín que lleva los tres puntos origen `a`, `b`, `c` a los
   * destino `ad`, `bd`, `cd` (en ese orden y sin colinealidad).
   *
   * Va como matriz de `CanvasRenderingContext2D.transform`:
   * `[a, b, c, d, e, f]` con `(x, y) -> (a·x + c·y + e, b·x + d·y + f)`.
   * @param {Array<number>} a Origen 1.
   * @param {Array<number>} b Origen 2.
   * @param {Array<number>} c Origen 3.
   * @param {Array<number>} ad Destino 1.
   * @param {Array<number>} bd Destino 2.
   * @param {Array<number>} cd Destino 3.
   * @returns {Array<number>|null} Matriz de 6 valores, o `null` si degenera.
   */
  function afinEntre(a, b, c, ad, bd, cd) {
    const u0 = b[0] - a[0];
    const u1 = b[1] - a[1];
    const v0 = c[0] - a[0];
    const v1 = c[1] - a[1];
    const det = u0 * v1 - v0 * u1;
    if (!isFinite(det) || Math.abs(det) < 1e-9) return null;

    const p0 = bd[0] - ad[0];
    const p1 = bd[1] - ad[1];
    const q0 = cd[0] - ad[0];
    const q1 = cd[1] - ad[1];

    const a00 = (p0 * v1 - q0 * u1) / det;
    const a01 = (q0 * u0 - p0 * v0) / det;
    const a10 = (p1 * v1 - q1 * u1) / det;
    const a11 = (q1 * u0 - p1 * v0) / det;
    if (!isFinite(a00) || !isFinite(a01) || !isFinite(a10) || !isFinite(a11)) return null;

    return [
      a00,
      a10,
      a01,
      a11,
      ad[0] - (a00 * a[0] + a01 * a[1]),
      ad[1] - (a10 * a[0] + a11 * a[1])
    ];
  }

  /**
   * Rejilla de trozos con su transformación afín (canvas de MapLibre → canvas
   * propio, en píxeles de dispositivo).
   *
   * Se guarda por vista: mientras no se mueva el mapa, las transformaciones son
   * las mismas y solo hay que volver a pintar (las teselas nuevas de MapLibre
   * entran solas en el siguiente `drawImage`).
   * @param {Object} renderer Renderer de la capa.
   * @param {Object} frameState Estado del frame de OL.
   * @param {Object} encuadre Encuadre devuelto por `encuadrarMapLibre`.
   * @returns {Array<Object>} Trozos con `x`, `y`, `ancho`, `alto` y `afin`.
   */
  function rejillaReproyeccion(renderer, frameState, encuadre) {
    const vista = frameState.viewState;
    const clave = [
      vista.center[0], vista.center[1], vista.resolution, vista.rotation,
      frameState.size[0], frameState.size[1], frameState.pixelRatio, encuadre.clave
    ].join('|');
    const previa = renderer.__maplibreRejilla;
    if (previa && previa.clave === clave) return previa.trozos;

    const pr = frameState.pixelRatio || 1;
    const ancho = frameState.size[0];
    const alto = frameState.size[1];
    const trozos = [];
    for (let iy = 0; iy < TROZOS_REPROYECCION; iy++) {
      for (let ix = 0; ix < TROZOS_REPROYECCION; ix++) {
        const x0 = (ix * ancho) / TROZOS_REPROYECCION;
        const x1 = ((ix + 1) * ancho) / TROZOS_REPROYECCION;
        const y0 = (iy * alto) / TROZOS_REPROYECCION;
        const y1 = ((iy + 1) * alto) / TROZOS_REPROYECCION;
        const a = pixelFuente(frameState, x0, y0, encuadre);
        const b = pixelFuente(frameState, x1, y0, encuadre);
        const c = pixelFuente(frameState, x0, y1, encuadre);
        if (!a || !b || !c) continue;
        const afin = afinEntre(a, b, c, [x0 * pr, y0 * pr], [x1 * pr, y0 * pr], [x0 * pr, y1 * pr]);
        if (!afin) continue;
        trozos.push({
          x: x0 * pr,
          y: y0 * pr,
          ancho: (x1 - x0) * pr,
          alto: (y1 - y0) * pr,
          afin
        });
      }
    }

    renderer.__maplibreRejilla = { clave, trozos };
    return trozos;
  }

  /**
   * Pinta la capa reproyectada a la proyección de la vista.
   *
   * Hace lo que el renderer de la librería (`@geoblocks/ol-maplibre-layer`)
   * menos el `jumpTo` y el `redraw`, que aquí llevan el encuadre mercator y el
   * pintado único: el encuadre lo pone `encuadrarMapLibre` y el canvas se pinta
   * una sola vez, ya reproyectado.
   *
   * @param {Object} renderer Renderer de la capa.
   * @param {Object} impl Implementación de la capa (`IDEE.impl.layer.MapLibre`).
   * @param {Object} frameState Estado del frame de OL.
   * @returns {HTMLElement|null} Contenedor con el canvas reproyectado.
   */
  function pintarReproyectado(renderer, impl, frameState) {
    const capa = impl && impl.olLayer;
    const mapLibre = capa && capa.mapLibreMap;
    if (!mapLibre || !frameState || !frameState.size || !frameState.viewState) return null;

    const lienzoFuente = mapLibre.getCanvas();
    if (!lienzoFuente) return null;

    const caja = cajaReproyectada(renderer);

    // El contenedor de MapLibre no se le da a OL en esta vía (se le da el
    // nuestro), así que se cuelga oculto del nuestro: MapLibre mide su canvas
    // con el contenedor y sin tamaño no pintaría nada.
    const contenedor = mapLibre.getContainer();
    if (contenedor && contenedor.parentNode !== caja) {
      contenedor.style.visibility = 'hidden';
      caja.appendChild(contenedor);
    }

    const pr = frameState.pixelRatio || 1;
    if (!lienzoFuente.width
      || lienzoFuente.width !== Math.floor(frameState.size[0] * pr)
      || lienzoFuente.height !== Math.floor(frameState.size[1] * pr)) {
      try {
        mapLibre.resize();
      } catch (e) {
        /* si no se puede, se pinta con el tamaño que haya */
      }
    }

    const encuadre = encuadrarMapLibre(renderer, mapLibre, frameState);
    if (!encuadre) return null;

    const anchoPx = Math.max(1, Math.round(frameState.size[0] * pr));
    const altoPx = Math.max(1, Math.round(frameState.size[1] * pr));
    const lienzo = caja.firstElementChild;
    if (lienzo.width !== anchoPx || lienzo.height !== altoPx) {
      lienzo.width = anchoPx;
      lienzo.height = altoPx;
    }
    lienzo.style.width = frameState.size[0] + 'px';
    lienzo.style.height = frameState.size[1] + 'px';

    // OL compone el elemento con el estilo del contenedor (su opacidad y su
    // posición); la de la capa se copia igual que hace la librería.
    const opacidad = String(capa.getOpacity());
    if (caja.style.opacity !== opacidad) caja.style.opacity = opacidad;

    const contexto = lienzo.getContext('2d');
    if (!contexto) return null;
    contexto.setTransform(1, 0, 0, 1, 0, 0);
    contexto.clearRect(0, 0, anchoPx, altoPx);
    contexto.imageSmoothingEnabled = true;

    const trozos = rejillaReproyeccion(renderer, frameState, encuadre);
    for (let i = 0; i < trozos.length; i++) {
      const trozo = trozos[i];
      // El recorte va en píxeles de destino, con un píxel de más por lado para
      // que el suavizado no deje costuras entre trozos.
      contexto.save();
      contexto.beginPath();
      contexto.rect(trozo.x - 1, trozo.y - 1, trozo.ancho + 2, trozo.alto + 2);
      contexto.clip();
      contexto.transform(
        trozo.afin[0], trozo.afin[1], trozo.afin[2], trozo.afin[3],
        trozo.afin[4], trozo.afin[5],
      );
      contexto.drawImage(lienzoFuente, 0, 0);
      contexto.restore();
    }

    return caja;
  }

  /**
   * Avisa una sola vez por código de proyección de que la capa se está
   * reproyectando (y de que vuelve a pintarse tal cual en mercator).
   * @param {Object} impl Implementación de la capa.
   * @param {Object|null} proyeccion Proyección de la vista.
   */
  function avisarReproyeccion(impl, proyeccion) {
    const codigo = proyeccion
      ? String((proyeccion.getCode && proyeccion.getCode()) || proyeccion.code || '')
      : '';
    if (impl.__maplibreAvisoProyeccion === codigo) return;
    impl.__maplibreAvisoProyeccion = codigo;
    const nombre = impl.name || impl.legend || '';
    if (!codigo) {
      console.info(`maplibreLayer: la vista vuelve a Web Mercator; la capa "${nombre}" se pinta tal cual.`);
    } else {
      console.info(`maplibreLayer: la capa "${nombre}" se reproyecta de Web Mercator a ${codigo} `
        + 'del canvas de MapLibre (MapLibre solo pinta mercator).');
    }
  }

  /**
   * Envuelve el `renderFrame` del renderer de la capa para devolver el canvas
   * reproyectado cuando la vista no está en mercator.
   * @param {Object} renderer Renderer de la capa MapLibre.
   * @param {Object} impl Implementación de la capa.
   */
  function envolverRenderer(renderer, impl) {
    if (!renderer || renderer.__maplibreReproyeccion
      || typeof renderer.renderFrame !== 'function') return;
    const renderFrameOriginal = renderer.renderFrame;

    renderer.renderFrame = function (frameState, target) {
      const vista = frameState && frameState.viewState;
      if (!vista) return renderFrameOriginal.call(this, frameState, target);

      if (esProyeccionMercator(vista.projection)) {
        // El contenedor de MapLibre pudo quedarse oculto de la vía anterior.
        const contenedor = impl.olLayer && impl.olLayer.mapLibreMap
          && impl.olLayer.mapLibreMap.getContainer();
        if (contenedor) contenedor.style.visibility = '';
        const elemento = renderFrameOriginal.call(this, frameState, target);
        avisarReproyeccion(impl, null);
        return elemento;
      }

      const reproyectado = pintarReproyectado(this, impl, frameState);
      if (reproyectado) {
        avisarReproyeccion(impl, vista.projection);
        return reproyectado;
      }
      // Sin reproyección no se deja la capa sin pintar: se cae al canvas de
      // siempre (que al menos se ve, aunque descoloque).
      return renderFrameOriginal.call(this, frameState, target);
    };

    renderer.__maplibreReproyeccion = true;
  }

  /**
   * Deja la capa lista para reproyectar: envuelve el renderer (y su
   * constructor, por si OL lo vuelve a crear).
   * @param {Object} impl Implementación de la capa.
   */
  function prepararReproyeccion(impl) {
    const capa = impl && impl.olLayer;
    if (!capa || capa.__maplibreReproyeccionPreparada) return;
    capa.__maplibreReproyeccionPreparada = true;

    const crear = capa.createRenderer;
    if (typeof crear === 'function') {
      capa.createRenderer = function () {
        const renderer = crear.apply(this, arguments);
        envolverRenderer(renderer, impl);
        return renderer;
      };
    }

    try {
      envolverRenderer(capa.getRenderer && capa.getRenderer(), impl);
    } catch (e) {
      /* todavía sin renderer: lo envuelve `createRenderer` */
    }
  }

  /**
   * Parchea la implementación de OpenLayers para que la capa se reproyecte
   * cuando el mapa no está en mercator.
   * @param {Object} IDEE API.
   * @returns {boolean} `true` si la implementación está lista.
   */
  function parchearMapLibreOL(IDEE) {
    const Clase = IDEE && IDEE.impl && IDEE.impl.layer && IDEE.impl.layer.MapLibre;
    if (typeof Clase !== 'function' || !Clase.prototype) return false;

    const proto = Clase.prototype;
    if (proto.__maplibreReproyeccion2D) return true;
    proto.__maplibreReproyeccion2D = true;

    const addToOriginal = proto.addTo;
    proto.addTo = function () {
      const resultado = addToOriginal.apply(this, arguments);
      try {
        prepararReproyeccion(this);
      } catch (e) {
        console.warn('maplibreLayer: no se pudo preparar la reproyección de la capa', e);
      }
      return resultado;
    };

    // Capas que ya estaban creadas cuando se cargó el plugin: el visualizador
    // puede haberse montado antes (o ser el mismo mapa tras el cambio 2D/3D).
    try {
      const mapa = window.mapajs;
      if (mapa && typeof mapa.getLayers === 'function') {
        mapa.getLayers().forEach((capa) => {
          if (capa && capa.type === 'MapLibre' && typeof capa.getImpl === 'function') {
            prepararReproyeccion(capa.getImpl());
          }
        });
      }
    } catch (e) {
      /* sin mapa todavía */
    }

    return true;
  }

  /**
   * Devuelve la API solo si la implementación activa es Cesium. En 2D la capa
   * la implementa OpenLayers (ver `parchearMapLibreOL`).
   * @returns {Object|null}
   */
  function apiCesium() {
    const IDEE = window.IDEE || window.M;
    if (IDEE && IDEE.impl && IDEE.impl.cesium && IDEE.layer && IDEE.impl.layer) return IDEE;
    return null;
  }

  /**
   * Instala (o reinstala) la fachada de `IDEE.layer.MapLibre` sobre el bundle
   * activo.
   *
   * En 2D parchea la implementación de OpenLayers (reproyección) y deja la
   * clase del bundle intacta. En Cesium sustituye la clase del bundle (que deja
   * la implementación como módulo vacío) por una fachada propia y parchea la
   * implementación del mapa para que sepa enrutar una capa `MapLibre`.
   *
   * @returns {boolean} Si ya está lista en la implementación activa.
   */
  function instalar() {
    const IDEE = window.IDEE || window.M;
    if (!IDEE) return false;

    // 2D: la capa de OpenLayers existe en la build de OpenLayers.
    if (IDEE.impl && IDEE.impl.layer && IDEE.impl.layer.MapLibre) {
      const parcheada2D = parchearMapLibreOL(IDEE);
      if (!(IDEE.impl && IDEE.impl.cesium)) return parcheada2D;
    }

    const IDEE3D = apiCesium();
    if (!IDEE3D) return false;
    if (typeof IDEE3D.layer.MapLibre !== 'function' || typeof IDEE3D.impl.layer.Vector !== 'function') return false;

    // La implementación del mapa tiene que saber enrutar una capa `MapLibre`.
    parchearMapaImpl(IDEE3D.impl.Map);

    if (IDEE3D.layer.MapLibre !== fachadaInstalada) {
      try {
        // La fachada del bundle cuelga de una clase base que no está expuesta:
        // se toma de su prototipo. La implementación, igual, de la base de la
        // que cuelga `IDEE.impl.layer.Vector`.
        const BaseFachada = Object.getPrototypeOf(IDEE3D.layer.MapLibre.prototype).constructor;
        const BaseImpl = Object.getPrototypeOf(IDEE3D.impl.layer.Vector.prototype).constructor;

        fachadaInstalada = crearFachada(BaseFachada, crearImplementacion(BaseImpl));
        IDEE3D.layer.MapLibre = fachadaInstalada;
        if (window.M && window.M.layer && window.M.layer !== IDEE3D.layer) {
          window.M.layer.MapLibre = fachadaInstalada;
        }
      } catch (e) {
        console.warn('maplibreLayer: no se pudo instalar la fachada MapLibre', e);
        fachadaInstalada = null;
      }
    }

    return IDEE3D.layer.MapLibre === fachadaInstalada;
  }

  /**
   * Espera a que la fachada de `IDEE.layer.MapLibre` esté instalada.
   *
   * Hace falta porque el bundle de Cesium sustituye `window.IDEE` al terminar
   * de cargar y hay que volver a ponerla. En 2D resuelve de inmediato.
   *
   * @param {number} [timeout=5000] Tope de seguridad, en milisegundos.
   * @returns {Promise<boolean>} `true` si quedó instalada.
   */
  function cuandoInstalado(timeout) {
    const tope = typeof timeout === 'number' ? timeout : 5000;
    return new Promise(function (resolve) {
      const inicio = Date.now();
      (function comprobar() {
        if (instalar()) return resolve(true);
        if (Date.now() - inicio >= tope) return resolve(false);
        setTimeout(comprobar, 25);
      })();
    });
  }

  /**
   * Crea una capa MapLibre sin añadirla al mapa.
   * @param {string} url URL del style.json.
   * @param {Object} [opts]
   * @returns {Object}
   */
  function crearCapa(url, opts) {
    opts = opts || {};
    instalar();
    const IDEE = window.IDEE || window.M;
    if (!IDEE || !IDEE.layer || typeof IDEE.layer.MapLibre !== 'function') {
      throw new Error('maplibreLayer: IDEE.layer.MapLibre no esta instalada');
    }
    const params = Object.assign({}, opts, { url: url });
    const estilo = params.style;
    delete params.style;
    return new IDEE.layer.MapLibre(params, estilo ? { style: estilo } : {});
  }

  /**
   * Crea la capa y la añade al mapa.
   * @param {Object} mapa
   * @param {string} url
   * @param {Object} [opts]
   * @returns {Object}
   */
  function anadirCapa(mapa, url, opts) {
    const capa = crearCapa(url, opts);
    if (mapa && typeof mapa.addLayers === 'function') mapa.addLayers(capa);
    return capa;
  }

  instalar();
  setInterval(instalar, 10);

  // Detección del cambio de build: el plugin 2D/3D reemplaza el <script> de la
  // build y, cuando termina de ejecutarse, `window.IDEE` ya es la nueva. Aplicar
  // aquí elimina la carrera con la re-ejecución de `mapa()`.
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('load', (e) => {
      const objetivo = e && e.target;
      if (objetivo && objetivo.tagName === 'SCRIPT' && /apiidee.*\.js/i.test(objetivo.src || '')) {
        instalar();
      }
    }, true);
  }

  /* ------------------------------------------------------------------ *
   * Exposición
   * ------------------------------------------------------------------ */

  window.maplibreLayer = {
    version: VERSION,
    versionMapLibre: VERSION_MAPLIBRE,
    cargar: cargarMaplibre,
    crearCapa: crearCapa,
    anadirCapa: anadirCapa,
    instalar: instalar,
    cuandoInstalado: cuandoInstalado,
    clase: function () { return fachadaInstalada; },
    /**
     * Fachada instalada (para depurar desde la consola).
     * @returns {Function|null}
     */
    fachada: () => fachadaInstalada
  };
  window.miMapLibre = window.maplibreLayer;
})();
