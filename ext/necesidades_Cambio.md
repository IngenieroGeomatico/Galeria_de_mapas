# Necesidades de herramientas: visores de referencia del Ayuntamiento de Madrid

Análisis de los dos visualizadores de referencia del Ayuntamiento de Madrid para
inventariar sus herramientas y compararlas con lo que ya ofrecen las extensiones
de `ext/`. Sirve para decidir qué plugins nuevos hay que hacer y sobre qué
extensiones existentes se pueden montar.

- **Fecha del análisis**: 23/12/2026
- **Visor 2D**: `https://geoportal.madrid.es/IDEAM_WBGEOPORTAL/visor_din.iam?clave=VISOR_IDE`
  (para el análisis se usó el espejo `servpub.madrid.es` con la misma clave, porque
  el host principal devuelve 403 desde este entorno).
- **Visor 3D**: gemelo digital del Geoportal, el enlace «Visor Geoportal 3D» que abre
  el visor 2D. Consta de **7 páginas**: Modelo 3D realista, Modelo 3D vectorial,
  Nubes de puntos, Imágenes orientadas, Levantamientos topográficos, Modelos BIM
  existentes y Descargas.

## 0. Método y convenciones

- El inventario se ha hecho a partir de la **configuración pública de ambos
  visualizadores** (árbol de widgets colocados en pantalla y en el panel, páginas y
  layouts, ficheros de configuración de cada herramienta y textos de interfaz), no
  de capturas de pantalla.
- El visor 2D se ha reconstruido con la respuesta de su plantilla de configuración
  (`config/rest/plantillas/VISOR_IDE/45?clave=VISOR_IDE`) y los ficheros de su
  carpeta de widgets. El visor 3D se ha reconstruido con el JSON de configuración de
  la aplicación (páginas, widgets, fuentes de datos, utilidades de geocodificación e
  impresión y diálogos).
- En este documento **no se nombran fichas, productos ni dominios del fabricante** de
  la plataforma sobre la que están montados los visores de referencia. Se describen
  los conceptos («configuración de la aplicación», «escena web», «widget», etc.).
- El **apartado 5** es una lista con casillas para ir marcando los plugins a medida
  que se añaden a un visualizador base.
- **Criterio de origen**: aunque una herramienta ya exista como plugin en la
  API-IDEE (catálogo de plugins de la API), en este proyecto **también se hará desde
  `ext/`**, con plugin propio y contrato `getState()`/`setState()`, sin cargar el
  plugin de la API. El apartado 5.3 recoge esas extensiones de la API-IDEE como
  tareas pendientes.

En las tablas de herramientas:

| Término | Significado |
|---|---|
| **Nativo** | Lo da un control o plugin de la propia API-IDEE. Aunque venga en la API, también se hará desde `ext/` (ver apartado 5.3). |
| **Cubierta** | Existe una extensión de `ext/` que ofrece la misma función. |
| **Parcial** | Hay una extensión que sirve de base, pero falta una parte de la función. |
| **Falta** | No hay equivalente en `ext/`. |
| **No aplica** | Es maquetación o un enlace de la aplicación, no una herramienta cartográfica. |

---

## 1. Visor 2D del Geoportal (clave `VISOR_IDE`)

Mapa 2D en EPSG:3857 con una extensión inicial sobre el municipio de Madrid,
mapas base y capas operacionales de los servicios del Geoportal (callejero/NDP,
urbanismo, catastro, etc.). Las herramientas se reparten entre los controles fijos
de pantalla, el panel de herramientas (derecha, plegable) y una serie de enlaces y
servicios de contexto.

### 1.1. Controles fijos de pantalla

| Herramienta (rótulo) | Dónde | Qué hace |
|---|---|---|
| Cabecera (`HeaderController`) | Arriba, a todo el ancho | Título, logo y acceso al panel de herramientas. |
| Logo del Ayuntamiento (`LogoIde`) | Pie de la esquina inferior izquierda | Marca corporativa del Geoportal. |
| Barra de escala (`Scalebar`) | Esquina inferior izquierda | Barra métrica de escala. |
| Coordenadas (`Coordinate`) | Esquina inferior izquierda | Coordenadas del puntero en EPSG:3857 y ETRS89 UTM huso 30 (selector de SRS). |
| Zoom deslizante (`ZoomSlider`) | Lateral izquierdo | Control de zoom con deslizador. |
| Botón Inicio (`HomeButton`) | Lateral izquierdo | Vuelve a la extensión inicial. |
| Mi ubicación (`MyLocation`) | Lateral izquierdo | Geolocaliza al usuario y centra el mapa. |
| Pantalla completa (`FullScreen`) | Lateral izquierdo | Alterna pantalla completa. |
| Extensiones anterior/siguiente (`ExtentNavigate`) | Lateral izquierdo | Historial de navegación por extensiones visitadas. |
| Tabla de atributos (`AttributeTable`) | Flotante (oculta hasta usarla) | Tabla de la capa seleccionada: filtros, filtro por extensión, selección, zoom, resaltado, exportación a CSV, registros relacionados y acciones de entidad. |
| Añadir datos (`LayerLoader`) | Flotante sobre el mapa | Pestañas «Buscar», «Dirección URL» y «Archivo»; carga capas por URL y servicios de mapas. |
| 5 huecos de botón | Esquina inferior izquierda (`_5` … `_9`) | Posiciones reservadas en la configuración sin widget declarado; servirían para botones personalizados. |

### 1.2. Panel de herramientas (barra derecha)

