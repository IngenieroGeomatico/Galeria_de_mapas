// tests/extensiones.spec.js
// Un test por cada extensión del catálogo de ext/.
//
// Requiere el repositorio servido por HTTP en el puerto 8765:
//   python -m http.server 8765
//
// Ejecutar solo esta batería:
//   npx playwright test tests/extensiones.spec.js
// o con el atajo:
//   npm run test:extensiones
//
// Cada test comprueba, sobre ext/_comun/showcase.html?ext=<extensión>:
//   1. Que el mapa se crea (window.mapajs y capas).
//   2. Que la consola de la propia muestra registra "Mapa creado".
//   3. Que la extensión deja el global esperado (plugin, capa o utilidad).
//   4. Que el plugin queda añadido al mapa, cuando es una herramienta.
//   5. Que no hay errores de JavaScript no justificados.
//
// Las excepciones (CORS del INE, DEM de MapLibre...) están declaradas por
// extensión en `permitidos`, con su motivo. Los snippets ilustrativos de los
// README no generan errores de página: la muestra los captura y los anota en su
// propia consola.

const { test, expect } = require('@playwright/test');

const BASE = 'http://localhost:8765';

// tipo:
//   'plugin'   -> herramienta que debe quedar en map.getPlugins()
//   'capa'     -> fachada IDEE.layer.*; la añade el ejemplo del README
//   'utilidad' -> global sin botón propio
//   'parche'   -> se aplica sola, sin global
//
// `global`: ruta desde window, IDEE o M (p. ej. 'IDEE.layer.MVT').
// `plugin`: nombre exacto en map.getPlugins().
// `permitidos`: expresiones regulares de errores esperados y justificados.
const EXTENSIONES = [
  // --- Capas y formatos -------------------------------------------------
  { ext: 'MVTLayer', global: 'IDEE.layer.MVT', plugin: 'miPlugin_MVTLayer' },
  { ext: 'alphanumericLayer', global: 'IDEE.layer.Alphanumeric' },
  { ext: 'copcLayer', global: 'IDEE.layer.COPC' },
  { ext: 'flatgeobufLayer', global: 'IDEE.layer.FlatGeobuf' },
  { ext: 'geoparquetLayer', global: 'IDEE.layer.GeoParquet' },
  { ext: 'geotiffLayer', global: 'IDEE.layer.GeoTIFF', plugin: 'miPlugin_geotiffLayer' },
  { ext: 'glbLayer', global: 'IDEE.layer.GLB' },
  { ext: 'ifcLayer', global: 'IDEE.layer.IFC' },
  { ext: 'imageLayer', global: 'IDEE.layer.Image' },
  { ext: 'joinLayer', global: 'IDEE.layer.Join' },
  { ext: 'layergroup_cesium', global: 'IDEE.layer.LayerGroup' },
  { ext: 'maplibreLayer', global: 'IDEE.layer.MapLibre', permitidos: [/dem dimension mismatch/, /AbortError/] },
  { ext: 'mbtilesLayer', global: 'IDEE.layer.MBTiles' },
  { ext: 'pmtilesLayer', global: 'IDEE.layer.PMTiles' },

  // --- Plugins de herramienta -------------------------------------------
  { ext: 'attribution', plugin: 'miPlugin_attribution' },
  { ext: 'bigqueryLayer', plugin: 'miPlugin_bigqueryLayer' },
  { ext: 'cambioImpl', plugin: 'miPlugin_cambioImpl' },
  { ext: 'catalogo', plugin: 'miPlugin_catalogo', permitidos: [/getComputedStyle/] },
  { ext: 'comparacionVistas', plugin: 'miPlugin_comparacionVistas' },
  { ext: 'controlClampToGroundLayers', plugin: 'miPlugin_clampToGround' },
  { ext: 'controlLocation', plugin: 'miPlugin_controlLocation' },
  { ext: 'controlRotate', plugin: 'miPlugin_controlRotate' },
  { ext: 'estereoscopia', plugin: 'miPlugin_estereoscopia' },
  { ext: 'geoprocesos', plugin: 'miPlugin_geoprocesos' },
  { ext: 'georrefTeselas', plugin: 'miPlugin_georrefTeselas' },
  { ext: 'ineLayer', global: 'IDEE.plugin.miPlugin_ineLayer', permitidos: [/CORS policy/, /Failed to fetch/, /servicios\.ine\.es/] },
  { ext: 'information', plugin: 'miPlugin_information' },
  { ext: 'leyenda', plugin: 'miPlugin_leyenda' },
  { ext: 'madridOpenDataLayer', global: 'IDEE.plugin.miPlugin_madridOpenDataLayer' },
  { ext: 'mapInfo', plugin: 'miPlugin_mapInfo' },
  { ext: 'modal', plugin: 'miPlugin_modal' },
  { ext: 'plantilla_plugin', plugin: 'miPlugin_plantilla' },
  { ext: 'plantilla_supraplugin', global: 'IDEE.plugin.miPlugin_plantillaItem', plugin: 'miPlugin_supraplugin' },
  { ext: 'selectorCapas', global: 'IDEE.plugin.miPlugin_layerSwitcher', plugin: 'miPlugin_layerSwitcher' },
  { ext: 'storymap', plugin: 'miPlugin_storymap' },
  { ext: 'supraplugin', plugin: 'miPlugin_supraplugin' },
  { ext: 'upgradeLibs', plugin: 'miPlugin_upgradeLibs' },
  { ext: 'vueloFotogrametrico', plugin: 'miPlugin_vueloFotogrametrico' },

  // --- Utilidades y parches ---------------------------------------------
  { ext: 'dashboard', global: 'IDEE.dashboard' },
  { ext: 'getWMC_cesium' },
  { ext: 'graphic', global: 'IDEE.graphic', plugin: 'miPlugin_graphic' },
  { ext: 'pluginBase', global: 'IDEE.plugin.miPlugin_base' },
  { ext: 'quicklayers_cesium' }
];

