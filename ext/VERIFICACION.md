# Verificación de las extensiones de `ext/`

Esta página sirve para comprobar, una por una, que **cada extensión del catálogo**
funciona y que su **visualizador de ejemplo** (la muestra común o un mapa real de
`mapas/`) sigue vivo. Está pensada para pasarse antes de dar por buena una tanda de
cambios en `ext/`.

- Catálogo: `ext/index.html` → <http://localhost:8765/ext/>
- Muestra común: `ext/_comun/showcase.html?ext=<extensión>`
- Resultado de la última pasada: **43/43 entradas crean el mapa** (10/12/2026).
  Solo quedan dos avisos externos, documentados en “Limitaciones conocidas”.

---

## 1. Preparación

1. Servir el repositorio por HTTP en el puerto **8765** (la API y los `fetch` no
   funcionan con `file://`):

   ```powershell
   # desde la raíz del repositorio
   python -m http.server 8765
   # o
   npx http-server -p 8765
   ```

2. Abrir el catálogo: <http://localhost:8765/ext/>

3. Tener conexión a Internet: muchas muestras cargan datos públicos (IGN, PMTiles,
   GeoParquet, Overture, INE, datos.madrid.es…).

---

## 2. Comprobar que el catálogo está completo

Cada carpeta de `ext/` (salvo `_comun/`) debe tener **una** entrada en `ext/index.html`.
Desde la raíz del repositorio:

```powershell
node -e "const fs=require('fs');const c=fs.readdirSync('ext',{withFileTypes:true}).filter(e=>e.isDirectory()&&e.name[0]!=='_').map(e=>e.name).sort();const h=fs.readFileSync('ext/index.html','utf8');const t=[...h.matchAll(/ext=([A-Za-z0-9_]+)/g)].map(m=>m[1]).sort();console.log('carpetas',c.length,'catalogo',t.length);console.log('sin catalogo:',c.filter(x=>!t.includes(x)));console.log('sin carpeta:',t.filter(x=>!c.includes(x)));"
```

Salida esperada (10/12/2026):

```text
carpetas 47 catalogo 43
sin catalogo: [ 'CalidadAireMadridTiempoReal', 'FiltroCapasPuntosHistoricos', 'areaControls', 'bboxFeatures' ]
sin carpeta: []
```

Las cuatro carpetas sin entrada están **ocultas a propósito** (ver “Extensiones fuera
del catálogo”). Si aparece cualquier otra diferencia, hay que corregir el catálogo o
la carpeta.

---

## 3. Cómo leer la tabla

| Columna | Qué significa |
|---|---|
| **Extensión** | Carpeta de `ext/` y nombre de la muestra (`?ext=`). |
| **Registra** | Global(es) que deja en `window` / `IDEE` al cargarse. Los parches no registran nada: se aplican solos. |
| **Muestra** | Enlace a `ext/_comun/showcase.html?ext=…`: mapa común, panel de parámetros, ejemplo del `README.md` y consola de la propia página. |
| **Visualizador real** | Mapa de `mapas/` que usa la extensión de verdad (si existe). Es la prueba “en producción”. |
| **Qué comprobar** | Señales concretas de que la extensión está bien. |

Checklist mínima para **todas** las entradas de la muestra:

1. El mapa se crea y se puede mover (no queda en blanco).
2. En la consola de la página aparece `Mapa creado` y, o bien
   `Capa de ejemplo cargada automáticamente`, o bien
   `Plugin <nombre> añadido al mapa` (según sea capa o herramienta).
3. No hay `pageerror` de JavaScript (los `404` de CSS propio o los fallos de red de
   servicios externos no cuentan; ver limitaciones).
4. La herramienta se coloca en las cuatro esquinas (`TL`, `TR`, `BL`, `BR`) si la
   entrada tiene formulario de parámetros.
5. Al cambiar a **3D** con `cambioImpl` la herramienta reaparece y no rompe el mapa.

---

## 4. Inventario y verificación por extensión

Las 43 entradas del catálogo, en el mismo orden que `ext/index.html`.