| Herramienta (rótulo) | Widget | Qué hace |
|---|---|---|
| Buscador BDC (`Search`) | `Search` | Geocodificador del Ayuntamiento (servicio `SIGMA_WRGEOCODE`): direcciones y lugares, con sugerencias, resultados locales y ficha al seleccionar. |
| Contenido (`LayerListIDE`) | `LayerListIDE` | Gestor de contenido con pestañas (Capas, Leyenda, Mapa Base, Servicios Visor, Ser. GEOPORTAL, Planos Base, Planos): capas operacionales y mapas base; zoom a capa, activar/desactivar popup, mover arriba/abajo, tabla de atributos, descripción/XML/detalles del servicio, descarga de datos, eliminar capa, etiquetas on/off, impresión de la extensión actual / CSV y alta de servicio externo por URL. La transparencia está desactivada en esta configuración; la leyenda también existe como widget independiente. |
| Descargas (`DescargasIDE`) | `DescargasIDE` | Dibujar un área de descarga sobre el mapa y consultar las descargas disponibles para ese ámbito (`descargasDisponibles.iam`), con resaltado de la geometría. |
| Extraer datos del mapa (`ExtractData`) | `ExtractData` | Elegir capas, limitar por la extensión actual o por un área dibujada, ver resultados, elegir formato de salida y añadir el resultado como capa. Límite de 1000 geometrías por servicio. |
| Consultas espacial (`QuerySpatial`) | `QuerySpatial` | Seleccionar capas consultables y lanzar una consulta espacial por extensión actual o área dibujada; los resultados se pueden conservar como capa operacional. |
| Time Slider (`TimeSlider`) | `TimeSlider` | Línea temporal para capas con dimensión temporal (autoplay, formato automático). |
| Visor Geoportal 3D (`OpenURL`) | `openURL` | Abre el visor 3D (gemelo digital) en otra ventana. |

Grupo **«Herramientas»** (mismo panel, agrupado):

| Herramienta (rótulo) | Widget | Qué hace |
|---|---|---|
| Leyenda (`Leyenda`) | `Leyenda` | Leyenda de las capas activas, actualizada, respetando la escala actual. |
| Imprimir (`Print`) | `Print` | Impresión a PDF A4 horizontal mediante el servicio de impresión; cabecera y autoría «Ayuntamiento de Madrid» por defecto. |
| Medición (`Measurement`) | `Measurement` | Medir distancias (metros) y áreas (metros cuadrados). |
| Cambiar escala (`ChangeScale`) | `ChangeScale` | Fijar la escala numérica del mapa. |
| Vista general (`OverviewMap_Window`) | `OverviewMap_Window` | Mapa de situación en ventana flotante (350×510 por defecto). |
| Compartir (`Share`) | `Share` | Compartir la aplicación por correo, Facebook, LinkedIn, Twitter/X y BlueSky, o insertarla en una web. |

### 1.3. Comportamiento del mapa y servicios de contexto

- **Popup de identificación**: al pinchar en una entidad se abre la ficha con los
  atributos y, en capas del Ayuntamiento, enlaces a fichas de detalle externas
  (NDP, expedientes, etc.) y formularios incrustados con funciones de enfoque
  (`Enfocar_Por_Campo`, `Enfocar_Por_Campo_XY`, `Iluminar_Por_Campo`).
- **Mapa base y capas operacionales**: definidos en un mapa 2D del Geoportal
  (la configuración declara 2D activo y 3D desactivado).
- **Enlaces y servicios declarados en la configuración**:
  - comparador de mapas (`visor_din.iam?clave=CDIN`);
  - visor urbanístico (`urlViurb`) y normativa urbanística (`urlNormativa`);
  - ayuda (`urlAyuda`) y gemelo digital / visor 3D (`urlGemeloDigital`, usado por el botón «Visor Geoportal 3D»);
  - informe de distancia entre NDP (`urlInformeDistancia`), alertas (`alertasVisor.iam`) y obtención del NDP más cercano (`locateNDPendPointUrl`, `ndpslayerUrl`);
  - proxy de servicios (`proxy.jsp`) y servicio de geometría.

---

## 2. Visor 3D del Geoportal (gemelo digital, 7 páginas)

Es una aplicación de varias páginas con una cabecera común, un menú lateral
desplegable de navegación y un pie con avisos legales. Cada página monta su propia
escena 3D (o mapa) y un conjunto de herramientas; muchas se repiten cambiando su
configuración.

### 2.1. Marco común a todas las páginas

| Elemento | Detalle |
|---|---|
| Cabecera | Logo enlazado al geoportal 2D (abre en ventana nueva), título «Visualizador Geoportal 3D» y menú lateral desplegable (drawer) para navegar entre páginas. |
| Pie | «Ayuntamiento de Madrid, 2026. Accesibilidad, Contactar, Aviso legal, Protección de datos» con enlaces externos. |
| Portada inicial | Diálogo «Portada_Inicial» con contenido de novedades incrustado (vídeo/experiencia externa) y botón de cierre. |
| Ayuda | Diálogo «Ayuda» con una guía incrustada y botón de cierre. |
| Controles de mapa | Zoom, Inicio, navegación (pan), brújula/compás y pantalla completa. La barra de escala no se muestra; la búsqueda de la barra del mapa está desactivada porque cada página tiene su buscador. La página «Modelo 3D vectorial» activa además la vista general (overview). |
| Selección y popups | Selección de entidades y popup al seleccionar en las escenas (`showPopupUponSelection`). |
| Enlaces de imagen | Varias imágenes/logo abren el geoportal 2D en ventana nueva. |

### 2.2. Herramientas por página

#### 2.2.1. Modelo 3D realista (página por defecto)

Escena `MODELO_3D_REALISTA_PUBLICO`. Título «Modelo 3D realista».

