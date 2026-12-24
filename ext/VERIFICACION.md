# Verificación de las extensiones de `ext/`

Esta página sirve para comprobar, una por una, que **cada extensión del catálogo**
funciona y que su **visualizador de ejemplo** (la muestra común o un mapa real de
`mapas/`) sigue vivo. Está pensada para pasarse antes de dar por buena una tanda de
cambios en `ext/`.

- Catálogo: `ext/index.html` → <http://localhost:8765/ext/>
- Muestra común: `ext/_comun/showcase.html?ext=<extensión>`
- Resultado de la última pasada: **42/42 entradas crean el mapa**, **42/42 tests
  por extensión**, **69/69 posiciones** (TL/TR/BL/BR) y **7/7 de estilos**
  (22/12/2026). Solo quedan dos avisos externos, documentados en “Limitaciones
  conocidas”.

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

Salida esperada (22/12/2026):

```text
carpetas 47 catalogo 42
sin catalogo: [ 'CalidadAireMadridTiempoReal', 'FiltroCapasPuntosHistoricos', 'areaControls', 'bboxFeatures', 'controlClampToGroundLayers' ]
sin carpeta: []
```

Las cinco carpetas sin entrada están **ocultas a propósito** (ver “Extensiones fuera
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

Las 42 entradas del catálogo, en el mismo orden que `ext/index.html`.

| # | Extensión | Registra | Muestra | Visualizador real | Qué comprobar |
|---:|---|---|---|---|---|
| 1 | **MVTLayer** | `IDEE.layer.MVT`, `window.mvtLayer` | [muestra](./_comun/showcase.html?ext=MVTLayer) | [mvt](../mapas/tiposDeCapas/capas/mvt/index.html) · [paroEspMun](../mapas/paroEspMun/index.html) | Capa MVT en el selector y panel 3D; en 2D la capa vectorial se pinta. |
| 2 | **alphanumericLayer** | `IDEE.layer.Alphanumeric`, `IDEE.layer.BigQuery` | [muestra](./_comun/showcase.html?ext=alphanumericLayer) | [CapaAlfanumerica](../mapas/CapaAlfanumerica/index.html) · [BigQuery](../mapas/BigQuery/index.html) | Capa alfanumérica en el selector; popup con la tabla al pinchar. |
| 3 | **attribution** | `miPlugin_attribution` | [muestra](./_comun/showcase.html?ext=attribution) | [LucesdeBohemia](../mapas/LucesdeBohemia/index.html) | Botón de créditos; panel/barra con atribuciones estáticas y de capas, también en 3D. |
| 4 | **bigqueryLayer** | `IDEE.layer.BigQuery` (constructor de capa) | [muestra](./_comun/showcase.html?ext=bigqueryLayer) | [BigQuery](../mapas/BigQuery/index.html) | Muestra del constructor de capa (capas y formatos), sin panel de plugin. |
| 5 | **cambioImpl** | `miPlugin_cambioImpl` | [muestra](./_comun/showcase.html?ext=cambioImpl) | [Visualizador](../mapas/Visualizador/index.html) | Botón 2D/3D; al alternar se conservan capas y plugins. |
| 6 | **catalogo** | `miPlugin_catalogo`, `IDEE.catalog` | [muestra](./_comun/showcase.html?ext=catalogo) | [Visualizador2](../mapas/Visualizador2/index.html) | Panel de catálogos; cambiar de catálogo y añadir una capa. |
| 7 | **comparacionVistas** | `miPlugin_comparacionVistas` | [muestra](./_comun/showcase.html?ext=comparacionVistas) | [comparacionVistas](../mapas/comparacionVistas/index.html) | Dos vistas sincronizadas, selector de mapa base y sin errores. |
| 8 | **controlLocation** | `miPlugin_controlLocation` | [muestra](./_comun/showcase.html?ext=controlLocation) | [CaminoDeLosFaros/etapa_1](../mapas/CaminoDeLosFaros/etapas/etapa_1/index.html) | Botón de geolocalización; pide permiso y centra el mapa. |
| 9 | **controlRotate** | `miPlugin_controlRotate` | [muestra](./_comun/showcase.html?ext=controlRotate) | [CaminoDeLosFaros/etapa_1](../mapas/CaminoDeLosFaros/etapas/etapa_1/index.html) | Botón de rotación; gira y vuelve al norte. |
| 10 | **copcLayer** | `IDEE.layer.COPC` | [muestra](./_comun/showcase.html?ext=copcLayer) | [copc](../mapas/tiposDeCapas/capas/copc/index.html) | Nube de puntos COPC; sin errores (mejor en 3D). |
| 11 | **dashboard** | `IDEE.dashboard`, `IDEE.Dashboard` | [muestra](./_comun/showcase.html?ext=dashboard) | — (sin mapa propio) | Se monta el cuadro de mandos del README: pestañas, rejilla y componentes. |
| 12 | **estereoscopia** | `miPlugin_estereoscopia` | [muestra](./_comun/showcase.html?ext=estereoscopia) | [estereoscopia](../mapas/estereoscopia/index.html) | Activación del modo estéreo y vuelta al normal sin romper el mapa. |
| 13 | **flatgeobufLayer** | `IDEE.layer.FlatGeobuf` | [muestra](./_comun/showcase.html?ext=flatgeobufLayer) | [flatgeobuf](../mapas/tiposDeCapas/capas/flatgeobuf/index.html) | Capa `.fgb` en el selector y popups con atributos. |
| 14 | **geoparquetLayer** | `IDEE.layer.GeoParquet` | [muestra](./_comun/showcase.html?ext=geoparquetLayer) | [geoparquet](../mapas/tiposDeCapas/capas/geoparquet/index.html) | Capas GeoParquet remotas; respeta `minZoom` y `limit`. |
| 15 | **geoprocesos** | `miPlugin_geoprocesos` | [muestra](./_comun/showcase.html?ext=geoprocesos) | [Geoprocesos](../mapas/Geoprocesos/index.html) | Panel de geoprocesos añadido solo (no tiene README); sin errores. |
| 16 | **georrefTeselas** | `miPlugin_georrefTeselas` | [muestra](./_comun/showcase.html?ext=georrefTeselas) | [georrefGrids](../mapas/georrefGrids/index.html) | Panel de georreferenciación, rejilla y puntos de control. Su CSS es `georrefTeselas .css` (con espacio). |
| 17 | **geotiffLayer** | `IDEE.layer.GeoTIFF`, `window.geotiffLayer` | [muestra](./_comun/showcase.html?ext=geotiffLayer) | [geotiff](../mapas/tiposDeCapas/capas/geotiff/index.html) · [GDAL_JS](../mapas/GDAL_JS/index.html) | Ráster GeoTIFF cargado y panel del plugin. |
| 18 | **getWMC_cesium** | Parche, sin global | [muestra](./_comun/showcase.html?ext=getWMC_cesium) | — (parche interno) | Carga sin errores; solo actúa con la implementación Cesium. No tiene README. |
| 19 | **glbLayer** | `IDEE.layer.GLB` | [muestra](./_comun/showcase.html?ext=glbLayer) | [glb](../mapas/tiposDeCapas/capas/glb/index.html) | Modelo GLB en 3D. |
| 20 | **graphic** | `IDEE.graphic`, `IDEE.Graphic`, `miPlugin_graphic` | [muestra](./_comun/showcase.html?ext=graphic) | — (sin mapa propio) | Gráfica del README y panel del plugin; sin errores. |
| 21 | **ifcLayer** | `IDEE.layer.IFC` | [muestra](./_comun/showcase.html?ext=ifcLayer) | [ifc](../mapas/tiposDeCapas/capas/ifc/index.html) | Modelo IFC en 3D cargado sin errores. |
| 22 | **imageLayer** | `IDEE.layer.Image` | [muestra](./_comun/showcase.html?ext=imageLayer) | [imagen](../mapas/tiposDeCapas/capas/imagen/index.html) | Imagen georreferenciada colocada sobre el mapa. |
| 23 | **ineLayer** | `miPlugin_ineLayer` | [muestra](./_comun/showcase.html?ext=ineLayer) | — (sin visualizador) | Requiere red y CORS abierto. En local `servicios.ine.es` bloquea el `fetch` (ver limitaciones). |
| 24 | **information** | `miPlugin_information` | [muestra](./_comun/showcase.html?ext=information) | [wms](../mapas/tiposDeCapas/capas/wms/index.html) | Botón de información; un clic en el mapa abre el popup por capa. |
| 25 | **joinLayer** | `IDEE.layer.Join`, `miPlugin_joinLayer` | [muestra](./_comun/showcase.html?ext=joinLayer) | — (sin visualizador) | El ejemplo del README crea el join; la capa resultante aparece en el selector. |
| 26 | **layergroup_cesium** | `IDEE.layer.LayerGroup` | [muestra](./_comun/showcase.html?ext=layergroup_cesium) | [layergroup](../mapas/tiposDeCapas/capas/layergroup/index.html) | Grupos y subgrupos de capas, también en 3D; no duplicar capas. |
| 27 | **leyenda** | `miPlugin_leyenda` | [muestra](./_comun/showcase.html?ext=leyenda) | — (sin visualizador) | Panel de leyendas con casillas y una tarjeta por capa marcada. |
| 28 | **madridOpenDataLayer** | `miPlugin_madridOpenDataLayer` | [muestra](./_comun/showcase.html?ext=madridOpenDataLayer) | — (sin visualizador) | Panel de búsqueda CKAN; consulta `datos.madrid.es` (requiere red). |
| 29 | **mapInfo** | `miPlugin_mapInfo` | [muestra](./_comun/showcase.html?ext=mapInfo) | [Visualizador](../mapas/Visualizador/index.html) | Escala y coordenadas del puntero en la banda. |
| 30 | **maplibreLayer** | `IDEE.layer.MapLibre` | [muestra](./_comun/showcase.html?ext=maplibreLayer) | [maplibre](../mapas/tiposDeCapas/capas/maplibre/index.html) | Estilo MapLibre y capas; puede avisar de un DEM externo (ver limitaciones). |
| 31 | **mbtilesLayer** | `IDEE.layer.MBTiles` (+ variantes), `miPlugin_mbtilesLayer` | [muestra](./_comun/showcase.html?ext=mbtilesLayer) | [mbtiles](../mapas/tiposDeCapas/capas/mbtiles/index.html) | Teselas del `.mbtiles`; requiere red (`sql.js` y fixture remoto). |
| 32 | **modal** | `miPlugin_modal` | [muestra](./_comun/showcase.html?ext=modal) | [PuntosHistoricosMadrid](../mapas/PuntosHistoricosMadrid/index.html) | Botón del modal; abre, cierra con Escape y no bloquea el mapa. |
| 33 | **plantilla_plugin** | `miPlugin_plantilla` | [muestra](./_comun/showcase.html?ext=plantilla_plugin) | — (plantilla) | Panel de ejemplo añadido. El snippet del README usa `miPlugin_miHerramienta`, que es ilustrativo. |
| 34 | **plantilla_supraplugin** | `miPlugin_plantillaItem` | [muestra](./_comun/showcase.html?ext=plantilla_supraplugin) | [plantilla_supra](../mapas/plantilla_supra/index.html) | Item de ejemplo en la barra supraplugin; el contador sube al pulsar. |
| 35 | **pluginBase** | `miPlugin_base` | [muestra](./_comun/showcase.html?ext=pluginBase) | — (clase base) | Carga la clase base y su CSS; no añade botón propio. |
| 36 | **pmtilesLayer** | `IDEE.layer.PMTiles`, `miPlugin_pmtilesLayer` | [muestra](./_comun/showcase.html?ext=pmtilesLayer) | [pmtiles](../mapas/tiposDeCapas/capas/pmtiles/index.html) | Capas PMTiles; requiere red. No tiene README. |
| 37 | **quicklayers_cesium** | Parche, sin global | [muestra](./_comun/showcase.html?ext=quicklayers_cesium) | — (parche interno) | Carga sin errores; actúa al pasar a 3D. No tiene README. |
| 38 | **selectorCapas** | `miPlugin_baseLayer`, `miPlugin_layerSwitcher` | [muestra](./_comun/showcase.html?ext=selectorCapas) | [Visualizador2](../mapas/Visualizador2/index.html) | Selector de capa base y de capas; cambiar de base sin errores. |
| 39 | **storymap** | `miPlugin_storymap` | [muestra](./_comun/showcase.html?ext=storymap) | [LucesdeBohemia](../mapas/LucesdeBohemia/index.html) | Capítulos y pasos; navegación, autoplay y cierre. |
| 40 | **supraplugin** | `miPlugin_supraplugin` | [muestra](./_comun/showcase.html?ext=supraplugin) | [plantilla_supra](../mapas/plantilla_supra/index.html) | Barra superior con items; se recoloca al cambiar 2D/3D. |
| 41 | **upgradeLibs** | `miPlugin_upgradeLibs` | [muestra](./_comun/showcase.html?ext=upgradeLibs) | — (sin interfaz) | Carga OL/Cesium desde CDN y deja las versiones en el log, sin errores. |
| 42 | **vueloFotogrametrico** | `miPlugin_vueloFotogrametrico` | [muestra](./_comun/showcase.html?ext=vueloFotogrametrico) | [vueloFotogrametrico](../mapas/vueloFotogrametrico/index.html) | Panel de vuelo y reproducción de la secuencia fotogramétrica. |

El test automático de cada fila se llama exactamente **`ext/<extensión>`** y vive en
`tests/extensiones.spec.js`. La casilla manual de la sección 5 corresponde a ese
mismo test.

### 4.1. Esquinas y clases CSS

Las cuatro `.m-area` las crea la API-IDEE al construir el mapa; el plugin solo
recibe la esquina en la opción `position`:

| `position` | Área de la API | Clases |
|---|---|---|
| `TL` | `.m-area.m-top.m-left` | `m-top m-left` |
| `TR` | `.m-area.m-top.m-right` | `m-top m-right` |
| `BL` | `.m-area.m-bottom.m-left` | `m-bottom m-left` |
| `BR` | `.m-area.m-bottom.m-right` | `m-bottom m-right` |

Los CSS que dependen de la esquina (botón fuera del panel en `TR`, margen del
panel plegado, botón del StoryMap abierto…) se escriben con esa misma ruta:
`.m-areas > div.m-area.m-right > div.m-panel...`. Por eso conviene no inventar
otra forma de recolocar el botón a mano.

---

## 5. Lista de comprobación manual

Marca la casilla cuando hayas probado la **muestra** y el **visualizador real**, y
anota la fecha. Si algo falla, deja la casilla sin marcar y anota el error en la
sección de esa extensión del apartado 6.

> El nombre del test asociado a cada entrada es `ext/<extensión>`. La colocación
> en las cuatro esquinas y el aislamiento del CSS se comprueban solos en los
> apartados 7.3 y 7.4; la casilla manual es para el aspecto y el uso real.

### 5.1. Capas y formatos

- [x] **alphanumericLayer** — [muestra](./_comun/showcase.html?ext=alphanumericLayer) · [CapaAlfanumerica](../mapas/CapaAlfanumerica/index.html) · fecha: ____
- [ ] **copcLayer** — [muestra](./_comun/showcase.html?ext=copcLayer) · [copc](../mapas/tiposDeCapas/capas/copc/index.html) · fecha: ____
- [ ] **flatgeobufLayer** — [muestra](./_comun/showcase.html?ext=flatgeobufLayer) · [flatgeobuf](../mapas/tiposDeCapas/capas/flatgeobuf/index.html) · fecha: ____
- [ ] **geoparquetLayer** — [muestra](./_comun/showcase.html?ext=geoparquetLayer) · [geoparquet](../mapas/tiposDeCapas/capas/geoparquet/index.html) · fecha: ____
- [ ] **glbLayer** — [muestra](./_comun/showcase.html?ext=glbLayer) · [glb](../mapas/tiposDeCapas/capas/glb/index.html) · fecha: ____
- [ ] **ifcLayer** — [muestra](./_comun/showcase.html?ext=ifcLayer) · [ifc](../mapas/tiposDeCapas/capas/ifc/index.html) · fecha: ____
- [ ] **imageLayer** — [muestra](./_comun/showcase.html?ext=imageLayer) · [imagen](../mapas/tiposDeCapas/capas/imagen/index.html) · fecha: ____
- [ ] **joinLayer** — [muestra](./_comun/showcase.html?ext=joinLayer) · sin visor propio · fecha: ____
- [ ] **pmtilesLayer** — [muestra](./_comun/showcase.html?ext=pmtilesLayer) · [pmtiles](../mapas/tiposDeCapas/capas/pmtiles/index.html) · fecha: ____
- [ ] **bigqueryLayer** — [muestra](./_comun/showcase.html?ext=bigqueryLayer) · [BigQuery](../mapas/BigQuery/index.html) · fecha: 2026-12-21

### 5.2. Plugins de herramienta

- [x] **attribution** — [muestra](./_comun/showcase.html?ext=attribution) · [LucesdeBohemia](../mapas/LucesdeBohemia/index.html) · fecha: ____

- [ ] **cambioImpl** — [muestra](./_comun/showcase.html?ext=cambioImpl) · [Visualizador](../mapas/Visualizador/index.html) · fecha: ____
- [ ] **catalogo** — [muestra](./_comun/showcase.html?ext=catalogo) · [Visualizador2](../mapas/Visualizador2/index.html) · fecha: ____
- [ ] **comparacionVistas** — [muestra](./_comun/showcase.html?ext=comparacionVistas) · [comparacionVistas](../mapas/comparacionVistas/index.html) · fecha: ____
- [ ] **controlLocation** — [muestra](./_comun/showcase.html?ext=controlLocation) · [CaminoDeLosFaros/etapa_1](../mapas/CaminoDeLosFaros/etapas/etapa_1/index.html) · fecha: ____
- [ ] **controlRotate** — [muestra](./_comun/showcase.html?ext=controlRotate) · [CaminoDeLosFaros/etapa_1](../mapas/CaminoDeLosFaros/etapas/etapa_1/index.html) · fecha: ____
- [ ] **estereoscopia** — [muestra](./_comun/showcase.html?ext=estereoscopia) · [estereoscopia](../mapas/estereoscopia/index.html) · fecha: ____
- [ ] **geoprocesos** — [muestra](./_comun/showcase.html?ext=geoprocesos) · [Geoprocesos](../mapas/Geoprocesos/index.html) · fecha: ____
- [ ] **georrefTeselas** — [muestra](./_comun/showcase.html?ext=georrefTeselas) · [georrefGrids](../mapas/georrefGrids/index.html) · fecha: ____
- [ ] **ineLayer** — [muestra](./_comun/showcase.html?ext=ineLayer) · sin visor propio · fecha: ____
- [ ] **information** — [muestra](./_comun/showcase.html?ext=information) · [wms](../mapas/tiposDeCapas/capas/wms/index.html) · fecha: ____
- [ ] **leyenda** — [muestra](./_comun/showcase.html?ext=leyenda) · sin visor propio · fecha: ____
- [ ] **madridOpenDataLayer** — [muestra](./_comun/showcase.html?ext=madridOpenDataLayer) · sin visor propio · fecha: ____
- [ ] **mapInfo** — [muestra](./_comun/showcase.html?ext=mapInfo) · [Visualizador](../mapas/Visualizador/index.html) · fecha: ____
- [ ] **modal** — [muestra](./_comun/showcase.html?ext=modal) · [PuntosHistoricosMadrid](../mapas/PuntosHistoricosMadrid/index.html) · fecha: ____
- [ ] **plantilla_plugin** — [muestra](./_comun/showcase.html?ext=plantilla_plugin) · sin visor propio · fecha: ____
- [ ] **plantilla_supraplugin** — [muestra](./_comun/showcase.html?ext=plantilla_supraplugin) · [plantilla_supra](../mapas/plantilla_supra/index.html) · fecha: ____
- [ ] **selectorCapas** — [muestra](./_comun/showcase.html?ext=selectorCapas) · [Visualizador2](../mapas/Visualizador2/index.html) · fecha: ____
- [ ] **storymap** — [muestra](./_comun/showcase.html?ext=storymap) · [LucesdeBohemia](../mapas/LucesdeBohemia/index.html) · fecha: ____
- [ ] **supraplugin** — [muestra](./_comun/showcase.html?ext=supraplugin) · [plantilla_supra](../mapas/plantilla_supra/index.html) · fecha: ____
- [ ] **upgradeLibs** — [muestra](./_comun/showcase.html?ext=upgradeLibs) · sin visor propio · fecha: ____
- [ ] **vueloFotogrametrico** — [muestra](./_comun/showcase.html?ext=vueloFotogrametrico) · [vueloFotogrametrico](../mapas/vueloFotogrametrico/index.html) · fecha: ____

### 5.3. Parches

- [x] **MVTLayer** — [muestra](./_comun/showcase.html?ext=MVTLayer) · [mvt](../mapas/tiposDeCapas/capas/mvt/index.html) · fecha: ____
- [ ] **geotiffLayer** — [muestra](./_comun/showcase.html?ext=geotiffLayer) · [geotiff](../mapas/tiposDeCapas/capas/geotiff/index.html) · fecha: ____
- [ ] **layergroup_cesium** — [muestra](./_comun/showcase.html?ext=layergroup_cesium) · [layergroup](../mapas/tiposDeCapas/capas/layergroup/index.html) · fecha: ____
- [x] **maplibreLayer** — [muestra](./_comun/showcase.html?ext=maplibreLayer) · [maplibre](../mapas/tiposDeCapas/capas/maplibre/index.html) · fecha: 2026-12-22
- [ ] **mbtilesLayer** — [muestra](./_comun/showcase.html?ext=mbtilesLayer) · [mbtiles](../mapas/tiposDeCapas/capas/mbtiles/index.html) · fecha: ____
- [ ] **getWMC_cesium** — [muestra](./_comun/showcase.html?ext=getWMC_cesium) · sin visor propio · fecha: ____
- [ ] **quicklayers_cesium** — [muestra](./_comun/showcase.html?ext=quicklayers_cesium) · sin visor propio · fecha: ____


### 5.4. Utilidades
- [ ] **graphic** — [muestra](./_comun/showcase.html?ext=graphic) · sin visor propio · fecha: ____
- [ ] **dashboard** — [muestra](./_comun/showcase.html?ext=dashboard) · sin visor propio · fecha: ____
- [ ] **pluginBase** — [muestra](./_comun/showcase.html?ext=pluginBase) · sin visor propio · fecha: ____



---

## 6. Errores encontrados por extensión

Una sección por cada entrada del catálogo para anotar lo que falle en la muestra, en
el visualizador real o en el salto a 3D. La tabla del apartado 4 no se toca: aquí
solo se acumula el histórico de fallos.

Cada error ocupa una línea con este formato:

```text
- AAAA-MM-DD · dónde · síntoma · mensaje de consola o de red · estado
```

- **dónde**: `muestra TL`, `muestra BR`, `visor`, `3D`…
- **síntoma**: lo que se ve (botón fuera de la pantalla, panel vacío, capa que no
  carga, popup que no cierra…).
- **consola o red**: el mensaje literal, entre comillas invertidas.
- **estado**: `abierto`, `corregido` (con el commit entre paréntesis) o `externo`
  (limitación del servicio, ya documentada en el apartado 8).

Mientras no haya nada anotado, la extensión queda con `- Sin errores registrados.`.
Al corregir un error no se borra la línea: se cambia el estado a `corregido`, para
que quede constancia de lo que ya se probó.

### 6.1. Capas y formatos

#### alphanumericLayer — [muestra](./_comun/showcase.html?ext=alphanumericLayer) · [CapaAlfanumerica](../mapas/CapaAlfanumerica/index.html)

- [x] 2026-12-19 · muestra alphanumericLayer, 3D + plugin de información · Al activar el plugin de información no mostraba la información de la capa alfanumérica en 3D (las entidades GeoJSON tardan en crearse y la consulta 3D solo probaba pick/coordenada sobre entidades) · consola: sin errores; `_consultarVector3D` devolvía vacío antes de que existieran entidades · corregido (11dbf78; fallback en `information.js` a consulta por features de fachada en 3D)
- [x] 2026-12-19 · CapaAlfanumerica/muestra, 3D en proyección Mercator · Al pasar a 3D aparecían volando las geometrías de la capa alfanumérica · consola: sin errores; verificado que las entidades quedan en coordenadas lon/lat correctas y con altura 0 (prueba Playwright 3D) · corregido (11dbf78, 87b1e4b, 75c2570, 38283d4; comprobación y cobertura de test 3D; `clampToGround:true` en la capa GeoJSON visual, normalización de CRS `EPSG:xxxx*` y recreación de la capa visual al cambiar proyección solo en 2D; en 3D se mantiene 4326)
- [x] 2026-12-19 · muestra alphanumericLayer · Faltaba una capa base alfanumérica para comprobar que funciona bien · consola: sin errores; la muestra no la incluía y `AlphanumericLayer` forzaba `isBase=false` · corregido (11dbf78; soporte de `isBase/displayInLayerSwitcher` y ejemplo de capa base alfanumérica en la muestra)
- [x] 2026-12-19 · muestra alphanumericLayer · Faltaba una capa alfanumérica sin geometría para comprobar que funciona correctamente · consola: sin errores; la muestra no incluía un caso sin geometría · corregido (11dbf78; ejemplo de capa sin geometría en la muestra y test unitario)
- [x] 2026-12-19 · muestra alphanumericLayer / tiposDeCapas · Quitar la capa base MVT de la muestra alfanumérica y poner una capa de tipo alfanumérica; la muestra debe incluir una capa de cada tipo de alfanumérica existente y el test debe comprobarlo · consola: `crearCapasBaseTipos()` ofrecía base MVT y la muestra no cubría todos los tipos (solo CSV/geom + sin geometría + base) · corregido (460308d; se elimina la base MVT de `crearCapasBaseTipos()`; la muestra añade casos CSV (source lat/lon), JSON array con geometry/WKT, GeoJSON FeatureCollection, records sin geometría, `fromCSV()` y capa base alfanumérica; Playwright comprueba todos los tipos)
- [x] 2026-12-20 · muestra alphanumericLayer, selector de capas base + 2D/3D · Al deseleccionar la capa base alfanumérica y volver a seleccionarla no se renderizaban los países (en 3D la capa quedaba añadida sin base y con 0 entidades por una carrera: el selector restauraba la selección antes de instalar el listener que evita añadir la GeoJSON con `isBase=true` durante la carga); al pasar 2D→3D la base alfanumérica también podía quedar sin entidades · consola: capa con `isBase=false`, `loaded=true` y 0 entidades tras la re-selección/swap · corregido (1800687; la capa del selector se crea junto al plugin en `window.mapa()` y el listener de captura se instala antes de la restauración del radio; en 2D se fuerza `isBase=false` hasta que carga y luego se marca base, en 3D se conserva el flujo seguro y se repone `isBase` al cargar; reintento de recarga si queda en estado cargado vacío; test Playwright de selección/deselección/reselección en 2D y 3D)
- [x] 2026-12-20 · muestra alphanumericLayer, base alfanumérica en 3D · En 3D la capa base alfanumérica no se veía completa: solo aparecían algunos países porque los polígonos no quedaban clampados al terreno (`heightReference` ausente, polígonos bajo terreno) · consola: entidades con `isShowing=true` pero sin `CLAMP_TO_GROUND` · corregido (beeabe9 + pendiente commit; `aplicarClampCesiumCapa()` fuerza `HeightReference.CLAMP_TO_GROUND` en polígonos/puntos/billboards y `clampToGround` en polilíneas al cargar la capa en Cesium; además se reintenta la carga cuando Cesium deja la GeoJSON en `loaded` con 0 entidades)
- [x] 2026-12-20 · muestra alphanumericLayer, 3D + cambio de proyección a 3857/plano (selector mapInfo) · Al pasar a 3D y cambiar la proyección a 3857 (vista plana/Columbus) los puntos alfanuméricos se ven descolocados/volando; en proyección 3D por defecto (EPSG:4979, globo) se ven bien · consola: sin errores; en Columbus/2D Cesium devuelve la posición clampada en ECEF sin pasarla al espacio de la escena plana, por lo que las entidades con CLAMP_TO_GROUND/RELATIVE_TO_GROUND quedaban fuera de sitio · corregido (d52040e; en `mapInfo` al entrar en vista plana se hornea la cota del MDT con `scene.getHeight`/`globe.getHeight` en la posición de la entidad y se pone `heightReference=NONE`, y al volver al globo se restaura la posición y el `heightReference` originales; también se ajustan las entidades añadidas mientras dura el modo plano escuchando `dataSourceAdded`/`collectionChanged`; test Playwright de regresión en `tests/alphanumeric.spec.js`)
- [x] 2026-12-21 · muestra alphanumericLayer, selector de capas base + 2D · Al desactivar una capa base alfanumérica y volver a activarla perdía el estilo (la API recrea el impl/olLayer al reañadirla y no reaplica `style_`) · consola: el nuevo olLayer volvía al estilo por defecto (`#3399CC`/`rgba(255,255,255,0.4)`) aunque `getStyle()` conservaba el naranja; `setStyle(getStyle())` lo restauraba · corregido (9ffd651; `reaplicarEstilosCapasBase()` en `ext/selectorCapas/ext_backgorundLayers.js` reaplica el estilo guardado tras `addLayers` en `changeBase` y en la restauración; test Playwright comprueba fill/stroke tras reselección en 2D)
- [x] 2026-12-21 · muestra alphanumericLayer, base alfanumérica en 3D · En 3D la capa base no mostraba todos los objetos geográficos (solo unos pocos) porque el polígono 7 de la Antártida (ATA, 553 pts, cruza el antimeridiano con saltos de ~360° en longitud) dejaba un `Primitive` de Cesium atascado en `CREATING` y bloqueaba el pool de workers del resto de lotes · consola: batches de ground primitives en `state=1/ready=false` de forma permanente (solo ATA fallaba; 179/180 features OK en escaneo aislado) · corregido (9ffd651; `AlphanumericLayer.prepararGeoJSONAntimeridiano()` parte polígonos con salto de longitud >180° en franjas de 180° normalizadas a [-180,180] antes de renderizar/entregar a GeoJSON; aplicado en `_renderVectorLayer` y en `crearCapaBaseAlfanumericaSelector` de la muestra; test Playwright espera a que todos los lotes queden `ready`)

#### copcLayer — [muestra](./_comun/showcase.html?ext=copcLayer) · [copc](../mapas/tiposDeCapas/capas/copc/index.html)

- Sin errores registrados.

#### flatgeobufLayer — [muestra](./_comun/showcase.html?ext=flatgeobufLayer) · [flatgeobuf](../mapas/tiposDeCapas/capas/flatgeobuf/index.html)

- Sin errores registrados.

#### geoparquetLayer — [muestra](./_comun/showcase.html?ext=geoparquetLayer) · [geoparquet](../mapas/tiposDeCapas/capas/geoparquet/index.html)

- Sin errores registrados.

#### glbLayer — [muestra](./_comun/showcase.html?ext=glbLayer) · [glb](../mapas/tiposDeCapas/capas/glb/index.html)

- Sin errores registrados.

#### ifcLayer — [muestra](./_comun/showcase.html?ext=ifcLayer) · [ifc](../mapas/tiposDeCapas/capas/ifc/index.html)

- Sin errores registrados.

#### imageLayer — [muestra](./_comun/showcase.html?ext=imageLayer) · [imagen](../mapas/tiposDeCapas/capas/imagen/index.html)

- Sin errores registrados.

#### joinLayer — [muestra](./_comun/showcase.html?ext=joinLayer)

- Sin errores registrados.

#### pmtilesLayer — [muestra](./_comun/showcase.html?ext=pmtilesLayer) · [pmtiles](../mapas/tiposDeCapas/capas/pmtiles/index.html)

- Sin errores registrados.

#### bigqueryLayer — [muestra](./_comun/showcase.html?ext=bigqueryLayer) · [BigQuery](../mapas/BigQuery/index.html)

- [x] 2026-12-21 · muestra bigqueryLayer · Debía estar en "capas y formatos" y no tener plugin de panel, solo el constructor de la capa (`IDEE.layer.BigQuery`, ya definido en `ext/alphanumericLayer/alphanumericLayer.js`) · consola: la muestra cargaba el plugin de panel `miPlugin_bigqueryLayer` · corregido (HASH; la muestra `ext=bigqueryLayer` carga `alphanumericLayer.js` y presenta el constructor de `IDEE.layer.BigQuery`, sin panel de plugin; el plugin `ext/bigqueryLayer` se mantiene por compatibilidad con el visualizador BigQuery y el catálogo)

### 6.2. Plugins de herramienta

#### attribution — [muestra](./_comun/showcase.html?ext=attribution) · [LucesdeBohemia](../mapas/LucesdeBohemia/index.html)

- Sin errores registrados.

#### cambioImpl — [muestra](./_comun/showcase.html?ext=cambioImpl) · [Visualizador](../mapas/Visualizador/index.html)

- Sin errores registrados.

#### catalogo — [muestra](./_comun/showcase.html?ext=catalogo) · [Visualizador2](../mapas/Visualizador2/index.html)

- Sin errores registrados.

#### comparacionVistas — [muestra](./_comun/showcase.html?ext=comparacionVistas) · [comparacionVistas](../mapas/comparacionVistas/index.html)

- [x] 2026-12-22 · muestra comparacionVistas, visor comparacionVistas, mapInfo con el comparador abierto · No funcionaba el cambio de proyección de `mapInfo` al estar activada la extensión de comparación de vistas · consola: sin errores; el mapa anfitrión cambiaba de proyección pero la vista activa (iframe) no se enteraba, y `map.setProjection` en el iframe dejaba la pirámide de resoluciones heredada y el centro en (0,0) · corregido (5a49116; el host escucha el cambio de proyección y lo envía por postMessage `cmpv:setProjection` a la vista activa, que aplica `setProjection`, rehace su pirámide de resoluciones y restaura resolución y centro reproyectados)
- [x] 2026-12-22 · muestra comparacionVistas, visor comparacionVistas · Un cambio de capa base o superpuesta en una vista se hacía en todas; debía hacerse solo en la vista activa, para poder comparar vistas con distintas capas base y superpuestas · consola: sin errores; `_sincronizarCapasHost` propagaba las capas del anfitrión a todas las vistas con `_hostSync` en vez de solo a la activa, y al cambiar de vista activa no se sincronizaban las capas · corregido (5a49116; las capas del anfitrión solo se envían a la vista activa y cada vista conserva su propia configuración de capas al cambiar de activa o recrearse)
- [x] 2026-12-22 · muestra comparacionVistas, con comparador abierto · Al pulsar el botón global de cambio de implementación (2D/3D) no se aplicaba a la vista visible; en cambio sí funcionaba el cambio desde la configuración del comparador · consola: sin errores; el botón global actuaba sobre el mapa anfitrión oculto tras el stage de iframes · corregido (4d83d8b; con el comparador abierto se intercepta el clic del botón global cambioImpl y se redirige a 	oggleImpl de la vista activa)
- [x] 2026-12-22 · muestra comparacionVistas, con comparador abierto · El plugin information no funcionaba con la comparación activa y debían funcionar los plugins del host sobre la vista · consola: sin errores; los clicks caían en el iframe de la vista y no llegaban al mapa anfitrión donde escuchan los plugins · corregido (4d83d8b; la vista iframe reenvía singleclick al host como cmpv:click y el comparador lo redispara como singleclick en el mapa anfitrión con coordenada reproyectada)
- [x] 2026-12-22 · muestra comparacionVistas, modo espejo/configuración · No había selector de vista principal ni indicador visual; los plugins del host solo deben actuar sobre la vista principal · consola: sin errores · corregido (este commit; se añade columna/selector "Principal" en gestión de vistas, badge visual de vista principal y método setVistaPrincipal; los clicks/puntero reenviados al host se toman de la vista principal)
- [x] 2026-12-22 · muestra comparacionVistas, panel de configuración · Faltaban colapsadores por secciones en la configuración de comparación · consola: sin errores · corregido (este commit; "Ventana sincronizada" y "Apariencia de los divisores" pasan a acordeones independientes, como el resto de secciones)
- [x] 2026-12-22 · muestra comparacionVistas, mapInfo con comparador abierto · mapInfo no mostraba coordenadas ni actualizaba zoom/escala al estar activa la comparación · consola: sin errores; el host no recibía movimiento de vista ni puntero porque la interacción ocurría en el iframe · corregido (este commit; la vista principal sincroniza centro/resolución/rotación con el mapa host y reenvía pointermove al host para que mapInfo actualice coordenadas/zoom/escala)
- [x] 2026-12-23 · muestra comparacionVistas, Visualizador2, comparación abierta en single/swipe/mirror/molde · Definir comportamiento de extensiones con la comparación activa (fase 1) · consola: sin errores nuevos propios; avisos previos de favicon/Cesium en entorno local · corregido (fase 1 en `comparacionVistas.js/css`: la UI de extensiones del host `.m-areas/.m-panel` queda visible por encima del escenario en los 4 modos cuando `showControls !== false` y el overlay no bloquea iframes, manteniendo `pointer-events` en paneles; nuevo `showControls:'minimo'` para que cada iframe muestre solo etiqueta de vista + botón 2D/3D de celda + plugins declarados en `views[].plugins` y oculte controles/plugins API duplicados, conservando `true/false`; chip permanente "Actuando sobre: Vista X · 2D/3D" actualizado por `setVistaPrincipal()`/`_refreshUI()`. Pendiente fases 2-3: taxonomía host/vista/ocultar, puente de eventos y orden de `setVistaPrincipal()`).
- [x] 2026-12-23 · muestra comparacionVistas, Visualizador2 · Puente host↔vista fase 2 · consola: sin errores nuevos propios · corregido (`setVistaPrincipal` aplica primero vista->host y luego host->vista para no pisar el estado de la vista seleccionada; se emite `cmpv:activeview` al cambiar/cerrar; el despacho de click/pointer al host deja de depender del nombre `miPlugin_information` y usa capacidad/contrato genérico (`handleCmpvClick` / `_consultarEnPunto` activo) además de evento `cmpv:hostpointer`; al cerrar se consolida el encuadre del host con la vista principal; el sondeo de capas/proyección queda como fallback de 1500 ms para cambios sin evento fiable como opacidad, manteniendo los hooks por eventos). Pendiente fase 3: taxonomía host/vista/ocultar y retirada total del sondeo si se cubre opacidad por eventos.
- [x] 2026-12-23 · comparacionVistas + pluginBase + supraplugin + plantilla · Taxonomía transversal fase 3 · consola: sin errores nuevos propios · corregido (contrato genérico `compatibilidadComparador` = `host`|`vista`|`ocultar`, por defecto `host`, añadido en `miPlugin_base`, `miPlugin_supraplugin` y plantilla de plugin; `miPlugin_comparacionVistas` se marca `ocultar` por defecto para evitar anidado; el comparador aplica la regla de forma genérica sobre `map.getPlugins()` ocultando/restaurando UI de host de plugins `vista/ocultar` al abrir/cerrar, sin hardcode por nombre). Pendiente: clasificar plugins concretos (`estereoscopia`, `controlClampToGroundLayers`, `vueloFotogrametrico`, etc.) y ejecutar plugins `vista` dentro de iframes cuando proceda.
- [x] 2026-12-24 · muestra comparacionVistas, dos vistas en single/swipe y cambio de EPSG de una vista a 25830 · La sincronización se quedaba trancada al moverse y al cambiar el EPSG entraba en un bucle en el que el zoom se iba alejando · consola: sin errores · corregido (este commit; la resolución en m/px se calcula con el factor real de la proyección —`getPointResolution`, fallback coseno— en vista, ventana y host; el reenvío forzado a 500 ms de `cmpv:setView` solo se aplica en Cesium y no realimenta OL↔OL; probado con arrastre en la vista no principal y proyección EPSG:25830 estable en tres sondeos)
- [x] 2026-12-24 · muestra comparacionVistas con mapInfo abierto · El chip «Actuando sobre: Mapa principal 3D» no se veía tapado por el panel de mapInfo · consola: sin errores · corregido (este commit; chip con z-index 900 por encima de `.g-areaControls` (850) y borde verde de 3 px en la vista principal con `.cmpv-view--primary::after`, clase actualizada por `_actualizarChipFoco`)
- [x] 2026-12-24 · muestra comparacionVistas, opciones · Faltaba un selector para poner o quitar las etiquetas de las vistas · consola: sin errores · corregido (este commit; opción `showLabels` en constructor y checkbox «Mostrar etiquetas de las vistas» en Opciones, propagada por `cmpv:setControls` a los iframes —clase `body.cmpv-sin-etiquetas`— y a la ventana sincronizada —`#etiqueta`—, persistida en el snapshot)
- [x] 2026-12-24 · muestra comparacionVistas, opciones · El selector de controles de las vistas no ofrecía las tres opciones pedidas (todos los plugins, mínimos o ninguno) · consola: sin errores · corregido (este commit; select con `todos`/`minimo`/`ninguno`, compatibilidad con `true`/`false` en constructor y snapshots; `_sendControls` y `_aplicarControlesHost`/`applyControlsVisibility` aplican los tres niveles en iframes y ventana sincronizada)
- [x] 2026-12-24 · muestra comparacionVistas, acordeón Ventana sincronizada · No dejaba seleccionar qué vista se abría en la ventana sincronizada · consola: sin errores · corregido (este commit; el sidenav vive fuera de `this.ui` tras `_sacarSidenavDeLaBarra` y los selectores del panel devolvían null al no encontrarlo: `_renderSyncViewSelect` y el resto de consultas usan `this._nav || this.ui`, y la selección `syncViewId` se conserva al repoblar y la usa `abrirVentanaSincronizada`)
- [x] 2026-12-24 · muestra comparacionVistas, mapInfo con ratón sobre la vista no principal · mapInfo no funcionaba cuando el ratón pasaba a la vista que no es principal · consola: sin errores · corregido (este commit; el puntero se acepta desde cualquier vista, el host 2D despacha `pointermove` y en host 3D mapInfo escucha `cmpv:hostpointer` emitido con lon/lat/píxel desde Cesium; verificado que las coordenadas se actualizan sobre la vista no principal en swipe)

#### controlClampToGroundLayers — [muestra](./_comun/showcase.html?ext=controlClampToGroundLayers) · [constelaciones](../mapas/constelaciones/index.html)

- [x] 2026-12-22 · catálogo `ext/index.html` y muestra · La extensión solo la usa un visualizador porque es un caso de uso muy específico; debía quitarse del listado del catálogo · consola: sin errores; tarjeta retirada de `ext/index.html` (contador de plugins de herramienta 24 → 23), de `tests/extensiones.spec.js` y de `tests/posiciones.spec.js` (clasificada en `NO_APLICA`) · corregido (5a49116)
- [x] 2026-12-22 · muestra controlClampToGroundLayers, panel/botón · El CSS se veía mal, como con el error registrado en controlRotate · consola: sin errores; regla `.m-herramientaC1 .m-herramienta-container` con `top/left` y fondo blanco del contenedor genérico de la API sobre el botón circular; medido: fondo blanco y contenedor desplazado · corregido (5a49116; eliminada la regla `top/left` y añadido override específico con más especificidad que deja el contenedor transparente y redondo como el botón)

#### controlLocation — [muestra](./_comun/showcase.html?ext=controlLocation) · [CaminoDeLosFaros/etapa_1](../mapas/CaminoDeLosFaros/etapas/etapa_1/index.html)

- Sin errores registrados.

#### controlRotate — [muestra](./_comun/showcase.html?ext=controlRotate) · [CaminoDeLosFaros/etapa_1](../mapas/CaminoDeLosFaros/etapas/etapa_1/index.html)

- [x] 2026-12-18 · muestra controlRotate, botón/panel · El botón se veía como un cuadrado blanco por fuga de CSS global desde `ext_layerSwitcher.css` (`.m-panel-controls > div` y `.m-panel.opened` sin scope de plugin) · consola: sin errores; medido: reglas globales del selector de capas aplicaban fondo blanco a los divs internos de cualquier panel · corregido (0c62604)

#### estereoscopia — [muestra](./_comun/showcase.html?ext=estereoscopia) · [estereoscopia](../mapas/estereoscopia/index.html)

- Sin errores registrados.

#### geoprocesos — [muestra](./_comun/showcase.html?ext=geoprocesos) · [Geoprocesos](../mapas/Geoprocesos/index.html)

- Sin errores registrados.

#### georrefTeselas — [muestra](./_comun/showcase.html?ext=georrefTeselas) · [georrefGrids](../mapas/georrefGrids/index.html)

- Sin errores registrados.

#### ineLayer — [muestra](./_comun/showcase.html?ext=ineLayer)

- Sin errores registrados.

#### information — [muestra](./_comun/showcase.html?ext=information) · [wms](../mapas/tiposDeCapas/capas/wms/index.html)

- Sin errores registrados.

#### leyenda — [muestra](./_comun/showcase.html?ext=leyenda)

- Sin errores registrados.

#### madridOpenDataLayer — [muestra](./_comun/showcase.html?ext=madridOpenDataLayer)

- Sin errores registrados.

#### mapInfo — [muestra](./_comun/showcase.html?ext=mapInfo) · [Visualizador](../mapas/Visualizador/index.html)

- Sin errores registrados.

#### modal — [muestra](./_comun/showcase.html?ext=modal) · [PuntosHistoricosMadrid](../mapas/PuntosHistoricosMadrid/index.html)

- Sin errores registrados.

#### plantilla_plugin — [muestra](./_comun/showcase.html?ext=plantilla_plugin)

- Sin errores registrados.

#### plantilla_supraplugin — [muestra](./_comun/showcase.html?ext=plantilla_supraplugin) · [plantilla_supra](../mapas/plantilla_supra/index.html)

- Sin errores registrados.

#### selectorCapas (capas base) — [muestra](./_comun/showcase.html?ext=selectorCapas) · [Visualizador2](../mapas/Visualizador2/index.html)

- Sin errores registrados.

#### selectorCapas (capas superpuestas) — [muestra](./_comun/showcase.html?ext=selectorCapas) · [Visualizador2](../mapas/Visualizador2/index.html)

- Sin errores registrados.

#### storymap — [muestra](./_comun/showcase.html?ext=storymap) · [LucesdeBohemia](../mapas/LucesdeBohemia/index.html)

- Sin errores registrados.

#### supraplugin — [muestra](./_comun/showcase.html?ext=supraplugin) · [plantilla_supra](../mapas/plantilla_supra/index.html)

- Sin errores registrados.

#### upgradeLibs — [muestra](./_comun/showcase.html?ext=upgradeLibs)

- Sin errores registrados.

#### vueloFotogrametrico — [muestra](./_comun/showcase.html?ext=vueloFotogrametrico) · [vueloFotogrametrico](../mapas/vueloFotogrametrico/index.html)

- Sin errores registrados.

### 6.3. Parches

#### MVTLayer — [muestra](./_comun/showcase.html?ext=MVTLayer) · [mvt](../mapas/tiposDeCapas/capas/mvt/index.html)

- [x] 2026-12-17 · muestra MVTLayer, 3D (cambioImpl) · Al pasar a 3D con la extensión cambioImpl, no se muestra el servicio 3DTile, a no ser que le de a reconstruir · consola: sin errores; la capa del ejemplo no se volvía a ejecutar en el mapa nuevo hasta pulsar Reconstruir · corregido (cea8af0)
- [x] 2026-12-17 · muestra MVTLayer y visor mvt, selector de capas · La extensión de selector de capa, tiene errores de CSS, no se muestra como el resto, sobre todo en m-panel-btn g-cartografia-flecha-izquierda que se muestra como con un borde transparente · consola: sin errores; medido: el panel abierto transparente conservaba la sombra de la API y la regla de la flecha no estaba limitada al plugin · corregido (cea8af0)
- [x] 2026-12-17 · muestra MVTLayer, selector de capas base · las imágenes de las capas base en la extensión del selector de capa base no se ven · red: 404 en `../../img/IGNBase.jpg` (naturalWidth 0) · corregido (cea8af0)
- [x] 2026-12-19 · muestra MVTLayer / tiposDeCapas, selector de capas base · No había una capa MVT como capa base para comprobar su funcionamiento en 2D/3D y selector · consola: sin errores; faltaba opción MVT base en `crearCapasBaseTipos()` · corregido (11dbf78, 294b553; añadida base BTN MVT en `crearCapasBaseTipos()`)
- [x] 2026-12-19 · muestra MVTLayer, 3D selector de bases · No se mostraba MVT como capa base en 3D · consola: CORS/404 en teselas inexistentes y el fallback de proxy devolvía JSON de error que se intentaba parsear como PBF; además el render 3D solo dibujaba polígonos · corregido (70d1bf2, 539ae8e, 5df6e6b, e3b4fb6, 294b553; render 3D de puntos/líneas/todas las capas, 404 como tesela vacía sin proxy, base por debajo de superpuestas)
- [x] 2026-12-19 · muestra MVTLayer, 2D/3D · El estilo de las capas MVT debe ser el mismo en 2D y 3D · consola: sin errores; el renderizador 3D solo pintaba polígonos y ignoraba líneas/puntos · corregido (70d1bf2, 539ae8e, 5df6e6b, e3b4fb6, 398b28d; estilo por defecto MVT 2D `#fff` opacidad 0.6, trazo `#827ec5`, ancho 2, radio 5)
- [x] 2026-12-21 · muestra MVTLayer, 2D→3D (cambioImpl) · Al pasar a 3D la capa base y la superpuesta tardaban más de un minuto en pintar · red: 2048 peticiones PBF al entrar en 3D (1024 de z5 por capa) porque el `ImageryProvider` declaraba `minimumLevel = 5` y la tesela raíz de Cesium pedía las 1024 teselas z5 del mundo; la base BTN descarga ~10-14 MB por tesela z5 (~14 GB) y la superpuesta ~0,5 MB cada una · corregido (`MVTImageryProvider.minimumLevel = 0` y canvas vacío sin red por debajo de `ZOOM_MIN`: bajan a las ~10 teselas visibles por capa y el mapa pinta en segundos; test unitario en `tests/MVT.test.js`)
- [x] 2026-12-23 · muestra MVTLayer, 2D↔3D (cambioImpl) · Comprobar que cuando hay una capa superpuesta vectorial, por ejemplo un geojson o una alfanumérica con geometría, al cambiar de 3D a 2D el orden de las capas sigue estando bien y no se ve la capa base MVT por encima de la capa superpuesta vectorial · consola: solo 404 de `ext/MVTLayer/MVTLayer.css` (no existe, ajeno), sin errores de JS; medido al volver a 2D desde 3D: base MVT `z=0`, MVT superpuesta `z=41`, GeoJSON `z=42`, alfanumérica con geometría `z=42`, `ordenZ` con las superpuestas arriba y la base abajo; píxeles del overlay intactos sobre la base (magenta del GeoJSON sin teñir y puntos de la alfanumérica visibles) · verificado sin cambios (58d8163, 80405a3, 6766ef5)
  

#### geotiffLayer — [muestra](./_comun/showcase.html?ext=geotiffLayer) · [geotiff](../mapas/tiposDeCapas/capas/geotiff/index.html)

- Sin errores registrados.

#### layergroup_cesium — [muestra](./_comun/showcase.html?ext=layergroup_cesium) · [layergroup](../mapas/tiposDeCapas/capas/layergroup/index.html)

- Sin errores registrados.

#### maplibreLayer — [muestra](./_comun/showcase.html?ext=maplibreLayer) · [maplibre](../mapas/tiposDeCapas/capas/maplibre/index.html)

- [x] 2026-12-22 · muestra maplibreLayer, visualizador maplibre y visualizador 2027 en 2D y 3D (`?impl=3d|cesium`) · La base MapLibre drapeada en 3D tapaba las capas superpuestas, como el SVG «Feliz 2027» · consola: sin errores; el drape era un `PostProcessStage` de pantalla completa que se aplicaba al final del frame y repintaba los píxeles donde ya estaban las entidades (además, en 2027 el estilo usaba `heightReference` sin altura, que Cesium deja en 0 bajo el terreno, y reaplicaba `setStyle` cada segundo) · corregido (este commit; el drape pasa a un comando de pantalla completa propio creado con `createViewportQuadCommand` y expuesto por una primitiva de la escena en el pase `TERRAIN_CLASSIFICATION`, con blending premultiplicado `ONE`/`ONE_MINUS_SRC_ALPHA`, de modo que se dibuja después del globo y antes de las capas de teselas y entidades; se mantiene el overlay plano como respaldo, también con el globo translúcido; en 2027 se usa `extrudedHeightReference: RELATIVE_TO_GROUND` y el refresco de color actualiza solo el material de las entidades)
- [x] (2026-12-23) Cuando se pasa de 3D a 2D y la capa base es maplibre, la base quedaba por encima y al volver a 3D la superpuesta tardaba/desaparecía. Corregido en `mapas/añoNuevo/2027/js/mapa.js` (eliminado el hack recursivo `asegurarOverlayEncima`+`ADDED_LAYER` que reinsertaba capas y provocaba rebuilds; en 3D no se mutan propiedades/material de entidad en intervalo para evitar reconstrucciones de geometría que hacían parpadear/desaparecer el SVG; la extrusión se define una sola vez en el estilo con `extrudedHeightReference: RELATIVE_TO_GROUND`) y en `ext/selectorCapas/ext_layerSwitcher.js` (`_restaurarOrdenZ` fuerza bases al fondo y superpuestas encima, capturando `esBase` en `ordenZ`). Verificado con Playwright (2D↔3D, sin errores de consola).

#### mbtilesLayer — [muestra](./_comun/showcase.html?ext=mbtilesLayer) · [mbtiles](../mapas/tiposDeCapas/capas/mbtiles/index.html)

- Sin errores registrados.

#### getWMC_cesium — [muestra](./_comun/showcase.html?ext=getWMC_cesium)

- Sin errores registrados.

#### quicklayers_cesium — [muestra](./_comun/showcase.html?ext=quicklayers_cesium)

- Sin errores registrados.

### 6.4. Utilidades

#### graphic — [muestra](./_comun/showcase.html?ext=graphic)

- Sin errores registrados.

#### dashboard — [muestra](./_comun/showcase.html?ext=dashboard)

- Sin errores registrados.

#### pluginBase — [muestra](./_comun/showcase.html?ext=pluginBase)

- Sin errores registrados.

---

## 7. Verificación automática

### 7.1. Sintaxis de todos los `.js`

```powershell
npm run check
```

Debe terminar con `151/151 ficheros OK` (o el total vigente) y código de salida `0`.

### 7.2. Un test por extensión (obligatorio)

Con el servidor en el 8765 levantado:

```powershell
npx playwright install chromium   # solo la primera vez
npx playwright test tests/extensiones.spec.js
# o el atajo:
npm run test:extensiones
```

Hay **un test por cada una de las 42 entradas del catálogo**, con el nombre
`ext/<extensión>`. Cada test comprueba:

1. Que el mapa se crea (`window.mapajs` con capas).
2. Que la consola de la muestra registra `Mapa creado`.
3. Que la extensión deja el global esperado (`IDEE.plugin.*`, `IDEE.layer.*`, etc.).
4. Que el plugin queda realmente en `map.getPlugins()` (no solo que se llame a
   `addPlugin`), cuando es una herramienta.
5. Que no hay errores de JavaScript no justificados. Las excepciones por red o
   datos externos están declaradas entrada a entrada en `tests/extensiones.spec.js`.

Resultado esperado: `42 passed`. Si se añade o elimina una extensión del catálogo,
hay que actualizar la lista `EXTENSIONES` de ese fichero; así el test y la tabla
manual siguen cubriendo exactamente las mismas entradas.

`tests/plugins.spec.js` sigue siendo la batería complementaria de plugins: cambio
de colores y salto a 3D. La colocación en las cuatro esquinas se comprueba en
`tests/posiciones.spec.js` (apartado 7.3).

### 7.3. Las cuatro esquinas de cada plugin con botón

```powershell
npx playwright test tests/posiciones.spec.js
# o el atajo:
npm run test:posiciones
```

Cada plugin con botón se prueba en **TL, TR, BL y BR** (un test por extensión y
esquina; 69 en total: 68 de esquinas —17 extensiones × 4— más 1 final de
clasificación). El test abre el HTML de la extensión
(`ext/_comun/showcase.html?ext=<extensión>&position=<esquina>` — las
`ext/<extensión>/index.html` solo redirigen ahí) y comprueba:

1. Que el panel que pinta el plugin cuelga del `.m-area` de esa esquina.
2. Que el botón tiene tamaño y **cae dentro del viewport** (nada de botones
   recortados por el borde inferior, que es lo que pasaba en `BL`/`BR` cuando el
   área se aparta por la banda de `areaControls`).
3. Que no hay errores de JavaScript.

Las extensiones que no aceptan esquina están declaradas con su motivo en
`NO_APLICA` dentro del propio test (controles nativos de la API, capas sin botón,
parches, banda de `areaControls` y barra del `supraplugin`). Un test final compara
las carpetas de `ext/` con esa clasificación: si se añade una extensión nueva sin
clasificarla, falla y obliga a decidir si tiene botón o no.

### 7.4. Nombres de CSS e imports (aislamiento)

```powershell
npx playwright test tests/estilos.spec.js
# o el atajo:
npm run test:estilos
```

Una extensión viaja con su CSS: al añadir un visualizador a una página web, ese
CSS se carga en la página del anfitrión. Esta batería comprueba que no se escapa.

**Auditoría estática** de los `.css` de `ext/` (salvo `_comun/`, que no viaja con
el plugin):

- Sin selectores de elemento ni `*` sueltos (`button`, `div`, `h2`…): alcanzarían
  a los botones y títulos del anfitrión.
- Sin IDs genéricos: los IDs propios llevan prefijo (`#g-modal-popup-box`,
  `#cam-seleccionCapas`, `#fph-nameSearch`, `#g-estereoscopia-map-right`…).
- Sin clases genéricas sin anclar (`.step`, `.player-btn`, `.opened`, `.popup-box`…).
- Variables de `:root`/`html` con prefijo.
- `@import` y `url()` locales existentes y sin `@import` repetido.
- Enlaces `href`/`src` de los `.html` de `ext/` que existan.

**Aislamiento real**: se abre `tests/fixtures/aislamiento.html`, una página
anfitriona con los nombres hostiles (`button`, `.step`, `#play`, `#pause`,
`#popup-box`, `#map-right`, `#anaglyph-canvas`, `.player-btn`, `.arrowScroll`,
`.m-herramienta-container`, `.buttonHerramienta`…), se mide el estilo calculado de
todos sus elementos y se vuelve a medir después de cargar **cada** hoja de `ext/`.
Si una sola propiedad cambia, el test dice qué hoja y qué elemento la cambió.

Prefijos admitidos (clases y variables propias): `m-`, `g-`, `cmpv-`, `ls-`,
`supra-`, `cat-`, `bl-`, `dash-`, `gr-`, `vf-`, `gp-`, `bq-`, `leyenda-`, `cam-`,
`fph-`. La encapsulación por contenedor propio (`.m-storymap-container`,
`.m-herramientaC1`) es la alternativa al prefijo para las clases que comparten
varios plugins.

Dos IDs se aceptan aunque no lleven prefijo de plugin porque los crea el
visualizador anfitrión (`mapas/*/js/mapa.js`) y son su contrato con la extensión:
`#controlToast` y `#cargaSVG` (allowlist `IDS_PERMITIDOS` en el test).

### 7.5. Pasada manual recomendada

1. Abrir el catálogo y hacer clic en cada tarjeta.
2. Comprobar los cinco puntos del checklist de la sección 3.
3. Abrir el visualizador real de la columna correspondiente y repetir el punto 2.
4. Marcar la casilla de la sección 5 y anotar la fecha. Si algo falla, dejarla sin
   marcar y anotar el error en la sección de esa extensión (apartado 6).

---

## 8. Limitaciones conocidas (no son fallos de la extensión)

| Aviso | Entrada | Motivo |
|---|---|---|
| `Access to fetch … blocked by CORS` en `servicios.ine.es` | `ineLayer` | El REST del INE no envía `Access-Control-Allow-Origin`; solo funciona con proxy o desde un dominio permitido. La capa y el panel cargan igual. |
| `Error: dem dimension mismatch` | `maplibreLayer` | El DEM público del estilo no coincide de tamaño con el terreno de la API; es un dato externo. El mapa y la capa MapLibre funcionan. |
| `AbortError` al desmontar capas | `maplibreLayer` | Ruido de la API al destruir la fuente durante la recarga de estilo; no impide usar la capa. |
| `404 …/<extensión>.css` | Varias | Extensiones sin hoja de estilos propia: la muestra intenta cargarla por convención y el 404 es inocuo. |
| `StoryMapJSON is not defined` | `storymap` | El snippet del README es ilustrativo (`StoryMapJSON` es un marcador de plantilla). La muestra añade después el plugin con un contenido de ejemplo (`content: { es: { cap: [...] } }`), porque sin capítulos `createContent()` falla al leer `cap_[0].title`. |
| `miPlugin_miHerramienta is not a constructor` | `plantilla_plugin` | El README usa `miPlugin_miHerramienta` como nombre de ejemplo; la muestra añade después `miPlugin_plantilla` y su panel sí aparece. |
| `Sin README.md en la extensión` | `bigqueryLayer`, `geoprocesos`, `getWMC_cesium`, `pmtilesLayer`, `quicklayers_cesium` | No tienen README; la muestra crea el mapa y añade el plugin cuando existe. |
| `getComputedStyle … not of type 'Element'` (ocasional) | `catalogo` | Error interno de la API al crear un control cuando la página encadena navegaciones muy rápidas; no se reproduce en carga limpia y no afecta al uso. |

---

## 9. Extensiones fuera del catálogo (ocultas a propósito)

No deben volver a añadirse sin una decisión explícita:

| Extensión | Motivo | Commit |
|---|---|---|
| `areaControls` | Banda de controles compartida por `mapInfo` y `attribution`; se carga como dependencia, no como tarjeta propia. | `cd59e4c` |
| `CalidadAireMadridTiempoReal` | Visualizador específico, no de interés general. | `fed99ed` |
| `controlClampToGroundLayers` | Visualizador específico (`constelaciones`), no de interés general. | 5a49116 |
| `FiltroCapasPuntosHistoricos` | Visualizador específico, no de interés general. | `fed99ed` |
| `bboxFeatures` | Se parametriza en los visualizadores WFS y OGC API Features (`bboxFeatures` de `anadirPluginsTipos`). | `4ba17f4` |

---

## 10. Notas de mantenimiento

- `ext/_comun/showcase.js` es el arnés común: carga `<ext>/<ext>.js` y
  `<ext>/<ext>.css` por convención. Las excepciones (fichero renombrado, varios
  ficheros o dependencias de otra extensión) están en su mapa `EXT_ASSETS`. Si se
  añade una extensión con una estructura distinta, hay que registrarla ahí.
- Los ejemplos de los `README.md` se ejecutan automáticamente una sola vez al abrir
  la muestra. Un README con un snippet ilustrativo (nombres de plantilla) no debe
  tomarse como fallo: se documenta en la tabla de limitaciones.
- Al añadir una extensión nueva: crear la carpeta, el `<ext>.js`, su README, la
  entrada en `ext/index.html`, una fila en esta tabla, una casilla en la sección 5,
  una sección de errores en el apartado 6, una entrada en `EXTENSIONES` de
  `tests/extensiones.spec.js` y una clasificación (con botón + esquinas, o motivo)
  en `tests/posiciones.spec.js`.
- El CSS nuevo de una extensión: prefijo propio (`g-`, `m-`, `cam-`, `fph-`…) o
  encapsulado en el contenedor del plugin, y sin selectores de elemento. Antes de
  dar el cambio por bueno, `npm run test:estilos` (apartado 7.4).
- Si un test falla solo por un servicio externo, no se silencia en global: se añade
  la expresión regular concreta en el campo `permitidos` de esa extensión y se
  documenta el motivo en la sección 8.
