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

Cada error ocupa una línea compacta: fallo y arreglo clave (con el id del commit):

```text
- [x] AAAA-MM-DD · extensión/dónde · fallo · corregido (commit): arreglo clave
```

Mientras no haya nada anotado, la extensión queda con `- Sin errores registrados.`.
Al corregir un error no se borra la línea: se cambia a `[x]` y `corregido` para
que quede constancia de lo ya probado. Los pendientes van con `- [ ]`.

### 6.1. Capas y formatos

#### alphanumericLayer — [muestra](./_comun/showcase.html?ext=alphanumericLayer) · [CapaAlfanumerica](../mapas/CapaAlfanumerica/index.html)

- [x] 2026-12-19 · alphanumericLayer, 3D + information · sin información en 3D · corregido (11dbf78): fallback a features de fachada en `information.js`.
- [x] 2026-12-19 · alphanumericLayer, 3D Mercator · geometrías volando · corregido (11dbf78, 87b1e4b, 75c2570, 38283d4): `clampToGround` en la capa visual, normalización de CRS `EPSG:xxxx*` y recreación solo en 2D al cambiar proyección.
- [x] 2026-12-19 · muestra alphanumericLayer · faltaba capa base alfanumérica · corregido (11dbf78): soporte `isBase`/`displayInLayerSwitcher` y ejemplo en la muestra.
- [x] 2026-12-19 · muestra alphanumericLayer · faltaba capa alfanumérica sin geometría · corregido (11dbf78): ejemplo en la muestra y test unitario.
- [x] 2026-12-19 · muestra alphanumericLayer / tiposDeCapas · base MVT sobrante y tipos sin cubrir · corregido (460308d): base MVT fuera de `crearCapasBaseTipos()`, muestra con todos los tipos (CSV, JSON/WKT, GeoJSON, records, `fromCSV()`, base) y test Playwright.
- [x] 2026-12-20 · alphanumericLayer, selector de bases 2D/3D · base vacía o sin renderizar al reseleccionar o pasar 2D↔3D · corregido (1800687): capa del selector creada junto al plugin, gestión de `isBase` hasta cargar, reintento si queda vacía y test Playwright de selección/deselección/reselección.
- [x] 2026-12-20 · alphanumericLayer, base en 3D · solo aparecían algunos países · corregido (beeabe9, 39e20a7): `HeightReference.CLAMP_TO_GROUND` forzado en polígonos/puntos/billboards y reintento de carga con 0 entidades.
- [x] 2026-12-20 · alphanumericLayer, 3D en proyección plana 3857 · puntos descolocados/volando · corregido (d52040e): en `mapInfo`, al entrar en vista plana se hornea la cota del MDT con `heightReference=NONE` y se restaura al volver al globo; test en `tests/alphanumeric.spec.js`.
- [x] 2026-12-21 · alphanumericLayer, base en 2D · perdía el estilo al reseleccionar · corregido (9ffd651): `reaplicarEstilosCapasBase()` tras `addLayers` en `ext/selectorCapas/ext_backgorundLayers.js`; test Playwright.
- [x] 2026-12-21 · alphanumericLayer, base en 3D · antimeridiano bloqueaba ground primitives (solo unos pocos objetos) · corregido (9ffd651): `prepararGeoJSONAntimeridiano()` parte polígonos con saltos >180°; test Playwright espera a que los lotes queden `ready`.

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

- [x] 2026-12-21 · muestra bigqueryLayer y catálogo · debía estar en «Capas y formatos» sin panel de plugin · corregido (4d2aaf1): muestra con el constructor `IDEE.layer.BigQuery`; el plugin se mantiene por compatibilidad.

### 6.2. Plugins de herramienta

#### attribution — [muestra](./_comun/showcase.html?ext=attribution) · [LucesdeBohemia](../mapas/LucesdeBohemia/index.html)

- Sin errores registrados.

#### cambioImpl — [muestra](./_comun/showcase.html?ext=cambioImpl) · [Visualizador](../mapas/Visualizador/index.html)

- Sin errores registrados.

#### catalogo — [muestra](./_comun/showcase.html?ext=catalogo) · [Visualizador2](../mapas/Visualizador2/index.html)

- Sin errores registrados.

#### comparacionVistas — [muestra](./_comun/showcase.html?ext=comparacionVistas) · [comparacionVistas](../mapas/comparacionVistas/index.html)

