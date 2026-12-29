/* =====================================================================
   PLUGIN: ESTILO DE CAPA COPC (ext/copcEstilo)
   Repositorio: Galeria_de_mapas (API-IDEE / API-CNIG)
   =====================================================================

   DESCRIPCION:
   Panel para cambiar el estilo de color de una capa COPC (IDEE.layer.COPC)
   entre color natural (RGB) y clasificacion LAS. Se apoya en la clase base
   transversal `miPlugin_base` (ext/pluginBase) para heredar el panel
   lateral colapsable, la integracion con el supraplugin y el contrato de
   estado 2D/3D (`getState` / `setState`).

   El lector `copcesium` (que usa IDEE.layer.COPC) expone un setter
   `colorMode` en su `CopcDataSource` (el datasource guardado en
   `capa._copcDs`). Los modos disponibles son `rgb`, `intensity`,
   `classification` y `elevation`. Aqui se ofrecen `rgb` y
   `classification`.

   Los colores de la leyenda son los de `classificationColors` de
   `ext/copcLayer/copcesium.js`, para que coincidan con lo que pinta el
   shader del vendor.

   El datasource se crea de forma asincrona al cargar la capa, por eso el
   plugin guarda la preferencia en `capa._copcOpciones.colorMode` y aplica
   el modo en cuanto el datasource esta listo.

   USO:
     map.addPlugin(new IDEE.plugin.miPlugin_copcEstilo({ capa: 'COPC' }));
   ===================================================================== */

