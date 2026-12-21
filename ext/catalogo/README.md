# 🧩 Catálogo (miPlugin_catalogo)

> Catálogo de servicios y capas que se cargan en el visualizador, por listado predefinido o pegando una URL.

Plugin con panel que ofrece los servicios ya escritos de varios catálogos (IDEE, STAC, OGC API Records y los que declare el visualizador) para cargarlos en el mapa con un clic, y una pestaña «Añadir capa» donde se pega la URL de un servicio o de un fichero publicado por http/https: el plugin deduce el tipo, lee el documento de capacidades, deja elegir qué capas cargar y con qué nombre, y las añade al mapa.

## ✨ Características

- **Dos formas de cargar**: listado predefinido por catálogo (con `<select>`) y alta por URL con análisis previo (`Analizar` → tipo + capas + nombre).
- **Tres modos de listado**: `secciones` (catálogo de la IDEE, pedido por tipo de servicio con un segundo desplegable y buscador), `arbol` (nodos desplegables de profundidad libre) y `lista` (lista corta y fija).
- **Tres catálogos de serie**: `IDEE.catalog.IDEE`, `IDEE.catalog.STAC` y `IDEE.catalog.OGCAPIRecords`, más `IDEE.catalog.custom` para los propios del visualizador, todos parametrizables por el array `catalogos`.
- **Alta de catálogos por el usuario** (`CatalogoRegistro`): tipo `stac`, `ogcapi` o `json`, persistidos en `localStorage` (`galeria_catalogo_usuario`), con lista de bajas.
- **Catálogos consultados con árbol**: navegación por colecciones e items de un STAC (con migas y botón Volver), paginación de `/items` con el enlace `rel="next"`, búsqueda por zona (rectángulo de la vista, solo 2D) y por fechas.
- **Huella de elementos STAC**: botón `Huella` que dibuja en el mapa el `bbox`/`geometry` de una escena (con previsualización al pasar el ratón), para verla antes de descargarla.
- **Detección de tipo por URL** con tabla ordenada (ficheros → plantillas de teselas → parámetros OGC → WMS por defecto) y lectura del documento de capacidades (WMS 1.1.1/1.3.0, WMTS, WFS 1.x/2.0) sin depender de prefijos de espacio de nombres.
- **Geometría de los ficheros tabulares** (CSV, Excel, JSON, TSV...): la pestaña «Añadir capa» deja elegir de qué columna sale la geometría (detección automática, X/Y, WKT, GeoJSON o ninguna). El fichero se lee al elegir el modo para poder listar sus columnas y se reutiliza al cargar, sin descargarlo dos veces.
- **Aviso explícito de CORS**: los tipos que se cargan sin consultar nada se comprueban antes con `urlEsLegible()` (HEAD y, si falla, GET con `Range: bytes=0-0`).
- **Comprobación de CORS/`s3://`**: las direcciones `s3://cubo/ruta` se reescriben a la forma HTTPS *virtual-hosted* de S3.
- **Carga automática de las extensiones de capa de `ext/`**: el propio plugin inyecta los JS que la API no trae y los registra en el mapa una sola vez por mapa (`WeakMap`). Son dos familias:
  - **Extensiones con API global** (`mvtLayer`, `geotiffLayer`, ...): se instalan solas al cargarse y se reinstalan con el cambio 2D/3D; el catálogo solo comprueba que estén y llama a `instalar()`.
  - **Fachadas que se instalan solas** (`copcLayer`, `flatgeobufLayer`, `geoparquetLayer`, `ifcLayer`, `pmtilesLayer`, `glbLayer`, `imageLayer`): se comprueba que están y se les pide `instalar()` por si el bundle se recargó.
  - Los *vendor* grandes (`copcesium`, `web-ifc`, `pmtiles`, `hyparquet`, el lector de FlatGeobuf) los pide cada extensión solo cuando hacen falta.
