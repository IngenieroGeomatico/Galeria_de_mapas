/* =====================================================================
   Piezas comunes a las paginas de tipos de capa
   ---------------------------------------------------------------------
   Cada pagina hija solo declara SU capa (js/mapa.js). Aqui viven el
   arranque del mapa, el proxy y los plugins que se repiten:

   - miPlugin_cambioImpl: alterna 2D (OpenLayers) y 3D (Cesium). Al
     cambiar, la API recarga su bundle y vuelve a llamar a `mapa()`, por
     eso recibe la funcion como `mapsFunction`.
   - miPlugin_baseLayer: selector de capas base con miniaturas.
   - miPlugin_layerSwitcher: arbol de capas superpuestas, para encender y
     apagar la capa de la pagina sin recargar.
   - miPlugin_mapInfo: lectura de escala y coordenadas del puntero.
   - miPlugin_information: boton de informacion del punto. En WMS consulta
     GetFeatureInfo (HTML/JSON) y en capas vectoriales lista los elementos
     del clic con plantillas configurables.
   - miPlugin_modal: el boton que abre el codigo de la capa. El HTML del
     snippet esta en un <template id="codigo"> de cada index.html.
   ===================================================================== */

// La rueda de carga tapa el mapa hasta que la pagina (y con ella la API) ha
// terminado de cargar. Se oculta con el evento load, pero tambien al final de
// mapa(): una capa lenta (un WFS grande, por ejemplo) retrasa el load y
// dejaria la pagina en negro aunque el mapa ya estuviera montado.
const SVGCarga = document.getElementById('cargaSVG');

function ocultarCarga() {
  if (SVGCarga) SVGCarga.hidden = true;
}

if (SVGCarga) {
  window.addEventListener('load', ocultarCarga);
  document.addEventListener('DOMContentLoaded', ocultarCarga);
  // Tope de seguridad: ni un recurso externo colgado puede tapar el mapa.
  setTimeout(ocultarCarga, 4000);
}

/**
 * URL de `ext/bboxFeatures/bboxFeatures.js`, hermana de este fichero.
 * Se resuelve con `document.currentScript` para que funcione igual en la
 * raiz, en un subdirectorio y en GitHub Pages.
 * @type {string}
 */
const URL_BBOX_FEATURES = (function () {
  try {
    const propio = document.currentScript && document.currentScript.src;
    if (propio) return new URL('../../../ext/bboxFeatures/bboxFeatures.js', propio).href;
  } catch (e) { /* sigue abajo */ }
  return '../../../../ext/bboxFeatures/bboxFeatures.js';
})();

/**
 * URL de la carpeta `img/` hermana de este fichero (`mapas/tiposDeCapas/img`).
 * Las miniaturas de las capas base se resuelven contra la ubicación de este
 * script y no contra la pagina: asi la muestra comun (`ext/_comun/showcase.html`)
 * y cualquier visor que lo cargue desde otra profundidad ven las imagenes.
 * @type {string}
 */
const URL_IMG_TIPOS = (function () {
  try {
    const propio = document.currentScript && document.currentScript.src;
    if (propio) return new URL('../img/', propio).href;
  } catch (e) { /* sigue abajo */ }
  return '../../img/';
})();

let promesaBboxFeatures = null;

/**
 * Carga `ext/bboxFeatures/bboxFeatures.js` una sola vez.
 *
 * La extension se pide desde el `js/mapa.js` de cada capa que la usa (WFS,
 * OGC API Features y FlatGeobuf), no desde el `index.html`: asi la pagina
 * solo declara lo suyo y no hay que acordarse de anadir el <script> en cada
 * visor nuevo.
 * @returns {Promise<void>}
 */
