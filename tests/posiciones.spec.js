// tests/posiciones.spec.js
// Comprueba que el botón de cada plugin de ext/ se coloca en la esquina que se
// le pide (TL, TR, BL, BR) y que se ve dentro del viewport, sin errores de
// JavaScript.
//
// Requiere el repositorio servido por HTTP en el puerto 8765:
//   node <ruta>/serve.js "C:\...\Galeria_de_mapas" 8765
//
// Ejecutar:
//   npx playwright test tests/posiciones.spec.js
//   npm run test:posiciones
//
// Cómo funciona:
//   - Abre ext/_comun/showcase.html?ext=<extensión>&position=<esquina>. La
//     muestra construye el plugin con esa `position` y marca con
//     `data-showcase-panel` el panel que acaba de añadir (ver marcarPaneles()
//     en ext/_comun/showcase.js).
//   - Comprueba que el panel marcado cuelga del `.m-area` de esa esquina, que
//     tiene caja visible (él o su botón) y que cae dentro del viewport.
//
// Las extensiones que no aceptan esquina (controles nativos de la API, capas sin
// botón, parches y la barra del supraplugin) se declaran en NO_APLICA con el
// motivo; la muestra les quita el campo "Posición" del formulario por el mismo
// motivo (SIN_POSICION en ext/_comun/showcase.js).

const { test, expect } = require('@playwright/test');

const BASE = 'http://localhost:8765';

// Área de la API que corresponde a cada esquina. Las cuatro `.m-area` las crea
// la API-IDEE al construir el mapa.
const AREAS = {
  TL: ['m-top', 'm-left'],
  TR: ['m-top', 'm-right'],
  BL: ['m-bottom', 'm-left'],
  BR: ['m-bottom', 'm-right']
};

// Plugins con botón propio: se verifican en las cuatro esquinas.
// `extra`: parámetros de la muestra necesarios para que el plugin pinte botón
// en un área (attribution solo lo hace en modo full y graphic en modo panel).
const CON_BOTON = [
  { ext: 'attribution', extra: '&mode=full' },
  { ext: 'bigqueryLayer' },
  { ext: 'CalidadAireMadridTiempoReal' },
  { ext: 'cambioImpl' },
  { ext: 'catalogo' },
  { ext: 'comparacionVistas' },
  { ext: 'estereoscopia' },
  { ext: 'FiltroCapasPuntosHistoricos' },
  { ext: 'geoprocesos' },
  { ext: 'georrefTeselas' },
  { ext: 'graphic', extra: '&mode=panel' },
  { ext: 'information' },
  { ext: 'leyenda' },
  { ext: 'modal' },
  { ext: 'plantilla_plugin' },
  { ext: 'storymap' },
  { ext: 'vueloFotogrametrico' }
];

// Extensiones de ext/ que NO tienen esquina que verificar, con el motivo.
const NO_APLICA = {
  areaControls: 'banda superior/inferior de controles, no usa esquinas',
  bboxFeatures: 'ayudante del selector de capas, sin botón propio',
  controlClampToGroundLayers: 'plugin específico de un visualizador (constelaciones), fuera del catálogo',
  controlLocation: 'control nativo de la API: lo dibuja ella en su esquina fija',
  controlRotate: 'control nativo de la API: lo dibuja ella en su esquina fija',
  mapInfo: 'banda de coordenadas superior/inferior, no usa esquinas',
  selectorCapas: 'selector de capas con panel fijo en TL',
  supraplugin: 'barra superior/inferior, no usa esquinas',
  plantilla_supraplugin: 'elemento de la barra del supraplugin, no usa esquinas',
  geotiffLayer: 'capa: su miPlugin_* es una fachada de capa, sin botón',
  MVTLayer: 'capa: su miPlugin_* es una fachada de capa, sin botón',
  ineLayer: 'capa: su miPlugin_* es una fachada de capa, sin botón',
  madridOpenDataLayer: 'capa: su miPlugin_* es una fachada de capa, sin botón',
  upgradeLibs: 'parche de librerías: no pinta nada',
  alphanumericLayer: 'capa, sin botón',
  copcLayer: 'capa, sin botón',
  dashboard: 'utilidad (IDEE.dashboard), sin botón',
  flatgeobufLayer: 'capa, sin botón',
  geoparquetLayer: 'capa, sin botón',
  getWMC_cesium: 'utilidad, sin botón',
  glbLayer: 'capa, sin botón',
  ifcLayer: 'capa, sin botón',
  imageLayer: 'capa, sin botón',
  joinLayer: 'capa, sin botón',
  layergroup_cesium: 'utilidad de capas, sin botón',
  maplibreLayer: 'capa, sin botón',
  mbtilesLayer: 'capa, sin botón',
  pmtilesLayer: 'capa, sin botón',
  pluginBase: 'clase base de plugins, sin botón propio',
  quicklayers_cesium: 'utilidad, sin botón'
};