- **Colocación de recursos no georreferenciados** (GLB e Imagen): formulario con punto (longitud, latitud, cota) o rectángulo, tomados del centro del mapa, pinchando en el mapa, de la vista actual o dibujando el rectángulo (solo 2D), más giro, inclinación, alabeo, escala, tamaño de la imagen y vista previa en el mapa.
- **Contrato de estado 2D/3D** (`getState`/`setState`): conserva catálogo elegido, URL escrita, mensaje de estado, pestaña, sección de servicio, grupos abiertos, filtro, análisis pendiente, **la colocación del formulario** y estado del panel.
- **Persistencia de la selección**: recuerda en `localStorage` el tipo de servicio de la IDEE (`galeria_catalogo_seccion`). El catálogo **no** se recuerda: el panel abre sin ninguno elegido y no consulta ningún portal hasta que se elige uno.
- **Paginación de 50 en 50** con paginador arriba y abajo y botón «Ver los N»; el filtro mira nombre y organismo, y solo la URL a partir de 6 caracteres.
- **Icono como máscara** (`--g-plugin-icon-mask`) y colores por variables CSS (`color1/color2/color3`), sin colores escritos en la hoja.
- **Integración con el supraplugin**: `getSupraElement()` añade el botón a la barra, oculta el botón propio de la API (`g-panel-en-barra`) y sincroniza el estado abierto/plegado.

## 📁 Archivos

| Archivo | Descripción |
|---|---|
| `catalogo.js` | El plugin. Define `IDEE.catalog` (registro de tipos), las clases `CatalogoCustom`, `CatalogoRemoto`, `CatalogoSTAC`, `CatalogoOGCAPIRecords`, `CatalogoIDEE` y la clase `miPlugin_catalogo` (UI, análisis de URL, huellas STAC, paginación y contrato de estado). |
| `catalogo_idee.js` | Cliente del catálogo de la IDEE (adaptación de `serviciosIDEE2QGIS`). Expone `window.CatalogoIDEE`: `SECCIONES`, `PAGINA_CATALOGO`, `urlSeccion()`, `listarSeccion()`, `pedir()` y `limpiarCache()`. |
| `catalogo_url.js` | Detección del tipo de capa a partir de una URL, lectura del documento de capacidades y creación de la capa. Expone `window.CatalogoURL`. |
| `catalogo_colocacion.js` | Formulario de colocación de los recursos que no traen georreferenciación (GLB e Imagen): punto o rectángulo, centro del mapa, clic en el mapa, vista actual, rectángulo dibujado, giro, escala y vista previa. Expone `window.CatalogoColocacion`. |
| `catalogo_bigquery.js` | Formulario de BigQuery embebido en la pestaña «Añadir capa»: login con Google, listado de proyectos/datasets/tablas, selección de geometría, estimación de coste y carga como GeoJSON o capa alfanumérica. Expone `window.CatalogoBigQuery`. |
| `catalogo_registro.js` | Catálogos dados de alta por el usuario (alta, baja, persistencia) y sus lectores `stac` / `ogcapi` / `json`, con la navegación y paginación de nodos STAC. Expone `window.CatalogoRegistro`. |
| `catalogo.css` | Estilos del panel y del botón de la barra. Cromática por variables `--g-plugin-*` (inyectadas desde `color1/color2/color3`), icono por `--g-plugin-icon-mask`, y clases `catalogo__*` para el contenido. |
| `datos/<seccion>.js` | Copias locales de las tablas del catálogo de la IDEE (`wms.js`, `wmts.js`, `xyz.js`, `mvt.js`, `wfs.js`, `wcs.js`, `ogcapi.js`), volcadas en `window.CatalogoIDEE_Datos[id]`. Se cargan con una etiqueta `<script>` para que funcionen también en `file://`. |
| `generar_catalogo_idee.py` | Script que regenera `datos/*.js` pidiendo las tablas al portal de la IDEE de servidor a servidor (sin CORS). `python ext/catalogo/generar_catalogo_idee.py [seccion]`. |

## 🔧 Integración en un visualizador

```html
<link type="text/css" rel="stylesheet" href="../../ext/catalogo/catalogo.css" />
<!-- El orden importa: catalogo_idee.js se cuelga del registro IDEE.catalog que
     crea catalogo.js, y catalogo_url.js es el que resuelve las URLs. -->
<script src="../../ext/catalogo/catalogo_idee.js" type="text/javascript"></script>
<script src="../../ext/catalogo/catalogo_url.js" type="text/javascript"></script>
<script src="../../ext/catalogo/catalogo_registro.js" type="text/javascript"></script>
<script src="../../ext/catalogo/catalogo.js" type="text/javascript"></script>
```