function cargarBboxFeatures() {
  const API = window.IDEE || window.M;
  if (API && API.plugin && typeof API.plugin.miPlugin_bboxFeatures === 'function') {
    return Promise.resolve();
  }
  if (promesaBboxFeatures) return promesaBboxFeatures;

  promesaBboxFeatures = new Promise(function (resolve, reject) {
    const script = document.createElement('script');
    script.src = URL_BBOX_FEATURES;
    script.async = true;
    script.onload = function () {
      const apiCargada = window.IDEE || window.M;
      if (apiCargada && apiCargada.plugin && typeof apiCargada.plugin.miPlugin_bboxFeatures === 'function') {
        resolve();
      } else {
        promesaBboxFeatures = null;
        reject(new Error('bboxFeatures: el plugin no se registro'));
      }
    };
    script.onerror = function () {
      promesaBboxFeatures = null;
      reject(new Error('bboxFeatures: no se pudo cargar ' + URL_BBOX_FEATURES));
    };
    (document.head || document.documentElement).appendChild(script);
  });

  return promesaBboxFeatures;
}

/**
 * Capas base que ofrece el selector comun, creadas con el bundle de la API que
 * este cargado en cada momento.
 *
 * Se construyen en cada mapa y no una sola vez al cargar la pagina: el cambio
 * 2D/3D recarga el bundle de la API, y una instancia creada con el bundle de 2D
 * conserva la fachada antigua. Al anadirla en 3D el mapa nuevo no la reconoce
 * (medido: el Hibrido avisa "La implementacion usada no puede crear grupos de
 * capas" y no se pinta nada). Con la fabrica, en 3D el grupo se crea con la
 * clase funcional de ext/layergroup_cesium.
 *
 * `imgPreview` se resuelve con `URL_IMG_TIPOS` (relativa a este script, no al
 * documento), de modo que las miniaturas se ven igual desde la pagina de una
 * capa, desde `ext/_comun/showcase.html` o desde cualquier otra profundidad.
 *
 * Las capas base se crean como instancias (no con QUICK*) y su `name` lleva el
 * prefijo `__base_`: en la build de Cesium, `getTMS` filtra por `type`, `url`
 * y `name`, asi que si una base y una superpuesta comparten servicio y `name`,
 * al cambiar de base la superpuesta desaparece. El prefijo los mantiene
 * separados.
 */
const TMS_IGN_BASE_URL = 'https://tms-ign-base.idee.es/1.0.0/';
const TMS_PNOA_URL = 'https://tms-pnoa-ma.idee.es/1.0.0/pnoa-ma/{z}/{x}/{-y}.jpeg';

/**
 * Deja la capa fuera del arbol de capas.
 *
 * El flag de las opciones (`{ displayInLayerSwitcher: false }`) lo respeta el
 * bundle de 2D, pero el impl de LayerGroup de ext/layergroup_cesium lo fija a
 * true en el constructor, asi que en 3D las capas base acababan en el arbol.
 * La fachada tiene setter y lo propaga al impl: de ahi la asignacion.
 *
 * @param {Object} capa Capa de la API.
 * @returns {Object} La misma capa.
 */
function fueraDelSelector(capa) {
  capa.displayInLayerSwitcher = false;
  return capa;
}

function capaTmsBase(nombre, legenda, maxZoom, isBase) {
  const esPng = (nombre === 'IGNBaseOrto' || nombre === 'IGNBaseSimplificado');
  const parametros = {
    url: TMS_IGN_BASE_URL + nombre + '/{z}/{x}/{-y}.' + (esPng ? 'png' : 'jpeg'),
    name: '__base_' + nombre,
    legend: legenda,
    tileGridMaxZoom: maxZoom,
  };
  // `isBase` solo cuando la capa va suelta: las hijas del Hibrido no lo llevan
  // (lo lleva el grupo, ver capaGrupoHibrido).
  if (isBase !== undefined) parametros.isBase = isBase;
  return fueraDelSelector(new IDEE.layer.TMS(parametros, {
    crossOrigin: 'anonymous',
    displayInLayerSwitcher: false,
  }));
}