| Herramienta | Detalle |
|---|---|
| Capas modelo 3D realista | Panel de capas de la escena. |
| Galería de mapas base M3DR | Selector de mapas base de la escena. |
| Medición M3DR | Distancia y área (unidades métricas). |
| Caja de herramientas 3D M3DR | **Sol y sombras** (fecha, hora, animación y sombras), **tiempo/atmosfera** (soleado, nublado, lluvia, nieve, niebla), **sombras proyectadas** (análisis de visibilidad por umbral con fecha), **línea de visión** y **sección/corte** (slice). |
| Controlador de vuelo M3DR | **ROTATE** (giro de cámara), **PATH** (recorrido) y **ROUTE** (ruta); por defecto ROTATE activo y PATH/ROUTE desactivados. |
| Buscar en modelo realista | Geocodificador de viales y NDP del Ayuntamiento, con sugerencias y resultados en el panel. |

#### 2.2.2. Modelo 3D vectorial

Escena `MODELO_3D_VECTORIAL_PUBLICO`. Título «Modelo 3D vectorial».

| Herramienta | Detalle |
|---|---|
| Capas modelo 3D vectorial | Panel de capas de la escena. |
| Galería de mapas base M3DV | Selector de mapas base. |
| Medición M3DV | Distancia y área. |
| Caja de herramientas 3D M3DV | Las cinco herramientas de la caja 3D (sol/sombras, tiempo, sombras proyectadas, línea de visión, sección). |
| Controlador de vuelo M3DV | ROTATE/PATH/ROUTE. |
| Buscar en modelo vectorial | Geocodificador de viales y NDP. |
| Resumen arbolado (tarjeta) | Indicadores con recuento de árboles: ARBOLADO INTERBLOQUES, ARBOLADO ZONAS VERDES y ARBOLADO PARQUES Y VIVEROS (`COUNT({FID})`). |
| Vista general | La página activa el control de mapa de situación (`canOverviewMap`). |

#### 2.2.3. Nubes de puntos

Escena `NUBE_PUNTOS_PUBLICO` (también carga el mapa 2D `TUNELES`). Título «Nubes de puntos».

| Herramienta | Detalle |
|---|---|
| Capas modelo nube de puntos | Panel de capas. |
| Medición NP | Distancia y área. |
| Caja de herramientas 3D NP | Sol/sombras, tiempo, sombras proyectadas, línea de visión y sección. |
| Controlador de vuelo NP | ROTATE/PATH/ROUTE. |
| Mapa incrustado «TÚNELES» | Mapa 2D dentro de la página (escena/mapa de túneles) con zoom, inicio, navegación y buscador propios. |
| Buscar en nube de puntos | Geocodificador de viales y NDP. |

#### 2.2.4. Imágenes orientadas

Escenas `ESCENA_IMAGENES_ORIENTADAS_PUBLICO` y `MODELO_3D_REALISTA_PUBLICO_IO`. Título «Imágenes orientadas».

| Herramienta | Detalle |
|---|---|
| Navegador de vistas 2024 / 2019 | Selector de dos vistas de la escena (la vista 2019 está marcada «¡EN CONSTRUCCIÓN!»). |
| Visor de imágenes orientadas | Visor específico de ortoimágenes inclinadas con huellas y foco. Opciones activas: herramientas del visor, galería de imágenes, ventanas emergentes, navegación y **captura de datos**. Opciones desactivadas: mejora de imagen, conversión mapa-imagen, medición, superposiciones y navegación direccional/secuencial. |
| Galería de mapas base | Selector de mapas base. |
| Capas del mapa | Panel de capas. |
| Caja de herramientas 3D | Sol/sombras, tiempo, sombras proyectadas, línea de visión y sección. |
| Controlador de vuelo | ROTATE/PATH/ROUTE. |
| Buscar | Geocodificador de viales y NDP. |
| Medición | Distancia y área. |
| Tarjeta «Ayuda» | Guía ilustrada de 6 pasos sobre el visor de imágenes orientadas: visualizar imágenes, huella actual/demás huellas/puntos de vista, herramienta de navegación, galería de imágenes y cambio de imagen, ventanas emergentes y descarga de imágenes (la descarga se hace abriendo la imagen en otra pestaña y guardándola). |

#### 2.2.5. Levantamientos topográficos

Escena `LEVANTAMIENTOS_TOPOGRAFICOS_PUBLICO`. Título «Levantamientos topográficos».

| Herramienta | Detalle |
|---|---|
| Barra lateral (mapa + tabla) | Dividida en mapa y tabla. La tabla es de `AMBITOS_LEVANTAMIENTOS_TOPOGRAFICOS` con los campos OBJECTID, Código_LT, Denominación, Fecha, Año, Shape__Area y Shape__Length, paginación de 50 y selección de filas. |
| Gráfico | Gráfico de columnas con el recuento de registros (`OBJECTID`) agrupado por **Año**. |
| Perfil de elevación | Perfil sobre el terreno (`Terrain3D`) con exportación, ejes, leyenda y estadísticas: distancia máxima, elevación máxima/media/mínima, ganancia y pérdida de elevación y pendientes negativas/positivas máximas y medias. |
| Galería de mapas base 2 | Selector de mapas base. |
| Capas del mapa 2 | Panel de capas. |
| Medición 2 | Distancia y área. |

#### 2.2.6. Modelos BIM existentes

Escena `MODELOS_BIM_PUBLICO`. Título «Modelos BIM existentes».

| Herramienta | Detalle |
|---|---|
| Capas del mapa 3 | Panel de capas. |
| Explorador de edificios | Explorador de edificios con filtro y zoom a capa. |
| Buscar 2 | Geocodificador de viales y NDP. |
| Caja de herramientas 3D 2 | Sol/sombras, tiempo, sombras proyectadas, línea de visión y sección. |
| Controlador de vuelo 2 | ROTATE/PATH/ROUTE. |