Las dependencias de formato (`MVTLayer`, `geotiffLayer`, `copcLayer`, `flatgeobufLayer`, `geoparquetLayer`, `ifcLayer`, `pmtilesLayer`, `glbLayer`, `imageLayer`) **no** hay que declararlas: `catalogo.js` las carga solo cuando hacen falta, y `catalogo_colocacion.js` y `catalogo_bigquery.js` se autocargan igual (por eso el HTML sigue teniendo cuatro `<script>`).

## ⚙️ Parámetros de construcción

`new IDEE.plugin.miPlugin_catalogo(options)`

| Parámetro | Tipo | Por defecto | Descripción |
|---|---|---|---|
| `position` | `string` | `'TR'` | Esquina del panel, clave de `IDEE.ui.position` (`'TL'`, `'TR'`, `'BL'`, `'BR'`…). |
| `collapsible` | `boolean` | `true` | Si el panel se pliega a botón. |
| `order` | `number` | `null` | Valor CSS `order` del panel dentro de la esquina. Se deriva: si no es `undefined`, ni `null`, ni `NaN`, se guarda como `Number`; en cualquier otro caso, `null`. |
| `color1` | `string\|Object` | `{active:'#ffffff', deactive:'orangered'}` | Color de fondo (acepta `'#rgb'` o `{active, deactive}`). |
| `color2` | `string\|Object` | `{active:'#71A7D3', deactive:'#ffffff'}` | Color de borde. |
| `color3` | `string\|Object` | `{active:'#71A7D3', deactive:'#ffffff'}` | Color de icono y texto. |
| `icon` | `string` | `img/iconos/collect.svg` (resuelto desde el plugin) | Icono del botón: SVG completo, contenido suelto (envuelto en `<svg viewBox="0 0 24 24">`) o URL/ruta. Alias: `icono`, `svg`. Se pinta como máscara CSS. Por defecto usa el icono de libros apilados (`collect.svg`). |
| `title` | `string` | `'Catálogo'` | Texto de la cabecera del panel (`.m-herramienta-header`) y `aria-label` de la región. |
| `tituloBarra` | `string` | `'Catalogo'` | Texto y `title` del botón de la barra del supraplugin (`getSupraElement()`). |
| `catalogos` | `Array\|Object` | `null` | Catálogos del visualizador. Cada entrada puede ser un catálogo ya hecho (con `listar()`), sus datos planos (`{nombre, modo, servicios[], nodos[], secciones[]}`) o el contenedor `IDEE.catalog.propios`. Los ids se suman a los de serie y, si coinciden, los pisan. Se admite también la forma antigua de objeto con un catálogo por clave. |
| `soloCatalogos` | `boolean` | `false` | Con `catalogos` presente, deja **solo** los del visualizador y quita los tres de serie. |
| `catalogoPorDefecto` | `string` | — | Id del catálogo con el que se abre el panel. Sin esta opción el panel abre **sin ningún catálogo elegido**: no se consulta ningún portal hasta que el usuario elige uno en el desplegable. |
| `seccion` | `string` | — | Id del tipo de servicio (sección) que se abre en el catálogo de la IDEE. Si no se pasa, se usa el de `localStorage`. |
| `filtro` | `string` | `''` | Texto inicial del buscador. |
| `grupos` | `Array<string>` | `['disponibles','nuevo']` | Grupos plegables que arrancan abiertos en la pestaña de catálogos. |
| `pestana` | `string` | `'capa'` | Pestaña activa al abrir (`'capa'` o `'catalogos'`). Las pestañas van en ese orden: "Añadir capa" primero y "Catálogos" después. |

## 🚀 Ejemplo de uso

```js
// Catálogos propios (se declaran antes de crear el plugin).
const catalogos = [
  new IDEE.catalog.IDEE(),                       // el de serie, por secciones
  new IDEE.catalog.STAC({
    nombre: 'STAC (Earth Search)',
    url: 'https://earth-search.aws.element84.com/v1/collections'
  }),
  new IDEE.catalog.OGCAPIRecords({
    nombre: 'Catálogo de ejemplo',
    url: 'https://test.cubewerx.com/cubewerx/cubeserv/default/ogcapi/catalogues/collections?f=json'
  }),
  new IDEE.catalog.custom({
    nombre: 'Servicios personalizados',
    descripcion: 'Catálogo declarado desde mapa.js.',
    nodos: [
      { nombre: 'Ráster', servicios: [
        { nombre: 'Callejero (WMS)', url: 'https://www.ign.es/wms-inspire/ign-base' }
      ] },
      { nombre: 'Organismo', nodos: [{ nombre: 'Base', servicios: [
        { nombre: 'Base de España', url: 'https://tms-ign-base.idee.es/1.0.0/IGNBaseTodo/{z}/{x}/{-y}.jpeg' }
      ] }] }
    ]
  })
];

mapajs.addPlugin(new IDEE.plugin.miPlugin_catalogo({
  position: 'TR',
  order: 2,
  icon: '../../img/iconos/collect.svg',
  catalogos: catalogos
}));
```

