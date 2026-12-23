/**
 * Visualizador "Feliz Año 2027".
 * - Carga un SVG (svg/2027.svg), lo convierte a GeoJSON y lo pinta en el mapa.
 * - Extensiones: cambioImpl (2D/3D), selector de capas base y selector de capas superpuestas.
 * - Parámetro GET para iniciar en 2D o 3D: ?impl=3d|cesium (por defecto 2D/ol).
 */

let mapajs;
let svgTextCache = null;
let intervaloEstiloSVG = null;

const BBOX_3857 = [ -411570.2587838476, 4922500.49617109, -410487.9888159498, 4923181.047073877 ];
// Altura (m) de la extrusión del SVG en 3D y margen mínimo sobre el terreno
// para que la base del polígono no quede oculta por el MDT.
const ALTURA_EXTRUSION_SVG = 50;

/**
 * Detecta la implementación activa: 'cesium' (3D) u 'ol' (2D).
 * @returns {'cesium'|'ol'}
 */
function checkImpl() {
  return (window.IDEE && window.IDEE.impl && window.IDEE.impl.cesium) ? 'cesium' : 'ol';
}

// Estilo MapLibre de la capa base del callejero del Ayuntamiento de Madrid
// (servicio ArcGIS VectorTileServer con estilos root.json).
const URL_ESTILO_MAPLIBRE_CALLEJERO = 'https://tiles-eu1.arcgis.com/UrtTdLP2PYSxwtI6/arcgis/rest/services/CARTOBASE_CALLEJERO/VectorTileServer/resources/styles/root.json';

// Estilo ya resuelto a URLs absolutas (se carga una vez y se reutiliza en el
// cambio 2D/3D) y promesa de carga en curso.
let estiloMapLibreCallejero = null;
let promesaEstiloMapLibreCallejero = null;

/**
 * Pasa a absolutas las URL relativas del style.json y declara la fuente
 * vectorial con la plantilla de teselas de ArcGIS (`tile/{z}/{y}/{x}.pbf`),
 * porque la raiz del servicio no sirve TileJSON. Se conservan los tokens
 * `{fontstack}`, `{range}`, `{z}`, `{y}` y `{x}` sin codificar.
 * @param {Object} estilo Estilo tal y como lo devuelve root.json.
 * @returns {Object} El mismo objeto ya corregido.
 */
function absolutizarEstiloMapLibre(estilo) {
  const baseServicio = new URL('../../', URL_ESTILO_MAPLIBRE_CALLEJERO).href;
  const resolver = function (valor, base) {
    try { return new URL(valor, base || URL_ESTILO_MAPLIBRE_CALLEJERO).href; } catch (e) { return valor; }
  };
  const sinCodificarLlaves = function (valor) {
    return String(valor).replace(/%7B/gi, '{').replace(/%7D/gi, '}');
  };

  if (typeof estilo.sprite === 'string') {
    estilo.sprite = resolver(estilo.sprite);
  }
  if (typeof estilo.glyphs === 'string') {
    estilo.glyphs = sinCodificarLlaves(resolver(estilo.glyphs));
  }
  if (estilo.sources && typeof estilo.sources === 'object') {
    Object.keys(estilo.sources).forEach(function (clave) {
      const fuente = estilo.sources[clave];
      if (!fuente || typeof fuente !== 'object') return;
      if (typeof fuente.url === 'string') {
        fuente.tiles = [sinCodificarLlaves(resolver('tile/{z}/{y}/{x}.pbf', baseServicio))];
        delete fuente.url;
      }
      if (Array.isArray(fuente.tiles)) {
        fuente.tiles = fuente.tiles.map(function (t) {
          return sinCodificarLlaves(resolver(t, baseServicio));
        });
      }
    });
  }
  return estilo;
}

/**
 * Carga (una sola vez) el estilo MapLibre del callejero desde su URL.
 * @returns {Promise<Object|null>} El estilo corregido, o null si falla.
 */
