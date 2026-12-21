(function () {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  const ext = params.get('ext') || params.get('plugin') || '';

  // Posición inicial del panel. Permite abrir la muestra directamente en una
  // esquina: showcase.html?ext=<extensión>&position=TR. Es la misma que usan
  // los tests de posiciones y sirve también para revisar a mano una esquina.
  const POSICIONES = ['TL', 'TR', 'BL', 'BR'];
  const posicionUrl = (params.get('position') || '').toUpperCase();
  const posInicial = POSICIONES.indexOf(posicionUrl) !== -1 ? posicionUrl : 'TL';

  // Valor de un parámetro del formulario, con posibilidad de forzarlo por URL
  // (?position=TR&mode=full&collapsible=false). Se usa en los valores por
  // defecto y en los tests.
  function valorUrl(d) {
    if (!params.has(d.name)) return d.default;
    const bruto = params.get(d.name);
    if (d.type === 'boolean') {
      return !/^(0|false|no|off)$/i.test(bruto);
    }
    if (d.type === 'number') {
      return bruto === '' ? null : Number(bruto);
    }
    return bruto;
  }

  // Algunas extensiones registran el plugin con un nombre distinto al de la carpeta.
  const EXT_TO_PLUGIN = {
    'CalidadAireMadridTiempoReal': 'calidadAire',
    'FiltroCapasPuntosHistoricos': 'filtroCapas',
    'controlClampToGroundLayers': 'clampToGround',
    'plantilla_plugin': 'plantilla',
    'plantilla_supraplugin': 'plantillaItem'
  };
  function pluginSuffix(e) { return EXT_TO_PLUGIN[e] || e; }
  const titulo = document.getElementById('titulo');
  const nombreExt = document.getElementById('nombreExt');
  const descExt = document.getElementById('descExt');
  const consola = document.getElementById('consola');
  const loading = document.getElementById('loading');
  const linkReadme = document.getElementById('linkReadme');
  const ejemplo = document.getElementById('ejemplo');
  const form = document.getElementById('formParams');
  const constructorCode = document.getElementById('constructorCode');
  const btnReset = document.getElementById('btnReset');
  const formFields = document.getElementById('formFields');

  let map = null;
  let codigoEjemplo = '';
  let autoCargado = false;
  let mapaYaCreado = false;
  let ejemploResuelto = false;
  let anadirPluginAutomatico = null;

  // Registro de parámetros de construcción por extensión.
  // Cada entrada: array de {name, type, default, label, options?}.
  const PARAMS = {
    ineLayer: [
      { name: 'tablaId', type: 'text', default: '67301', label: 'Id de tabla INE' },
      { name: 'nult', type: 'number', default: 5, label: 'Últimos periodos (nult)' },
      { name: 'pivot', type: 'boolean', default: false, label: 'Pivot (un registro por serie)' },
      { name: 'tip', type: 'text', default: '', label: 'Tipo de dato (A/M/T)' },
      { name: 'name', type: 'text', default: 'INE tabla', label: 'Nombre de la capa' }
    ],
    madridOpenDataLayer: [
      { name: 'resourceId', type: 'text', default: '200085-1-censo-locales', label: 'resource_id' },
      { name: 'limit', type: 'number', default: 100, label: 'Límite de registros' },
      { name: 'q', type: 'text', default: '', label: 'Filtro de texto (q)' },
      { name: 'name', type: 'text', default: 'Madrid recurso', label: 'Nombre de la capa' }
    ],
    mbtilesLayer: [
      { name: 'url', type: 'text', default: 'https://raw.githubusercontent.com/mapbox/node-mbtiles/master/test/fixtures/plain_1.mbtiles', label: 'URL del .mbtiles' },
      { name: 'name', type: 'text', default: 'MBTiles', label: 'Nombre' },
      { name: 'legend', type: 'text', default: 'MBTiles de ejemplo', label: 'Leyenda' }
    ],
    geoparquetLayer: [
      { name: 'url', type: 'text', default: 'https://data.source.coop/cholmes/overture/places-geoparquet-country/ES.parquet', label: 'URL del GeoParquet' },
      { name: 'name', type: 'text', default: 'Lugares Overture España', label: 'Nombre' },
      { name: 'legend', type: 'text', default: 'Lugares / POIs Overture España (GeoParquet)', label: 'Leyenda' },
      { name: 'limit', type: 'number', default: 400, label: 'Límite de geometrías' },
      { name: 'minZoom', type: 'number', default: 12, label: 'Zoom mínimo' }
    ],
    joinLayer: [
      { name: 'layer1', type: 'text', default: '', label: 'Capa 1 (legend/id)' },
      { name: 'layer2', type: 'text', default: '', label: 'Capa 2 (legend/id)' },
      { name: 'key1', type: 'text', default: '', label: 'Clave en capa 1' },
      { name: 'key2', type: 'text', default: '', label: 'Clave en capa 2' },
      { name: 'type', type: 'select', default: 'left', label: 'Tipo de join', options: ['left', 'inner', 'right', 'full', 'semi', 'anti'] },
      { name: 'mode', type: 'select', default: 'attribute', label: 'Modo', options: ['attribute', 'spatial', 'auto'] },
      { name: 'prefix', type: 'text', default: 'j_', label: 'Prefijo' },
      { name: 'inplace', type: 'boolean', default: false, label: 'In-situ' }
    ],
    alphanumericLayer: [
      { name: 'name', type: 'text', default: 'Datos', label: 'Nombre' },
      { name: 'legend', type: 'text', default: 'Datos', label: 'Leyenda' }
    ],
    bigqueryLayer: [
      { name: 'projectId', type: 'text', default: 'mi-proyecto', label: 'projectId' },
      { name: 'query', type: 'text', default: 'SELECT ST_GEOGPOINT(lon, lat) AS geom, nombre FROM `mi-proyecto.dataset.tabla` LIMIT 10', label: 'query' },
      { name: 'geometryField', type: 'text', default: 'geom', label: 'geometryField' }
    ],
    attribution: [
      { name: 'mode', type: 'select', default: 'lite', label: 'Modo (lite / full)', options: ['lite', 'full'] },
      { name: 'position', type: 'select', default: 'BR', label: 'Posición (modo full)', options: ['BR', 'BL', 'TL', 'TR'] },
      { name: 'openPosition', type: 'select', default: 'bottom', label: 'Banda barra (modo lite)', options: ['bottom', 'top'] },
      { name: 'collapsed', type: 'boolean', default: true, label: 'Colapsado inicial' },
      { name: 'order', type: 'number', default: -1, label: 'Orden (CSS order)' },
      { name: 'tooltip', type: 'text', default: 'Atribución y créditos', label: 'Tooltip' },
      { name: 'color1_active', type: 'text', default: '#ffffff', label: 'Color1 activo' },
      { name: 'color1_deactive', type: 'text', default: 'orangered', label: 'Color1 inactivo' },
      { name: 'color2_active', type: 'text', default: '#71A7D3', label: 'Color2 activo' },
      { name: 'color2_deactive', type: 'text', default: '#ffffff', label: 'Color2 inactivo' }
    ],
    graphic: [
      { name: 'title', type: 'text', default: 'Estadísticas de Tráfico', label: 'Título' },
      { name: 'chartType', type: 'select', default: 'line', label: 'Tipo de Gráfica', options: ['line', 'bar', 'area', 'donut', 'pie'] },
      { name: 'mode', type: 'select', default: 'floating', label: 'Modo en Visualizador', options: ['floating', 'panel'] },
      { name: 'position', type: 'select', default: 'TR', label: 'Posición', options: ['TR', 'TL', 'BR', 'BL'] }
    ],
    dashboard: [
      { name: 'title', type: 'text', default: 'Monitor Territorial', label: 'Título' },
      { name: 'theme', type: 'select', default: 'light', label: 'Tema', options: ['light', 'dark'] }
    ],
    MVTLayer: [
      { name: 'url', type: 'text', default: 'https://vt-unidades-administrativas.ign.es/1.0.0/uadministrativa/{z}/{x}/{y}.pbf', label: 'URL de teselas MVT' },
      { name: 'layers', type: 'text', default: 'municipio', label: 'Capa en la tesela' },
      { name: 'extract', type: 'boolean', default: false, label: 'Extraer atributos' },
      { name: 'name', type: 'text', default: 'Municipios (MVT)', label: 'Nombre' },
      { name: 'legend', type: 'text', default: 'Municipios (MVT)', label: 'Leyenda' }
    ]
  };

  // Plantilla de construcción por extensión (genera código JS a partir de los valores del formulario).
  function plantillaConstructor(ext, valores) {
    const v = valores || {};
    if (ext === 'ineLayer') {
      const tabla = v.tablaId || '67301';
      const opts = { nult: Number(v.nult) || 5, pivot: !!v.pivot, name: v.name || 'INE tabla' };
      if (v.tip) opts.tip = v.tip;
      return 'const capa = await window.INE.cargarTabla(' + JSON.stringify(tabla) + ', ' + JSON.stringify(opts) + ');\ncapa.addTo(mapajs);';
    }
    if (ext === 'madridOpenDataLayer') {
      const rid = v.resourceId || '';
      const opts = { limit: Number(v.limit) || 100, name: v.name || 'Madrid recurso' };
      if (v.q) opts.q = v.q;
      return 'const capa = await window.Madrid.cargarRecurso(' + JSON.stringify(rid) + ', ' + JSON.stringify(opts) + ');\ncapa.addTo(mapajs);';
    }
    if (ext === 'bigqueryLayer') {
      return [
        '// BigQuery es un constructor de capa (no un plugin de panel).',
        '// Requiere autenticación OAuth y acceso al proyecto; este ejemplo muestra la forma de uso.',
        'const capa = new IDEE.layer.BigQuery({',
        "  name: 'BigQuery',",
        "  legend: 'BigQuery (consulta)',",
        '  projectId: ' + JSON.stringify(v.projectId || 'mi-proyecto') + ',',
        '  query: ' + JSON.stringify(v.query || 'SELECT ST_GEOGPOINT(lon, lat) AS geom, nombre FROM `mi-proyecto.dataset.tabla` LIMIT 10') + ',',
        '  geometryField: ' + JSON.stringify(v.geometryField || 'geom'),
        '});',
        '// capa.addTo(mapajs); // descomentar cuando haya credenciales OAuth configuradas',
        'window.__showcaseInstancia = capa;'
      ].join('\n');
    }
    if (ext === 'alphanumericLayer') {
      return [
        '// Al reconstruir el ejemplo se quitan las capas de la vez anterior.',
        '(mapajs.getAlphanumericLayers ? mapajs.getAlphanumericLayers() : []).forEach(function (c) {',
        '  try { c.destroy(); } catch (e) {}',
        '});',
        '',
        '// Los ficheros de ejemplo están en ./datos y se consumen por HTTP.',
        '// 1. CSV por URL (lat/lon) -> Alphanumeric con geometría de puntos',
        'const capaCSV = new IDEE.layer.Alphanumeric({',
        '  name: "alf_csv",',
        '  legend: "CSV por URL (lat/lon)",',
        '  url: "../../datos/alfanumerica_puntos.csv",',
        '  idField: "id",',
        '  latField: "lat",',
        '  lonField: "lon",',
        '  style: new IDEE.style.Generic({ point: { radius: 7, fill: { color: "#2e7d32" }, stroke: { color: "#fff", width: 2 } } })',
        '});',
        'capaCSV.addTo(mapajs);',
        '',
        '// 2. JSON por URL (array con geometry GeoJSON/WKT)',
        'const capaJSON = new IDEE.layer.Alphanumeric({',
        '  name: "alf_json",',
        '  legend: "JSON por URL (array + geometry)",',
        '  url: "../../datos/alfanumerica_puntos.json",',
        '  style: new IDEE.style.Generic({ point: { radius: 7, fill: { color: "#0078d4" }, stroke: { color: "#fff", width: 2 } } })',
        '});',
        'capaJSON.addTo(mapajs);',
        '',
        '// 3. GeoJSON FeatureCollection por URL',
        'const capaGeoJSON = new IDEE.layer.Alphanumeric({',
        '  name: "alf_geojson",',
        '  legend: "GeoJSON por URL",',
        '  url: "../../datos/alfanumerica_puntos.geojson",',
        '  style: new IDEE.style.Generic({ point: { radius: 7, fill: { color: "#8e24aa" }, stroke: { color: "#fff", width: 2 } } })',
        '});',
        'capaGeoJSON.addTo(mapajs);',
        '',
        '// 4. CSV por URL sin geometría (solo tabla)',
        'const capaSinGeom = new IDEE.layer.Alphanumeric({',
        '  name: "alf_sin_geometria",',
        '  legend: "CSV por URL sin geometría",',
        '  url: "../../datos/alfanumerica_tabla.csv"',
        '});',
        'capaSinGeom.addTo(mapajs);',
        '',
        '// 5. CSV creado con fábrica estática fromCSV() (entrada inline)',
        "const capaFromCSV = IDEE.layer.Alphanumeric.fromCSV('id;nombre;lat;lon\\n20;Zaragoza;41.6488;-0.8891\\n21;Bilbao;43.263;-2.935', { name:'alf_fromcsv', legend:'fromCSV()', idField:'id', latField:'lat', lonField:'lon' });",
        'capaFromCSV.addTo(mapajs);',
        '',
        '// 6. Excel/XLSX por URL (requiere JSZip, ya cargado por la muestra)',
        'const capaXLSX = new IDEE.layer.Alphanumeric({',
        '  name: "alf_xlsx",',
        '  legend: "Excel/XLSX por URL",',
        '  url: "../../datos/alfanumerica_puntos.xlsx",',
        '  idField: "id",',
        '  latField: "lat",',
        '  lonField: "lon",',
        '  style: new IDEE.style.Generic({ point: { radius: 7, fill: { color: "#c2185b" }, stroke: { color: "#fff", width: 2 } } })',
        '});',
        'capaXLSX.addTo(mapajs);',
        '',
        '// 7. ODS por URL (requiere JSZip, ya cargado por la muestra)',
        'const capaODS = new IDEE.layer.Alphanumeric({',
        '  name: "alf_ods",',
        '  legend: "ODS por URL",',
        '  url: "../../datos/alfanumerica_puntos.ods",',
        '  idField: "id",',
        '  latField: "lat",',
        '  lonField: "lon",',
        '  style: new IDEE.style.Generic({ point: { radius: 7, fill: { color: "#00897b" }, stroke: { color: "#fff", width: 2 } } })',
        '});',
        'capaODS.addTo(mapajs);',
        '',
        '// 8. Alfanumérica como capa base (isBase=true): CSV por URL con geometría WKT',
        'const capaBase = new IDEE.layer.Alphanumeric({',
        '  name: "alf_base",',
        '  legend: "Países del mundo (WKT)",',
        '  isBase: true,',
        '  displayInLayerSwitcher: false,',
        '  url: "../../datos/paises_wkt.csv",',
        '  idField: "id",',
        '  wktField: "wkt",',
        '  style: new IDEE.style.Generic({',
        '    polygon: { fill: { color: "#f57c00", opacity: 0.25 }, stroke: { color: "#bf360c", width: 1.5 } }',
        '  })',
        '});',
        'capaBase.addTo(mapajs);'
      ].join('\n');
    }
    if (ext === 'attribution') {
      const mode = v.mode || 'lite';
      const pos = v.position || posInicial;
      const openPos = v.openPosition || 'bottom';
      const collapsed = v.collapsed !== false;
      const order = v.order != null ? Number(v.order) : -1;
      const tooltip = v.tooltip || 'Atribución y créditos';
      const color1 = { active: v.color1_active || '#ffffff', deactive: v.color1_deactive || 'orangered' };
      const color2 = { active: v.color2_active || '#71A7D3', deactive: v.color2_deactive || '#ffffff' };

      return [
        '// =========================================================================',
        '// Modos de presentación disponibles en miPlugin_attribution:',
        '//   • "lite": Botón © en el rail (BL) + barra horizontal inferior de créditos.',
        '//             Ideal para visualizadores limpios y responsivos.',
        '//   • "full": Ventana / panel lateral colapsable y arrastrable de la API-IDEE.',
        '// =========================================================================',
        'const plugin = new IDEE.plugin.miPlugin_attribution({',
        '  // Modo de presentación: "lite" (barra desplegable en la base) o "full" (panel flotante)',
        '  mode: ' + JSON.stringify(mode) + ',',
        '  // Posición del panel ("BR", "BL", "TL", "TR") cuando mode es "full"',
        '  position: ' + JSON.stringify(pos) + ',',
        '  // Banda donde se despliega la barra en modo "lite": "bottom" o "top"',
        '  openPosition: ' + JSON.stringify(openPos) + ',',
        '  collapsed: ' + (collapsed ? 'true' : 'false') + ',     // Estado inicial colapsado',
        '  collapsible: true,',
        '  order: ' + order + ',             // Orden relativo dentro del rail o la banda (-1 al principio)',
        '  tooltip: ' + JSON.stringify(tooltip) + ',',
        '  color1: ' + JSON.stringify(color1) + ',',
        '  color2: ' + JSON.stringify(color2) + ',',
        '  attributions: [',
        '    {',
        '      name: "Autor:",',
        '      description: "<a style=\\"color: #0B57D0\\" href=\\"https://github.com/IngenieroGeomatico\\" target=\\"_blank\\">IngenieroGeomático</a>"',
        '    }',
        '  ]',
        '});',
        'mapajs.addPlugin(plugin);'
      ].join('\n');
    }
    if (ext === 'graphic') {
      const title = v.title || 'Estadísticas de Tráfico';
      const chartType = v.chartType || 'line';
      const mode = v.mode || 'floating';
      const pos = v.position || posInicial;

      if (mode === 'panel') {
        return [
          '// Opción B: Gráfica como botón en el rail + panel colapsable de la API-IDEE',
          'const grafica = new IDEE.graphic({',
          '  title: ' + JSON.stringify(title) + ',',
          '  chartType: ' + JSON.stringify(chartType) + ',',
          '  data: [',
          '    { name: "08:00", value: 380 },',
          '    { name: "12:00", value: 720 },',
          '    { name: "16:00", value: 890 },',
          '    { name: "20:00", value: 540 }',
          '  ]',
          '});',
          '',
          '// Añadir como plugin al visualizador',
          'mapajs.addPlugin(grafica.asPlugin({',
          '  position: ' + JSON.stringify(pos) + ',',
          '  collapsible: true,',
          '  order: 1',
          '}));'
        ].join('\n');
      }

      return [
        '// Opción A: Gráfica como VENTANA FLOTANTE arrastrable sobre el visualizador',
        'const grafica = new IDEE.graphic({',
        '  title: ' + JSON.stringify(title) + ',',
        '  subtitle: "Mediciones horarias",',
        '  chartType: ' + JSON.stringify(chartType) + ',',
        '  data: [',
        '    { label: "08:00", value: 380 },',
        '    { label: "12:00", value: 720 },',
        '    { label: "16:00", value: 890 },',
        '    { label: "20:00", value: 540 }',
        '  ]',
        '});',
        '',
        'grafica.addToMap(mapajs, {',
        '  position: ' + JSON.stringify(pos) + ',',
        '  width: 380,',
        '  height: 250',
        '});'
      ].join('\n');
    }
    if (ext === 'dashboard') {
      const title = v.title || 'Monitor Territorial';
      const theme = v.theme || 'light';

      return [
        '// El cuadro de mandos orquesta visualizadores, gráficas, KPIs y tablas en un contenedor.',
        '// Ejemplo de inicialización de IDEE.dashboard:',
        'const dashboard = new IDEE.dashboard({',
        '  container: "mapaDIV",',
        '  theme: ' + JSON.stringify(theme) + ',',
        '  header: {',
        '    title: ' + JSON.stringify(title) + ',',
        '    subtitle: "Estadísticas territoriales conectadas"',
        '  },',
        '  components: [',
        '    {',
        '      id: "kpiTotal",',
        '      type: "kpi",',
        '      title: "Total Sensores",',
        '      value: "1.240",',
        '      unit: "uds",',
        '      trend: { direction: "up", text: "+12%" }',
        '    },',
        '    {',
        '      id: "graficaDonut",',
        '      type: "chart",',
        '      title: "Distribución por Categorías",',
        '      chartType: "donut",',
        '      data: [',
        '        { name: "Sector Norte", value: 420 },',
        '        { name: "Sector Sur", value: 310 },',
        '        { name: "Sector Centro", value: 580 }',
        '      ]',
        '    }',
        '  ]',
        '});'
      ].join('\n');
    }
    if (ext === 'mbtilesLayer') {
      return 'const capa = new IDEE.layer.MBTiles({\n  url: ' + JSON.stringify(v.url || '') + ',\n  name: ' + JSON.stringify(v.name || 'MBTiles') + ',\n  legend: ' + JSON.stringify(v.legend || 'MBTiles') + '\n});\nmapajs.addLayers(capa);';
    }
    if (ext === 'geoparquetLayer') {
      return 'const capa = new IDEE.layer.GeoParquet({\n  url: ' + JSON.stringify(v.url || '') + ',\n  name: ' + JSON.stringify(v.name || 'GeoParquet') + ',\n  legend: ' + JSON.stringify(v.legend || 'GeoParquet') + ',\n  limit: ' + (Number(v.limit) || 400) + ',\n  minZoom: ' + (v.minZoom != null ? Number(v.minZoom) : 12) + '\n});\nmapajs.addLayers(capa);';
    }
    if (ext === 'joinLayer') {
      const opts = {
        layer1: v.layer1 || '', layer2: v.layer2 || '',
        key1: v.key1 || '', key2: v.key2 || '',
        type: v.type || 'left', mode: v.mode || 'attribute',
        prefix: v.prefix || 'j_', inplace: !!v.inplace
      };
      return 'const capa = new IDEE.layer.Join(' + JSON.stringify(opts) + ');\nmapajs.addLayers(capa);';
    }
    if (ext === 'MVTLayer') {
      return 'const capa = new IDEE.layer.MVT({\n  url: ' + JSON.stringify(v.url || '') + ',\n  layers: ' + JSON.stringify(v.layers || 'municipio') + ',\n  extract: ' + (v.extract ? 'true' : 'false') + ',\n  name: ' + JSON.stringify(v.name || 'MVT') + ',\n  legend: ' + JSON.stringify(v.legend || 'MVT') + '\n}, {});\nmapajs.addLayers(capa);';
    }
    if (ext === 'storymap') {
      // El StoryMap recibe el contenido por idioma: { es: StoryMapJSON, en: ... }.
      // Sin contenido, createContent() revienta al leer cap_[0].title y el panel
      // se queda sin cuerpo (solo el botón), así que la muestra pasa uno mínimo.
      const contenido = {
        es: {
          cap: [
            {
              title: 'Ejemplo de StoryMap',
              subtitle: 'Capítulo de muestra',
              steps: [
                { html: '<p>Primer paso del capítulo de ejemplo.</p>' },
                { html: '<p>Segundo paso del capítulo de ejemplo.</p>' }
              ]
            }
          ]
        }
      };
      return 'const plugin = new IDEE.plugin.miPlugin_storymap({\n  position: ' + JSON.stringify(v.position || posInicial) + ',\n  collapsible: true,\n  collapsed: true,\n  order: 1,\n  content: ' + JSON.stringify(contenido, null, 2) + '\n});\nmapajs.addPlugin(plugin);';
    }
    // Genérico: plugin miPlugin_<ext>
    const color1 = { active: v.color1_active || '#ffffff', deactive: v.color1_deactive || 'orangered' };
    const color2 = { active: v.color2_active || '#71A7D3', deactive: v.color2_deactive || '#ffffff' };
    const color3 = { active: v.color3_active || '#71A7D3', deactive: v.color3_deactive || '#ffffff' };
    const opts = {
      position: v.position || posInicial,
      collapsible: v.collapsible !== false,
      order: (v.order != null ? Number(v.order) : 1),
      color1: color1,
      color2: color2,
      color3: color3
    };
    // cambioImpl necesita la función de arranque del mapa: el ejemplo genérico
    // no la pasa y al pulsar el botón falla con "mapsFunction.same is not a
    // function". El resto de muestras se lo pasan en los plugins comunes
    // (ver `window.mapa`); aquí es la propia extensión la que se muestra.
    if (ext === 'cambioImpl') {
      return 'const plugin = new IDEE.plugin.miPlugin_cambioImpl({\n' +
        '  buttonTitle: "Cambiar entre 2D y 3D",\n' +
        '  mapsFunction: window.mapa,\n' +
        '  sameMap: true,\n' +
        '  shareView: true,\n' +
        '  position: ' + JSON.stringify(opts.position) + ',\n' +
        '  collapsible: ' + opts.collapsible + ',\n' +
        '  order: ' + opts.order + ',\n' +
        '  color1: ' + JSON.stringify(opts.color1) + ',\n' +
        '  color2: ' + JSON.stringify(opts.color2) + ',\n' +
        '  color3: ' + JSON.stringify(opts.color3) + '\n' +
        '});\nmapajs.addPlugin(plugin);';
    }
    return 'const plugin = new IDEE.plugin.miPlugin_' + suffix + '(' + JSON.stringify(opts) + ');\nmapajs.addPlugin(plugin);';
  }

  function log(msg) {
    const line = '[' + new Date().toLocaleTimeString() + '] ' + msg + '\n';
    consola.textContent = (consola.textContent || '') + line;
    consola.scrollTop = consola.scrollHeight;
  }

  // Marca con data-showcase-panel los paneles que aparecen al añadir un plugin
  // de la extensión. Los tests de posiciones usan esa marca para distinguir el
  // panel de la extensión de los paneles comunes de la muestra (baseLayer,
  // layerSwitcher, information...), sin depender de clases concretas de cada
  // plugin. Se marca también el panel reutilizado si la API recicla el nodo.
  function marcarPaneles(previos, etiqueta) {
    const etiquetaFinal = etiqueta || ext;
    document.querySelectorAll('.m-panel').forEach(function (el) {
      if (previos.has(el)) return;
      if (!el.hasAttribute('data-showcase-panel')) {
        el.setAttribute('data-showcase-panel', etiquetaFinal);
      }
    });
  }

  // Los ejemplos de los README usan `await` (INE, Madrid, GeoTIFF, PMTiles...),
  // así que se ejecutan dentro de una función async. Devuelve una promesa que
  // resuelve `true` si el código se ejecutó sin errores.
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  function ejecutarCodigo(codigo) {
    if (!codigo || !codigo.trim()) return Promise.resolve(false);
    const cuerpo = codigo + '\n; try { window.__showcaseInstancia = (typeof capa !== "undefined" ? capa : (typeof plugin !== "undefined" ? plugin : null)); } catch (e) {}';
    try {
      const previos = new Set(document.querySelectorAll('.m-panel'));
      const fn = new AsyncFunction('map', 'mapajs', 'IDEE', 'M', cuerpo);
      return fn(map, map, window.IDEE, window.M).then(function () {
        marcarPaneles(previos, window.__showcaseInstancia && window.__showcaseInstancia.name);
        return true;
      }).catch(function (err) {
        log('Auto-carga falló: ' + (err && err.message ? err.message : err));
        return false;
      });
    } catch (err) {
      log('Auto-carga falló: ' + (err && err.message ? err.message : err));
      return Promise.resolve(false);
    }
  }

  let _geojsonPaisesCache = null;
  let _geojsonPaisesNormalizado = null;
  function obtenerGeoJSONPaises() {
    if (_geojsonPaisesCache) return Promise.resolve(_geojsonPaisesCache);
    if (window.__geojsonPaisesPromesa) return window.__geojsonPaisesPromesa;
    window.__geojsonPaisesPromesa = fetch('../../datos/paises.geojson').then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (gj) {
      _geojsonPaisesCache = gj;
      return gj;
    }).catch(function (e) {
      window.__geojsonPaisesPromesa = null;
      throw e;
    });
    return window.__geojsonPaisesPromesa;
  }
  if (ext === 'alphanumericLayer') {
    obtenerGeoJSONPaises().catch(function () { /* se reintentará al usarla */ });
  }

  // Capa GeoJSON del selector de capas base para la capa alfanumérica de
  // países. Se construye con el bundle de la API vigente (cambia al alternar
  // 2D/3D). Si hay GeoJSON precargado se usa como `source` (más robusto en
  // Cesium que la carga por URL, que a veces queda en loaded=true con 0 entidades).
  function crearCapaBaseAlfanumericaSelector(apiP) {
    const estilo = new apiP.style.Generic({
      polygon: { fill: { color: '#f57c00', opacity: 0.25 }, stroke: { color: '#bf360c', width: 1.5 } }
    });
    // En Cesium los polígonos que cruzan el antimeridiano (la Antártida de
    // paises.geojson) dejan el Primitive en CREATING y bloquean el resto de
    // lotes; se parten en piezas válidas antes de entregar la fuente.
    let fuentePaises = _geojsonPaisesCache;
    if (fuentePaises && typeof fuentePaises === 'object') {
      if (!_geojsonPaisesNormalizado) {
        const normalizador = (window.AlphanumericLayer && typeof window.AlphanumericLayer.prepararGeoJSONAntimeridiano === 'function')
          ? window.AlphanumericLayer.prepararGeoJSONAntimeridiano
          : null;
        _geojsonPaisesNormalizado = normalizador ? normalizador(fuentePaises) : fuentePaises;
      }
      fuentePaises = _geojsonPaisesNormalizado;
    }
    const opts = (fuentePaises && typeof fuentePaises === 'object')
      ? { name: 'alf_base__visual', legend: 'Países del mundo (WKT)', source: fuentePaises }
      : { name: 'alf_base__visual', legend: 'Países del mundo (WKT)', url: '../../datos/paises.geojson' };
    const capa = new apiP.layer.GeoJSON(opts, { clampToGround: true, style: estilo });
    capa.displayInLayerSwitcher = false;
    return capa;
  }

  // ¿La capa GeoJSON ya tiene geometrías cargadas? Devuelve true cuando el
  // impl de OpenLayers o Cesium ha terminado de cargar la fuente.
  function capaGeoJSONCargada(capa) {
    if (!capa) return false;
    try {
      const impl = (typeof capa.getImpl === 'function') ? capa.getImpl() : null;
      const ds = impl && impl.cesiumLayer;
      if (ds && ds.entities && ds.entities.values) return ds.entities.values.length > 0;
      if (impl && impl.olLayer) {
        const fuente = (typeof impl.olLayer.getSource === 'function') ? impl.olLayer.getSource() : null;
        if (fuente && typeof fuente.getFeatures === 'function') {
          return (fuente.getFeatures() || []).length > 0;
        }
      }
      if (typeof capa.getFeatures === 'function') {
        const feats = capa.getFeatures();
        return !!(feats && feats.length > 0);
      }
    } catch (e) { /* la capa puede estar a medio montar */ }
    return false;
  }

  // En Cesium, algunos GeoJSON se cargan sin clamp pese a pasar la opción;
  // se fuerza sobre las entidades para que los polígonos no queden bajo el terreno.
  function aplicarClampCesiumCapa(capa) {
    try {
      const impl = capa && typeof capa.getImpl === 'function' ? capa.getImpl() : null;
      const ds = impl && impl.cesiumLayer;
      const C = window.Cesium;
      if (!ds || !C || !ds.entities || !ds.entities.values) return;
      if (typeof ds.clampToGround === 'boolean') ds.clampToGround = true;
      const now = C.JulianDate.now();
      ds.entities.values.forEach(function (e) {
        try {
          if (e.polygon) {
            if (C.HeightReference) e.polygon.heightReference = C.HeightReference.CLAMP_TO_GROUND;
          }
          if (e.polyline && typeof e.polyline.clampToGround !== 'undefined') e.polyline.clampToGround = true;
          if (e.billboard && C.HeightReference) e.billboard.heightReference = C.HeightReference.CLAMP_TO_GROUND;
          if (e.point && C.HeightReference) e.point.heightReference = C.HeightReference.CLAMP_TO_GROUND;
        } catch (err) { /* noop */ }
      });
    } catch (e) { /* noop */ }
  }

  // Marca la capa como base SOLO cuando ha cargado. La API no pinta una capa
  // GeoJSON que nace con isBase=true (0 features en OpenLayers), pero una vez
  // cargada sí se puede marcar: así `getOverlayLayers()` no la transfiere al
  // cambiar 2D/3D y el selector la quita como capa base.
  function marcarCapaBaseAlfanumericaCuandoCargue(mapaRef, capa) {
    if (!capa) return;
    let intentos = 160;
    let reintentosRecarga = 0;
    const comprobar = function () {
      if (map !== mapaRef) return;
      // Si se deseleccionó antes de cargar, no se marca.
      if (typeof mapaRef.getLayers === 'function' && mapaRef.getLayers().indexOf(capa) === -1) {
        if (--intentos > 0) setTimeout(comprobar, 150);
        return;
      }
      if (!capaGeoJSONCargada(capa)) {
        // Caso roto observado en 3D: la capa se añadió antes de que el
        // listener forzase isBase=false y quedó "loaded" pero con 0 entidades.
        // Un re-add fuerza la carga real. Se reintenta varias veces porque
        // el primer re-add puede reproducir el mismo estado vacío.
        if (reintentosRecarga < 4) {
          try {
            const impl = (typeof capa.getImpl === 'function') ? capa.getImpl() : null;
            const cargadaVacia = !!(impl && impl.loaded_ === true && !capaGeoJSONCargada(capa));
            if (cargadaVacia) {
              reintentosRecarga += 1;
              capa.isBase = false;
              try { mapaRef.removeLayers(capa); } catch (e) { /* noop */ }
              setTimeout(function () {
                if (map !== mapaRef) return;
                // Si tenemos el GeoJSON en memoria, recreamos la capa con `source`
                // (evita el cargador por URL de la API, que en Cesium puede quedar vacío).
                if (_geojsonPaisesCache) {
                  try {
                    const apiP = window.IDEE || window.M;
                    const plugins = (typeof mapaRef.getPlugins === 'function' ? mapaRef.getPlugins() : []) || [];
                    const pluginBase = plugins.find(function (p) { return p && p.name === 'miPlugin_baseLayer'; });
                    const items = pluginBase && pluginBase.options && pluginBase.options.layers ? pluginBase.options.layers : [];
                    const item = items.find(function (it) { return it && it.id === 'alf_base_paises'; });
                    const nueva = crearCapaBaseAlfanumericaSelector(apiP);
                    // Conservar el nombre (puede llevar prefijo __base_)
                    if (capa && capa.name) nueva.name = capa.name;
                    if (item) item.layers[0] = nueva;
                    try {
                      const alphas = (typeof mapaRef.getAlphanumericLayers === 'function') ? mapaRef.getAlphanumericLayers() : [];
                      const base = alphas.find(function (a) { return a && a.name === 'alf_base'; });
                      if (base) base._vectorLayer = nueva;
                    } catch (e) { /* noop */ }
                    mapaRef.addLayers(nueva);
                    setTimeout(function () { marcarCapaBaseAlfanumericaCuandoCargue(mapaRef, nueva); }, 200);
                    return;
                  } catch (e) { /* fallback abajo */ }
                }
                try { mapaRef.addLayers(capa); } catch (e) { /* noop */ }
                setTimeout(comprobar, 250);
              }, 120);
              return;
            }
          } catch (e) { /* noop */ }
        }
        if (--intentos > 0) setTimeout(comprobar, 120);
        return;
      }
      aplicarClampCesiumCapa(capa);
      try {
        if (capa.isBase !== true) capa.isBase = true;
      } catch (e) { /* noop */ }
    };
    comprobar();
  }

  // Antes de que el selector vuelva a añadir la capa al elegir el radio, hay
  // que bajarla a no-base en 2D: si se reañade con isBase=true, OpenLayers crea
  // la fuente vacía (0 features). En 3D (Cesium) mantener isBase=true en la
  // re-selección evita la ventana sin base y sin entidades. Se escucha en
  // captura para adelantarse al listener del radio del plugin.
  function escucharSeleccionBaseAlfanumerica(mapaRef, capaSelector) {
    const section = document.querySelector('#m-herramienta-baseLayer');
    if (!section || !capaSelector) return;
    if (section.__alfBaseEscucha) return;
    section.__alfBaseEscucha = true;
    section.addEventListener('change', function (ev) {
      const radio = ev.target;
      if (!radio || !radio.classList || !radio.classList.contains('bl-radio')) return;
      if (radio.value === 'alf_base_paises' && radio.checked) {
        const implMapa = mapaRef && typeof mapaRef.getMapImpl === 'function' ? mapaRef.getMapImpl() : null;
        const esCesium = !!(implMapa && implMapa.scene && implMapa.scene.camera);
        if (!esCesium) {
          try { capaSelector.isBase = false; } catch (e) { /* noop */ }
        } else {
          // En 3D el API pone isBase=false al añadir. Si ya tiene entidades
          // cargadas (re-selección), se puede marcar base de inmediato.
          setTimeout(function () {
            try {
              if (mapaRef && typeof mapaRef.getLayers === 'function'
                && mapaRef.getLayers().indexOf(capaSelector) !== -1) {
                aplicarClampCesiumCapa(capaSelector);
                if (capaGeoJSONCargada(capaSelector)) {
                  capaSelector.isBase = true;
                }
              }
            } catch (e) { /* noop */ }
          }, 0);
        }
        marcarCapaBaseAlfanumericaCuandoCargue(mapaRef, capaSelector);
      }
    }, true);
  }

  // La capa base alfanumérica existe como IDEE.layer.Alphanumeric, pero el
  // selector de capas base solo conoce las capas de su configuración. La capa
  // GeoJSON del selector se crea junto al propio plugin en `window.mapa()` (así
  // está disponible antes de restaurar el estado 2D/3D); aquí solo se enlaza
  // con el objeto alfanumérico recién creado por el ejemplo, sin reconstruir
  // el selector ni perder su estado.
  function integrarBaseAlfanumericaEnSelector() {
    if (ext !== 'alphanumericLayer' || !map) return;
    const mapaActual = map;
    const intentar = function () {
      if (map !== mapaActual) return;
      const alphas = (typeof mapaActual.getAlphanumericLayers === 'function') ? mapaActual.getAlphanumericLayers() : [];
      const base = alphas.find(function (a) { return a && a.name === 'alf_base' && a.isBase === true; });
      if (!base) {
        setTimeout(intentar, 300);
        return;
      }
      const aplicar = function () {
        if (map !== mapaActual) return;
        const plugins = (typeof mapaActual.getPlugins === 'function' ? mapaActual.getPlugins() : []) || [];
        const pluginBase = plugins.find(function (p) { return p && p.name === 'miPlugin_baseLayer'; });
        const capasBase = pluginBase && pluginBase.options && Array.isArray(pluginBase.options.layers)
          ? pluginBase.options.layers
          : [];
        const item = capasBase.find(function (i) { return i && i.id === 'alf_base_paises'; });
        const capaSelector = item && item.layers && item.layers[0];
        if (!capaSelector) return;

        // La capa visual que crea AlphanumericLayer al añadirse (GeoJSON con
        // la fuente ya consumida) se retira: la capa del selector es la única
        // que debe quedar, y es la misma instancia que el item del selector.
        const visualInterna = base._vectorLayer;
        if (visualInterna && visualInterna !== capaSelector) {
          try {
            if (typeof mapaActual.removeLayers === 'function') mapaActual.removeLayers(visualInterna);
          } catch (e) { /* noop */ }
        }
        base._vectorLayer = capaSelector;

        // Si el selector ya la tiene puesta (p. ej. restauración 2D/3D), la
        // marcamos como base en cuanto termine de cargar.
        try {
          if (typeof mapaActual.getLayers === 'function' && mapaActual.getLayers().indexOf(capaSelector) !== -1) {
            marcarCapaBaseAlfanumericaCuandoCargue(mapaActual, capaSelector);
          }
        } catch (e) { /* noop */ }
        escucharSeleccionBaseAlfanumerica(mapaActual, capaSelector);
      };
      if (base.ready && typeof base.ready.then === 'function') {
        base.ready.then(aplicar).catch(aplicar);
      } else {
        aplicar();
      }
    };
    intentar();
  }

  // Ejecutar el ejemplo una sola vez, en cuanto haya mapa y código (el README
  // puede resolverse después de que el mapa esté listo). Si la extensión no
  // tiene ejemplo, se añade su plugin para que al menos se vea la herramienta.
  function autoejecutarEjemplo() {
    if (autoCargado || !map || !constructorCode) return;
    const codigo = (constructorCode.value || '').trim();
    if (!codigo && !ejemploResuelto) return; // aún se está leyendo el README
    autoCargado = true;
    if (!codigo) {
      if (anadirPluginAutomatico) anadirPluginAutomatico();
      if (ext === 'alphanumericLayer') integrarBaseAlfanumericaEnSelector();
      return;
    }
    ejecutarCodigo(codigo).then(function (ok) {
      if (ok) log('Capa de ejemplo cargada automáticamente.');
      if (anadirPluginAutomatico) anadirPluginAutomatico();
      if (ext === 'alphanumericLayer') integrarBaseAlfanumericaEnSelector();
    });
  }

  if (!ext) {
    titulo.textContent = 'Muestra de extensión';
    descExt.textContent = 'Falta el parámetro ?ext=<nombre>. Ej.: showcase.html?ext=joinLayer';
    loading.style.display = 'none';
    return;
  }

  titulo.textContent = 'Extensión: ' + ext;
  nombreExt.textContent = ext;
  linkReadme.href = '../' + ext + '/README.md';

  fetch('../' + ext + '/README.md')
    .then(function (r) { return r.ok ? r.text() : ''; })
    .then(function (t) {
      if (t) {
        const parrafo = t.split(/\n\s*\n/)[0] || t.slice(0, 400);
        descExt.textContent = parrafo.replace(/^#+\s*/gm, '').slice(0, 600);
        descExt.classList.remove('aviso');
        // Si la extensión tiene parámetros registrados, el ejemplo muestra
        // TODOS los parámetros de construcción (no el snippet reducido del README).
        const defsRegistrados = filtrarDefs(ext, defsExtension(ext));
        if (defsRegistrados) {
          const vals = {};
          defsRegistrados.forEach(function (d) { vals[d.name] = valorUrl(d); });
          codigoEjemplo = plantillaConstructor(ext, vals);
        } else {
          let m = t.match(/```(?:javascript|js)\n([\s\S]*?)```/);
          if (!m) m = t.match(/```\n([\s\S]*?)```/);
          let candidato = m ? m[1].trim() : '';
          const pareceMarkdown = /(^|\n)#{1,6}\s|\n\|/.test(candidato) || !/[;{}()]/.test(candidato);
          if (m && !pareceMarkdown) {
            codigoEjemplo = candidato;
          } else {
            codigoEjemplo = 'const plugin = new IDEE.plugin.miPlugin_' + suffix + '({ position: "' + posInicial + '", collapsible: true, order: 1 });\nmapajs.addPlugin(plugin);';
          }
        }
        ejemplo.textContent = codigoEjemplo;
        // Sin formulario de parámetros (o si aún no lo hay) el textarea toma el
        // ejemplo del README. Se respeta lo que ya haya escrito el formulario.
        if (!constructorCode.value.trim()) {
          constructorCode.value = codigoEjemplo;
        }
      } else {
        descExt.textContent = 'Sin README.md en la extensión.';
      }
      ejemploResuelto = true;
      autoejecutarEjemplo();
    })
    .catch(function () {
      descExt.textContent = 'No se pudo leer el README.';
      ejemploResuelto = true;
      autoejecutarEjemplo();
    });

  // Parámetros comunes a los plugins basados en miPlugin_base.
  const PLUGIN_PARAMS = [
    { name: 'position', type: 'select', default: posInicial, label: 'Posición', options: ['TL', 'TR', 'BL', 'BR'] },
    { name: 'collapsible', type: 'boolean', default: true, label: 'Colapsable' },
    { name: 'order', type: 'number', default: 1, label: 'Orden' },
    { name: 'color1_active', type: 'text', default: '#ffffff', label: 'Color1 activo' },
    { name: 'color1_deactive', type: 'text', default: 'orangered', label: 'Color1 inactivo' },
    { name: 'color2_active', type: 'text', default: '#71A7D3', label: 'Color2 activo' },
    { name: 'color2_deactive', type: 'text', default: '#ffffff', label: 'Color2 inactivo' }
  ];
  const suffix = pluginSuffix(ext);

  // Extensiones que NO aceptan las cuatro esquinas de la API: controles nativos
  // (esquina fija), capas sin botón, parches y la barra del supraplugin. Se
  // quita el campo "Posición" del formulario para no prometer algo que el
  // plugin no hace.
  const SIN_POSICION = {
    controlLocation: 'control nativo de la API (esquina fija)',
    controlRotate: 'control nativo de la API (esquina fija)',
    selectorCapas: 'selector de capas con panel fijo en TL',
    mapInfo: 'banda superior/inferior, no usa esquinas',
    geotiffLayer: 'capa, sin botón propio',
    MVTLayer: 'capa, sin botón propio',
    upgradeLibs: 'parche de librerías, sin botón',
    supraplugin: 'barra superior/inferior, no usa esquinas',
    plantilla_supraplugin: 'elemento de barra supra, no usa esquinas'
  };
  function filtrarDefs(e, defs) {
    if (!defs || !SIN_POSICION[e]) return defs;
    return defs.filter(function (d) { return d.name !== 'position'; });
  }

  // Extensiones cuyo `miPlugin_<suffix>` NO es un plugin de mapa, aunque exista
  // la clase: el item de la barra supraplugin lo monta la barra con addItem(),
  // no `map.addPlugin()`. Para ellas el ejemplo bueno es el del README.
  const SIN_GENERICO = {
    plantilla_supraplugin: 'item de la barra supra: lo monta la barra, no el mapa'
  };

  // Definiciones del formulario para una extensión: las registradas en PARAMS o,
  // si su miPlugin_<suffix> acepta position/collapsible/order, las genéricas.
  function defsExtension(e) {
    if (SIN_GENERICO[e]) return null;
    if (PARAMS[e]) return PARAMS[e];
    const api = window.IDEE || window.M;
    const clase = api && api.plugin && api.plugin['miPlugin_' + pluginSuffix(e)];
    return (typeof clase === 'function') ? PLUGIN_PARAMS : null;
  }

  let formularioRenderizado = false;

  // El formulario se pinta cuando ya están cargados los scripts de la
  // extensión: antes de eso la clase miPlugin_<ext> todavía no existe y los
  // plugins no mostraban el selector de posición.
  function renderFormulario() {
    if (formularioRenderizado || !formFields) return;
    let defs = filtrarDefs(ext, defsExtension(ext));
    if (!defs) {
      // Sin formulario registrado: usar el ejemplo como código editable.
      constructorCode.value = codigoEjemplo;
      return;
    }
    formularioRenderizado = true;
    formFields.innerHTML = '';
    defs.forEach(function (d) {
      const row = document.createElement('div');
      row.className = 'campo-form';
      const label = document.createElement('label');
      label.textContent = d.label || d.name;
      row.appendChild(label);
      const valor = valorUrl(d);
      let input;
      if (d.type === 'boolean') {
        input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = !!valor;
      } else if (d.type === 'select') {
        input = document.createElement('select');
        (d.options || []).forEach(function (opt) {
          const o = document.createElement('option');
          o.value = opt; o.textContent = opt;
          if (opt === valor) o.selected = true;
          input.appendChild(o);
        });
      } else {
        input = document.createElement('input');
        input.type = d.type === 'number' ? 'number' : 'text';
        input.value = (valor == null ? '' : valor);
      }
      input.name = d.name;
      input.dataset.param = d.name;
      input.dataset.ptype = d.type;
      row.appendChild(input);
      formFields.appendChild(row);
    });

    // Actualizar textarea cuando cambia un campo.
    function actualizarCodigo() {
      const valores = {};
      defs.forEach(function (d) {
        const el = formFields.querySelector('[data-param="' + d.name + '"]');
        if (!el) return;
        if (d.type === 'boolean') valores[d.name] = el.checked;
        else if (d.type === 'number') valores[d.name] = el.value === '' ? null : Number(el.value);
        else valores[d.name] = el.value;
      });
      constructorCode.value = plantillaConstructor(ext, valores);
      autoejecutarEjemplo();
    }
    formFields.addEventListener('input', actualizarCodigo);
    formFields.addEventListener('change', actualizarCodigo);
    // Inicializar el textarea con TODOS los parámetros del formulario.
    actualizarCodigo();
  }

  // Ficheros que no siguen el patrón <ext>/<ext>.js | <ext>.css (carpetas con
  // varias utilidades, fichero principal renombrado o dependencias de otra
  // extensión). El valor por defecto cubre al resto de extensiones. Las rutas
  // son relativas a ext/.
  const EXT_ASSETS = {
    selectorCapas: {
      js: ['selectorCapas/ext_backgorundLayers.js', 'selectorCapas/ext_layerSwitcher.js', 'selectorCapas/ext_joinUI.js'],
      css: ['selectorCapas/ext_backgorundLayers.css', 'selectorCapas/ext_layerSwitcher.css', 'selectorCapas/ext_ficha_moderna.css']
    },
    controlClampToGroundLayers: { js: ['controlClampToGroundLayers/ext.js'], css: ['controlClampToGroundLayers/ext.css'] },
    // La plantilla hereda de miPlugin_base: hay que cargar la clase base antes.
    plantilla_plugin: {
      js: ['pluginBase/pluginBase.js', 'plantilla_plugin/plantilla_plugin.js'],
      css: ['pluginBase/pluginBase.css', 'plantilla_plugin/plantilla_plugin.css']
    },
    plantilla_supraplugin: {
      js: ['supraplugin/supraplugin.js', 'plantilla_supraplugin/plantilla_item.js'],
      css: ['supraplugin/supraplugin.css', 'plantilla_supraplugin/plantilla_item.css']
    },
    supraplugin: {
      js: ['supraplugin/supraplugin.js', 'plantilla_supraplugin/plantilla_item.js'],
      css: ['supraplugin/supraplugin.css', 'plantilla_supraplugin/plantilla_item.css']
    },
    // El ejemplo crea capas IDEE.layer.Alphanumeric (JSZip para XLSX/ODS).
    alphanumericLayer: { js: ['../js/jsZIP/jszip.min.js', 'alphanumericLayer/alphanumericLayer.js'], css: [] },
    // BigQuery es un constructor de capa (IDEE.layer.BigQuery), no un plugin de panel.
    bigqueryLayer: { js: ['../js/jsZIP/jszip.min.js', 'alphanumericLayer/alphanumericLayer.js'], css: [] },
    ineLayer: { js: ['alphanumericLayer/alphanumericLayer.js', 'ineLayer/ineLayer.js'], css: ['ineLayer/ineLayer.css'] },
    madridOpenDataLayer: { js: ['alphanumericLayer/alphanumericLayer.js', 'madridOpenDataLayer/madridOpenDataLayer.js'], css: ['madridOpenDataLayer/madridOpenDataLayer.css'] },
    // El CSS de esta extensión lleva un espacio antes de la extensión.
    georrefTeselas: { js: ['georrefTeselas/georrefTeselas.js'], css: ['georrefTeselas/georrefTeselas .css'] }
  };
  const assets = EXT_ASSETS[ext] || { js: [ext + '/' + ext + '.js'], css: [ext + '/' + ext + '.css'] };

  function rutaRecurso(rel) {
    return '../' + encodeURI(rel);
  }

  // Cargar CSS de la extensión (las que no tienen CSS dejan un 404 inocuo).
  assets.css.forEach(function (css) {
    const linkCss = document.createElement('link');
    linkCss.rel = 'stylesheet';
    linkCss.href = rutaRecurso(css);
    document.head.appendChild(linkCss);
  });

  // No volver a ejecutar un script que la propia página ya ha cargado:
  // cambioImpl, mapInfo, information y selectorCapas vienen en showcase.html
  // y reevaluarlos rompe la página (const redeclaradas).
  function scriptYaPresente(url) {
    const destino = new URL(url, document.baseURI).href.split('?')[0];
    return Array.prototype.some.call(document.scripts, function (sc) {
      return !!sc.src && sc.src.split('?')[0] === destino;
    });
  }

  // Cargar los JS de la extensión en orden; al terminar, crear el mapa.
  function cargarScripts(i) {
    if (i >= assets.js.length) {
      log('Scripts de la extensión listos: ' + assets.js.join(', '));
      window.mapa();
      return;
    }
    const nombre = assets.js[i];
    const url = rutaRecurso(nombre);
    if (scriptYaPresente(url)) {
      log('Script ya presente en la página: ' + nombre);
      cargarScripts(i + 1);
      return;
    }
    const s = document.createElement('script');
    s.src = url;
    s.async = false;
    s.onload = function () {
      log('Script cargado: ' + nombre);
      cargarScripts(i + 1);
    };
    s.onerror = function () {
      log('ERROR: no se pudo cargar ' + nombre);
      descExt.textContent = 'No se pudo cargar el script de la extensión.';
      loading.style.display = 'none';
    };
    document.head.appendChild(s);
  }

  window.mapa = function () {
    const api = window.IDEE || window.M;
    if (!api) { log('API no disponible'); loading.style.display = 'none'; return; }

    map = api.map({
      container: 'mapaDIV',
      zoom: 6,
      center: { x: -412000, y: 4928000 }
    });
    try {
      if (api.utils && typeof api.utils.reproject === 'function') {
        const c = api.utils.reproject([-3.70379, 40.41678], 'EPSG:4326', 'EPSG:3857');
        map.setCenter({ x: c[0], y: c[1] });
      }
    } catch (e) { /* noop */ }

    window.mapajs = map;
    log('Mapa creado.');

    // Al cambiar 2D/3D, cambioImpl vuelve a llamar a `window.mapa` con un mapa
    // nuevo. El ejemplo tiene que ejecutarse otra vez sobre ese mapa: si no,
    // las capas del ejemplo (MVT, etc.) no se crean y la vista se queda sin
    // ellas hasta pulsar "Reconstruir".
    if (mapaYaCreado) autoCargado = false;
    mapaYaCreado = true;

    // Plugins comunes (selector de capas base, cambio 2D/3D, layerSwitcher, mapInfo, information).
    // Si la extensión bajo prueba es una de ellas, NO se añade aquí: la
    // construye su propio ejemplo y así se puede comprobar su posición real.
    try {
      if (typeof prepararFondo === 'function') prepararFondo();
      const apiP = window.IDEE || window.M;
      if (suffix !== 'cambioImpl' && apiP.plugin && apiP.plugin.miPlugin_cambioImpl) {
        map.addPlugin(new apiP.plugin.miPlugin_cambioImpl({ buttonTitle: 'Cambiar entre 2D y 3D', mapsFunction: window.mapa, shareView: true }));
      }
      if (typeof crearCapasBaseTipos === 'function' && apiP.plugin && apiP.plugin.miPlugin_baseLayer) {
        const capasBase = crearCapasBaseTipos();
        // La muestra de AlphanumericLayer integra su capa base en el selector
        // desde el primer momento: así el plugin conoce el item antes de que
        // cambioImpl restaure el estado del swap 2D/3D y no lo pisa con la
        // primera capa base por defecto.
        let capaBaseAlfSelector = null;
        if (ext === 'alphanumericLayer' && apiP.layer && apiP.layer.GeoJSON && apiP.style && apiP.style.Generic) {
          capaBaseAlfSelector = crearCapaBaseAlfanumericaSelector(apiP);
          capasBase.push({
            id: 'alf_base_paises',
            title: 'Países (alfanum.)',
            imgPreview: (typeof URL_IMG_TIPOS !== 'undefined' ? URL_IMG_TIPOS : '../../img/tiposCapas/') + 'imagen.jpg',
            layers: [capaBaseAlfSelector]
          });
        }
        map.addPlugin(new apiP.plugin.miPlugin_baseLayer({ layers: capasBase, rows: 1, title: 'Capas base', order: 0 }));
        // El plugin activa la base guardada en localStorage mediante un
        // requestAnimationFrame que dispara el change del radio. El listener
        // debe estar instalado ANTES de ese rAF para forzar isBase=false
        // durante la carga (si no, la carga GeoJSON en 3D puede quedar vacía).
        if (capaBaseAlfSelector) {
          escucharSeleccionBaseAlfanumerica(map, capaBaseAlfSelector);
        }
      }
      if (apiP.plugin && apiP.plugin.miPlugin_layerSwitcher) {
        map.addPlugin(new apiP.plugin.miPlugin_layerSwitcher({ order: 1 }));
      }
      if (suffix !== 'mapInfo' && apiP.plugin && apiP.plugin.miPlugin_mapInfo) {
        map.addPlugin(new apiP.plugin.miPlugin_mapInfo({ order: 0, openPosition: 'bottom' }));
      }
      if (suffix !== 'information' && apiP.plugin && apiP.plugin.miPlugin_information) {
        map.addPlugin(new apiP.plugin.miPlugin_information({ position: 'TL', order: 2 }));
      }
      log('Plugins comunes añadidos (baseLayer, cambioImpl, layerSwitcher, mapInfo, information).');
    } catch (e) { log('Plugins comunes: ' + (e && e.message ? e.message : e)); }

    // El plugin de la extensión se añade después de ejecutar el ejemplo, y solo
    // si el ejemplo no lo ha añadido ya: así no se duplican paneles.
    const clasePlugin = api.plugin && api.plugin['miPlugin_' + suffix];
    anadirPluginAutomatico = function () {
      if (ext === 'attribution' || ext === 'dashboard') return;
      if (typeof clasePlugin !== 'function') {
        log('No hay miPlugin_' + suffix + ' (puede ser una capa o utilidad).');
        return;
      }
      const plugins = (typeof map.getPlugins === 'function') ? map.getPlugins() : [];
      const yaPuesto = (plugins || []).some(function (p) {
        return p && (p.name === 'miPlugin_' + suffix || p instanceof clasePlugin);
      });
      if (yaPuesto) {
        log('miPlugin_' + suffix + ' ya está en el mapa.');
        return;
      }
      try {
        const previos = new Set(document.querySelectorAll('.m-panel'));
        const plugin = new clasePlugin({ position: posInicial, collapsible: true, order: 1 });
        // Algunas extensiones registran una capa como miPlugin_*: si el objeto
        // trae la fachada de capa, es el ejemplo del README quien la añade.
        if (plugin && typeof plugin.getLegend === 'function') {
          log('miPlugin_' + suffix + ' es una capa: se deja al ejemplo del README.');
          return;
        }
        map.addPlugin(plugin);
        marcarPaneles(previos, plugin.name || ('miPlugin_' + suffix));
        // Permite que el formulario elimine esta instancia antes de reconstruir.
        window.__showcaseInstancia = plugin;
        log('Plugin miPlugin_' + suffix + ' añadido al mapa.');
      } catch (e) {
        log('Sin plugin automático miPlugin_' + suffix + ' (capa o utilidad): ' + (e && e.message ? e.message : e));
      }
    };

    // Ya están cargados los scripts: ahora sí se conoce la clase del plugin y
    // se puede pintar el formulario con su selector de posición.
    renderFormulario();

    // Ejecutar automáticamente el constructor para cargar la capa de ejemplo.
    setTimeout(autoejecutarEjemplo, 500);

    loading.style.display = 'none';
    return map;
  }

  // Colapsar/expandir secciones.
  document.querySelectorAll('.colapsable').forEach(function (h) {
    h.style.cursor = 'pointer';
    h.addEventListener('click', function () {
      const target = document.getElementById(h.getAttribute('data-target'));
      if (!target) return;
      const oculto = target.style.display === 'none';
      target.style.display = oculto ? '' : 'none';
      const flecha = h.querySelector('.flecha');
      if (flecha) flecha.textContent = oculto ? '▾' : '▸';
    });
  });

  // Reconstruir a partir del código editado: primero se elimina la instancia
  // anterior (capa o plugin) para evitar duplicados.
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!map) { log('Mapa no listo'); return; }
    // Eliminar instancia anterior.
    if (window.__showcaseInstancia) {
      try { if (typeof window.__showcaseInstancia.destroy === 'function') window.__showcaseInstancia.destroy(); } catch (err) { /* noop */ }
      try { map.removeLayers(window.__showcaseInstancia); } catch (err) { /* noop */ }
      try { map.removePlugin(window.__showcaseInstancia); } catch (err) { /* noop */ }
      window.__showcaseInstancia = null;
      log('Instancia anterior eliminada.');
    }
    const code = constructorCode.value;
    ejecutarCodigo(code).then(function (ok) {
      if (ok) log('Reconstrucción ejecutada.');
      if (ext === 'alphanumericLayer') integrarBaseAlfanumericaEnSelector();
    });
  });

  btnReset.addEventListener('click', function () {
    const defsActuales = filtrarDefs(ext, defsExtension(ext));
    if (defsActuales) {
      const vals = {};
      defsActuales.forEach(function (d) {
        const valor = valorUrl(d);
        vals[d.name] = valor;
        const el = formFields.querySelector('[data-param="' + d.name + '"]');
        if (el) {
          if (d.type === 'boolean') el.checked = !!valor;
          else if (d.type === 'select') el.value = (valor == null ? '' : valor);
          else el.value = (valor == null ? '' : valor);
        }
      });
      constructorCode.value = plantillaConstructor(ext, vals);
    } else if (codigoEjemplo) {
      constructorCode.value = codigoEjemplo;
    }
    log('Ejemplo restaurado.');
  });

  // Arrancar la carga al final: window.mapa ya está definido y las extensiones
  // cuyos scripts vienen en showcase.html no se reevalúan.
  cargarScripts(0);
})();