## 🧩 API pública

### Registro de catálogos — `IDEE.catalog` (alias `M.catalog`)

`catalogo.js` crea el registro al cargarse. Lo vuelve a colgar `miPlugin_cambioImpl` tras el swap 2D/3D a través de `window.miCatalogos.exponer()`, porque al recargar el bundle `window.IDEE` pasa a ser un objeto nuevo.

| Miembro | Descripción |
|---|---|
| `tipos` | Catálogos de serie, indexados por id (`'idee'`, `'stac'`, `'ogcapi-records'`). Los propios se añaden también aquí, que es la lista de la que se pinta el `<select>`. |
| `propios` | Catálogos declarados por los visualizadores, ya construidos. |
| `custom` | Clase `CatalogoCustom`: `new IDEE.catalog.custom({...})`. |
| `IDEE`, `STAC`, `OGCAPIRecords` | Las tres clases de serie, para instanciarlas y parametrizarlas. |
| `crear(id, datos)` | Instancia un catálogo propio y lo deja en `propios`. Devuelve el catálogo. |
| `tipo(id)` | Devuelve el catálogo con ese id (de serie o propio) o `null`. |
| `ids()` | Ids en el orden del `<select>` (primero los de serie). |

### `IDEE.catalog.custom(options)` — catálogo declarado por el visualizador

| Parámetro | Tipo | Por defecto | Descripción |
|---|---|---|---|
| `id` | `string` | derivado del `nombre` (sin acentos, en minúsculas, con guiones; si queda vacío, `cat` + base36 de `Date.now()`) | Identificador. |
| `nombre` | `string` | `id` | Nombre visible. |
| `descripcion` | `string` | `''` | Texto que se pinta sobre la lista. |
| `servicios` | `Array` | `[]` | Lista plana de servicios. |
| `nodos` | `Array` | `[]` | Subnodos (un nodo puede llevar `servicios` y `nodos` a la vez, sin límite de profundidad). Se admiten también las claves `hijos` y `secciones`. |
| `secciones` | `Array` | `[]` | Secciones tipo IDEE (`{id, nombre, tipo, corto, descripcion, servicios[]}`). |
| `modo` | `string` | derivado: `'secciones'` si hay `secciones`, `'arbol'` si hay nodos, `'lista'` en otro caso | `'secciones'` \| `'arbol'` \| `'lista'`. |
| `cargarUrl` | `Function` | `cargarUrlGenerica(url, mapa, opciones)` de `catalogo.js` | Cargador propio, si el visualizador quiere otra cosa que la detección por URL. |

Un servicio se normaliza así: `nombre` ← `nombre`/`name`/`title`/`url`/`'(sin nombre)'`, `url` ← `url`/`capa`/`href`, `descripcion` ← `descripcion`/`description`, y `tipo` ← el declarado (`tipo`/`type`) o el que deduzca `CatalogoURL.detectarTipo(url)`.

### `IDEE.catalog.STAC(options)` / `IDEE.catalog.OGCAPIRecords(options)`

Ambas heredan de `CatalogoRemoto`, que por defecto usa `modo: 'lista'`, `tipoLectura: 'json'` y marca `seConsulta = true`.

| Clase | `id` | `nombre` | `url` por defecto | `tipoLectura` |
|---|---|---|---|---|
| `IDEE.catalog.STAC` | `'stac'` | `'STAC'` | `https://catalogue.dataspace.copernicus.eu/stac` | `'stac'` |
| `IDEE.catalog.OGCAPIRecords` | `'ogcapi-records'` | `'OGC API Records'` | `https://api-features.ign.es/collections` | `'ogcapi'` |

Acepta las mismas claves que `CatalogoCustom` más `url` y `tipoLectura`.

### `IDEE.catalog.IDEE(options)`