function cargarEstiloMapLibreCallejero() {
  if (estiloMapLibreCallejero) return Promise.resolve(estiloMapLibreCallejero);
  if (!promesaEstiloMapLibreCallejero) {
    promesaEstiloMapLibreCallejero = fetch(URL_ESTILO_MAPLIBRE_CALLEJERO, { mode: 'cors' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (json) {
        estiloMapLibreCallejero = absolutizarEstiloMapLibre(json);
        return estiloMapLibreCallejero;
      })
      .catch(function (err) {
        console.error('No se pudo cargar el estilo MapLibre del callejero de Madrid:', err);
        promesaEstiloMapLibreCallejero = null;
        return null;
      });
  }
  return promesaEstiloMapLibreCallejero;
}

/**
 * Crea la capa base MapLibre del callejero de Madrid.
 * En Cesium hay que instalar antes la fachada de ext/maplibreLayer.
 * @returns {IDEE.layer.MapLibre|null}
 */
function crearCapaBaseMapLibreCallejero() {
  if (!estiloMapLibreCallejero) return null;
  try {
    if (window.maplibreLayer && typeof window.maplibreLayer.instalar === 'function') {
      window.maplibreLayer.instalar();
    }
    return new IDEE.layer.MapLibre({
      maplibrestyle: estiloMapLibreCallejero,
      name: '__base_CARTOBASE_CALLEJERO',
      legend: 'Callejero Madrid',
      visible: true,
      isBase: true,
      extract: true,
    }, {
      displayInLayerSwitcher: false,
    });
  } catch (e) {
    console.warn('No se pudo crear la capa base MapLibre del callejero de Madrid:', e);
    return null;
  }
}

/**
 * Configura las capas base disponibles en el selector.
 */
function updateConfigBaseLayer() {
  const Base_IGNBaseTodo_TMS_2 = new IDEE.layer.TMS({
    url: 'https://tms-ign-base.idee.es/1.0.0/IGNBaseTodo/{z}/{x}/{-y}.jpeg',
    legend: 'IGNBaseTodo_2',
    visible: false,
    isBase: true,
    tileGridMaxZoom: 17,
    name: 'IGNBaseTodo_2',
    attribution: '<p><b>Mapa base</b>: <a style="color: #0000FF" href="https://www.scne.es" target="_blank">SCNE</a></p>',
  }, {
    crossOrigin: 'anonymous',
    displayInLayerSwitcher: false,
  });

  IDEE.addQuickLayers({
    Base_IGNBaseTodo_TMS_2: Base_IGNBaseTodo_TMS_2,
  });

  // Primera base del selector: MapLibre con el callejero del Ayuntamiento de Madrid.
  const capaBaseMapLibre = crearCapaBaseMapLibreCallejero();
  const capasBase = [];
  if (capaBaseMapLibre) {
    capasBase.push({
      id: 'callejeroMadrid',
      title: 'Callejero Madrid',
      imgPreview: 'img/IGNBase.png',
      layers: [capaBaseMapLibre],
    });
  } else {
    // Sin estilo MapLibre, se usa el callejero IGN como base por defecto.
    IDEE.config('tms', {
      base: 'QUICK*Base_IGNBaseTodo_TMS_2',
    });
    Base_IGNBaseTodo_TMS_2.setVisible(true);
  }

  capasBase.push(
    {
      id: 'mapa',
      title: 'Callejero',
      imgPreview: 'img/IGNBase.png',
      layers: [
        'QUICK*Base_IGNBaseTodo_TMS_2',
      ],
    },
    {
      id: 'imagen',
      title: 'Imagen',
      imgPreview: 'img/imagen.png',
      layers: [
        'QUICK*BASE_PNOA_MA_TMS',
      ],
    }
  );

  IDEE.config.backgroundlayers = capasBase;

  IDEE.proxy(false);
}

/**
 * Reproyecta un BBOX de EPSG:3857 a EPSG:4326.
 * @param {number[]} bbox [xmin, ymin, xmax, ymax]
 * @param {string} src
 * @param {string} dst
 * @returns {number[]} [lonMin, latMin, lonMax, latMax]
 */
function reprojectBBox(bbox, src = 'EPSG:3857', dst = 'EPSG:4326') {
  const [xmin, ymin, xmax, ymax] = bbox;
  const p1 = IDEE.utils.reproject([xmin, ymin], src, dst);
  const p2 = IDEE.utils.reproject([xmax, ymax], src, dst);
  return [p1[0], p1[1], p2[0], p2[1]];
}

/**
 * Genera un entero aleatorio entre 1 y 255 (como cadena) para colores aleatorios.
 * @returns {string}
 */
function rndInt0_255() {
  return (Math.floor(Math.random() * 255) + 1).toString();
}

/**
 * Color RGBA aleatorio (alfa 0.8), reutilizado en 2D y 3D.
 * @returns {string}
 */
function colorAleatorioSVG() {
  return 'rgba(' + rndInt0_255() + ',' + rndInt0_255() + ',' + rndInt0_255() + ',0.8)';
}

/**
 * Crea el estilo del SVG. En 3D se extruye sobre el terreno; en 2D es plano.
 * @param {'cesium'|'ol'} impl
 * @returns {IDEE.style.Polygon}
 */
function crearEstiloSVG(impl) {
  const opciones = {
    fill: {
      // Se usa función para que el color cambie en cada repintado/evento.
      color: function () {
        return colorAleatorioSVG();
      },
      opacity: 0.8,
    },
    stroke: {
      // Color de trazo fijo generado al crear el estilo.
      color: 'rgba(' + rndInt0_255() + ',' + rndInt0_255() + ',' + rndInt0_255() + ',0.8)',
      width: 2,
    },
  };

  if (impl === 'cesium') {
    opciones.perPositionHeight = false;
    opciones.extrudedHeight = ALTURA_EXTRUSION_SVG;
    // En Cesium la API no convierte `height` en el estilo. Se usa
    // `extrudedHeightReference` para que la extrusión quede relativa al
    // terreno y la capa no dependa de una cota absoluta del MDT.
    opciones.extrudedHeightReference = IDEE.style.heightReference.RELATIVE_TO_GROUND;
  }

  return new IDEE.style.Polygon(opciones);
}

/**
 * Fija en Cesium la altura y la extrusión absolutas de cada polígono del SVG
 * a partir del MDT. Las entidades de la capa GeoJSON se crean de forma diferida
 * (medido: varios segundos después de `addLayers`), así que si todavía no hay
 * entidades se reintenta. Las alturas se consultan con
 * `sampleTerrainMostDetailed` y, mientras llegan, se usa la cota que ya tenga
 * el globo.
 * @param {IDEE.layer.GeoJSON} capa
 * @param {number} [intento] Reintentos ya realizados.
 */
/**
 * Carga el SVG (con caché) y lo añade como capa GeoJSON estilizada al mapa.
 */
function cargarSVGenMapa() {
  if (!svgTextCache || !mapajs) return;
  const impl = checkImpl();
  const bbox = reprojectBBox(BBOX_3857);
  const geojsonSVG = svgToGeoJSON(svgTextCache, bbox);

  // Evita duplicados si la capa ya existe (p. ej. por transferencia shareLayers en un swap).
  const existentes = mapajs.getLayers().filter(function (l) {
    return l && (l.legend === 'Feliz 2027' || l.name === 'Feliz 2027');
  });
  if (existentes.length > 0) {
    mapajs.removeLayers(existentes);
  }

  const capaGeojson = new IDEE.layer.GeoJSON({
    name: 'Feliz 2027',
    legend: 'Feliz 2027',
    source: geojsonSVG,
    extract: false,
  });

  // La capa superpuesta se anade despues de la base; el orden base/superpuesta
  // lo mantiene el selector de capas por z-index (en 2D) y el drape de Cesium
  // (en 3D). Reinsertarla dentro de un evento ADDED_LAYER provocaba recursion
  // (remove/add -> ADDED_LAYER -> remove/add) y rompia el cambio 2D/3D.
  mapajs.addLayers(capaGeojson);

  const estilo = crearEstiloSVG(impl);
  capaGeojson.setStyle(estilo, true);

  // En 3D la extrusión relativa al terreno se define en el estilo; no se
  // mutan propiedades de entidad tras el setStyle para evitar reconstrucciones
  // continuas de la geometría (batches) que hacen parpadear/desaparecer el SVG.

  // Limpia el intervalo anterior (si hubo un swap) y refresca el estilo.
  if (intervaloEstiloSVG) {
    clearInterval(intervaloEstiloSVG);
    intervaloEstiloSVG = null;
  }
  if (impl === 'cesium') {
    // En Cesium se anima el color cambiando el atributo de color de la
    // instancia en el primitivo ya creado (no la propiedad de la entidad), para
    // no forzar reconstrucción de geometría (batches) ni parpadeo.
    intervaloEstiloSVG = setInterval(function () {
      try {
        const Cesium = window.Cesium;
        const implCapa = typeof capaGeojson.getImpl === 'function' ? capaGeojson.getImpl() : null;
        const ds = implCapa && implCapa.cesiumLayer;
        const entidades = ds && ds.entities && ds.entities.values;
        if (!entidades || !Cesium || !Cesium.Color || !Cesium.ColorGeometryInstanceAttribute) {
          return;
        }
        // Recoge primitivos con atributos de instancia (batches de geometría).
        // Se buscan en la escena (los batches del DataSourceDisplay acaban ahí).
        const escena = mapajs && mapajs.getMapImpl && mapajs.getMapImpl().scene;
        const prims = [];
        const vistos = [];
        const recoger = function (o, d) {
          if (!o || typeof o !== 'object' || d > 7) return;
          if (vistos.indexOf(o) !== -1) return;
          vistos.push(o);
          if (typeof o.getGeometryInstanceAttributes === 'function') {
            prims.push(o);
          }
          const hijos = o._primitives;
          if (Array.isArray(hijos)) {
            for (let k = 0; k < hijos.length; k++) recoger(hijos[k], d + 1);
          }
        };
        if (escena && escena.primitives) recoger(escena.primitives, 0);
        if (escena && escena.groundPrimitives) recoger(escena.groundPrimitives, 0);
        if (ds._primitives) recoger(ds._primitives, 0);
        if (ds._groundPrimitives) recoger(ds._groundPrimitives, 0);
        if (!prims.length) return;
        const pt = Cesium.PrimitiveType;
        const esLinea = function (tipo) {
          return pt && (tipo === pt.LINES || tipo === pt.LINE_LOOP || tipo === pt.LINE_STRIP);
        };
        let cambiado = false;
        for (let i = 0; i < entidades.length; i++) {
          const ent = entidades[i];
          // Un color aleatorio por entidad (como en 2D), manteniendo el borde fijo.
          const color = Cesium.Color.fromCssColorString(colorAleatorioSVG());
          for (let j = 0; j < prims.length; j++) {
            try {
              const prim = prims[j];
              // Solo relleno: se mantiene fijo el borde/contorno (líneas).
              const tipo = prim && prim._primitiveType;
              if (esLinea(tipo)) continue;
              const attrs = prim.getGeometryInstanceAttributes(ent);
              if (attrs && attrs.color) {
                attrs.color = Cesium.ColorGeometryInstanceAttribute.toValue(color, attrs.color);
                cambiado = true;
              }
            } catch (e) { /* entidad sin instancia en este primitivo */ }
          }
        }
        if (cambiado && escena && typeof escena.requestRender === 'function') {
          escena.requestRender();
        }
      } catch (e) {
        // Si la capa ya no existe tras un swap, se detiene el intervalo.
        clearInterval(intervaloEstiloSVG);
        intervaloEstiloSVG = null;
      }
    }, 1000);
  } else {
    intervaloEstiloSVG = setInterval(function () {
      try {
        capaGeojson.setStyle(estilo, true);
      } catch (e) {
        // Si la capa ya no existe tras un swap, se detiene el intervalo.
        clearInterval(intervaloEstiloSVG);
        intervaloEstiloSVG = null;
      }
    }, 1000);
  }
}

/**
 * Obtiene el texto del SVG y lo carga en el mapa.
 * Se lee siempre por fetch: el <object> puede devolver un documento HTML
 * (about:blank) si aún no ha terminado de cargar, y svgToGeoJSON fallaría.
 */
function iniciarCargaSVG() {
  if (svgTextCache) {
    cargarSVGenMapa();
    return;
  }

  fetch('./svg/2027.svg')
    .then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    })
    .then(function (text) {
      const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
      const error = doc.querySelector('parsererror');
      if (error) throw new Error('SVG inválido: ' + (error.textContent || '').trim());
      if (!doc.documentElement || String(doc.documentElement.tagName).toLowerCase() !== 'svg') {
        throw new Error('El fichero no contiene un elemento <svg> válido.');
      }
      svgTextCache = doc.documentElement;
      cargarSVGenMapa();
    })
    .catch(function (err) {
      console.error('No se pudo cargar el SVG 2027:', err);
    });
}