// Devuelve, en la página, la caja visible del panel marcado: la suya si tiene
// tamaño y, si no (algunos plugins cuelgan el botón de un contenedor de ancho 0),
// la del primer descendiente con caja.
function cajaVisible(el) {
  const propios = [el].concat(Array.from(el.querySelectorAll('button, a, span, img, svg')));
  for (const nodo of propios) {
    const r = nodo.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      return { x: r.x, y: r.y, width: r.width, height: r.height, etiqueta: nodo.tagName };
    }
  }
  return null;
}

for (const caso of CON_BOTON) {
  test.describe('ext/' + caso.ext + ' en las cuatro esquinas', () => {
    for (const pos of Object.keys(AREAS)) {
      test('posición ' + pos, async ({ page }) => {
        test.setTimeout(90000);

        const errores = [];
        page.on('pageerror', err => errores.push(err.message));

        await page.goto(
          BASE + '/ext/_comun/showcase.html?ext=' + encodeURIComponent(caso.ext) +
            '&position=' + pos + (caso.extra || ''),
          { waitUntil: 'load', timeout: 60000 }
        );

        // Los paneles se marcan cuando el plugin termina de añadirse. Un plugin
        // puede traer más de uno (p. ej. Madrid añade su leyenda en BL).
        await page.waitForSelector('[data-showcase-panel]', { timeout: 30000 });

        const paneles = await page.evaluate(() => {
          return Array.from(document.querySelectorAll('[data-showcase-panel]')).map(el => {
            const area = el.closest('.m-area');
            return {
              area: area ? area.className : null,
              caja: (function (nodo) {
                const lista = [nodo].concat(Array.from(nodo.querySelectorAll('button, a, span, img, svg')));
                for (const n of lista) {
                  const r = n.getBoundingClientRect();
                  if (r.width > 0 && r.height > 0) {
                    return { x: r.x, y: r.y, width: r.width, height: r.height };
                  }
                }
                return null;
              })(el)
            };
          });
        });
        expect(paneles.length, 'la extensión debe pintar al menos un panel').toBeGreaterThan(0);

        // 1. El panel principal cuelga del área de la esquina pedida.
        const principal = paneles.find(p => p.area && AREAS[pos].every(c => p.area.split(/\s+/).includes(c)));
        expect(principal, 'ningún panel en el área de ' + pos + ': ' + JSON.stringify(paneles.map(p => p.area)))
          .toBeTruthy();

        // 2. Todos los paneles de la extensión tienen caja visible dentro del viewport.
        const vp = page.viewportSize();
        for (const p of paneles) {
          expect(p.caja, 'el botón del plugin debe tener tamaño (área ' + p.area + ')').toBeTruthy();
          expect(p.caja.x, 'borde izquierdo (área ' + p.area + ')').toBeGreaterThanOrEqual(0);
          expect(p.caja.y, 'borde superior (área ' + p.area + ')').toBeGreaterThanOrEqual(0);
          expect(p.caja.x + p.caja.width, 'borde derecho (área ' + p.area + ')').toBeLessThanOrEqual(vp.width);
          expect(p.caja.y + p.caja.height, 'borde inferior (área ' + p.area + ')').toBeLessThanOrEqual(vp.height);
        }

        // 3. Sin errores de JavaScript.
        expect(errores).toEqual([]);
      });
    }
  });
}

test('todas las extensiones están clasificadas', async () => {
  // Guarda contra extensiones nuevas sin esquina documentada: si alguien añade
  // una extensión con botón y no la incluye aquí, el test avisa.
  const fs = require('fs');
  const path = require('path');
  const raiz = path.join(__dirname, '..', 'ext');
  const extensiones = fs.readdirSync(raiz, { withFileTypes: true })
    .filter(e => e.isDirectory() && !e.name.startsWith('_'))
    .map(e => e.name);
  const clasificadas = new Set([
    ...CON_BOTON.map(c => c.ext),
    ...Object.keys(NO_APLICA)
  ]);
  const sinClasificar = extensiones.filter(e => !clasificadas.has(e));
  expect(sinClasificar, 'extensiones sin clasificar en tests/posiciones.spec.js').toEqual([]);
});