Catálogo de la IDEE, en modo `secciones`. Por defecto `id: 'idee'`, `nombre: 'Catálogo IDEE'` y `secciones: window.CatalogoIDEE.SECCIONES`. Se puede recortar pasando un `secciones` propio (p. ej. solo las WMS autonómicas) o añadir servicios a una sección con `servicios`.

### `window.CatalogoIDEE`

| Miembro | Descripción |
|---|---|
| `SECCIONES` | Tabla de tipos: `wms`, `wmts`, `xyz`, `mvt`, `wfs`, `wcs`, `ogcapi` (el WMS del portal está partido en estatal, autonómico, local y planos verticales y aquí se fusiona). |
| `PAGINA_CATALOGO` | URL de la página del catálogo, para abrirla en el navegador. |
| `urlSeccion(idSeccion)` | URL de la tabla de una sección del portal. |
| `listarSeccion(idSeccion, opciones)` | Devuelve `Promise<{seccion, familias, total}>`. Con `opciones.recargar` ignora la caché. Si no hay copia local, pide al portal (que no manda CORS). |
| `pedir(url)` | `fetch` directo con mensaje de error explícito para CORS. |
| `limpiarCache(idSeccion, mantenerId)` | Vacía la caché de secciones (una, todas, o todas menos una) y devuelve cuántas ha soltado. |

### `window.CatalogoURL`

| Miembro | Descripción |
|---|---|
| `TIPOS` | Tipos que la API puede construir: `WMS`, `WMTS`, `WFS`, `WCS`, `XYZ`, `TMS`, `MVT`, `GeoJSON`, `KML`, `GPX`, `GML`, `CSV`, `SHP`, `GeoTIFF`, `MBTiles`, `GeoPackage`, `OGCAPIFeatures`, `MapLibre`, y los de las extensiones: `COPC`, `PMTiles`, `FlatGeobuf`, `GeoParquet`, `IFC`, `GLB`, `Imagen`. |
| `ETIQUETAS` | Etiquetas legibles de cada tipo (más `desconocido`). |
| `TIPOS_COLOCABLES` | `['GLB', 'Imagen']`: los tipos que no traen georreferenciación y hay que colocar a mano. |
| `esColocable(tipo)` | `true` si el tipo está en `TIPOS_COLOCABLES`. |
| `nombreConstructor(tipo)` | Nombre de la capa en `IDEE.layer` para un tipo (`glb`, `image`, `COPC`…). |
| `httpDeS3(url)` | Pasa `s3://cubo/ruta` a `https://cubo.s3.amazonaws.com/ruta`. |
| `urlEsLegible(url)` | `Promise<boolean>`. Comprueba con HEAD y, si falla, GET con `Range: bytes=0-0` (10 s de tope). |
| `detectarTipo(url)` | Devuelve un tipo de `TIPOS` o `'desconocido'`. |
| `leerCapas(url, tipo)` | `Promise<{tipo, nombre, capas, aviso}>`. Pide el capabilities en WMS/WMTS/WFS; en el resto devuelve una capa sintética con la propia URL. |
| `urlCapabilities(url, tipo)` | Monta la URL de GetCapabilities respetando los parámetros ya presentes. |
| `pedir(url)` / `parsearJson(texto, url)` | `fetch` directo y `JSON.parse` con mensajes de error legibles. |
| `nombreDeUrl(url)` | Nombre deducido del final de la URL. |
| `aplicarGeometria(capa, geometria)` | Deja puestas en una capa alfanumérica las columnas de las que sale la geometría (`setGeoFields`), sin materializar `__idee_geojson` en cada registro. |
| `cargar({url, mapa, tipo, capas, nombre, colocacion, parametros, geometria, capa})` | Crea y añade las capas con `mapa.addLayers(capas)` y devuelve el array de capas creadas. `colocacion` es el objeto de `CatalogoColocacion.getValor()` (punto o bbox, giro, escala…); `parametros` son opciones extra del constructor (la vista previa pide `displayInLayerSwitcher:false`). Los valores vacíos se filtran para no pisar los defectos de la extensión. En las capas alfanuméricas, `geometria` (`{modo:'auto'|'xy'|'wkt'|'geojson'|'ninguna', xField, yField, field}`) elige las columnas de las que sale la geometría, y `capa` permite pasar una capa ya leída para no descargar el fichero otra vez. Iguala el `wrapX` de las fuentes con `window.miWrapX` si está disponible. |

### `window.CatalogoColocacion`