/**
 * Grupo del Hibrido: la ortofoto PNOA_MA debajo y el nomenclator IGNBaseOrto
 * encima.
 *
 * Las hijas se anaden con `addLayers()` y no con el parametro `layers` del
 * constructor: la fachada de ext/layergroup_cesium no lee `layers`, asi que en
 * 3D el grupo salia con 0 hijas y no pintaba nada (medido).
 *
 * Ninguna hija lleva `isBase`: la base es el grupo. El orden de las hijas lo
 * decide el visor de Cesium al registrarlas, y al reanadir el grupo se
 * invierte; por eso el `setMap` de mas abajo lo rehace.
 *
 * @returns {Object} Grupo listo para el selector de capas base.
 */
function capaGrupoHibrido() {
  const grupo = new IDEE.layer.LayerGroup({
    name: '__base_Hibrido',
    legend: 'Híbrido',
    isBase: true,
  }, {
    displayInLayerSwitcher: false,
  });
  const ortofoto = fueraDelSelector(new IDEE.layer.TMS({
    url: TMS_PNOA_URL,
    name: '__base_PNOA_MA',
    legend: 'PNOA_MA',
    tileGridMaxZoom: 19,
  }, {
    crossOrigin: 'anonymous',
    displayInLayerSwitcher: false,
  }));
  const nomenclator = capaTmsBase('IGNBaseOrto', 'IGNBaseOrto', 17);
  grupo.addLayers([ortofoto, nomenclator]);

  // En Cesium, al reanadir el grupo (cambio de base y vuelta al Hibrido) las
  // hijas se insertan al reves: medido, el nomenclator quedaba en el indice 0
  // marcado como base y la ortofoto encima, asi que las etiquetas no se veian.
  // Se rehace el orden en cuanto el grupo se engancha al mapa, y otra vez con
  // retraso porque el visor aplica el alta de las capas de forma asincrona.
  const setMapGrupo = grupo.setMap.bind(grupo);
  grupo.setMap = function (map) {
    setMapGrupo(map);
    if (!map) return;
    const impl = (typeof map.getMapImpl === 'function') ? map.getMapImpl() : null;
    if (!impl || !impl.scene || !impl.scene.camera) return;   // solo Cesium
    [0, 400, 1500].forEach(function (espera) {
      setTimeout(function () {
        try {
          if (nomenclator.getZIndex() < ortofoto.getZIndex()) {
            nomenclator.setZIndex(ortofoto.getZIndex());
          }
        } catch (e) { /* la capa aun no esta en el visor */ }
      }, espera);
    });
  };

  return fueraDelSelector(grupo);
}

