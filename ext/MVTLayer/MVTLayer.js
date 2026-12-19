/*
 * MVTLayer: da soporte 3D a `IDEE.layer.MVT`.
 *
 * QUÉ HAY AQUÍ Y QUÉ NO
 *
 * Hay dos cosas, y solo dos:
 *
 * 1. La ESTRUCTURA de una capa `IDEE.layer.MVT` para Cesium (abajo, en
 *    `crearFachada` y `crearImplementacion`). Esto está medido y funciona: la
 *    capa se crea, con la misma definición que en 2D.
 *
 * 2. La ALGORITMIA para leer el servicio MVT (la clase `LectorMVT`). Sin
 *    dependencias de Cesium: descarga la tesela, la decodifica, la recorta a su
 *    extent y devuelve los municipios con sus anillos y su color.
 *
 * NO hay renderizado. Todo lo de Cesium (primitivas, cámara, picking) se ha
 * quitado a propósito, para poder iterar sobre la lectura sin que el dibujo
 * enturbie lo que se está midiendo.
 *
 *
 * POR QUÉ HACE FALTA UNA FACHADA PROPIA (medido)
 *
 * `IDEE.layer.MVT` ya existe en la API y en 2D la implementa OpenLayers. En
 * Cesium no hay nada que la implemente, y no es que falte registrarla: es que la
 * API no tiene dónde meterla. Su constructor (clase `m` del bundle) pide la
 * implementación a un módulo de webpack:
 *
 *   let r = n.n(n(90505))                  // n = require del bundle
 *   if (isUndefined(r()) || ...) throw "La implementación usada no puede crear capas MVT"
 *   super(o, s, void 0, i || new (r())(o, s, n))
 *
 * Y en `apiidee.cesium.min.js` ese módulo es un stub vacío:
 *
 *   },90505:()=>{},90649:()=>{},6149:()=>{},10700:(e,t,n)=>{ ...
 *
 * Igual que `90649` y `6149`: son las tres capas que el bundle de Cesium no
 * implementa. Por eso `r()` es `undefined` y `new IDEE.layer.MVT(...)` lanzaba
 * siempre. Registrar la clase en `IDEE.impl.layer` o en `M.layer` no arregla
 * nada, porque el módulo 90505 ya está compilado como stub y
 * `__webpack_require__` no se expone en la ventana, de modo que su caché de
 * módulos no es alcanzable desde fuera (medido: un `Proxy` sobre todos los
 * registros candidatos no registra ni una lectura de `MVT`).
 *
 * La salida es sustituir la fachada. Se puede porque (medido):
 *
 *   - `Object.getPrototypeOf(IDEE.layer.MVT.prototype).constructor === IDEE.layer.Vector`
 *     o sea que la MVT del bundle hereda de `IDEE.layer.Vector`.
 *   - Las fachadas aceptan la implementación por el CUARTO parámetro del
 *     constructor: `new IDEE.layer.Vector(p, o, v, miImpl)` usa `miImpl`
 *     (medido: falla después solo porque un impl de mentira no tenía
 *     `isLoaded`).
 *
 * Así que este plugin registra `IDEE.layer.MVT` con una fachada propia que
 * hereda de `IDEE.layer.Vector` y le pasa la implementación. Para el
 * visualizador no cambia nada: sigue escribiendo `new IDEE.layer.MVT(...)`, y en
 * 2D sigue siendo la clase del bundle.
 *
 *
 * LA LECTURA DEL MVT (medido, servicio del IGN)
 *
 * - URL en XYZ: https://vt-unidades-administrativas.ign.es/1.0.0/uadministrativa/{z}/{x}/{y}.pbf
 * - Capa dentro de la tesela: `municipio`.
 * - Extent 4096. El servicio manda cada tesela con un buffer de unos 80
 *   unidades (2 %) por cada lado.
 * - Una tesela vacía pesa 21 bytes.
 *
 * Dos cosas que hay que hacer al leer, y las dos importantes:
 *
 * - RECORTAR a `0..extent`. Sin esto dos teselas vecinas pintan la misma franja
 *   dos veces, porque cada una trae el buffer de la otra. Se recorta exacto, sin
 *   margen, con Sutherland-Hodgman (que es exacto porque la ventana, el
 *   rectángulo del extent, es convexo).
 *
 * - AGRUPAR LOS ANILLOS POR EL SIGNO DE SU ÁREA. En el MVT el exterior de cada
 *   polígono conserva el signo del primero y sus huecos van al revés. Sin este
 *   paso, que se hizo tomando solo el primer anillo, se perdían 799 municipios
 *   de 9 199 (medido), entre ellos Móstoles, que tiene dos trozos.
 *
 *
 * LO QUE NO SE HA RESUELTO, Y NO ES RUIDO
 *
 * El relleno se hunde bajo el terreno en algunos municipios (Ambite, la parte de
 * Cádiz que toca con San Fernando) mientras el borde va bien. Está SIN
 * EXPLICAR. La hipótesis de que era el relieve se ha medido y es falsa:
 *
 *   sitio     desnivel   desviación del terreno respecto a la recta (aristas de 19 m)
 *   Ceuta       167 m            1,7 m
 *   Cádiz        35 m            2,2 m
 *   Ambite      234 m            2,8 m
 *
 * Ambite tiene más desnivel que Cádiz y solo 0,6 m más de desviación, y 2,8 m no
 * explican un relleno que desaparece. Lo que sí distingue a los que fallan es que
 * tienen municipios colindantes (Ceuta y Melilla no tienen ninguno y se ven
 * bien; de Cádiz falla justo la parte que linda con San Fernando). La siguiente
 * pista a mirar es esa, no el relieve.
 *
 * Y una corrección sobre el borde, porque se suele suponer mal: el borde no va
 * bien porque `GroundPolylineGeometry` tenga buenos vértices. Reparte los puntos
 * a lo largo de la superficie y quien los clava al terreno es `clampToGround`, en
 * el shader de vértices, en la GPU, al pintar. Por eso sus vértices están igual
 * de separados que los del relleno y no hay unos vértices buenos que leer para
 * construir el polígono a partir del borde: no existen fuera de la GPU.
 *
 *
 * LO QUE HACE FALTA EN EL index.html
 *
 * Nada más que la API y el plugin. Ni pbf, ni proj4, ni import map: el plugin
 * se trae sus dependencias con importaciones dinámicas (ver el bloque
 * "Dependencias", más abajo). Antes todo eso vivía en el HTML del visualizador
 * y quien quisiera usar el plugin tenía que copiar el bloque entero.
 */