Formulario de colocación de GLB e Imagen. Se carga solo (`catalogo.js` inyecta el `<script>`) y solo aparece cuando el tipo analizado es colocable.

| Miembro | Descripción |
|---|---|
| `crear(contenedor, opciones)` | Construye el formulario dentro de `contenedor` y devuelve un control. `opciones`: `{map, tipo, url, nombre, valor, onCambio, onAviso}`. |
| `ESTADO_POR_DEFECTO` | Estado de partida (`modo:'position'`, `heading:0`, `scale:1`, `baseAlSuelo:true`, `clampToGround:true`…). |

El control devuelto expone `getValor()`, `validar()`, `estado()`, `quitarVistaPrevia()`, `desactivarVistaPrevia()` y `destruir()`.

| Método | Descripción |
|---|---|
| `getValor()` | Estado convertido a los parámetros de `ext/glbLayer` / `ext/imageLayer`: `{position:{lon,lat,height}}` o `{bbox, ajustarABbox, heightOffset}`, más `heading`, `pitch`, `roll`, `scale`, `clampToGround` y (en GLB) `baseAlSuelo`; en Imagen añade `ancho`, `alto` y `metrosPorPixel`. Devuelve `null` si falta la posición. |
| `validar()` | `{ok, mensaje}`: el rectángulo tiene que ser una caja no vacía dentro de rango, y el punto tener longitud y latitud. |
| `estado()` | Copia del estado serializable (es lo que el plugin guarda en `_analisis.colocacion`). |
| `quitarVistaPrevia()` | Quita la capa de adelanto del mapa y cancela el temporizador pendiente. |
| `desactivarVistaPrevia()` | Además desmarca la casilla, para que no vuelva a saltar al tocar cualquier campo. |
| `destruir()` | Suelta los manejadores de mapa (`singleclick` de OL, `ScreenSpaceEventHandler` de Cesium, marquesina de dibujo), la vista previa y los nodos. |

Cómo se rellena la posición:

| Acción | 2D | 3D |
|---|---|---|
| `Centro del mapa` | centro de la vista, reproyectado de EPSG:3857 | centro de la vista, ya en grados |
| `Pinchar en el mapa` | evento `singleclick` de OpenLayers | `LEFT_CLICK` con `globe.pick` (si el rayo no toca el globo se avisa) |
| `Vista actual` | `view.calculateExtent(size)` | cuatro rayos por las esquinas del lienzo; si alguna se pierde, no hay rectángulo |
| `Dibujar rectángulo` | marquesina por `pointerdown/move/up` en captura y `getCoordinateFromPixel` | no se ofrece: la cámara va inclinada y el arrastre no define un rectángulo limpio |

El estado del formulario es serializable, así que el cambio 2D/3D lo conserva (ver más abajo):

```
{ modo, lon, lat, height, bbox, heading, pitch, roll, scale,
  ancho, alto, metrosPorPixel, ajustarABbox, baseAlSuelo, clampToGround, vistaPrevia }
```

### `window.CatalogoRegistro`

| Miembro | Descripción |
|---|---|
| `TIPOS` | `{stac:'STAC', ogcapi:'OGC API Records', json:'JSON de servicios'}`. |
| `CLAVE` | `'galeria_catalogo_usuario'`. |
| `leer(tipo, url)` | `Promise<Array<entrada>>` con el lector correspondiente. |
| `leerNodoStac(url)` | Lee un nodo STAC con hijos, metadatos, `padre`, `urlItems`, `urlItemsSiguiente` y `totalElementos`. |
| `leerPaginaStac(urlPagina)` | `Promise<{entradas, siguiente}>` de la página siguiente de items. |
| `leerBusquedaStac(urlItems, filtro)` | Búsqueda por `bbox` y `datetime` (`inicio/fin`, extremos abiertos con `..`). Devuelve `{entradas, siguiente, total, url}`. |
| `todos()` / `porId(id)` | Lista completa y búsqueda por id. |
| `alta({nombre, tipo, url})` | Valida (`nombre` obligatorio, URL `http(s)://`, tipo conocido), actualiza si ya hay uno con esa URL y devuelve el catálogo creado (id `usuario_<hash36>_<base36 de Date.now()>`). |
| `baja(id)` | Quita el catálogo y persiste. |

## 🔄 Estado 2D/3D