function existeGlobal(ruta) {
  const partes = ruta.split('.');
  let raiz;
  if (partes[0] === 'window') {
    raiz = window;
    partes.shift();
  } else if (partes[0] === 'IDEE' || partes[0] === 'M') {
    raiz = window[partes.shift()];
  } else {
    raiz = window.IDEE || window.M;
  }
  let objeto = raiz;
  for (const clave of partes) {
    if (objeto == null) return false;
    objeto = objeto[clave];
  }
  return objeto != null;
}

for (const e of EXTENSIONES) {
  test('ext/' + e.ext, async ({ page }) => {
    test.setTimeout(90000);

    const erroresPagina = [];
    const erroresConsola = [];
    page.on('pageerror', function (err) { erroresPagina.push(err.message); });
    page.on('console', function (msg) {
      if (msg.type() === 'error') erroresConsola.push(msg.text());
    });

    await page.goto(BASE + '/ext/_comun/showcase.html?ext=' + encodeURIComponent(e.ext), {
      waitUntil: 'load',
      timeout: 60000
    });

    // 1. El mapa se crea.
    await page.waitForFunction(function () {
      return !!(window.mapajs && typeof window.mapajs.getLayers === 'function');
    }, null, { timeout: 30000 });

    // 2. La muestra confirma la creación del mapa.
    await expect(page.locator('#consola')).toContainText('Mapa creado', { timeout: 30000 });

    // 3. La extensión deja el global esperado.
    if (e.global) {
      await page.waitForFunction(existeGlobal, e.global, { timeout: 25000 });
    }

    // 4. El plugin de la extensión queda añadido al mapa.
    if (e.plugin) {
      await page.waitForFunction(function (nombre) {
        const mapa = window.mapajs;
        if (!mapa || typeof mapa.getPlugins !== 'function') return false;
        return (mapa.getPlugins() || []).some(function (p) {
          return !!(p && (p.name === nombre || (p.constructor && p.constructor.name === nombre)));
        });
      }, e.plugin, { timeout: 30000 });
    }

    // 5. Sin errores no justificados.
    const permitidos = e.permitidos || [];
    const restantes = [...erroresPagina, ...erroresConsola]
      .filter(function (texto) { return !/Failed to load resource/.test(texto); })
      .filter(function (texto) {
        return !permitidos.some(function (re) { return re.test(texto); });
      });
    expect(restantes).toEqual([]);
  });
}