| # | Extensión | Registra | Muestra | Visualizador real | Qué comprobar |
|---:|---|---|---|---|---|
| 1 | **MVTLayer** | `IDEE.layer.MVT`, `IDEE.plugin.miPlugin_MVTLayer` | [muestra](./_comun/showcase.html?ext=MVTLayer) | [mvt](../mapas/tiposDeCapas/capas/mvt/index.html) · [paroEspMun](../mapas/paroEspMun/index.html) | Capa MVT en el selector y panel 3D; en 2D la capa vectorial se pinta. |
| 2 | **alphanumericLayer** | `IDEE.layer.Alphanumeric`, `IDEE.layer.BigQuery` | [muestra](./_comun/showcase.html?ext=alphanumericLayer) | [CapaAlfanumerica](../mapas/CapaAlfanumerica/index.html) · [BigQuery](../mapas/BigQuery/index.html) | Capa alfanumérica en el selector; popup con la tabla al pinchar. |
| 3 | **attribution** | `miPlugin_attribution` | [muestra](./_comun/showcase.html?ext=attribution) | [LucesdeBohemia](../mapas/LucesdeBohemia/index.html) | Botón de créditos; panel/barra con atribuciones estáticas y de capas, también en 3D. |
| 4 | **bigqueryLayer** | `miPlugin_bigqueryLayer` | [muestra](./_comun/showcase.html?ext=bigqueryLayer) | [BigQuery](../mapas/BigQuery/index.html) | Panel del plugin añadido solo (no tiene README); sin errores. |
| 5 | **cambioImpl** | `miPlugin_cambioImpl` | [muestra](./_comun/showcase.html?ext=cambioImpl) | [Visualizador](../mapas/Visualizador/index.html) | Botón 2D/3D; al alternar se conservan capas y plugins. |
| 6 | **catalogo** | `miPlugin_catalogo`, `IDEE.catalog` | [muestra](./_comun/showcase.html?ext=catalogo) | [Visualizador2](../mapas/Visualizador2/index.html) | Panel de catálogos; cambiar de catálogo y añadir una capa. |
| 7 | **comparacionVistas** | `miPlugin_comparacionVistas` | [muestra](./_comun/showcase.html?ext=comparacionVistas) | [comparacionVistas](../mapas/comparacionVistas/index.html) | Dos vistas sincronizadas, selector de mapa base y sin errores. |
| 8 | **controlClampToGroundLayers** | `miPlugin_clampToGround` | [muestra](./_comun/showcase.html?ext=controlClampToGroundLayers) | [constelaciones](../mapas/constelaciones/index.html) | Panel con capas; en 3D se ajustan al terreno. |
| 9 | **controlLocation** | `miPlugin_controlLocation` | [muestra](./_comun/showcase.html?ext=controlLocation) | [CaminoDeLosFaros/etapa_1](../mapas/CaminoDeLosFaros/etapas/etapa_1/index.html) | Botón de geolocalización; pide permiso y centra el mapa. |
| 10 | **controlRotate** | `miPlugin_controlRotate` | [muestra](./_comun/showcase.html?ext=controlRotate) | [CaminoDeLosFaros/etapa_1](../mapas/CaminoDeLosFaros/etapas/etapa_1/index.html) | Botón de rotación; gira y vuelve al norte. |
| 11 | **copcLayer** | `IDEE.layer.COPC` | [muestra](./_comun/showcase.html?ext=copcLayer) | [copc](../mapas/tiposDeCapas/capas/copc/index.html) | Nube de puntos COPC; sin errores (mejor en 3D). |
| 12 | **dashboard** | `IDEE.dashboard`, `IDEE.Dashboard` | [muestra](./_comun/showcase.html?ext=dashboard) | — (sin mapa propio) | Se monta el cuadro de mandos del README: pestañas, rejilla y componentes. |
| 13 | **estereoscopia** | `miPlugin_estereoscopia` | [muestra](./_comun/showcase.html?ext=estereoscopia) | [estereoscopia](../mapas/estereoscopia/index.html) | Activación del modo estéreo y vuelta al normal sin romper el mapa. |
| 14 | **flatgeobufLayer** | `IDEE.layer.FlatGeobuf` | [muestra](./_comun/showcase.html?ext=flatgeobufLayer) | [flatgeobuf](../mapas/tiposDeCapas/capas/flatgeobuf/index.html) | Capa `.fgb` en el selector y popups con atributos. |
| 15 | **geoparquetLayer** | `IDEE.layer.GeoParquet` | [muestra](./_comun/showcase.html?ext=geoparquetLayer) | [geoparquet](../mapas/tiposDeCapas/capas/geoparquet/index.html) | Capas GeoParquet remotas; respeta `minZoom` y `limit`. |
| 16 | **geoprocesos** | `miPlugin_geoprocesos` | [muestra](./_comun/showcase.html?ext=geoprocesos) | [Geoprocesos](../mapas/Geoprocesos/index.html) | Panel de geoprocesos añadido solo (no tiene README); sin errores. |
| 17 | **georrefTeselas** | `miPlugin_georrefTeselas` | [muestra](./_comun/showcase.html?ext=georrefTeselas) | [georrefGrids](../mapas/georrefGrids/index.html) | Panel de georreferenciación, rejilla y puntos de control. Su CSS es `georrefTeselas .css` (con espacio). |
| 18 | **geotiffLayer** | `miPlugin_geotiffLayer`, `IDEE.layer.GeoTIFF` | [muestra](./_comun/showcase.html?ext=geotiffLayer) | [geotiff](../mapas/tiposDeCapas/capas/geotiff/index.html) · [GDAL_JS](../mapas/GDAL_JS/index.html) | Ráster GeoTIFF cargado y panel del plugin. |
| 19 | **getWMC_cesium** | Parche, sin global | [muestra](./_comun/showcase.html?ext=getWMC_cesium) | — (parche interno) | Carga sin errores; solo actúa con la implementación Cesium. No tiene README. |
| 20 | **glbLayer** | `IDEE.layer.GLB` | [muestra](./_comun/showcase.html?ext=glbLayer) | [glb](../mapas/tiposDeCapas/capas/glb/index.html) | Modelo GLB en 3D. |
| 21 | **graphic** | `IDEE.graphic`, `IDEE.Graphic`, `miPlugin_graphic` | [muestra](./_comun/showcase.html?ext=graphic) | — (sin mapa propio) | Gráfica del README y panel del plugin; sin errores. |
| 22 | **ifcLayer** | `IDEE.layer.IFC` | [muestra](./_comun/showcase.html?ext=ifcLayer) | [ifc](../mapas/tiposDeCapas/capas/ifc/index.html) | Modelo IFC en 3D cargado sin errores. |
| 23 | **imageLayer** | `IDEE.layer.Image` | [muestra](./_comun/showcase.html?ext=imageLayer) | [imagen](../mapas/tiposDeCapas/capas/imagen/index.html) | Imagen georreferenciada colocada sobre el mapa. |
| 24 | **ineLayer** | `miPlugin_ineLayer` | [muestra](./_comun/showcase.html?ext=ineLayer) | — (sin visualizador) | Requiere red y CORS abierto. En local `servicios.ine.es` bloquea el `fetch` (ver limitaciones). |
| 25 | **information** | `miPlugin_information` | [muestra](./_comun/showcase.html?ext=information) | [wms](../mapas/tiposDeCapas/capas/wms/index.html) | Botón de información; un clic en el mapa abre el popup por capa. |
| 26 | **joinLayer** | `IDEE.layer.Join`, `miPlugin_joinLayer` | [muestra](./_comun/showcase.html?ext=joinLayer) | — (sin visualizador) | El ejemplo del README crea el join; la capa resultante aparece en el selector. |
| 27 | **layergroup_cesium** | `IDEE.layer.LayerGroup` | [muestra](./_comun/showcase.html?ext=layergroup_cesium) | [layergroup](../mapas/tiposDeCapas/capas/layergroup/index.html) | Grupos y subgrupos de capas, también en 3D; no duplicar capas. |
| 28 | **leyenda** | `miPlugin_leyenda` | [muestra](./_comun/showcase.html?ext=leyenda) | — (sin visualizador) | Panel de leyendas con casillas y una tarjeta por capa marcada. |
| 29 | **madridOpenDataLayer** | `miPlugin_madridOpenDataLayer` | [muestra](./_comun/showcase.html?ext=madridOpenDataLayer) | — (sin visualizador) | Panel de búsqueda CKAN; consulta `datos.madrid.es` (requiere red). |
| 30 | **mapInfo** | `miPlugin_mapInfo` | [muestra](./_comun/showcase.html?ext=mapInfo) | [Visualizador](../mapas/Visualizador/index.html) | Escala y coordenadas del puntero en la banda. |
| 31 | **maplibreLayer** | `IDEE.layer.MapLibre` | [muestra](./_comun/showcase.html?ext=maplibreLayer) | [maplibre](../mapas/tiposDeCapas/capas/maplibre/index.html) | Estilo MapLibre y capas; puede avisar de un DEM externo (ver limitaciones). |
| 32 | **mbtilesLayer** | `IDEE.layer.MBTiles` (+ variantes), `miPlugin_mbtilesLayer` | [muestra](./_comun/showcase.html?ext=mbtilesLayer) | [mbtiles](../mapas/tiposDeCapas/capas/mbtiles/index.html) | Teselas del `.mbtiles`; requiere red (`sql.js` y fixture remoto). |
| 33 | **modal** | `miPlugin_modal` | [muestra](./_comun/showcase.html?ext=modal) | [PuntosHistoricosMadrid](../mapas/PuntosHistoricosMadrid/index.html) | Botón del modal; abre, cierra con Escape y no bloquea el mapa. |
| 34 | **plantilla_plugin** | `miPlugin_plantilla` | [muestra](./_comun/showcase.html?ext=plantilla_plugin) | — (plantilla) | Panel de ejemplo añadido. El snippet del README usa `miPlugin_miHerramienta`, que es ilustrativo. |
| 35 | **plantilla_supraplugin** | `miPlugin_plantillaItem` | [muestra](./_comun/showcase.html?ext=plantilla_supraplugin) | [plantilla_supra](../mapas/plantilla_supra/index.html) | Item de ejemplo en la barra supraplugin; el contador sube al pulsar. |
| 36 | **pluginBase** | `miPlugin_base` | [muestra](./_comun/showcase.html?ext=pluginBase) | — (clase base) | Carga la clase base y su CSS; no añade botón propio. |
| 37 | **pmtilesLayer** | `IDEE.layer.PMTiles`, `miPlugin_pmtilesLayer` | [muestra](./_comun/showcase.html?ext=pmtilesLayer) | [pmtiles](../mapas/tiposDeCapas/capas/pmtiles/index.html) | Capas PMTiles; requiere red. No tiene README. |
| 38 | **quicklayers_cesium** | Parche, sin global | [muestra](./_comun/showcase.html?ext=quicklayers_cesium) | — (parche interno) | Carga sin errores; actúa al pasar a 3D. No tiene README. |
| 39 | **selectorCapas** | `miPlugin_baseLayer`, `miPlugin_layerSwitcher` | [muestra](./_comun/showcase.html?ext=selectorCapas) | [Visualizador2](../mapas/Visualizador2/index.html) | Selector de capa base y de capas; cambiar de base sin errores. |
| 40 | **storymap** | `miPlugin_storymap` | [muestra](./_comun/showcase.html?ext=storymap) | [LucesdeBohemia](../mapas/LucesdeBohemia/index.html) | Capítulos y pasos; navegación, autoplay y cierre. |
| 41 | **supraplugin** | `miPlugin_supraplugin` | [muestra](./_comun/showcase.html?ext=supraplugin) | [plantilla_supra](../mapas/plantilla_supra/index.html) | Barra superior con items; se recoloca al cambiar 2D/3D. |
| 42 | **upgradeLibs** | `miPlugin_upgradeLibs` | [muestra](./_comun/showcase.html?ext=upgradeLibs) | — (sin interfaz) | Carga OL/Cesium desde CDN y deja las versiones en el log, sin errores. |
| 43 | **vueloFotogrametrico** | `miPlugin_vueloFotogrametrico` | [muestra](./_comun/showcase.html?ext=vueloFotogrametrico) | [vueloFotogrametrico](../mapas/vueloFotogrametrico/index.html) | Panel de vuelo y reproducción de la secuencia fotogramétrica. |