- [x] 2026-12-22 · comparacionVistas, mapInfo con comparador abierto · cambio de proyección sin llegar a la vista activa · corregido (5a49116): `cmpv:setProjection` aplica `setProjection`, rehace la pirámide y restaura centro/resolución.
- [x] 2026-12-22 · comparacionVistas · cambio de capa base/superpuesta en una vista afectaba a todas · corregido (5a49116): solo la vista activa recibe capas del host; cada vista conserva su configuración.
- [x] 2026-12-22 · comparacionVistas · botón global 2D/3D no aplicaba a la vista visible · corregido (4d83d8b): clic del botón global redirigido a `toggleImpl` de la vista activa.
- [x] 2026-12-22 · comparacionVistas · plugins del host (`information`) no funcionaban · corregido (4d83d8b): reenvío de `cmpv:click` al host y redisparo de `singleclick` con coordenada reproyectada.
- [x] 2026-12-22 · comparacionVistas · sin selector ni indicador de vista principal · corregido (53b745d): selector/badge «Principal» y `setVistaPrincipal`; clics/puntero reenviados desde la vista principal.
- [x] 2026-12-22 · comparacionVistas, configuración · faltaban colapsadores por secciones · corregido (53b745d): «Ventana sincronizada» y «Apariencia de los divisores» como acordeones.
- [x] 2026-12-22 · comparacionVistas, mapInfo · no actualizaba coordenadas/zoom/escala · corregido (53b745d): la vista principal sincroniza centro/resolución/rotación con el host y reenvía `pointermove`.
- [x] 2026-12-23 · comparacionVistas, extensiones (fase 1) · UI del host sobre el escenario y chip de vista principal · corregido (fc946cf): paneles `.m-areas/.m-panel` por encima del escenario, `showControls` con `todos`/`minimo`/`ninguno` y chip «Actuando sobre» actualizado en `setVistaPrincipal`/`_refreshUI`.
- [x] 2026-12-23 · comparacionVistas, puente host↔vista (fase 2) · orden vista→host→vista y despacho acoplado a `information` · corregido (0c20778): `cmpv:activeview`, despacho por contrato (`handleCmpvClick`/`cmpv:hostpointer`), estado consolidado al cerrar y sondeo reducido a fallback de 1500 ms.
- [x] 2026-12-23 · comparacionVistas, taxonomía transversal (fase 3) · corregido (a8a2c1c): `compatibilidadComparador` (`host`/`vista`/`ocultar`) en pluginBase, supraplugin y plantilla, aplicado genéricamente sobre `map.getPlugins()`.
- [x] 2026-12-24 · comparacionVistas, sincronización 2D/3D y EPSG:25830 · bucle de zoom y bloqueo al mover · corregido (8bc961f): resolución en m/px con el factor real de la proyección y reenvío forzado solo en Cesium (sin bucle OL↔OL).
- [x] 2026-12-24 · comparacionVistas, chip «Actuando sobre» y mapInfo · chip tapado · corregido (8bc961f): z-index 900 y borde `.cmpv-view--primary`; el chip se retira después en (e27ef71) y queda solo el borde.
- [x] 2026-12-24 · comparacionVistas, opciones · faltaba selector de etiquetas de vista · corregido (8bc961f, e27ef71): `showLabels` y checkbox «Mostrar etiquetas de las vistas»; retirado en la limpieza posterior (3724847).
- [x] 2026-12-24 · comparacionVistas, opciones · controles de vista sin las tres opciones · corregido (8bc961f): `todos`/`minimo`/`ninguno` en constructor, `_sendControls` y `applyControlsVisibility`; retirado en la limpieza posterior (3724847), vuelve `showControls` booleano.
- [x] 2026-12-24 · comparacionVistas, acordeón Ventana sincronizada · no dejaba elegir vista · corregido (8bc961f): consultas al sidenav con `this._nav || this.ui`, se conserva `syncViewId` y lo usa `abrirVentanaSincronizada`.
- [x] 2026-12-24 · comparacionVistas, mapInfo · no funcionaba con el ratón en la vista no principal · corregido (8bc961f): puntero aceptado desde cualquier vista, `pointermove` en host 2D y `cmpv:hostpointer` (lon/lat/píxel) en 3D.
- [x] 2026-12-24 · comparacionVistas, pluginBase, supraplugin y plantilla · plugins/controles sobrantes · corregido (3724847): paneles del host solo en «Ver» (`single`) y ventana sincronizada; retirados `compatibilidadComparador`, `showControls:'minimo'`, `showLabels` y los plugins declarados en iframes; `showControls` vuelve a booleano y `#etiqueta` de la ventana sincronizada se muestra al recibir estado.
- [x] 2026-12-24 · comparacionVistas, modo molde · los aumentos no funcionaban · corregido (c51c129): `_applyMoldZoom` calcula un extent de respaldo desde centro/zoom/resolución si falta `lastView.extent`, y se reintenta la lupa al entrar en molde y al quedar lista la vista base.
- [x] 2026-12-24 · comparacionVistas · faltaba switcher para mostrar/ocultar etiquetas de nombre de vista · corregido (c51c129): opción `showLabels` (por defecto oculta), checkbox en Opciones y propagación a iframes/ventana sincronizada.
- [x] 2026-12-24 · comparacionVistas, cortinilla/espejo/molde · seguía apareciendo el botón cambioImpl dentro de las vistas · corregido (c51c129): `_sendControls` solo muestra controles/cambioImpl en la vista principal cuando el modo es `single`; `setMode` redifunde controles.
- [x] 2026-12-24 · comparacionVistas · el switcher «Mostrar controles» debía verse solo en modo Ver · corregido (c51c129): campo con `data-only="single"` en el acordeón de Ventana sincronizada; controla también los plugins de la ventana sincronizada vía snapshot.
- [x] 2026-12-24 · comparacionVistas · «al seleccionar ver todos los plugins en la vista sólo aparece uno» · corregido (3724847, c51c129): se retiró el selector `todos/mínimo/ninguno`; en modo Ver solo la vista principal muestra controles y en el resto de modos se ocultan.