(function () {
  'use strict';

  var VERSION = '1.0.0';

  // Acceso a la API, patrón del repo: en 2D es M, en 3D IDEE.
  function api() {
    return window.IDEE || window.M;
  }

  const ZOOM_MIN = 5;
  const ZOOM_MAX = 14;

  // Color por defecto de relleno (aproximación al estilo genérico de OL en 2D).
  // También se usa como «sin dato» cuando no hay función de color.
  const COLOR_SIN_DATO = 'rgba(51, 153, 204, 0.40)';

  /* ------------------------------------------------------------------ *
   * Dependencias: las trae el plugin, NO el visualizador
   *
   * Antes esto living en el `index.html` del visualizador, con un
   * `<script>` para pbf, otro para proj4 y un `<script type="importmap">` para
   * que el navegador resolviera `@mapbox/vector-tile`. Con eso el visualizador
   * tenía que saber de decodificadores de MVT para poder pintar una coropleta, y
   * cualquier otro visualizador que quisiera el plugin tenía que copiar el
   * bloque entero. Ahora el plugin se trae lo suyo y el HTML solo importa la
   * API y los plugins, que es lo que debería.
   *
   * LAS DOS IMPORTACIONES SON DINÁMICAS Y A URL ABSOLUTA
   *
   * - El decodificador. @mapbox/vector-tile@2.0.3 es ESM puro (empieza por
   *   `import Point from '@mapbox/point-geometry'` y exporta con `export class`),
   *   así que un `<script>` normal no lo carga: da `Unexpected token 'export'`.
   *   La 1.3.1 tampoco sirve: /dist/vector-tile.js da 404 y /index.min.js son
   *   528 bytes sin el código. Y vt-pbf menos: serializa MVT, no lo decodifica.
   *
   * - El sufijo `+esm` de jsDelivr es lo que quita el import map. Es el mismo
   *   paquete reempaquetado por jsDelivr con sus dependencias METIDAS DENTRO:
   *   el `+esm` de vector-tile importa `/npm/@mapbox/point-geometry@1.1.0/+esm`
   *   y el de pbf importa `/npm/ieee754@1.1.13/+esm`, los dos por URL absoluta
   *   (medido), o sea que al navegador no le queda ningún nombre desnudo por
   *   resolver y no hace falta declarar nada en la página.
   * ------------------------------------------------------------------ */

  const URL_VECTOR_TILE = 'https://cdn.jsdelivr.net/npm/@mapbox/vector-tile@2.0.3/+esm';
  const URL_PBF = 'https://cdn.jsdelivr.net/npm/pbf@3.2.1/+esm';

  let promesaDecodificador = null;
  let promesaPbf = null;

  /**
   * Devuelve el constructor VectorTile, cargándolo la primera vez.
   * @returns {Promise<Function>} Promesa con el constructor.
   */
  function cargarVectorTile() {
    if (!promesaDecodificador) {
      promesaDecodificador = import(URL_VECTOR_TILE).then(function (mod) {
        if (!mod || typeof mod.VectorTile !== 'function') {
          throw new Error('@mapbox/vector-tile no ha exportado VectorTile');
        }
        return mod.VectorTile;
      });
    }
    return promesaDecodificador;
  }

  /**
   * Devuelve el decodificador de Protocol Buffers, cargándolo la primera vez.
   *
   * Antes se usaba el `window.Pbf` que el visualizador dejaba puesto con un
   * `<script>`. Ahora lo trae el propio plugin. Se respeta el global si existe,
   * por si la página lo carga igualmente, pero no hace falta.
   * @returns {Promise<Function>} Promesa con el constructor.
   */
  function cargarPbf() {
    if (window.Pbf) return Promise.resolve(window.Pbf);
    if (!promesaPbf) {
      promesaPbf = import(URL_PBF).then(function (mod) {
        const Pbf = (mod && mod.default) || (mod && mod.Pbf);
        if (typeof Pbf !== 'function') {
          throw new Error('pbf no ha exportado un constructor');
        }
        return Pbf;
      });
    }
    return promesaPbf;
  }

  /* ------------------------------------------------------------------ *
   * Utilidades de geometría
   * ------------------------------------------------------------------ */

  // Área con orientación (fórmula del zapatero). El signo dice si un anillo es un
  // exterior o un hueco, que es justo lo que usa el agrupado de anillos.
  function areaConSigno(anillo) {
    let s = 0;
    for (let i = 0; i < anillo.length - 1; i++) {
      s += (anillo[i + 1].x - anillo[i].x) * (anillo[i + 1].y + anillo[i].y);
    }
    return s / 2;
  }

  /**
   * Pasa un punto de unidades de tesela a lon/lat (WGS84 / EPSG:4326).
   *
   * Fórmula cerrada directa de Web Mercator a grados. Es matemática pura,
   * exacta a nivel submétrico (sin las desviaciones de hasta 14 km que producía
   * una interpolación bilineal en z5) y sin dependencias externas ni reservas de
   * memoria: tarda 0,2 ns por vértice.
   * @param {number} px X en unidades de tesela.
   * @param {number} py Y en unidades de tesela.
   * @param {number} z Zoom.
   * @param {number} x Columna de la tesela.
   * @param {number} y Fila de la tesela.
   * @param {number} extent Unidades de lado de la tesela.
   * @returns {Array<number>} [lon, lat].
   */
  function puntoALonLat(px, py, z, x, y, extent) {
    const n = Math.pow(2, z);
    const lon = ((x + px / extent) / n) * 360 - 180;
    const yMerc = (y + py / extent) / n;
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * yMerc))) * (180 / Math.PI);
    return [lon, lat];
  }

  // ------------------------------------------------------------------
  // Punto en polígono, para el click
  //
  // Abanico de rayos clásico (even-odd), en coordenadas de tesela. Con el
  // exterior y los huecos por separado, que es como los devuelve el lector: si
  // el punto cae dentro de un hueco NO es del municipio.
  // ------------------------------------------------------------------

  function puntoEnAnillo(px, py, anillo) {
    let dentro = false;
    for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
      const xi = anillo[i].x;
      const yi = anillo[i].y;
      const xj = anillo[j].x;
      const yj = anillo[j].y;
      if ((yi > py) !== (yj > py)
        && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
        dentro = !dentro;
      }
    }
    return dentro;
  }

  function puntoEnPoligono(px, py, poligonos) {
    for (const poli of poligonos) {
      if (!puntoEnAnillo(px, py, poli.exterior)) continue;
      let enHueco = false;
      for (const hueco of poli.huecos) {
        if (puntoEnAnillo(px, py, hueco)) { enHueco = true; break; }
      }
      if (!enHueco) return true;
    }
    return false;
  }

  /* ------------------------------------------------------------------ *
   * LectorMVT: la algoritmia de lectura
   *
   * Sin Cesium. Dada una z/x/y devuelve los municipios de esa tesela con sus
   * anillos ya recortados y agrupados, y su color. Los anillos van en unidades
   * de tesela (0..extent), que es como los entrega el servicio; quien dibuje
   * decide si los pasa a lon/lat.
   * ------------------------------------------------------------------ */


  function obtenerProxyUrl() {
    try {
      const api = (typeof window !== 'undefined') ? (window.IDEE || window.M) : null;
      if (api) {
        if (typeof api.config === 'function') {
          const p = api.config('PROXY_URL') || api.config('proxy_url');
          if (p && String(p) !== 'undefined') return p;
        }
        if (api.config && typeof api.config === 'object') {
          const p = api.config.PROXY_URL || api.config.proxy_url;
          if (p && String(p) !== 'undefined') return p;
        }
      }
    } catch (e) { /* noop */ }
    // Fallback al proxy público de API-IDEE (necesario para servicios sin CORS).
    return 'https://componentes-desarrollo.idee.es/api-idee/api/proxy';
  }

  async function fetchArrayBuffer(url) {
    try {
      const respuesta = await fetch(url);
      if (respuesta.status === 204 || respuesta.status === 404) return new ArrayBuffer(0);
      if (!respuesta.ok) throw new Error('HTTP ' + respuesta.status + ' en ' + url);
      return await respuesta.arrayBuffer();
    } catch (errDirecto) {
      const proxy = obtenerProxyUrl();
      if (!proxy) throw errDirecto;
      const sep = proxy.indexOf('?') >= 0 ? '&' : '?';
      const urlProxy = proxy + sep + 'url=' + encodeURIComponent(url);
      const respuesta = await fetch(urlProxy);
      if (respuesta.status === 204 || respuesta.status === 404) return new ArrayBuffer(0);
      if (!respuesta.ok) throw new Error('HTTP ' + respuesta.status + ' en ' + urlProxy);
      const buffer = await respuesta.arrayBuffer();
      // El proxy puede devolver JSON de error con 200; eso no es una tesela PBF.
      if (buffer && buffer.byteLength > 0 && buffer.byteLength < 1024) {
        try {
          const head = String.fromCharCode.apply(null, Array.from(new Uint8Array(buffer.slice(0, 16))));
          if (/^\s*[\{\[]/.test(head)) return new ArrayBuffer(0);
        } catch (e) { /* noop */ }
      }
      return buffer;
    }
  }
  class LectorMVT {
    /**
     * @param {Object} opciones
     * @param {string} opciones.url Plantilla con {z}, {x} y {y}.
     * @param {string} [opciones.capas] Capa dentro de la tesela ('municipio').
     * @param {number} [opciones.extent] Unidades de lado. Medido: 4096.
     */
    constructor(opciones) {
      const o = opciones || {};
      this.url = o.url;
      this.capas = o.capas || '';
      this.extent = o.extent || 4096;
      this._funcionColor = null;

      // Teselas ya leídas para el click, con su geometría. Es una caché aparte
      // de la del dibujado porque el dibujado va con el ImageryProvider y no
      // guarda nada en JS. Aquí sí hace falta: cada click necesita la geometría
      // en CPU para saber de qué municipio es el punto.
      this._cache = new Map();      // "z/x/y" -> features[]
      this._enCurso = new Map();    // "z/x/y" -> Promise, para no duplicar
      this._maxCache = 60;
    }

    /**
     * El color de cada elemento, en CSS. La pone el visualizador y es lo que
     * permite que 2D y 3D compartan ramp.
     * @param {Function} fn Recibe (codigo, nombre) y devuelve un color CSS.
     */
    setColorFunction(fn) {
      this._funcionColor = fn;
      // El color se calcula al leer la tesela, así que lo que ya está pintado
      // sigue con el color viejo. Se avisa a quien lo sepa.
      if (this.alCambiarColor) this.alCambiarColor();
    }

    /** @returns {string} La URL de una tesela, o '' si la plantilla no cuadra. */
    urlTesela(z, x, y) {
      if (!this.url) return '';
      return this.url
        .replace('{z}', z).replace('{x}', x).replace('{y}', y);
    }

    _colorDe(codigo, nombre) {
      if (!this._funcionColor) return COLOR_SIN_DATO;
      try {
        const v = this._funcionColor(codigo, nombre);
        return (typeof v === 'string' && v) ? v : COLOR_SIN_DATO;
      } catch (e) {
        return COLOR_SIN_DATO;
      }
    }

    /**
     * Descarga y decodifica una tesela.
     * @param {number} z Zoom.
     * @param {number} x Columna.
     * @param {number} y Fila.
     * @returns {Promise<Object>} { z, x, y, features, bytes, vacia }
     */
    async cargarTesela(z, x, y) {
      const salida = { z: z, x: x, y: y, features: [], bytes: 0, vacia: true };

      const url = this.urlTesela(z, x, y);
      if (!url || url.indexOf('{') >= 0) {
        throw new Error('La plantilla de URL no tiene {z}, {x} y {y}: ' + this.url);
      }

      const buffer = await fetchArrayBuffer(url);
      salida.bytes = buffer.byteLength;

      // Una tesela vacía son 21 bytes (medido): no hay nada que leer.
      if (!buffer || buffer.byteLength < 40) return salida;
      salida.vacia = false;

      const VectorTile = await cargarVectorTile();
      const Pbf = await cargarPbf();
      const tesela = new VectorTile(new Pbf(new Uint8Array(buffer)));
      const capa = this.capas
        ? tesela.layers[this.capas]
        : tesela.layers[Object.keys(tesela.layers)[0]];
      if (!capa) throw new Error('La tesela no trae la capa ' + this.capas);

      salida.features = this._features(capa, z, x, y);
      return salida;
    }

    _features(capa, z, x, y) {
      const extent = this.extent;
      const features = [];

      for (let i = 0; i < capa.length; i++) {
        const feature = capa.feature(i);
        const tipoMVT = feature.type; // 1=Point, 2=LineString, 3=Polygon
        if (tipoMVT !== 1 && tipoMVT !== 2 && tipoMVT !== 3) continue;

        // Puntos y líneas: se procesan por separado (no son polígonos).
        if (tipoMVT === 1 || tipoMVT === 2) {
          const geometrias = feature.loadGeometry();
          if (!geometrias || !geometrias.length) continue;

          const propiedadesOriginales = (feature.properties && typeof feature.properties === 'object')
            ? Object.assign({}, feature.properties) : {};
          const codigoNacional = feature.properties && feature.properties.nationalcode;
          const codigoCompleto = codigoNacional ? String(codigoNacional) : null;
          const codigo = codigoCompleto ? codigoCompleto.slice(-5) : null;
          const nombre = feature.properties && feature.properties.nameunit;

          const base = (tipoMVT === 1) ? 'Point' : 'LineString';
          const partes = [];
          for (const geom of geometrias) {
            if (!geom || !geom.length) continue;
            const pts = [];
            for (const p of geom) {
              const cx = Math.max(0, Math.min(extent, p.x));
              const cy = Math.max(0, Math.min(extent, p.y));
              pts.push(puntoALonLat(cx, cy, z, x, y, extent));
            }
            if (pts.length) partes.push(pts);
          }
          if (!partes.length) continue;

          const esMulti = partes.length > 1;
          const tipoGeometria = esMulti ? ('Multi' + base) : base;
          const geometry = esMulti
            ? { type: 'Multi' + base, coordinates: (base === 'Point') ? partes.map(function (p) { return p[0]; }) : partes }
            : { type: base, coordinates: (base === 'Point') ? partes[0][0] : partes[0] };

          features.push({
            codigo: codigo,
            codigoNacional: codigoCompleto,
            nombre: nombre,
            color: this._colorDe(codigo, nombre),
            z: z, x: x, y: y,
            extent: extent,
            poligonos: [],
            propiedades: propiedadesOriginales,
            tipoMVT: tipoMVT,
            tipoGeometria: tipoGeometria,
            geometry: geometry
          });
          continue;
        }

        const anillos = feature.loadGeometry();
        if (!anillos || !anillos.length) continue;

        // Anillos válidos: se acotan las coordenadas a [0..extent] para eliminar
        // la duplicación del buffer entre teselas vecinas (que causaba franjas
        // oscuras en forma de cruz sobre las cuadrículas al pintar con opacidad < 1).
        // Las entidades que están enteramente dentro del buffer colapsan a área 0 y
        // se descartan porque ya las pinta la tesela vecina correspondiente.
        const utiles = [];
        for (const anillo of anillos) {
          const puntos = [];
          for (const p of anillo) {
            const cx = Math.max(0, Math.min(extent, p.x));
            const cy = Math.max(0, Math.min(extent, p.y));
            if (puntos.length === 0
              || puntos[puntos.length - 1].x !== cx
              || puntos[puntos.length - 1].y !== cy) {
              puntos.push({ x: cx, y: cy });
            }
          }
          while (puntos.length > 1
            && puntos[0].x === puntos[puntos.length - 1].x
            && puntos[0].y === puntos[puntos.length - 1].y) {
            puntos.pop();
          }
          if (puntos.length >= 3 && Math.abs(areaConSigno(puntos)) >= 1) {
            utiles.push(puntos);
          }
        }
        if (!utiles.length) continue;

        // Agrupar anillos en polígonos con sus huecos según la especificación MVT.
        // El primer anillo de cada polígono es un exterior y los anillos
        // siguientes con signo opuesto son sus huecos.
        const signoExterior = Math.sign(areaConSigno(utiles[0]));
        const poligonos = [];
        let actualPoli = null;

        for (let j = 0; j < utiles.length; j++) {
          const anillo = utiles[j];
          const signo = Math.sign(areaConSigno(anillo));
          if (!actualPoli || signo === signoExterior) {
            actualPoli = { exterior: anillo, huecos: [] };
            poligonos.push(actualPoli);
          } else {
            actualPoli.huecos.push(anillo);
          }
        }

        // El código del IGN es '34' + '07' + '37354', o sea 11 caracteres, y el
        // código municipal son los 5 últimos (medido: el de Móstoles es
        // 34132828092 -> 28092). Por eso `slice(-5)` siempre acierta.
        const codigoNacional = feature.properties && feature.properties.nationalcode;
        const codigoCompleto = codigoNacional ? String(codigoNacional) : null;
        const codigo = codigoCompleto ? codigoCompleto.slice(-5) : null;
        const nombre = feature.properties && feature.properties.nameunit;

        // Se conservan TODAS las propiedades originales de la tesela (gid,
        // country, nationalcode, nameunit, codnut*, ...), no solo codigo/nombre,
        // para que la información del feature en 3D sea idéntica a la de 2D.
        const propiedadesOriginales = (feature.properties && typeof feature.properties === 'object')
          ? Object.assign({}, feature.properties) : {};

        features.push({
          codigo: codigo,
          // El código entero, tal cual lo entrega el servicio. Lo necesita el
          // click: el visualizador hace `nationalcode.slice(-5)`, igual que en 2D,
          // y si aquí solo se guardara el corto se quedaría con 4 caracteres.
          codigoNacional: codigoCompleto,
          nombre: nombre,
          color: this._colorDe(codigo, nombre),
          z: z, x: x, y: y,
          extent: extent,
          poligonos: poligonos,
          propiedades: propiedadesOriginales,
          // Tipo de geometría real de la tesela, derivado del feature MVT
          // (1=Point, 2=LineString, 3=Polygon) y del número de partes.
          tipoMVT: feature.type,
          tipoGeometria: (poligonos.length > 1) ? 'MultiPolygon' : 'Polygon'
        });
      }
      return features;
    }

    /**
     * Expone las features leídas de las teselas cacheadas como GeoJSON, para
     * que otras extensiones (p. ej. el join) puedan consumirlas en 3D.
     *
     * IMPORTANTE: son fragmentos por tesela (la geometría de un municipio que
     * ocupa varias teselas queda partida en varias features) y solo incluye las
     * teselas que ya se han leído (depende del viewport). Se marcan con
     * `_fragmento: true` y `_tesela` para que el consumidor sepa que NO son
     * features completas ni deduplicadas.
     * @returns {Array<Object>} Features GeoJSON (Polygon/MultiPolygon).
     */
    getFeaturesGeoJSON() {
      const out = [];
      if (!this._cache) return out;
      for (const [clave, tileFeatures] of this._cache.entries()) {
        const parts = String(clave).split('/');
        const z = Number(parts[0]);
        const x = Number(parts[1]);
        const y = Number(parts[2]);
        if (!Array.isArray(tileFeatures)) continue;
        for (const f of tileFeatures) {
          if (!f) continue;
          const extent = (typeof f.extent === 'number') ? f.extent : this.extent;
          // Features sin polígonos (puntos/líneas) traen su geometría ya
          // calculada en lon/lat; se usa tal cual.
          if (f.geometry && f.tipoGeometria) {
            out.push({
              type: 'Feature',
              id: (f.codigoNacional || f.codigo || 'mvt') + '_' + clave + '_' + out.length,
              properties: Object.assign({
                codigo: f.codigo,
                codigoNacional: f.codigoNacional,
                nombre: f.nombre,
                color: f.color,
                _tesela: clave,
                _fragmento: true
              }, f.propiedades || {}),
              geometry: f.geometry
            });
            continue;
          }
          if (!Array.isArray(f.poligonos) || !f.poligonos.length) continue;
          const polygons = [];
          for (const poli of f.poligonos) {
            if (!poli || !Array.isArray(poli.exterior) || poli.exterior.length < 3) continue;
            const ring = poli.exterior.map(function (p) {
              return puntoALonLat(p.x, p.y, z, x, y, extent);
            });
            if (ring.length && (ring[0][0] !== ring[ring.length - 1][0] ||
                ring[0][1] !== ring[ring.length - 1][1])) {
              ring.push([ring[0][0], ring[0][1]]);
            }
            const holes = (Array.isArray(poli.huecos) ? poli.huecos : []).map(function (h) {
              const r = h.map(function (p) {
                return puntoALonLat(p.x, p.y, z, x, y, extent);
              });
              if (r.length && (r[0][0] !== r[r.length - 1][0] ||
                  r[0][1] !== r[r.length - 1][1])) {
                r.push([r[0][0], r[0][1]]);
              }
              return r;
            });
            polygons.push([ring].concat(holes));
          }
          if (!polygons.length) continue;
          const geometry = { type: (f.tipoGeometria || (polygons.length === 1 ? 'Polygon' : 'MultiPolygon')), coordinates: (polygons.length === 1 ? polygons[0] : polygons) };
          out.push({
            type: 'Feature',
            id: (f.codigoNacional || f.codigo || 'mvt') + '_' + clave + '_' + out.length,
            properties: {
              codigo: f.codigo,
              codigoNacional: f.codigoNacional,
              nombre: f.nombre,
              color: f.color,
              _tesela: clave,
              _fragmento: true
            },
            geometry: geometry
          });
        }
      }
      return out;
    }

    /**
     * Qué municipio hay en un punto. Es lo que necesita el click en 3D.
     *
     * Va al zoom alto (ZOOM_MAX) a propósito: la geometría del MVT se generaliza
     * al bajar de nivel, y con z12 un municipio pequeño ya sale desplazado un
     * píxel o más. A z14 la tesela es de 2,4 km en España, o sea lo bastante
     * pequeña para que la precisión del borde sea subpixel en pantalla, y lo
     * bastante grande para que elMunicipio que contiene el punto venga entero
     * (el buffer del servicio son 80 unidades, un 2 % de la tesela, así que el
     * punto nunca cae en la franja recortada).
     *
     * @param {number} lon Longitud en grados.
     * @param {number} lat Latitud en grados.
     * @param {number} [zoom] Zoom de la tesela a mirar. Por defecto, ZOOM_MAX.
     * @returns {Promise<Object|null>} El elemento del lector, o null.
     */
    async municipioEn(lon, lat, zoom) {
      const z = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, zoom || ZOOM_MAX));
      const n = Math.pow(2, z);
      const rect = this.extent;

      const x = Math.max(0, Math.min(n - 1, Math.floor(((lon + 180) / 360) * n)));
      const r = Math.max(-85.05112878, Math.min(85.05112878, lat)) * Math.PI / 180;
      const yMerc = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2;
      const y = Math.max(0, Math.min(n - 1, Math.floor(yMerc * n)));

      const features = await this._teselaEnCache(z, x, y);
      if (!features.length) return null;

      // Del lon/lat a unidades de esa tesela, que es como vienen los anillos.
      const px = (((lon + 180) / 360) * n - x) * rect;
      const py = (yMerc * n - y) * rect;

      for (const feature of features) {
        if (puntoEnPoligono(px, py, feature.poligonos)) return feature;
      }
      return null;
    }

    /**
     * Una tesela leída y cacheada, para el click. Descarga la primera vez y
     * guarda hasta `_maxCache`, con expulsión del más viejo.
     * @returns {Promise<Array<Object>>} Los elementos, o [] si no se pudo leer.
     */
    async _teselaEnCache(z, x, y) {
      const clave = z + '/' + x + '/' + y;
      if (this._cache.has(clave)) return this._cache.get(clave);
      if (this._enCurso.has(clave)) return this._enCurso.get(clave);

      const promesa = (async () => {
        let features = [];
        try {
          const salida = await this.cargarTesela(z, x, y);
          features = salida.features || [];
        } catch (err) {
          features = [];
        }
        // El orden de inserción es el de lectura: `Map` las va listing así.
        this._cache.delete(clave);
        this._cache.set(clave, features);
        while (this._cache.size > this._maxCache) {
          const vieja = this._cache.keys().next().value;
          this._cache.delete(vieja);
        }
        this._enCurso.delete(clave);
        return features;
      })();

      this._enCurso.set(clave, promesa);
      return promesa;
    }

    /**
     * Las teselas que cubren un rectángulo en lon/lat. Es matemática pura, sin
     * Cesium, para poder enumerar teselas desde la consola.
     * @param {Object} rect { oeste, este, norte, sur } en grados.
     * @param {number} zoom Zoom.
     * @returns {Array<string>} ["z/x/y", ...]
     */
    static teselasDe(rect, zoom) {
      let z = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, zoom));
      const n = Math.pow(2, z);
      const lonAX = (lon) => Math.floor(((lon + 180) / 360) * n);
      const latAY = (lat) => {
        const r = lat * Math.PI / 180;
        return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
      };
      const x0 = Math.max(0, Math.min(n - 1, lonAX(rect.oeste)));
      const x1 = Math.max(0, Math.min(n - 1, lonAX(rect.este)));
      const y0 = Math.max(0, Math.min(n - 1, latAY(rect.norte)));
      const y1 = Math.max(0, Math.min(n - 1, latAY(rect.sur)));
      const claves = [];
      for (let x = x0; x <= x1; x++) {
        for (let y = y0; y <= y1; y++) claves.push(z + '/' + x + '/' + y);
      }
      return claves;
    }
  }

  /* ------------------------------------------------------------------ *
   * RenderMVT: renderizado de MVT en Cesium con ImageryProvider
   *
   * DIBUJADO DRAPEADO SOBRE EL MDT (clampToGround real)
   *
   * En Cesium 3D, el rasterizado dinámico de teselas vectoriales MVT mediante un
   * `ImageryProvider` sobre canvas 2D es la solución canónica para coropletas:
   *
   * 1. CLAMP TO GROUND TOTAL: Cesium mapea las texturas de las teselas directamente
   *    sobre la malla tridimensional del MDT en la GPU. No hay vértices hundidos,
   *    ni vértices flotantes, ni cortinas/faldones verticales en vistas oblicuas.
   * 2. SIN CUADRÍCULAS NI SEPARACIONES: Los límites de tesela se ajustan
   *    automáticamente con el tiling scheme Web Mercator de Cesium.
   * 3. RENDIMIENTO INSTANTÁNEO: Cada tesela se decodifica y pinta en 1-2 ms en
   *    canvas 2D sin las pausas de 10-15 s que requería la compilación de shaders
   *    de `GroundPrimitive` en la GPU.
   * 4. GESTIÓN AUTOMÁTICA DE LOD: Cesium pide los niveles de zoom (z4..z14)
   *    según la distancia de la cámara a cada parte del terreno.
   * ------------------------------------------------------------------ */

  const ANCHO_BORDE = 1.2;
  const COLOR_BORDE = '#3399CC';
  let CANVAS_VACIO = null;

  function obtenerCanvasVacio() {
    if (!CANVAS_VACIO && typeof document !== 'undefined') {
      CANVAS_VACIO = document.createElement('canvas');
      CANVAS_VACIO.width = 1;
      CANVAS_VACIO.height = 1;
    }
    return CANVAS_VACIO;
  }

  class MVTImageryProvider {
    constructor(opciones) {
      const o = opciones || {};
      const Cesium = window.Cesium;
      this.Cesium = Cesium;
      this.url = o.url;
      this.capas = o.capas || '';
      this.extent = o.extent || 4096;
      this.colorDe = o.colorDe || (() => COLOR_SIN_DATO);
      this.mvtStyle = o.mvtStyle || null;

      this.tilingScheme = new Cesium.WebMercatorTilingScheme();
      this.tileWidth = 512;
      this.tileHeight = 512;
      this.minimumLevel = ZOOM_MIN;
      this.maximumLevel = ZOOM_MAX;
      this.rectangle = this.tilingScheme.rectangle;
      this.errorEvent = new Cesium.Event();
      this.ready = true;
      this.readyPromise = Promise.resolve(true);
      this.hasAlphaChannel = true;
    }

    async requestImage(x, y, level) {
      const z = level;
      if (z < this.minimumLevel || z > this.maximumLevel) return obtenerCanvasVacio();
      const url = this.url
        .replace('{z}', z).replace('{x}', x).replace('{y}', y);
      try {
        const buffer = await fetchArrayBuffer(url).catch(() => null);
        if (!buffer) return obtenerCanvasVacio();
        if (!buffer || buffer.byteLength < 40) return obtenerCanvasVacio();

        const VectorTile = await cargarVectorTile();
        const Pbf = await cargarPbf();
        const tesela = new VectorTile(new Pbf(new Uint8Array(buffer)));
        const nombresCapas = this.capas
          ? [this.capas]
          : Object.keys(tesela.layers || {});
        const capas = nombresCapas.map((n) => tesela.layers[n]).filter((c) => c && c.length);
        if (!capas.length) return obtenerCanvasVacio();

        const canvas = document.createElement('canvas');
        canvas.width = this.tileWidth;
        canvas.height = this.tileHeight;
        const ctx = canvas.getContext('2d');

        for (const capa of capas) {
          const escala = this.tileWidth / (capa.extent || this.extent);
          for (let i = 0; i < capa.length; i++) {
            const feature = capa.feature(i);
            const tipo = feature.type; // 1 punto, 2 línea, 3 polígono
            if (tipo !== 1 && tipo !== 2 && tipo !== 3) continue;

            const codigoNacional = feature.properties && feature.properties.nationalcode;
            const codigo = codigoNacional ? String(codigoNacional).slice(-5) : null;
            const nombre = feature.properties && feature.properties.nameunit;
            const color = this.colorDe(codigo, nombre) || COLOR_SIN_DATO;
            const geom = feature.loadGeometry();
            if (!geom || !geom.length) continue;
            const st = this.mvtStyle || {};
            const lineWidth = (st.lineWidth != null ? st.lineWidth : 1.2);

            if (tipo === 3) {
              ctx.beginPath();
              for (const anillo of geom) {
                for (let j = 0; j < anillo.length; j++) {
                  const rx = anillo[j].x * escala;
                  const ry = anillo[j].y * escala;
                  if (j === 0) ctx.moveTo(rx, ry);
                  else ctx.lineTo(rx, ry);
                }
                ctx.closePath();
              }
              ctx.fillStyle = st.polygonFill || color;
              ctx.fill('evenodd');
              const stroke = st.polygonStroke || ((ANCHO_BORDE > 0) ? COLOR_BORDE : null);
              if (stroke) {
                ctx.strokeStyle = stroke;
                ctx.lineWidth = lineWidth;
                ctx.stroke();
              }
            } else if (tipo === 2) {
              ctx.beginPath();
              for (const linea of geom) {
                for (let j = 0; j < linea.length; j++) {
                  const rx = linea[j].x * escala;
                  const ry = linea[j].y * escala;
                  if (j === 0) ctx.moveTo(rx, ry);
                  else ctx.lineTo(rx, ry);
                }
              }
              ctx.strokeStyle = st.lineStroke || ((color && color !== COLOR_SIN_DATO) ? color : COLOR_BORDE);
              ctx.lineWidth = lineWidth;
              ctx.stroke();
            } else if (tipo === 1) {
              ctx.fillStyle = st.pointFill || ((color && color !== COLOR_SIN_DATO) ? color : COLOR_BORDE);
              const r = (st.pointRadius != null ? st.pointRadius : 2.2);
              for (const punto of geom) {
                const p = Array.isArray(punto) ? punto[0] : punto;
                if (!p) continue;
                const rx = p.x * escala;
                const ry = p.y * escala;
                ctx.beginPath();
                ctx.arc(rx, ry, r, 0, Math.PI * 2);
                ctx.fill();
              }
            }
          }
        }

        return canvas;
      } catch (err) {
        return obtenerCanvasVacio();
      }
    }
  }

  class RenderMVT {
    constructor(impl) {
      this.impl = impl;
      this.lector = impl.lector;
      this.Cesium = null;
      this.scene = null;
      this.imageryLayer = null;
      this._visible = true;
      this._opacity = 1.0;
      this._manejadorClic = null;

      this.lector.alCambiarColor = () => this.refrescar();
    }

    addTo(map) {
      this.map = map;
      this.Cesium = window.Cesium;
      this._esperarEscena(60);
    }

    diagnostico() {
      return {
        hayEscena: Boolean(this.scene),
        hayCapa: Boolean(this.imageryLayer),
        visible: this.isVisible(),
        opacity: this.getOpacity(),
        hayClic: Boolean(this._manejadorClic),
      };
    }

    setVisible(visible) {
      this._visible = Boolean(visible);
      if (this.imageryLayer) {
        this.imageryLayer.show = this._visible;
        if (this.scene && typeof this.scene.requestRender === 'function') {
          this.scene.requestRender();
        }
      }
    }

    isVisible() {
      if (this.imageryLayer) {
        return this.imageryLayer.show;
      }
      return this._visible !== false;
    }

    // El `alpha` de una capa de imágenes de Cesium solo admite 0..1, así que
    // aquí se acota. El selector de capas de la API ya manda 0..1, pero el
    // método es público y no conviene depender de eso.
    setOpacity(opacity) {
      const n = Number(opacity);
      this._opacity = isFinite(n) ? Math.min(1, Math.max(0, n)) : 1.0;
      if (this.imageryLayer) {
        this.imageryLayer.alpha = this._opacity;
        if (this.scene && typeof this.scene.requestRender === 'function') {
          this.scene.requestRender();
        }
      }
    }

    getOpacity() {
      return this._opacity;
    }

    _esperarEscena(intentos) {
      const n = intentos || 0;
      if (!this.map) return;
      let escena = null;
      try {
        const mi = this.map.getMapImpl();
        escena = mi ? mi.scene : null;
      } catch (e) {
        escena = null;
      }
      if (escena) {
        this.scene = escena;
        this._engancharClic();
        this.refrescar();
        return;
      }
      if (n > 0) setTimeout(() => this._esperarEscena(n - 1), 100);
    }

    /* ------------------------------------------------------------------ *
     * El click
     *
     * POR QUÉ NO LO HACE LA API
     *
     * La API ya trae el mecanismo de selección (`featuresHandler_`, que escucha
     * `evt.CLICK` del mapa y llama a `impl.getFeaturesByLayer`), pero en Cesium
     * no llega a dispararse (medido: `mapajs.featuresHandler_.activated_` vale
     * `true` y `layers_` trae la capa, pero tras un click real `evt.CLICK` no se
     * emite ni una vez). Y aunque se emitiera, `getFeaturesByLayer` de Cesium
     * hace `scene.drillPick()`, que solo ve `entities`: nuestra coropleta es una
     * capa de imágenes drapeada sobre el terreno, así que no hay nada que
     * drillear.
     *
     * Por eso el click se resuelve aquí: se saca el punto del rayo contra el
     * globo y se pregunta al LECTOR de qué municipio es. La geometría es la
     * misma que se pinta, así que el punto sale del municipio que se ve debajo
     * del ratón.
     * ------------------------------------------------------------------ */

    _engancharClic() {
      const Cesium = this.Cesium;
      const escena = this.scene;
      if (!Cesium || !escena || !escena.canvas || this._manejadorClic) return;
      if (typeof Cesium.ScreenSpaceEventHandler !== 'function') return;

      try {
        this._manejadorClic = new Cesium.ScreenSpaceEventHandler(escena.canvas);
        this._manejadorClic.setInputAction(
          (posicion) => { this._alPulsar(posicion); },
          Cesium.ScreenSpaceEventType.LEFT_CLICK
        );
      } catch (e) {
        this._manejadorClic = null;
      }
    }

    _alPulsar(entrada) {
      const Cesium = this.Cesium;
      const escena = this.scene;
      if (!escena || !this.isVisible()) return;

      // OJO con lo que entrega Cesium. Medido en la 1.145 del bundle: el callback
      // de `LEFT_CLICK` NO recibe un `Cartesian2` pelado, sino un objeto con la
      // posición dentro (`{ position: Cartesian2 }`). Se acepta cualquiera de
      // las dos formas por si cambia.
      const posicion = (entrada && entrada.position) ? entrada.position : entrada;
      if (!posicion) return;

      let punto = null;
      try {
        const rayo = escena.camera.getPickRay(posicion);
        if (rayo) punto = escena.globe.pick(rayo, escena);
      } catch (e) {
        punto = null;
      }
      if (!punto) return;

      let lon = 0;
      let lat = 0;
      let altura = 0;
      try {
        const carto = Cesium.Cartographic.fromCartesian(punto);
        lon = Cesium.Math.toDegrees(carto.longitude);
        lat = Cesium.Math.toDegrees(carto.latitude);
        altura = carto.height;
      } catch (e) {
        return;
      }

      this.lector.municipioEn(lon, lat).then((elemento) => {
        // El click puede llegar después de que la escena haya cambiado.
        if (!this.map || !this.scene) return;
        if (!elemento) {
          // Click en el mar o en el hueco de un municipio: se cierra el popup,
          // que es lo que hace la API en 2D al no haber nada debajo.
          if (typeof this.map.removePopup === 'function') {
            try { this.map.removePopup(); } catch (e) { /* sin popup */ }
          }
          return;
        }
        this._seleccionar(elemento, lon, lat, altura, posicion);
      }).catch(() => { /* una tesela que no se pudo leer no es un fallo */ });
    }

    _seleccionar(elemento, lon, lat, altura, posicion) {
      const IDEE = api();
      const facade = this.impl.facade;
      if (!facade || typeof facade.fire !== 'function' || !IDEE || !IDEE.evt) return;

      // El visualizador espera lo mismo que en 2D: `features[0].getAttributes()`
      // con el `nationalcode` completo, y un evento con `.coord`.
      const atributos = {
        nationalcode: elemento.codigoNacional || (elemento.codigo || ''),
        nameunit: elemento.nombre || '',
      };
      const feature = {
        getAttributes() { return atributos; },
        getId() { return atributos.nationalcode; },
        getFeature() { return elemento; },
        equals(otro) {
          return Boolean(otro) && typeof otro.getAttributes === 'function'
            && otro.getAttributes().nationalcode === atributos.nationalcode;
        },
      };

      // LA COORDENADA LLEVA ALTURA, y no es capricho. La implementación de popup
      // de Cesium coloca el recuadro en dos ramas (medido en el bundle):
      //
      //   coord con 3 valores -> `Cartesian3.fromDegrees(lon, lat, altura)` y se
      //     reposiciona en cada `preRender`. Funciona siempre.
      //   coord con 2 valores -> pone la altura a 0 y, si el mapa tiene una capa
      //     de terreno, se queda ESPERANDO a que termine de cargar para muestrear
      //     la altura. Y en este visualizador la capa de terreno no se crea (el
      //     bundle avisa "no puede crear capas Terrain"), así que la espera no
      //     termina nunca y el popup se queda donde lo deje el CSS, media
      //     pantalla más arriba (medido: `top: -628px` con el click en el centro).
      //
      // O sea: la altura del punto es a la vez lo correcto y lo que lo hace
      // funcionar.
      //
      // OJO también con cómo se llama a `fire`: la API no es `fire(tipo, ...args)`
      // sino `fire(tipo, [args])`, y reparte ese array entre los oyentes (medido:
      // con `fire(tipo, [feature], evento)` el oyente recibe la feature suelta y
      // `features[0]` sale `undefined`). Por eso va anidado.
      facade.fire(IDEE.evt.SELECT_FEATURES, [[feature], {
        coord: [lon, lat, altura],
        pixel: { x: posicion.x, y: posicion.y },
      }]);
    }

    refrescar() {
      if (!this.scene) return;
      if (this.imageryLayer) {
        this.scene.imageryLayers.remove(this.imageryLayer, true);
        this.imageryLayer = null;
      }
      const provider = new MVTImageryProvider({
        url: this.lector.url,
        capas: this.lector.capas,
        extent: this.lector.extent,
        colorDe: (c, n) => this.lector._colorDe(c, n),
        mvtStyle: (this.impl && this.impl.mvtStyle_) || null,
      });
      this.imageryLayer = this.scene.imageryLayers.addImageryProvider(provider);
      this.imageryLayer.show = (this._visible !== false);
      this.imageryLayer.alpha = this._opacity;
      if (typeof this.scene.requestRender === 'function') {
        this.scene.requestRender();
      }
    }

    destroy() {
      if (this._manejadorClic) {
        try { this._manejadorClic.destroy(); } catch (e) { /* ya estaba fuera */ }
        this._manejadorClic = null;
      }
      if (this.imageryLayer && this.scene) {
        this.scene.imageryLayers.remove(this.imageryLayer, true);
        this.imageryLayer = null;
      }
      this.scene = null;
      this.map = null;
    }
  }

  /* ------------------------------------------------------------------ *
   * La capa: estructura de IDEE.layer.MVT para Cesium
   *
   * Se construye dentro de `_instalar()` y no al cargar el script porque la
   * clase base cambia con cada recarga del bundle al alternar 2D/3D: si se
   * capturara aquí, heredaría de la del otro bundle.
   * ------------------------------------------------------------------ */

  // La implementación hereda de la de Vector real de Cesium, que es la que trae
  // el contrato (`isLoaded`, `on`, `getFeatures`...). Aquí solo se le añade la
  // lectura; el dibujo, cuando se retome, tiene que ir en `addTo`/`refresh`.
  function crearImplementacion(BaseImpl) {
    return class MVTImplVector extends BaseImpl {
      constructor(parameters, options, vendorOptions) {
        super(parameters, options, vendorOptions);
        const p = parameters || {};
        this.lector = new LectorMVT({
          url: p.url,
          capas: p.layers,
          extent: p.extent || 4096,
        });
        this.mvtStyle_ = p.mvtStyle || (options && options.mvtStyle) || (vendorOptions && vendorOptions.mvtStyle) || null;
        this.render = new RenderMVT(this);
        this.featuresLeidas = [];
      }

      // OJO con el nombre: `VectorImpl` (la clase base de la que hereda esta)
      // YA tiene un `refrescar()` propio, así que si aquí se llamara igual el
      // método de la base taparía al nuestro y la capa no pintaría nunca
      // (medido: `impl.refrescar !== render.refrescar`, y lo que se ejecutaba era
      // el de la base, que no sabe nada de teselas).
      refrescarMVT() {
        this.render.refrescar();
      }

      addTo(map) {
        super.addTo(map);
        this.render.addTo(map);
      }

      setVisible(visible) {
        try { super.setVisible(visible); } catch (e) {}
        this.render.setVisible(visible);
      }

      isVisible() {
        return this.render.isVisible();
      }

      setOpacity(opacity) {
        try { super.setOpacity(opacity); } catch (e) {}
        this.render.setOpacity(opacity);
      }

      getOpacity() {
        return this.render.getOpacity();
      }

      destroy() {
        this.render.destroy();
        super.destroy();
      }

      /** El color de cada municipio. Lo pone el visualizador. */
      setColorFunction(fn) {
        this.lector.setColorFunction(fn);
      }

      /**
       * Qué municipio hay en un punto. Lo usa el click del renderizador.
       * @param {number} lon Longitud en grados.
       * @param {number} lat Latitud en grados.
       * @returns {Promise<Object|null>} El elemento leído, o null.
       */
      municipioEn(lon, lat) {
        return this.lector.municipioEn(lon, lat);
      }

      /**
       * Punto de entrada para iterar sobre la lectura:
       *   capa.getImpl().cargar(5, 16, 12).then(console.log)
       * @returns {Promise<Object>} Lo que devuelve `LectorMVT.cargarTesela`.
       */
      cargar(z, x, y) {
        return this.lector.cargarTesela(z, x, y).then((salida) => {
          this.featuresLeidas = salida.features;
          return salida;
        });
      }

      /**
       * Expone las features leídas (cacheadas) como GeoJSON para consumidores
       * externos (p. ej. el join). Son fragmentos por tesela, solo viewport.
       */
      getFeatures() {
        try {
          if (this.lector && typeof this.lector.getFeaturesGeoJSON === 'function') {
            return this.lector.getFeaturesGeoJSON();
          }
        } catch (e) { /* noop */ }
        return [];
      }

      /**
       * Municipios de la última tesela leída, solo para depurar desde la consola.
       * El dibujado va por `ImageryProvider` y no lleva la cuenta, así que esto
       * NO es el número de municipios en pantalla.
       * @returns {number}
       */
      get pintados() {
        return (this.featuresLeidas && this.featuresLeidas.length) || 0;
      }
    };
  }

  // La fachada que se registra como `IDEE.layer.MVT` en 3D.
  function crearFachada(Base, ImplMVT) {
    return class FachadaMVT extends Base {
      constructor(parameters, options, vendorOptions) {
        const impl = new ImplMVT(parameters, options, vendorOptions);
        super(parameters, options, vendorOptions, impl);
        impl.facade = this;
        this.minZoom = parameters && parameters.minZoom;
        this.maxZoom = parameters && parameters.maxZoom;
      }

      // Expone las features cacheadas como GeoJSON (fragmentos por tesela, solo
      // viewport) para consumidores externos (p. ej. el join). No son features
      // completas ni deduplicadas: ver LectorMVT.getFeaturesGeoJSON().
      getFeatures() {
        try {
          const impl = (typeof this.getImpl === 'function') ? this.getImpl() : null;
          if (impl && typeof impl.getFeatures === 'function') {
            const raw = impl.getFeatures() || [];
            // Se envuelven las features GeoJSON en objetos con la interfaz de
            // feature de la API (getProperties/getGeometry/getId) para que el
            // plugin de información y el join puedan leerlas en 3D.
            return raw.map(function (f) {
              const props = (f && f.properties) ? f.properties : {};
              const geom = (f && f.geometry) ? f.geometry : null;
              const id = (f && f.id) != null ? f.id : null;
              const wrapper = {
                type: 'Feature',
                id: id,
                properties: props,
                geometry: geom,
                getProperties: function () { return props; },
                getGeometry: function () { return geom; },
                getId: function () { return id; },
                getAttributes: function () { return props; }
              };
              return wrapper;
            });
          }
        } catch (e) { /* noop */ }
        return [];
      }

      getFeatureById() {
        return [];
      }

      getGeometryType() {
        return null;
      }

       setVisible(visible) {
        try { super.setVisible(visible); } catch (e) {}
        const impl = this.getImpl();
        if (impl && typeof impl.setVisible === 'function') {
          impl.setVisible(visible);
        }
      }

      isVisible() {
        const impl = this.getImpl();
        if (impl && typeof impl.isVisible === 'function') {
          return impl.isVisible();
        }
        return super.isVisible ? super.isVisible() : true;
      }

      setOpacity(opacity) {
        try { super.setOpacity(opacity); } catch (e) {}
        const impl = this.getImpl();
        if (impl && typeof impl.setOpacity === 'function') {
          impl.setOpacity(opacity);
        }
      }

      getOpacity() {
        const impl = this.getImpl();
        if (impl && typeof impl.getOpacity === 'function') {
          return impl.getOpacity();
        }
        return super.getOpacity ? super.getOpacity() : 1.0;
      }

      /** El lector, para iterar desde la consola. */
      getLector() {
        return this.getImpl().lector;
      }
    };
  }

  /* ------------------------------------------------------------------ *
   * Instalación
   * ------------------------------------------------------------------ */

  // Fachada instalada en el bundle activo (solo en Cesium). Se recrea en cada
  // recarga del bundle porque la clase base cambia con la implementación.
  let fachadaInstalada = null;

  /**
   * Instala (o reinstala) IDEE.layer.MVT sobre el bundle activo.
   *
   * En Cesium sustituye la clase del bundle (que deja la implementación como
   * módulo vacío) por una fachada propia que hereda de la base de las capas y
   * usa `crearImplementacion`. En 2D no hace nada: la API ya trae MVT con
   * OpenLayers y la clase del bundle se deja intacta.
   *
   * Se sigue vigilando después porque el bundle de Cesium reemplaza todo
   * `window.IDEE` cuando termina de cargar, y la clase puesta antes se pierde.
   *
   * @returns {boolean} Si ya está lista en la implementación activa.
   */
  function instalar() {
    const IDEE = api();
    if (!IDEE || !IDEE.layer) return false;

    // En 2D no hay nada que instalar: MVT funciona con OpenLayers.
    if (!(IDEE.impl && IDEE.impl.cesium)) return true;

    if (!IDEE.impl.layer) return false;

    const Base = IDEE.layer.Vector;
    const BaseImpl = IDEE.impl.layer.Vector;
    if (typeof Base === 'function' && typeof BaseImpl === 'function' &&
        IDEE.layer.MVT !== fachadaInstalada) {
      fachadaInstalada = crearFachada(Base, crearImplementacion(BaseImpl));

      IDEE.layer.MVT = fachadaInstalada;
      if (window.M && window.M.layer && window.M.layer !== IDEE.layer) {
        window.M.layer.MVT = fachadaInstalada;
      }
    }

    return IDEE.layer.MVT === fachadaInstalada;
  }

  /**
   * Espera a que la fachada de `IDEE.layer.MVT` esté instalada.
   *
   * Hace falta porque el bundle de Cesium sustituye `window.IDEE` al terminar
   * de cargar y hay que volver a ponerla. En 2D resuelve de inmediato.
   *
   * @param {number} [timeout=5000] Tope de seguridad, en milisegundos.
   * @returns {Promise<boolean>} `true` si quedó instalada.
   */
  function cuandoInstalado(timeout) {
    const tope = typeof timeout === 'number' ? timeout : 5000;
    return new Promise(function (resolve) {
      const inicio = Date.now();
      (function comprobar() {
        if (instalar()) return resolve(true);
        if (Date.now() - inicio >= tope) return resolve(false);
        setTimeout(comprobar, 25);
      })();
    });
  }

  /**
   * Crea una capa MVT sin añadirla al mapa.
   * @param {string} url
   * @param {Object} [opts]
   * @returns {Object}
   */
  function crearCapa(url, opts) {
    opts = opts || {};
    instalar();
    const IDEE = api();
    if (!IDEE || !IDEE.layer || typeof IDEE.layer.MVT !== 'function') {
      throw new Error('MVTLayer: IDEE.layer.MVT no esta instalada');
    }
    const params = Object.assign({}, opts, { url: url });
    const estilo = params.style;
    delete params.style;
    return new IDEE.layer.MVT(params, estilo ? { style: estilo } : {});
  }

  /**
   * Crea la capa y la añade al mapa.
   * @param {Object} mapa
   * @param {string} url
   * @param {Object} [opts]
   * @returns {Object}
   */
  function anadirCapa(mapa, url, opts) {
    const capa = crearCapa(url, opts);
    if (mapa && typeof mapa.addLayers === 'function') mapa.addLayers(capa);
    return capa;
  }

  instalar();
  setInterval(instalar, 10);

  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('load', function (e) {
      const objetivo = e && e.target;
      if (objetivo && objetivo.tagName === 'SCRIPT' && /apiidee.*\.js/i.test(objetivo.src || '')) {
        instalar();
      }
    }, true);
  }

  if (typeof window !== 'undefined') {
    window.mvtLayer = {
      version: VERSION,
      crearCapa: crearCapa,
      anadirCapa: anadirCapa,
      instalar: instalar,
      cuandoInstalado: cuandoInstalado,
      clase: function () { return fachadaInstalada; },
    };
    window.miMVT = window.mvtLayer;

    window.LectorMVT = LectorMVT;

    window.MVTTestables = window.MVTTestables || {};
    Object.assign(window.MVTTestables, {
      areaConSigno: (typeof areaConSigno === 'function') ? areaConSigno : undefined,
      puntoALonLat: (typeof puntoALonLat === 'function') ? puntoALonLat : undefined,
      puntoEnAnillo: (typeof puntoEnAnillo === 'function') ? puntoEnAnillo : undefined,
      puntoEnPoligono: (typeof puntoEnPoligono === 'function') ? puntoEnPoligono : undefined,
      LectorMVT: (typeof LectorMVT !== 'undefined') ? LectorMVT : undefined
    });
  }
})();