---

## 5. Verificación automática

### 5.1. Sintaxis de todos los `.js`

```powershell
npm run check
```

Debe terminar con `151/151 ficheros OK` (o el total vigente) y código de salida `0`.

### 5.2. Pruebas Playwright de plugins

Con el servidor en el 8765 levantado:

```powershell
npx playwright install chromium   # solo la primera vez
npx playwright test tests/plugins.spec.js
```

Recorre posiciones (`TL`, `TR`, `BL`, `BR`), cambio de colores y salto a 3D de los
plugins de interés general. No cubre las capas ni las utilidades sin panel, que se
verifican con la tabla de arriba.

### 5.3. Pasada manual recomendada

1. Abrir el catálogo y hacer clic en cada tarjeta.
2. Comprobar los cinco puntos del checklist de la sección 3.
3. Abrir el visualizador real de la columna correspondiente y repetir el punto 2.
4. Anotar cualquier desviación en el propio `ext/VERIFICACION.md` (fecha + entrada).

---

## 6. Limitaciones conocidas (no son fallos de la extensión)

| Aviso | Entrada | Motivo |
|---|---|---|
| `Access to fetch … blocked by CORS` en `servicios.ine.es` | `ineLayer` | El REST del INE no envía `Access-Control-Allow-Origin`; solo funciona con proxy o desde un dominio permitido. La capa y el panel cargan igual. |
| `Error: dem dimension mismatch` | `maplibreLayer` | El DEM público del estilo no coincide de tamaño con el terreno de la API; es un dato externo. El mapa y la capa MapLibre funcionan. |
| `AbortError` al desmontar capas | `maplibreLayer` | Ruido de la API al destruir la fuente durante la recarga de estilo; no impide usar la capa. |
| `404 …/<extensión>.css` | Varias | Extensiones sin hoja de estilos propia: la muestra intenta cargarla por convención y el 404 es inocuo. |
| `StoryMapJSON is not defined` | `storymap` | El snippet del README es ilustrativo (`StoryMapJSON` es un marcador de plantilla). La muestra ejecuta su propio ejemplo. |
| `miPlugin_miHerramienta is not a constructor` | `plantilla_plugin` | El README usa `miPlugin_miHerramienta` como nombre de ejemplo; el plugin real es `miPlugin_plantilla`. |
| `Sin README.md en la extensión` | `bigqueryLayer`, `geoprocesos`, `getWMC_cesium`, `pmtilesLayer`, `quicklayers_cesium` | No tienen README; la muestra crea el mapa y añade el plugin cuando existe. |
| `getComputedStyle … not of type 'Element'` (ocasional) | `catalogo` | Error interno de la API al crear un control cuando la página encadena navegaciones muy rápidas; no se reproduce en carga limpia y no afecta al uso. |