#### controlClampToGroundLayers — [muestra](./_comun/showcase.html?ext=controlClampToGroundLayers) · [constelaciones](../mapas/constelaciones/index.html)

- [x] 2026-12-22 · catálogo y muestra · extensión específica fuera del catálogo · corregido (5a49116): retirada de `ext/index.html` (24→23), `tests/extensiones.spec.js` y `tests/posiciones.spec.js` (`NO_APLICA`).
- [x] 2026-12-22 · panel/botón · fondo blanco y contenedor desplazado · corregido (5a49116): eliminada regla `top/left` y override específico transparente y redondo.

#### controlLocation — [muestra](./_comun/showcase.html?ext=controlLocation) · [CaminoDeLosFaros/etapa_1](../mapas/CaminoDeLosFaros/etapas/etapa_1/index.html)

- Sin errores registrados.

#### controlRotate — [muestra](./_comun/showcase.html?ext=controlRotate) · [CaminoDeLosFaros/etapa_1](../mapas/CaminoDeLosFaros/etapas/etapa_1/index.html)

- [x] 2026-12-18 · botón/panel · cuadrado blanco por fuga de CSS global de `ext_layerSwitcher.css` · corregido (0c62604): reglas `.m-panel-controls > div` y `.m-panel.opened` limitadas al plugin.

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

- [x] 2026-12-17 · muestra MVTLayer, 3D (cambioImpl) · no se mostraba el 3DTile hasta pulsar Reconstruir · corregido (cea8af0): capa del ejemplo re-ejecutada en el mapa nuevo.
- [x] 2026-12-17 · selector de capas · CSS roto (panel transparente con sombra y flecha con borde) · corregido (cea8af0): sombra y flecha limitadas al plugin.
- [x] 2026-12-17 · selector de capas base · imágenes no visibles · red: 404 en `../../img/IGNBase.jpg` · corregido (cea8af0).
- [x] 2026-12-19 · muestra MVTLayer / tiposDeCapas · faltaba capa base MVT · corregido (11dbf78, 294b553): base BTN MVT en `crearCapasBaseTipos()`.
- [x] 2026-12-19 · muestra MVTLayer, base MVT en 3D · no se mostraba · corregido (70d1bf2, 539ae8e, 5df6e6b, e3b4fb6, 294b553): render 3D de puntos/líneas/todas las capas, 404 como tesela vacía sin proxy y bases bajo superpuestas.
- [x] 2026-12-19 · estilos MVT 2D/3D · 3D solo pintaba polígonos · corregido (70d1bf2, 539ae8e, 5df6e6b, e3b4fb6, 398b28d): estilo MVT 2D por defecto (`#fff` opacidad 0.6, trazo `#827ec5` ancho 2, radio 5).
- [x] 2026-12-21 · 2D→3D tardaba más de un minuto · 2048 peticiones PBF (1024 z5 por capa) · corregido (3b743ee): `MVTImageryProvider.minimumLevel = 0` y canvas vacío bajo `ZOOM_MIN`; test en `tests/MVT.test.js`.
- [x] 2026-12-23 · orden base/superpuesta al volver a 2D · verificado sin cambios (58d8163, 80405a3, 6766ef5): base MVT abajo, vectoriales encima y píxeles del overlay intactos.

#### geotiffLayer — [muestra](./_comun/showcase.html?ext=geotiffLayer) · [geotiff](../mapas/tiposDeCapas/capas/geotiff/index.html)

- Sin errores registrados.

#### layergroup_cesium — [muestra](./_comun/showcase.html?ext=layergroup_cesium) · [layergroup](../mapas/tiposDeCapas/capas/layergroup/index.html)

- Sin errores registrados.

#### maplibreLayer — [muestra](./_comun/showcase.html?ext=maplibreLayer) · [maplibre](../mapas/tiposDeCapas/capas/maplibre/index.html)

- [x] 2026-12-22 · maplibreLayer y visualizador 2027 en 2D/3D · el drape 3D tapaba las capas superpuestas · corregido (fa936dd): drape como comando de viewport en `TERRAIN_CLASSIFICATION` con blending premultiplicado; en 2027 `extrudedHeightReference: RELATIVE_TO_GROUND` y refresco de color por material.
- [x] 2026-12-23 · maplibreLayer, 3D→2D y vuelta a 3D · base por encima y superpuesta tardaba/desaparecía · corregido (58d8163): retirado el hack `asegurarOverlayEncima`/`ADDED_LAYER` en `mapas/añoNuevo/2027/js/mapa.js` y `_restaurarOrdenZ` con `esBase` en `ext/selectorCapas/ext_layerSwitcher.js`.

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