#### 2.2.7. Descargas

Escena `DESCARGAS_PUBLICO`, capas `DISTRITOS_PARA_DESCARGA`, `BARRIOS_PARA_DESCARGA` y `MANZANAS_PARA_DESCARGA`, y el servicio de la vista `Tabla_para_descarga_Distritos_vista`. Título «Descargas».

| Herramienta | Detalle |
|---|---|
| Escena 3D de descargas | Escena de edificaciones y construcciones con selección de entidades, zoom, inicio, navegación, brújula y pantalla completa. |
| Buscar en descargas | Geocodificador de viales y NDP. |
| Leyenda | Leyenda de las capas de la escena. |
| Lista de descargas 1 (barrios, IFC4x3) | Lista filtrable de barrios (código y nombre) con botón por registro que abre la descarga de «Edificaciones y construcciones con MDT por BARRIOS en formato IFC4x3». |
| Lista de descargas 2 (distritos, Multipatch) | Lista de distritos con botón por registro: «Edificaciones y construcciones por DISTRITOS en formato Multipatch». |
| Lista de descargas 3 (barrios, Multipatch) | Lista de barrios con botón por registro: «Edificaciones y construcciones con MDT por BARRIOS en formato Multipatch». |
| Lista de descargas 4 (manzanas, Multipatch) | Lista de manzanas con botón por registro: «Edificaciones y construcciones por MANZANAS en formato Multipatch». |
| Lista de descargas 5 (manzanas, OBJ) | Lista de manzanas con botón por registro: «Edificaciones y construcciones por MANZANAS en formato OBJ». |

Cada botón toma la URL de descarga de un campo del registro (`URL_IFC`,
`URL_DIS`, `URL_MULTI`, `URL_MULTIP`, `URL_OBJ`).

---

## 3. Tabla comparativa: herramientas de los visores frente a `ext/`

La columna **Estado** resume si hay extensión que cubra la herramienta:
**Cubierta**, **Parcial**, **Falta** o **Nativo / No aplica** (en cuyo caso no es
un hueco para `ext/`). El bloque agrupa las herramientas por temática.