| Método | Contenido |
|---|---|
| `getState()` | `{ tipo, url, mensaje, pestana, seccion, grupos[], filtro, analisis, panelCollapsed }`. `analisis` va como `{url, tipo, nombre, capas[{id,nombre}], elegidas[], aviso, colocacion}` o `null`, para no tener que volver a pedir el servicio tras el swap. `colocacion` es el estado del formulario (punto o rectángulo, giro, escala…) y se guarda tal cual; sin él, el cambio 2D/3D perdería la posición que el usuario acababa de marcar. `panelCollapsed` se lee de `this._panel._collapsed` y, si no, de la clase `collapsed` del elemento. |
| `setState(state, map)` | Rehidrata el estado interno (acepta también catálogos del usuario, con id `usuario_*`, resolviéndolos por `CatalogoRegistro.porId`), aplica la pestaña y el estado abierto/plegado del panel y llama a `_sincronizarUI()` para volcar el estado a los elementos ya montados (selector, input de URL, buscador, lista y opciones de análisis, incluido el formulario de colocación, que se recrea con la colocación guardada). |

## ✅ Notas y limitaciones

- **El orden de los `<script>` es obligatorio**: `catalogo_idee.js` se cuelga del registro `IDEE.catalog` que crea `catalogo.js`, y `catalogo_url.js` es el que resuelve las URLs.
- **El catálogo de la IDEE se lee de las copias locales** (`datos/*.js`): `www.idee.es` no manda `Access-Control-Allow-Origin`, así que no se puede pedir desde el navegador. Para refrescar: `python ext/catalogo/generar_catalogo_idee.py` (todas las secciones) o con un id (`wmts`) para una sola.
- **`fetch` directo, sin el proxy de la API**: por eso los tipos que no consultan nada antes se comprueban con `urlEsLegible()`, y los errores de CORS se explican en el mensaje en vez de dejar la capa muda.
- **Los catálogos de IDEE se piden por secciones** y al cambiar de tipo de servicio se sueltan de memoria las demás (plugin y caché de `CatalogoIDEE`): solo hay una sección activa a la vez.
- **Elementos STAC que no son capas**: si un item no tiene ningún asset que la API sepa construir (por `type` MIME), se muestra como información (`soloInfo`) sin botón de cargar; solo la huella.
- **La búsqueda por zona solo funciona en 2D**: en Cesium la cámara no define un rectángulo, así que `_vistaActualEnGrados()` devuelve `null` y el formulario se queda solo con las fechas.
- **En TR** la API mete el botón dentro del panel y la cabecera queda partida: el CSS lo recoloca (`catalogo--tr`) para que el panel se vea igual que los demás.
- **`destroy()` es obligatorio**: quita la capa de huella (que si no se queda viva en el mapa sin panel desde el que quitarla), cierra el panel, suelta las referencias de UI y borra el globo, que vive en `document.body`.
- **MVT y GeoTIFF en 3D**: las extensiones `mvtLayer` y `geotiffLayer` se instalan solas (no las crea el visualizador); los `idLayer` de las capas cargadas los regenera la API en cada swap, así que el estado guarda ids de catálogo, no de capa.
- **GLB e Imagen no se pueden cargar a ciegas**: un `.glb` es una malla y una foto no guarda coordenadas, así que el plugin no los carga hasta que el formulario tiene una posición válida. Si el recurso viene de un servicio de un catálogo, el botón «Cargar» lleva a la pestaña «Añadir capa» con el formulario ya relleno en vez de añadir la capa sin colocar.
- **La vista previa es una capa más, pero fuera del selector**: se crea con `displayInLayerSwitcher:false` y se retira sola al cargar la capa real (también se cancela el temporizador pendiente, para que no aparezca una segunda capa de adelanto encima de la definitiva).
- **El rectángulo dibujado solo existe en 2D**: en Cesium la cámara mira inclinada, así que el arrastre no define un rectángulo; allí quedan «Vista actual» (por rayos en las esquinas) y las coordenadas a mano.
- **El cambio 2D/3D reconstruye GLB, Imagen e IFC con su `getState()`**: las tres heredan de `IDEE.layer.Vector`, así que sin ese caso especial `cambioImpl` las convertiría a GeoJSON y el modelo se quedaría en su huella, con una leyenda `layer_1234`. `ext/cambioImpl/cambioImpl.js` las detecta por su marca (`_glb`, `_img`, `_ifc`) y las vuelve a crear con `url`, `name` y `legend`.