function crearCapasBaseTipos() {
  const bases = [
    {
      id: 'mapa',
      title: 'Callejero',
      imgPreview: URL_IMG_TIPOS + 'IGNBase.jpg',
      layers: [capaTmsBase('IGNBaseTodo', 'IGNBaseTodo', 17, true)],
    },
    {
      id: 'imagen',
      title: 'Imagen',
      imgPreview: URL_IMG_TIPOS + 'imagen.jpg',
      layers: [fueraDelSelector(new IDEE.layer.TMS({
        url: TMS_PNOA_URL,
        name: '__base_PNOA_MA',
        legend: 'PNOA_MA',
        isBase: true,
        tileGridMaxZoom: 19,
      }, {
        crossOrigin: 'anonymous',
        displayInLayerSwitcher: false,
      }))],
    },
    {
      id: 'hibrido',
      title: 'Hibrido',
      imgPreview: URL_IMG_TIPOS + 'hibrido.jpg',
      layers: [capaGrupoHibrido()],
    },
  ];

  // Capa base MVT (solo cuando la extensión MVTLayer está cargada). Se ofrece
  // como base para poder comprobar su funcionamiento en 2D/3D y en el selector.
  // OJO: no basta con que la API traiga IDEE.layer.MVT (en 2D existe en el bundle);
  // hay que comprobar que la extensión MVTLayer está cargada en la página.
  const extensionMVTcargada = !!(window.mvtLayer || (window.IDEE && IDEE.plugin && typeof IDEE.plugin.miPlugin_MVTLayer === 'function'));
  if (extensionMVTcargada && window.IDEE && IDEE.layer && typeof IDEE.layer.MVT === 'function') {
    bases.push({
      id: 'mvtbase',
      title: 'MVT base',
      imgPreview: URL_IMG_TIPOS + 'IGNBase.jpg',
      layers: [fueraDelSelector(new IDEE.layer.MVT({
        url: 'https://vt-btn.idee.es/1.0.0/btn/tile/{z}/{y}/{x}.pbf',
        name: '__base_MVT_BTN',
        legend: 'BTN (MVT base)',
        layers: 'pais',
        isBase: true,
        extract: false,
        maxZoom: 16,
        // Estilo para el render 3D (canvas MVT): líneas grises y áreas naranjas al 50%.
        mvtStyle: { polygonFill: 'rgba(255, 165, 0, 0.5)', polygonStroke: '#808080', lineStroke: '#808080', pointFill: '#808080', lineWidth: 1, pointRadius: 2.2 },
      }, {
        // Estilo para 2D (OL).
        style: (window.IDEE && IDEE.style && IDEE.style.Generic) ? new IDEE.style.Generic({
          polygon: { fill: { color: 'orange', opacity: 0.5 }, stroke: { color: '#808080', width: 1 } },
          line: { stroke: { color: '#808080', width: 1 } },
          point: { radius: 3, fill: { color: '#808080' }, stroke: { color: '#808080', width: 1 } },
        }) : undefined,
      }))],
    });
  }

  return bases;
}

/**
 * Deja la API lista antes de crear el mapa.
 *
 * @param {Object} [opciones]
 * @param {boolean} [opciones.proxy=false] Usa el proxy de la API para leer los
 *   servicios. Solo lo necesita el WFS del IGN, que no manda cabecera CORS: el
 *   resto de servicios publicos se leen directamente.
 */
function prepararFondo(opciones) {
  const opts = opciones || {};
  // Sin proxy, cualquier servicio que no mande CORS falla y la capa no se
  // dibuja. Por eso el valor por defecto es "directo": es lo que hace el resto
  // de visualizadores del repositorio.
  IDEE.proxy(opts.proxy === true);
}

/**
 * Anade los plugins comunes al mapa recien creado.
 *
 * @param {Object} map Mapa de la API-IDEE.
 * @param {Function} recrear Funcion que vuelve a montar el mapa entero. Es la
 *   que usa el cambio 2D/3D tras recargar el bundle.
 * @param {Object} [opciones]
 * @param {Object} [opciones.selector] Opciones extra para el selector de capas
 *   superpuestas, mezcladas con las de siempre. El visor de XYZ lo usa para
 *   pedir el modo "una capa a la vez" (`seleccionUnica`).
 * @param {boolean|Object} [opciones.bboxFeatures=false] Anade la extension
 *   `miPlugin_bboxFeatures`, que permite pedir a las capas WFS, OGC API
 *   Features y FlatGeobuf solo los objetos geograficos de la vista (BBOX) y
 *   renovarlos al mover el mapa. El control aparece en el desplegable de
 *   opciones de esas capas. Con `true` se usan los valores por defecto del
 *   plugin; con un objeto se pasa TAL CUAL a su constructor (`retardo`:
 *   milisegundos de espera tras el ultimo movimiento antes de pedir).
 */