| Bloque | Herramienta | Visor | En `ext/` | Estado | Notas / qué falta |
|---|---|---|---|---|---|
| Marco | Zoom, paneo y navegación | 2D y 3D | Nativo de la API | Nativo | — |
| Marco | Botón Inicio / extensión inicial | 2D y 3D | Nativo de la API | Nativo | — |
| Marco | Pantalla completa | 2D y 3D | Nativo de la API | Nativo | — |
| Marco | Brújula / rotación | 2D (dial) y 3D (compás) | `controlRotate` | Parcial | El dial 2D está cubierto; el compás 3D es el nativo. |
| Marco | Mi ubicación | 2D | `controlLocation` | Cubierta | — |
| Marco | Barra de escala | 2D | Nativo (`ScaleLine`) + `mapInfo` | Cubierta | El visor 3D de referencia no muestra barra de escala. |
| Marco | Coordenadas del puntero y selector de SRS | 2D | `mapInfo` | Cubierta | Incluye edición de escala/zoom. |
| Marco | Cambiar escala (escala numérica editable) | 2D | `mapInfo` | Cubierta | — |
| Marco | Historial de extensiones (extensión anterior/siguiente) | 2D | — | Falta | Control pequeño de navegación por el historial. |
| Marco | Vista general / mapa de situación (ventana flotante) | 2D; 3D (solo Modelo vectorial) | Nativo (`OverviewMap`) | Parcial | La API lo tiene; no hay plugin en `ext/` con ventana flotante. |
| Marco | Atribución y créditos | 2D y 3D | `attribution` | Cubierta | — |
| Marco | Cambio 2D/3D y enlace entre visores | 2D («Visor Geoportal 3D») y 3D (enlaces al geoportal 2D) | `cambioImpl` | Parcial | `cambioImpl` cubre el cambio dentro del mismo visor; el salto a otro visor por URL no tiene plugin. |
| Marco | Menú lateral de páginas y navegador de vistas (2024/2019) | 3D | — | Falta | Se puede orquestar con `supraplugin`/`storymap`, pero no hay componente de navegación entre páginas. |
| Marco | Ventana modal de portada y ayuda con contenido incrustado | 3D | `modal` | Parcial | `modal` aporta el contenedor; falta el cargador de contenido y la portada/ayuda. |
| Marco | Carrusel de ayuda paso a paso | 3D | `storymap` | Parcial | Los pasos se pueden montar con `storymap`; no hay widget de ayuda específico. |
| Marco | Barra/banda agrupada de herramientas | 2D (grupo «Herramientas») y 3D (controladores) | `supraplugin`, `areaControls` | Cubierta | Infraestructura para agrupar plugins. |
| Búsqueda y consulta | Buscador / geocodificador con sugerencias | 2D («Buscador BDC») y 3D (una por página) | — | Falta | Plugin de búsqueda y geocodificación (viales y NDP del Ayuntamiento; el visor 3D declara además un geocodificador de POIs sin asignar a los buscadores). |
| Búsqueda y consulta | Información del punto / popups al clic | 2D y 3D | `information` + popups de la API | Cubierta | El 2D enlaza además fichas de detalle externas desde el popup. |
| Búsqueda y consulta | Consulta espacial (extensión actual o área dibujada, resultado como capa) | 2D | — | Falta | Requiere dibujo de área, consulta a capas consultables y capa de resultado. |
| Búsqueda y consulta | Extraer datos del mapa (por capa y ámbito, con formato de salida) | 2D | — | Falta | Límite de 1000 geometrías por servicio y salida en distintos formatos. |
| Búsqueda y consulta | Descargas por ámbito dibujado | 2D | — | Falta | Dibujar área, consultar descargas disponibles y resaltar la geometría. |
| Búsqueda y consulta | Centro de descargas 3D con listas y descarga por registro | 3D | — | Falta | Cinco listas de edificaciones (distritos, barrios y manzanas; IFC4x3, Multipatch y OBJ) con URL por campo. |
| Búsqueda y consulta | Filtro temporal (Time Slider) | 2D | — | Falta | Reproducción temporal con autoplay. |
| Capas | Galería de mapas base | 2D y 3D | `selectorCapas` (`miPlugin_baseLayer`) | Cubierta | — |
| Capas | Árbol de capas: visibilidad, opacidad, renombrar, orden, grupos, zoom a capa, eliminar | 2D («Contenido») y 3D («Capas del mapa») | `selectorCapas` (`miPlugin_layerSwitcher`) | Cubierta | — |
| Capas | Leyenda de capas | 2D y 3D (Descargas) | `leyenda` | Cubierta | — |
| Capas | Tabla de atributos sincronizada con el mapa | 2D y 3D (levantamientos) | `selectorCapas` (tabla) + `alphanumericLayer` | Parcial | Falta exportación CSV, filtros por expresión y registros relacionados de la tabla 2D. |
| Capas | Ficha de capa, descripción y metadatos XML | 2D («Contenido») | `selectorCapas` (ficha/editor) | Parcial | Falta el visor de metadatos/XML y la descripción del servicio. |
| Capas | Conmutador de popups y etiquetas por capa; imprimir extensión/CSV desde la capa | 2D («Contenido») | — | Falta | Ampliación del selector de capas. |
| Capas | Añadir datos por URL, catálogo o archivo | 2D («Añadir datos») | `catalogo` + plugins de formatos | Parcial | `catalogo` cubre URL, catálogos y ficheros tabulares; falta búsqueda en catálogo remoto y algún formato de archivo. |
| Capas | Carga de escenas 3D (realista, vectorial, nubes, imágenes, levantamientos, BIM, descargas) | 3D | `cambioImpl` + `copcLayer`, `ifcLayer`, `glbLayer`, `imageLayer`, `layergroup_cesium` | Parcial | No hay lector de escenas web genéricas; cada tipo se monta con su capa/plugin. |
| Medición y análisis | Medición de distancia y área | 2D (Measurement) y 3D (Medición M3DR/M3DV/NP/Imágenes) | — | Falta | Unidades métricas (m, m²). |
| Medición y análisis | Caja de herramientas 3D: sol y sombras | 3D (5 páginas) | — | Falta | Fecha, hora, animación y sombras. |
| Medición y análisis | Caja de herramientas 3D: tiempo/atmosfera | 3D (5 páginas) | — | Falta | Sol, nubes, lluvia, nieve y niebla. |
| Medición y análisis | Caja de herramientas 3D: sombras proyectadas | 3D (5 páginas) | — | Falta | Análisis por umbral con fecha. |
| Medición y análisis | Caja de herramientas 3D: línea de visión | 3D (5 páginas) | — | Falta | — |
| Medición y análisis | Caja de herramientas 3D: sección/corte (slice) | 3D (5 páginas) | — | Falta | — |
| Medición y análisis | Controlador de vuelo 3D (ROTATE, PATH, ROUTE) | 3D (5 páginas) | — | Falta | `vueloFotogrametrico` no es equivalente: importa y planifica vuelos fotogramétricos. |
| Medición y análisis | Perfil de elevación con estadísticas | 3D (Levantamientos) | — | Falta | Exportación, ejes, leyenda, elevaciones y pendientes máximas/medias. |
| Datos y estadística | Gráfico estadístico de capa | 3D (Levantamientos) | `graphic` | Cubierta | — |
| Datos y estadística | Tarjetas KPI | 3D (Resumen arbolado) | `dashboard` | Cubierta | — |
| Datos y estadística | Tabla de datos con selección y resaltado en el mapa | 3D (Levantamientos) | `selectorCapas` (tabla) / `alphanumericLayer` | Parcial | Cubre capas del mapa y datos tabulares; falta la tabla vinculada a una escena 3D con selección 3D. |
| Datos y estadística | Mapa 2D incrustado en una página 3D (TÚNELES) | 3D | `dashboard` | Parcial | `dashboard` admite varios visualizadores interconectados; no hay plugin de mapa incrustado. |
| Datos y estadística | Explorador de edificios BIM | 3D (Modelos BIM) | — | Falta | `ifcLayer`/`glbLayer` cargan modelos, no el explorador/filtro de edificios. |
| Visores temáticos 3D | Visor de imágenes orientadas (galería, huellas, foco, navegación, popup, captura, descarga) | 3D (Imágenes orientadas) | — | Falta | `imageLayer` sirve para colocar una imagen orientada suelta; falta el visor de la colección y sus herramientas. |
| Visores temáticos 3D | Visor de nubes de puntos | 3D (Nubes de puntos) | `copcLayer` | Parcial | `copcLayer` cubre COPC; la página de referencia usa un servicio de nube de puntos. |
| Visores temáticos 3D | Visor de modelos BIM | 3D (Modelos BIM) | `ifcLayer`, `glbLayer` | Parcial | Carga IFC/GLB/glTF; sin explorador de edificios. |
| Publicación | Imprimir (PDF A4 horizontal por servicio de impresión) | 2D | — | Falta | — |
| Publicación | Compartir (redes, correo, insertar en web) | 2D | — | Falta | — |
| Publicación | Comparador de mapas | 2D (enlace `clave=CDIN`) | `comparacionVistas` | Cubierta | — |
| Publicación | Enlaces a visor urbanístico, normativa, ayuda, gemelo digital e informes de distancia | 2D | — | No aplica | Son enlaces de la aplicación, no herramientas cartográficas. |
| Publicación | Cabecera, pie legal, portada y ayuda | 2D y 3D | — (`modal` para diálogos) | No aplica | Maquetación de la aplicación; `modal` puede alojar portada y ayuda. |