/**
 * Crea el mapa y registra las extensiones. Se re-ejecuta en cada cambio de implementación.
 * @returns {IDEE.Map}
 */
function mapa() {
  updateConfigBaseLayer();

  const es3D = checkImpl() === 'cesium';

  // Centro del SVG (BBOX_3857) para arrancar centrado en la zona del dibujo.
  const centroSVG3857 = [(BBOX_3857[0] + BBOX_3857[2]) / 2, (BBOX_3857[1] + BBOX_3857[3]) / 2];
  const centroSVG4326 = (window.IDEE && IDEE.utils && typeof IDEE.utils.reproject === 'function')
    ? IDEE.utils.reproject(centroSVG3857, 'EPSG:3857', 'EPSG:4326')
    : (function () {
      const x = centroSVG3857[0];
      const y = centroSVG3857[1];
      return [x / 20037508.34 * 180, (Math.atan(Math.exp(y / 20037508.34 * Math.PI)) * 360 / Math.PI) - 90];
    }());

  // Extensión inicial 2D del mismo tamaño que antes, centrada en el SVG.
  const anchoVista = 3014.485302996589;
  const altoVista = 1975.4194497452118;
  const viewExtent = [
    centroSVG3857[0] - anchoVista / 2,
    centroSVG3857[1] - altoVista / 2,
    centroSVG3857[0] + anchoVista / 2,
    centroSVG3857[1] + altoVista / 2,
  ];

  const opcionesMapa = es3D ? {
    container: 'mapa',
    maxZoom: 19,
    center: { x: centroSVG4326[0], y: centroSVG4326[1] },
    zoom: '2000*m',
  } : {
    container: 'mapa',
    viewExtent: viewExtent,
    maxZoom: 18,
    center: { x: centroSVG3857[0], y: centroSVG3857[1] },
    zoom: 16,
  };

  mapajs = IDEE.map(opcionesMapa);
  window.mapajs = mapajs;

  if (es3D) {
    const mapaCesium = mapajs.getMapImpl();
    if (mapaCesium && mapaCesium.scene && mapaCesium.scene.globe) {
      mapaCesium.scene.globe.depthTestAgainstTerrain = true;
    }
  }

  mapajs.addPlugin(new IDEE.plugin.miPlugin_cambioImpl({
    buttonTitle: 'Cambiar implementación 2D/3D',
    mapsFunction: mapa,
    sameMap: true,
    shareView: true,
    // Las capas se reconstruyen en mapa() (la SVG se recarga desde cache),
    // así que no se comparten para no duplicarlas ni alterar el orden.
    shareLayers: false,
  }));
  mapajs.addPlugin(new IDEE.plugin.miPlugin_baseLayer({ rows: 1 }));
  mapajs.addPlugin(new IDEE.plugin.miPlugin_layerSwitcher());

  // Carga el SVG sobre el mapa cuando el mapa esté listo, para que la
  // restauración de plugins/base del cambio 2D/3D no altere el orden.
  const cargarSVGUnaVez = function () {
    try { mapajs.un(M.evt.COMPLETED, cargarSVGUnaVez); } catch (e) { /* noop */ }
    iniciarCargaSVG();
  };
  if (mapajs && M && M.evt && M.evt.COMPLETED && typeof mapajs.on === 'function') {
    mapajs.on(M.evt.COMPLETED, cargarSVGUnaVez);
  }
  // Fallback: si COMPLETED no se dispara en este flujo, cargar igualmente.
  setTimeout(function () {
    const yaCargada = mapajs && mapajs.getLayers().some(function (l) {
      return l && (l.legend === 'Feliz 2027' || l.name === 'Feliz 2027');
    });
    if (!yaCargada) iniciarCargaSVG();
  }, 1200);

  return mapajs;
}

window.mapa = mapa;

// El estilo MapLibre se pide antes de crear el mapa y luego `mapa()` es
// sincrono (lo exige cambioImpl); en los cambios 2D/3D se reutiliza la cache.
cargarEstiloMapLibreCallejero().then(function () {
  mapa();
});
