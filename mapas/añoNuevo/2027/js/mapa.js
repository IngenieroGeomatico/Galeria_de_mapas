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
 * Crea el estilo del SVG. En 3D se extruye sobre el terreno; en 2D es plano.
 * @param {'cesium'|'ol'} impl
 * @returns {IDEE.style.Polygon}
 */
function crearEstiloSVG(impl) {
  const opciones = {
    fill: {
      // Se usa función para que el color cambie en cada repintado/evento.
      color: function () {
        return 'rgba(' + rndInt0_255() + ',' + rndInt0_255() + ',' + rndInt0_255() + ',0.8)';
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
    opciones.extrudedHeight = 50;
    opciones.perPositionHeight = false;
    // La API de Cesium no convierte `height` en el estilo, así que
    // `heightReference` sin altura se ignora (Cesium avisa y lo deja en 0,
    // bajo el terreno). La altura relativa se pide con `extrudedHeightReference`.
    opciones.extrudedHeightReference = IDEE.style.heightReference.RELATIVE_TO_GROUND;
  }

  return new IDEE.style.Polygon(opciones);
}

/**
 * Asegura que la capa superpuesta quede la última (por encima de las bases)
 * usando el orden de la colección de capas, sin forzar z-index.
 * @param {IDEE.layer.GeoJSON} capa
 */
function asegurarOverlayEncima(capa) {
  if (!capa || !mapajs) return;
  try {
    const capas = mapajs.getLayers();
    if (!capas || !capas.length) return;
    const ultima = capas[capas.length - 1];
    if (ultima === capa) return;
    // Reinsertar al final para que quede encima de las bases.
    mapajs.removeLayers(capa);
    mapajs.addLayers(capa);
  } catch (e) {
    // No bloquear la carga por un fallo de reordenación.
  }
}

/**
 * Carga el SVG (con caché) y lo añade como capa GeoJSON estilizada al mapa.
 */
function cargarSVGenMapa() {
  if (!svgTextCache) return;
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

  mapajs.addLayers(capaGeojson);
  // Orden de construcción: añadir la superpuesta al final, después de la base.
  asegurarOverlayEncima(capaGeojson);
  // Si la restauración de plugins/base reordena capas tras el swap, mantener la superpuesta al final.
  if (M && M.evt && M.evt.ADDED_LAYER) {
    mapajs.on(M.evt.ADDED_LAYER, function () {
      asegurarOverlayEncima(capaGeojson);
    });
  }

  const estilo = crearEstiloSVG(impl);
  capaGeojson.setStyle(estilo, true);

  // Limpia el intervalo anterior (si hubo un swap) y refresca el estilo cada segundo.
  if (intervaloEstiloSVG) {
    clearInterval(intervaloEstiloSVG);
  }
  if (impl === 'cesium') {
    // En Cesium no se reaplica el estilo completo cada segundo: con
    // `extrudedHeightReference` eso reconstruye la geometría apoyada en el
    // terreno y la capa desaparecía mientras duraba cada reconstrucción (en
    // particular con el drape de la base MapLibre). Se actualiza solo el color
    // del material de las entidades, que no toca la geometría.
    intervaloEstiloSVG = setInterval(function () {
      try {
        const capa = capaGeojson.getImpl();
        const ds = capa && capa.cesiumLayer;
        const entidades = ds && ds.entities && ds.entities.values;
        const Cesium = window.Cesium;
        if (!entidades || !Cesium || !Cesium.Color || !Cesium.ConstantProperty) {
          throw new Error('Capa o entidades de Cesium no disponibles');
        }
        entidades.forEach(function (entidad) {
          const poligono = entidad && entidad.polygon;
          if (!poligono || !poligono.material || !poligono.material.color) return;
          const color = Cesium.Color.fromCssColorString(
            'rgba(' + rndInt0_255() + ',' + rndInt0_255() + ',' + rndInt0_255() + ',0.8)'
          );
          poligono.material.color = new Cesium.ConstantProperty(color);
        });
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

  const opcionesMapa = es3D ? {
    container: 'mapa',
    maxZoom: 19,
    center: { x: -3.6918775072608874, y: 40.39019576830931 },
    zoom: '2000*m',
  } : {
    container: 'mapa',
    // Extensión centrada en el BBOX del SVG (mismo tamaño de vista que antes).
    viewExtent: [ -412402.93325428525, 4921668.088603624, -409388.44795128866, 4923643.508053369 ],
    maxZoom: 18,
    center: { x: -410895.69060278696, y: 4922655.7983284965 },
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