---

## 4. Resumen: qué hay y qué falta por hacer

### 4.1. Extensiones existentes que ya cubren herramientas de los visores

- **Gestión de capas**: `selectorCapas` (`miPlugin_baseLayer` y `miPlugin_layerSwitcher`), `leyenda`.
- **Controles y lectura**: `controlLocation`, `controlRotate`, `attribution`, `mapInfo`, `areaControls`.
- **Cambio de implementación y comparación**: `cambioImpl`, `comparacionVistas`.
- **Consulta de datos**: `information`, `catalogo`, `alphanumericLayer`, `geoprocesos` (análisis vectorial/ráster, no consulta a servicios).
- **Estadística y paneles**: `graphic`, `dashboard`, `modal`, `storymap`, `supraplugin`.
- **Formatos y visores 3D**: `copcLayer`, `ifcLayer`, `glbLayer`, `imageLayer`, `layergroup_cesium`, `quicklayers_cesium`, `getWMC_cesium`.
- **Otros**: `estereoscopia`, `vueloFotogrametrico`, `CalidadAireMadridTiempoReal`, `FiltroCapasPuntosHistoricos`, `ineLayer`, `madridOpenDataLayer`, `bboxFeatures`, `joinLayer`, `bigqueryLayer` y los plugins de teselas/ráster/vectoriales.

### 4.2. Herramientas que faltan (plugins nuevos o ampliaciones)

Ordenadas por bloques para poder abordarlas de una en una:

1. **Buscador y geocodificación** (`Search`): cuadro de búsqueda con sugerencias,
   resultados en panel y ficha al seleccionar; reutilizable en 2D y 3D.
2. **Medición 2D/3D** (`Measurement`): distancia y área con unidades métricas.
3. **Caja de herramientas 3D** (familia de plugins o plugin con pestañas):
   sol/sombras (daylight), tiempo/atmosfera (weather), sombras proyectadas
   (shadowcast), línea de visión (line of sight) y sección/corte (slice).
4. **Controlador de vuelo 3D** (`fly-controller`): ROTATE, PATH y ROUTE.
5. **Perfil de elevación**: perfil sobre el terreno con exportación y
   estadísticas de elevación y pendiente.
6. **Familia de consulta y descarga de datos**:
   - consulta espacial por extensión/área con resultado como capa (`QuerySpatial`);
   - extracción de datos a fichero por capa y ámbito (`ExtractData`);
   - descargas por ámbito dibujado (`DescargasIDE`);
   - centro de descargas 3D con listas y URL por registro (`Descargas`).
7. **Time Slider** temporal.
8. **Imprimir y compartir** (`Print`, `Share`).
9. **Visor de imágenes orientadas** (galería, huellas, foco, navegación,
   ventanas emergentes, captura y descarga de imágenes).
10. **Explorador de edificios BIM** (filtro y zoom por edificio sobre modelos IFC/GLB).
11. **Navegación entre páginas y vistas** (menú de páginas y navegador 2024/2019)
    y ayuda guiada paso a paso; se puede montar sobre `supraplugin`, `storymap` y
    `modal`, pero conviene un componente reutilizable.
12. **Ampliaciones de `selectorCapas`**: conmutador de popups y etiquetas por capa,
    visor de metadatos/XML de la capa, exportación CSV y filtros de la tabla de
    atributos, y ventana de vista general flotante (si no se deja solo el control
    nativo).
13. **Historial de extensiones** (anterior/siguiente) para el 2D.

### 4.3. Criterio para las próximas extensiones

- Las herramientas de **medición**, **caja 3D**, **vuelo**, **perfil de elevación**,
  **buscador**, **consulta/descarga** y **visores temáticos** no tienen equivalente
  en `ext/`: son los huecos reales.
- Las herramientas que aparecen como **Parciales** no necesitan un plugin nuevo de
  cero: se amplían las extensiones existentes (`selectorCapas`, `catalogo`, `modal`,
  `storymap`, `dashboard`, `copcLayer`, `ifcLayer`, `glbLayer`, `imageLayer`).
- Aunque una herramienta ya exista como **plugin en la API-IDEE**, también se hace
  desde `ext/` (apartado 5.3), con plugin propio y contrato de estado.
- Todo plugin nuevo debe implementar `getState()`/`setState(state, map)` y guardar
  identificadores estables (`legend`/`name`), no `idLayer`, para sobrevivir al
  cambio 2D/3D (`cambioImpl`).

---

## 5. Lista de plugins para el visualizador base (casillas)

> Ir cambiando `[ ]` por `[x]` a medida que se incorporen al visualizador base.
> Las líneas marcadas **(nuevo)** son huecos sin extensión en `ext/` que hay que
> crear antes de poder marcarlas. El bloque 5.3 recoge las extensiones que ya
> existen en la API-IDEE y que también se van a hacer desde `ext/`.

### 5.1. Extensión existente en `ext/` (marcar al añadirla)

Base y controles:

- [ ] `pluginBase` — plugin base semilla
- [ ] `supraplugin` — infraestructura de barra/ítems agrupados
- [ ] `areaControls` — banda de controles
- [ ] `cambioImpl` — cambio de implementación 2D/3D
- [ ] `comparacionVistas` — comparador de vistas 2D/3D sincronizado
- [ ] `mapInfo` — escala, zoom, coordenadas y selector de SRS
- [ ] `controlLocation` — botón «Mi ubicación»
- [ ] `controlRotate` — dial de rotación (brújula)
- [ ] `attribution` — atribución y créditos
- [ ] `upgradeLibs` — actualizador de librerías
- [ ] `georrefTeselas` — georreferenciador de teselas

Capas y gestión de capas:

- [ ] `selectorCapas` — galería de mapas base (`miPlugin_baseLayer`) y árbol de capas (`miPlugin_layerSwitcher`)
- [ ] `leyenda` — leyenda de capas
- [ ] `catalogo` — catálogo de capas y alta por URL/ficheros
- [ ] `information` — información del punto (identify/popups)
- [ ] `alphanumericLayer` — capas alfanuméricas
- [ ] `joinLayer` — unión de capas
- [ ] `bboxFeatures` — objetos geográficos por BBOX/páginas
- [ ] `ineLayer` — datos del INE
- [ ] `madridOpenDataLayer` — datos abiertos del Ayuntamiento de Madrid
- [ ] `CalidadAireMadridTiempoReal` — calidad del aire en tiempo real
- [ ] `FiltroCapasPuntosHistoricos` — filtro de puntos históricos
- [ ] `controlClampToGroundLayers` — proyección de geometrías sobre el terreno

Formatos de capa:

- [ ] `MVTLayer` — teselas vectoriales MVT
- [ ] `maplibreLayer` — MapLibre
- [ ] `pmtilesLayer` — PMTiles
- [ ] `mbtilesLayer` — MBTiles
- [ ] `flatgeobufLayer` — FlatGeobuf
- [ ] `geoparquetLayer` — GeoParquet
- [ ] `geotiffLayer` — GeoTIFF
- [ ] `bigqueryLayer` — BigQuery
- [ ] `copcLayer` — nubes de puntos COPC (3D) y huella (2D)
- [ ] `ifcLayer` — IFC/BIM
- [ ] `glbLayer` — glTF/GLB no georreferenciados
- [ ] `imageLayer` — imágenes no georreferenciadas
- [ ] `getWMC_cesium` — carga de servicios WMC (Web Map Context) en 3D
- [ ] `quicklayers_cesium` — capas rápidas en 3D
- [ ] `layergroup_cesium` — grupos de capas en 3D (no modificar salvo encargo)

Estadística, análisis y paneles:

- [ ] `graphic` — gráficas estadísticas
- [ ] `dashboard` — cuadros de mandos
- [ ] `geoprocesos` — geoprocesos vectoriales y ráster
- [ ] `estereoscopia` — vista estéreo
- [ ] `vueloFotogrametrico` — vuelo fotogramétrico
- [ ] `modal` — ventanas modales
- [ ] `storymap` — recorrido de pasos

Plantillas de referencia (no se añaden al visualizador, sin casilla):

- `plantilla_plugin` — plantilla de plugin
- `plantilla_supraplugin` — plantilla de ítem de supraplugin

### 5.2. Herramientas nuevas por crear (marcar al implementarlas)

Búsqueda y consulta:

- [ ] **(nuevo)** Buscador / geocodificador con sugerencias (`Search`, viales y NDP) — ver 5.3: `locator`, `locatorscn`
- [ ] **(nuevo)** Consulta espacial por extensión o área dibujada (`QuerySpatial`)
- [ ] **(nuevo)** Extraer datos del mapa por capa y ámbito (`ExtractData`)
- [ ] **(nuevo)** Descargas por ámbito dibujado (`DescargasIDE`)
- [ ] **(nuevo)** Centro de descargas 3D con listas y URL por registro (`Descargas`)
- [ ] **(nuevo)** Time Slider temporal — ver 5.3: `timeline`

Medición y análisis 3D:

- [ ] **(nuevo)** Medición de distancia y área 2D/3D (`Measurement`) — ver 5.3: `measurebar`
- [ ] **(nuevo)** Caja de herramientas 3D (plugin con pestañas):
  - [ ] Sol y sombras (`daylight`)
  - [ ] Tiempo / atmósfera (`weather`)
  - [ ] Sombras proyectadas (`shadowcast`)
  - [ ] Línea de visión (`lineofsight`)
  - [ ] Sección / corte (`slice`)
- [ ] **(nuevo)** Controlador de vuelo 3D (`fly-controller`: ROTATE, PATH, ROUTE)
- [ ] **(nuevo)** Perfil de elevación con exportación y estadísticas — ver 5.3: `vectorsmanagement`

Visores temáticos y publicación:

- [ ] **(nuevo)** Visor de imágenes orientadas (galería, huellas, foco, navegación, popups, captura y descarga)
- [ ] **(nuevo)** Explorador de edificios BIM (filtro y zoom por edificio sobre IFC/GLB)
- [ ] **(nuevo)** Navegador entre páginas/vistas y ayuda guiada paso a paso — ver 5.3: `help`, `viewmanagement`
- [ ] **(nuevo)** Imprimir por servicio de impresión (PDF A4 horizontal) — ver 5.3: `printviewmanagement`
- [ ] **(nuevo)** Compartir (redes, correo, insertar en web) — ver 5.3: `sharemap` (y `contactlink`)

Ampliaciones de extensiones existentes:

- [ ] **(ampliar `selectorCapas`)** Conmutador de popups y etiquetas por capa
- [ ] **(ampliar `selectorCapas`)** Visor de metadatos/XML del servicio
- [ ] **(ampliar `selectorCapas`)** Exportación CSV y filtros/registros relacionados de la tabla de atributos — ver 5.3: `queryattributes`
- [ ] **(ampliar `selectorCapas`)** Vista general en ventana flotante (si no se usa solo el control nativo `OverviewMap`) — ver 5.3: `overviewmap`
- [ ] **(nuevo)** Historial de extensiones (anterior/siguiente) para el 2D — ver 5.3: `viewmanagement`

### 5.3. Plugins que ya existen en API-IDEE y también hay que hacer desde `ext/`

Plugin de la API-IDEE → plugin propio en `ext/`, con `getState()`/`setState()` y
sin cargar el plugin original de la API. Se indica el equivalente o relación que ya
haya en `ext/`. La casilla se marca cuando la función quede añadida al visualizador
base con una extensión propia de `ext/`.

- [ ] `backimglayer` — selector de capa de fondo con miniaturas (equivalente en `ext/`: `selectorCapas` → `miPlugin_baseLayer`)
- [ ] `basic` — plugin básico para crear otros plugins (equivalente en `ext/`: `pluginBase`)
- [ ] `catalogmanager` — catálogos STAC: alta por URL, colecciones, filtros, huella, TIF y descarga (parcial en `ext/`: `catalogo`)
- [ ] `comparators` — comparadores cortina, «spy eye» y espejo (relacionado con `comparacionVistas`, que compara vistas 2D/3D sincronizadas)
- [ ] `contactlink` — enlaces a sitios, redes sociales y correo institucionales (sin equivalente en `ext/`)
- [ ] `filteredsearch` — filtros sobre capas, consultas guardadas/combinadas y exportación de resultados (sin equivalente en `ext/`)
- [ ] `help` — ayuda de cada herramienta en HTML y PDF (sin equivalente en `ext/`; base para la ayuda guiada de 5.2)
- [ ] `incicarto` — notificación de incidencias sobre la cartografía (sin equivalente en `ext/`)
- [ ] `infocoordinates` — coordenadas de un clic: geográficas y proyectadas, ETRS89/WGS84/REGCAN95, decimal/GGMMSS y añadir EPSG (parcial en `ext/`: `mapInfo`)
- [ ] `information` — información GetFeatureInfo (equivalente en `ext/`: `information`)
- [ ] `layerswitcher` — listado y gestión de capas y alta de servicios por listado o URL (parcial en `ext/`: `selectorCapas` + `catalogo`)
- [ ] `locator` — geocodificador directo e inverso, catastro, referencia catastral, búsqueda por polígono/parcela y coordenadas (sin equivalente en `ext/`; cubre el buscador de 5.2)
- [ ] `locatorscn` — geocodificador Pelias directo e inverso (sin equivalente en `ext/`; cubre el buscador de 5.2)
- [ ] `magnify` — lupa/zoom sobre una o varias capas (sin equivalente en `ext/`)
- [ ] `mapfooter` — pie de página HTML configurable con estilos (sin equivalente en `ext/`)
- [ ] `mapheader` — cabecera de página HTML configurable (sin equivalente en `ext/`)
- [ ] `maxextzoom` — botón a la extensión y posición original del mapa base (sin equivalente en `ext/`; control nativo `HomeButton`/`ZoomToExtent`)
- [ ] `measurebar` — medición de distancias y áreas, trazado a mano alzada con Shift (sin equivalente en `ext/`; cubre la medición de 5.2)
- [ ] `modal` — ventana modal de información y manual de uso (equivalente en `ext/`: `modal`)
- [ ] `mousesrs` — coordenadas del puntero en el SRS elegido, con alta de EPSG (parcial en `ext/`: `mapInfo`)
- [ ] `overviewmap` — vista general en panel (parcial en `ext/`: control nativo `OverviewMap`; pendiente la ventana flotante de 5.2)
- [ ] `printviewmanagement` — impresión con plantilla, imagen de cliente, capas precargadas, WLD y DPI (sin equivalente en `ext/`; cubre la impresión de 5.2)
- [ ] `queryattributes` — tabla de atributos con filtros por extensión/polígono, columnas configurables, refresco al desplazar y exportación (parcial en `ext/`: `selectorCapas` tabla + `alphanumericLayer`)
- [ ] `rastermanagement` — edición de estilos de capas ráster GeoTIFF (parcial en `ext/`: `geoprocesos` + `geotiffLayer`)
- [ ] `selectionzoom` — elección del área geográfica de la capa de fondo con vistas predefinidas (sin equivalente en `ext/`)
- [ ] `sharemap` — copiar la URL del mapa con todas las capas cargadas (sin equivalente en `ext/`; cubre «Compartir» de 5.2)
- [ ] `stereoscopic` — vista 3D por anaglifos y orbitación 3D (equivalente en `ext/`: `estereoscopia`)
- [ ] `storymap` — historia en carrusel por pasos (equivalente en `ext/`: `storymap`)
- [ ] `stylemanager` — simbología vectorial: simple, coropletas, proporcionales, categorías, estadísticos, cluster y mapas de calor (sin equivalente en `ext/`)
- [ ] `timeline` — línea del tiempo simple, relativa y absoluta (sin equivalente en `ext/`; cubre el Time Slider de 5.2)
- [ ] `vectorsmanagement` — dibujo y edición de geometrías, perfiles topográficos, áreas de influencia y descarga (parcial en `ext/`: `geoprocesos`; cubre el perfil de elevación de 5.2)
- [ ] `viewmanagement` — vistas: centrar vistas, zoom por caja, historial de vistas visitadas y zoom a vista (sin equivalente en `ext/`; cubre el historial de 5.2)
- [ ] `wfstcontrols` — edición WFST: dibujar, modificar, eliminar, editar atributos y guardar cambios (sin equivalente en `ext/`)