function anadirPluginsTipos(map, recrear, opciones) {
  const opts = opciones || {};
  // El mapa ya existe: la rueda de carga puede irse.
  ocultarCarga();

  // 2D / 3D. `shareView` conserva el encuadre que el visitante tenia: la capa
  // se recrea desde cero, pero no se le mueve el mapa de sitio debajo.
  map.addPlugin(new IDEE.plugin.miPlugin_cambioImpl({
    buttonTitle: 'Cambiar entre 2D y 3D',
    mapsFunction: recrear,
    shareView: true,
  }));

  // Selector de capas base: una fila de miniaturas (Callejero / Imagen /
  // Hibrido). Va antes que el arbol en la esquina TL (`order`), que es el
  // orden natural: primero el fondo, despues lo que se superpone.
  map.addPlugin(new IDEE.plugin.miPlugin_baseLayer({
    layers: crearCapasBaseTipos(),
    rows: 1,
    title: 'Capas base',
    order: 0,
  }));

  // Objetos geograficos por BBOX y por paginas (WFS y OGC API Features): deja
  // pedir al servicio solo los objetos de la vista y renovarlos al mover el
  // mapa, con un limite de objetos por pagina y paginado en el servidor. No
  // tiene UI propia: el selector de capas pinta la barra "Objetos geograficos"
  // (todas / la vista, limite y paginado) en la ventana de informacion de cada
  // capa filtrable. Va antes del selector para que, al restaurar el estado tras
  // un cambio 2D/3D, el modo de cada capa ya este aplicado cuando el selector
  // repinta su lista.
  //
  // El valor puede ser `true` (valores por defecto del plugin) o un objeto con
  // las opciones del constructor (`retardo`), que se pasa TAL CUAL. Asi cada
  // visualizador de servicios vectoriales (WFS, OGC API Features) ajusta el
  // plugin a lo que responde su servicio sin tocar el codigo comun.
  if (opts.bboxFeatures) {
    if (IDEE.plugin && typeof IDEE.plugin.miPlugin_bboxFeatures === 'function') {
      const opcionesBbox = (typeof opts.bboxFeatures === 'object' && opts.bboxFeatures !== null)
        ? opts.bboxFeatures
        : {};
      map.addPlugin(new IDEE.plugin.miPlugin_bboxFeatures(opcionesBbox));
    } else {
      console.warn('bboxFeatures: el plugin no esta cargado; se omite');
    }
  }

  // Arbol de capas superpuestas: la capa de la pagina aparece con su leyenda y
  // se puede apagar para ver el fondo que hay debajo.
  map.addPlugin(new IDEE.plugin.miPlugin_layerSwitcher(
    Object.assign({ order: 1 }, opts.selector || {})
  ));

  // Escala / nivel de zoom y coordenadas del puntero. Sustituye al control
  // 'scale' de la API, que Cesium no sabe construir y abortaria el 3D.
  map.addPlugin(new IDEE.plugin.miPlugin_mapInfo({
    order: 0,
    openPosition: 'bottom',
  }));

  // Informacion del punto. No tiene panel: solo un boton que se queda
  // activado mientras se consultan las capas. En WMS pregunta por
  // GetFeatureInfo y deja cambiar entre HTML y JSON; en vectoriales lista
  // todos los elementos del clic con plantillas (ficha, tabla o JSON).
  map.addPlugin(new IDEE.plugin.miPlugin_information({
    position: 'TL',
    order: 2,
    buttonTitle: 'Consultar información del punto',
    color1: { active: '#ffffff', deactive: 'orangered' },
    color2: { active: '#71A7D3', deactive: '#ffffff' },
    color3: { active: '#71A7D3', deactive: '#ffffff' },
  }));

  // Codigo de la capa. El contenido no viaja en el plugin: se lee del
  // <template id="codigo"> que hay en el propio index.html. El naranja de los
  // botones es el del resto de visualizadores; la ventana abierta se pinta con
  // la hoja de la pagina (css/capa.css).
  map.addPlugin(new IDEE.plugin.miPlugin_modal({
    position: 'TR',
    order: 2,
    tooltip: 'Ver el codigo de esta capa',
    contentSelector: '#codigo',
    color1: { active: '#ffffff', deactive: 'orangered' },
    color2: { active: '#ffd9c2', deactive: '#ffffff' },
    color3: { active: '#ffffff', deactive: '#ffffff' },
  }));
}