---

## 7. Extensiones fuera del catálogo (ocultas a propósito)

No deben volver a añadirse sin una decisión explícita:

| Extensión | Motivo | Commit |
|---|---|---|
| `areaControls` | Banda de controles compartida por `mapInfo` y `attribution`; se carga como dependencia, no como tarjeta propia. | `cd59e4c` |
| `CalidadAireMadridTiempoReal` | Visualizador específico, no de interés general. | `fed99ed` |
| `FiltroCapasPuntosHistoricos` | Visualizador específico, no de interés general. | `fed99ed` |
| `bboxFeatures` | Se parametriza en los visualizadores WFS y OGC API Features (`bboxFeatures` de `anadirPluginsTipos`). | `4ba17f4` |

---

## 8. Notas de mantenimiento

- `ext/_comun/showcase.js` es el arnés común: carga `<ext>/<ext>.js` y
  `<ext>/<ext>.css` por convención. Las excepciones (fichero renombrado, varios
  ficheros o dependencias de otra extensión) están en su mapa `EXT_ASSETS`. Si se
  añade una extensión con una estructura distinta, hay que registrarla ahí.
- Los ejemplos de los `README.md` se ejecutan automáticamente una sola vez al abrir
  la muestra. Un README con un snippet ilustrativo (nombres de plantilla) no debe
  tomarse como fallo: se documenta en la tabla de limitaciones.
- Al añadir una extensión nueva: crear la carpeta, el `<ext>.js`, su README, la
  entrada en `ext/index.html` y una fila en esta tabla.