(function () {
  "use strict";

  // ── 1. Autocarga de la clase base transversal ──────────────────────────
  const SRC_PROPIO = (document.currentScript && document.currentScript.src) || (function () {
    const scripts = document.getElementsByTagName('script');
    return (scripts.length > 0 && scripts[scripts.length - 1].src) || '';
  })();
  const RUTA_BASE = SRC_PROPIO ? new URL('../pluginBase/pluginBase.js', SRC_PROPIO).href : '';

  if (!window.miPlugin_base && RUTA_BASE && !document.querySelector('script[data-pluginbase-js]')) {
    if (document.readyState === 'loading') {
      document.write('<script type="text/javascript" data-pluginbase-js="1" src="' + RUTA_BASE + '"><\\/script>');
    } else {
      const s = document.createElement('script');
      s.src = RUTA_BASE;
      s.setAttribute('data-pluginbase-js', '1');
      document.head.appendChild(s);
    }
  }

  const BaseClass = window.miPlugin_base || (window.IDEE && window.IDEE.plugin && window.IDEE.plugin.miPlugin_base) || class {};

  // Paleta de clasificacion LAS usada por copcesium.js (vs/ys)
  const CLASES = {
    2:  { label: '2 · Suelo',        color: '#996F42' },
    3:  { label: '3 · Veg. baja',    color: '#5A9C44' },
    4:  { label: '4 · Veg. media',   color: '#468535' },
    5:  { label: '5 · Veg. alta',    color: '#326E26' },
    6:  { label: '6 · Edificación',  color: '#DB8D33' },
    9:  { label: '9 · Agua',         color: '#3B79BF' },
    10: { label: '10 · Ferrocarril', color: '#8C8C8C' },
    11: { label: '11 · Carretera',   color: '#646464' },
  };
  const OTRA = { label: 'Otras clases', color: '#BEBEBE' };

  const MODOS = ['rgb', 'classification'];
  const INTERVALO_DS_MS = 300;

  // ── 2. Definicion del plugin ───────────────────────────────────────────
  class miPlugin_copcEstilo extends BaseClass {
    /**
     * @param {Object} [options={}] Opciones de parametrizacion del constructor:
     *   - capa: legend/name de la capa COPC (por defecto 'COPC') o instancia de capa.
     *   - modo: 'rgb' | 'classification' (por defecto 'rgb').
     *   Ademas admite las opciones transversales de miPlugin_base
     *   (position, collapsible, order, color1, color2, color3, icon, title...).
     */
    constructor(options = {}) {
      super(options);
      this.name = 'miPlugin_copcEstilo';

      const capaOpt = options.capa;
      let ident = 'COPC';
      if (capaOpt && typeof capaOpt === 'object') {
        ident = capaOpt.legend || capaOpt.name || ident;
      } else if (typeof capaOpt === 'string' && capaOpt.trim()) {
        ident = capaOpt.trim();
      }
      this._identCapa = ident;
      this._modo = MODOS.indexOf(options.modo) >= 0 ? options.modo : 'rgb';

      this._timerDs = null;
      this._radios = [];
      this._leyenda = null;
    }

    /**
     * Montaje del plugin en el mapa.
     * @param {Object} map Instancia del mapa (IDEE.Map / M.Map).
     */
    addTo(map) {
      this._addToBase(
        map,
        'tools_copcEstilo',
        'control_copcEstilo',
        'g-herramienta_copcEstilo',
        function (html) { return this._buildUI(html); }
      );

      // Aplica la preferencia inicial y espera a que exista el datasource
      this._aplicarModo(this._modo);
      this._vigilarDatasource();
    }

    /**
     * Construye la vista del panel.
     * @param {HTMLElement|string} [html]
     * @returns {HTMLElement}
     */
    _buildUI(html) {
      const contenedor = document.createElement('div');
      contenedor.className = 'g-copc-estilo-container';

      const titulo = document.createElement('header');
      titulo.className = 'm-herramienta-header g-copc-estilo-titulo';
      titulo.textContent = this.title || 'Estilo COPC';
      contenedor.appendChild(titulo);

      const formulario = document.createElement('div');
      formulario.className = 'g-copc-estilo-modos';
      const idBase = 'g-copc-estilo-' + Math.random().toString(36).slice(2, 8);

      MODOS.forEach((modo, i) => {
        const etiqueta = document.createElement('label');
        etiqueta.className = 'g-copc-estilo-opcion';

        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = idBase;
        radio.value = modo;
        radio.checked = (modo === this._modo);
        radio.addEventListener('change', () => {
          if (radio.checked) this._aplicarModo(modo);
        });

        const texto = document.createElement('span');
        texto.textContent = (modo === 'classification')
          ? 'Clasificación'
          : 'Color natural (RGB)';

        etiqueta.append(radio, texto);
        formulario.appendChild(etiqueta);
        this._radios.push(radio);
      });
      contenedor.appendChild(formulario);

      // Leyenda de clasificacion
      const leyenda = document.createElement('div');
      leyenda.className = 'g-copc-estilo-leyenda';
      [...Object.values(CLASES), OTRA].forEach(({ label, color }) => {
        const fila = document.createElement('div');
        fila.className = 'g-copc-estilo-leyenda-item';

        const muestra = document.createElement('span');
        muestra.className = 'g-copc-estilo-muestra';
        muestra.style.background = color;

        const nombre = document.createElement('span');
        nombre.textContent = label;

        fila.append(muestra, nombre);
        leyenda.appendChild(fila);
      });
      this._leyenda = leyenda;
      contenedor.appendChild(leyenda);
      this._actualizarUIModo();

      return contenedor;
    }

    /**
     * Busca la capa COPC en el mapa por legend/name y, como respaldo, por
     * la marca `_copc` de IDEE.layer.COPC.
     * @param {Object} [map]
     * @returns {Object|null}
     */
    _obtenerCapa(map) {
      const mapa = map || this._map;
      if (!mapa) return null;

      let capa = null;
      if (typeof this._findLayerByLegendInMap === 'function') {
        capa = this._findLayerByLegendInMap(mapa, this._identCapa);
      }
      if (capa) return capa;

      const capas = (typeof this._getAllLayersFlat === 'function')
        ? this._getAllLayersFlat(mapa)
        : (mapa.getLayers ? mapa.getLayers() : []);
      for (const c of capas) {
        if (c && c._copc) return c;
      }
      return null;
    }

    /**
     * Devuelve el CopcDataSource activo de la capa COPC.
     * @returns {Object|null}
     */
    _obtenerDatasource() {
      const capa = this._obtenerCapa();
      return (capa && capa._copcDs) ? capa._copcDs : null;
    }

    /**
     * Aplica un modo de color a la capa COPC y actualiza la UI.
     * @param {string} modo 'rgb' | 'classification'
     */
    _aplicarModo(modo) {
      this._modo = MODOS.indexOf(modo) >= 0 ? modo : 'rgb';

      const capa = this._obtenerCapa();
      if (capa) {
        // Guardar la preferencia para cuando termine la carga asincrona
        if (capa._copcOpciones && typeof capa._copcOpciones === 'object') {
          capa._copcOpciones.colorMode = this._modo;
        }
        if (capa._copcDs) {
          try {
            // Setter de copcesium: actualiza el shader y pide render
            capa._copcDs.colorMode = this._modo;
          } catch (e) {
            console.warn('[' + this.name + '] no se pudo cambiar colorMode:', e);
          }
        }
      }

      // Pedir render en Cesium si esta disponible
      try {
        const mapa = this._map;
        const impl = mapa && typeof mapa.getMapImpl === 'function' ? mapa.getMapImpl() : null;
        if (impl && impl.scene && typeof impl.scene.requestRender === 'function') {
          impl.scene.requestRender();
        }
      } catch (e) { /* noop */ }

      this._actualizarUIModo();
    }

    /**
     * Sincroniza los radios y la visibilidad de la leyenda con `this._modo`.
     */
    _actualizarUIModo() {
      this._radios.forEach((radio) => {
        radio.checked = (radio.value === this._modo);
      });
      if (this._leyenda) {
        this._leyenda.hidden = (this._modo !== 'classification');
      }
    }

    /**
     * Reintenta aplicar el modo hasta que el CopcDataSource exista (la carga
     * del COPC es asincrona). Se detiene al encontrarlo o al destruir.
     */
    _vigilarDatasource() {
      if (this._timerDs) clearInterval(this._timerDs);
      this._timerDs = setInterval(() => {
        if (!this._map) {
          clearInterval(this._timerDs);
          this._timerDs = null;
          return;
        }
        const ds = this._obtenerDatasource();
        if (!ds) return;
        try {
          if (ds.colorMode !== this._modo) {
            ds.colorMode = this._modo;
          }
        } catch (e) { /* noop */ }
        clearInterval(this._timerDs);
        this._timerDs = null;
      }, INTERVALO_DS_MS);
    }

    /**
     * Captura el estado especifico del plugin para el swap 2D/3D.
     * @returns {Object}
     */
    getCustomState() {
      return {
        modo: this._modo,
        capa: this._identCapa,
      };
    }

    /**
     * Restaura el estado especifico tras el swap 2D/3D.
     * @param {Object} state
     * @param {Object} [map]
     */
    setCustomState(state, map) {
      if (!state || typeof state !== 'object') return;
      if (typeof state.capa === 'string' && state.capa.trim()) {
        this._identCapa = state.capa.trim();
      }
      if (typeof state.modo === 'string') {
        this._aplicarModo(state.modo);
        this._vigilarDatasource();
      }
    }

    /**
     * Limpieza de recursos y ciclo de vida del plugin.
     */
    destroy() {
      if (this._timerDs) {
        clearInterval(this._timerDs);
        this._timerDs = null;
      }
      this._radios = [];
      this._leyenda = null;
      if (super.destroy) super.destroy();
    }
  }

  // ── 3. Registro global triple ──────────────────────────────────────────
  if (typeof miPlugin_base !== 'undefined' && miPlugin_base.registrar) {
    miPlugin_base.registrar(miPlugin_copcEstilo, 'miPlugin_copcEstilo');
  } else {
    window.miPlugin_copcEstilo = miPlugin_copcEstilo;
    window.IDEE = window.IDEE || {};
    window.IDEE.plugin = window.IDEE.plugin || {};
    window.IDEE.plugin.miPlugin_copcEstilo = miPlugin_copcEstilo;
    window.M = window.M || {};
    window.M.plugin = window.M.plugin || {};
    window.M.plugin.miPlugin_copcEstilo = miPlugin_copcEstilo;
  }
})();
