// Plugin de Atribución local para API-IDEE compatible con OpenLayers (2D) y Cesium (3D).
// Sigue el patrón "miPlugin_*" del repositorio: clase con constructor + getHelp + addTo.
//
// ¿Por qué una versión local del plugin de Atribución?
// El control nativo de atribución de la API-IDEE solo existe en 2D (OpenLayers), no en Cesium (3D),
// y visualmente muestra un banner con título "Attributions" en inglés y estilos poco integrados.
// Este plugin unifica la experiencia en 2D y 3D, recopilando tanto atribuciones estáticas
// configuradas a nivel de visualizador como atribuciones asociadas a las capas cargadas en el mapa.

/**
 * Resuelve el objeto global de la API activa (IDEE o M) comprobando que
 * disponga de las propiedades funcionales necesarias (.ui y .map).
 * @returns {Object} Objeto API-IDEE / API-Core activo
 */
function api_attribution() {
  const IDEE = window.IDEE;
  if (IDEE && IDEE.ui && IDEE.map) return IDEE;
  const M = window.M;
  if (M && M.ui && M.map) return M;
  return IDEE || M;
}

/**
 * Clase principal del plugin local de Atribución.
 */
class miPlugin_attribution {
  /**
   * Constructor del plugin de atribución.
   * @param {Object} options Configuración del panel de atribución
   * @param {string} [options.position='BR'] Posición del panel ('TL','TR','BL','BR')
   * @param {string} [options.mode='full'] Modo de presentación:
   *   - 'full': panel colapsable de la API-IDEE con cabecera arrastrable (por defecto)
   *   - 'lite': botón estándar m-tools en el rail (como el resto de plugins) cuya
   *     barra de atribuciones se abre a lo largo de la base del visualizador
   *     (el contenido es el mismo en ambos modos)
   * @param {boolean} [options.collapsed=true] Estado inicial colapsado
   * @param {boolean} [options.collapsible=true] Permite colapsar el panel
   * @param {string} [options.tooltip='Atribución y créditos'] Tooltip del botón
   * @param {number} [options.order] Posición del panel dentro del área de
   *   botones (valor CSS `order`, no un índice; los paneles sin `order` valen 0):
   *   -1 => por delante de todos, 0 => primera posición, 2 => detrás de los de
   *   0, 99 => al final, null => sin valor explícito.
   * @param {string} [options.openPosition='bottom'] En el modo 'lite', banda
   *   donde se despliega la barra de créditos ('bottom' o 'top'). Se usa la
   *   banda compartida de controles (miPlugin_areaControls); si esa extensión
   *   no está cargada, la barra se ancla abajo del contenedor como antes.
   * @param {Array<Object|string>} [options.attributions=[]] Atribuciones estáticas a nivel de mapa
   */
  constructor(options = {}) {
    this.name = 'miPlugin_attribution';
    this.options = options || {};

    this.position_ = options.position || 'BR';
    this.mode_ = (options.mode === 'lite') ? 'lite' : 'full';
    this.collapsed_ = (options.collapsed !== undefined) ? options.collapsed : true;
    this.collapsible_ = (options.collapsible !== undefined) ? options.collapsible : true;
    this.tooltip_ = options.tooltip || 'Atribución y créditos';
    this.order = (options.order !== undefined && options.order !== null && !Number.isNaN(Number(options.order)))
      ? Number(options.order)
      : null;
     // Banda de controles en la que se despliega la barra del modo 'lite'.
     this.openPosition_ = (options.openPosition === 'top') ? 'top' : 'bottom';
     this._area = null;
    this.attributions_ = options.attributions || [];

    // Colores configurables (color1=fondo, color2=borde, color3=icono).
    // Defaults idénticos al resto de plugins del visualizador (vuelo, capas).
    this.color1 = (options.color1 !== undefined) ? options.color1 : { active: '#ffffff', deactive: 'orangered' };
    this.color2 = (options.color2 !== undefined) ? options.color2 : { active: '#71A7D3', deactive: '#ffffff' };
    this.color3 = (options.color3 !== undefined) ? options.color3 : { active: '#71A7D3', deactive: '#ffffff' };

    this.container_ = null;
    this._boundEvents = [];
    this._onLayerChange = null;

    this.controls_ = [];
    this.control_ = null;
    this.control = null;
    this.panel_ = null;
    this.panel = null;
    this.map_ = null;
    this.map = null;
  }

  /**
   * Proporciona la ayuda para el gestor de ayuda de la API-IDEE.
   * @returns {Object} Objeto con título y promesa de contenido
   */
  getHelp() {
    const IDEE = api_attribution();
    return {
      title: 'Atribución',
      content: new Promise((resolve) => {
        let html = '<div><p>Muestra las atribuciones y créditos del visualizador y sus fuentes de datos.</p></div>';
        if (IDEE && IDEE.utils && typeof IDEE.utils.stringToHtml === 'function') {
          html = IDEE.utils.stringToHtml(html);
        }
        resolve(html);
      }),
    };
  }

  /**
   * Captura el estado serializable del plugin de atribución para preservarlo entre cambios 2D/3D.
   * @returns {{ collapsed: boolean, opened: boolean }} Estado actual
   */
  getState() {
    let collapsed = (this.collapsed_ !== undefined) ? this.collapsed_ : true;
    let opened = !collapsed;

    const selector = (this.mode_ === 'lite')
      ? '.m-panel.m-attribution-lite'
      : '.m-panel.g-herramienta_attribution';

    const panelEl = (this.panel && typeof this.panel.getElement === 'function')
      ? this.panel.getElement()
      : (typeof document !== 'undefined' ? document.querySelector(selector) : null);

    if (panelEl) {
      opened = panelEl.classList.contains('opened');
      collapsed = panelEl.classList.contains('collapsed') || !opened;
    }

    return {
      collapsed: Boolean(collapsed),
      opened: Boolean(opened)
    };
  }

  /**
   * Restaura el estado del panel de atribución tras un cambio 2D/3D.
   * Rehidrata el estado colapsado/abierto del panel o barra inferior.
   * @param {Object} state Estado previamente capturado con getState()
   * @param {Object} [map] Instancia del nuevo mapa
   */
  setState(state, map) {
    if (!state || typeof state !== 'object') return;
    if (typeof state.collapsed === 'boolean') {
      this.collapsed_ = state.collapsed;
    }

    const selector = (this.mode_ === 'lite')
      ? '.m-panel.m-attribution-lite'
      : '.m-panel.g-herramienta_attribution';

    const panelEl = (this.panel && typeof this.panel.getElement === 'function')
      ? this.panel.getElement()
      : (typeof document !== 'undefined' ? document.querySelector(selector) : null);

    if (panelEl) {
      const isCurrentlyOpened = panelEl.classList.contains('opened');
      const shouldBeOpened = (state.opened === true) || (state.collapsed === false);
      if (shouldBeOpened && !isCurrentlyOpened) {
        const btn = panelEl.querySelector('button.m-panel-btn');
        if (btn) btn.click();
      } else if (!shouldBeOpened && isCurrentlyOpened) {
        const btn = panelEl.querySelector('button.m-panel-btn');
        if (btn) btn.click();
      }
    }
  }

  /**
   * Genera el HTML de las atribuciones recopilando las estáticas del plugin
   * y las dinámicas asociadas a las capas del mapa.
   * @param {Object} [mapInstance] Instancia del mapa
   * @returns {string} HTML generado
   */
  buildAttributionsHTML(mapInstance) {
    const mapToUse = mapInstance || this.map_;
    const rawEntries = [];

    // a) Atribuciones estáticas configuradas en el plugin
    if (Array.isArray(this.attributions_)) {
      this.attributions_.forEach((attr) => {
        if (!attr) return;
        if (typeof attr === 'string') {
          rawEntries.push({ name: '', description: attr });
        } else if (typeof attr === 'object') {
          rawEntries.push({
            name: attr.name || '',
            description: attr.description || ''
          });
        }
      });
    }

    // b) Atribuciones de las capas del mapa
    try {
      if (mapToUse && typeof mapToUse.getLayers === 'function') {
        const layers = mapToUse.getLayers() || [];
        layers.forEach((t) => {
          if (!t || !t.attribution) return;
          const e = t.attribution;
          if (typeof e === 'string') {
            rawEntries.push({ name: '', description: e });
          } else if (typeof e === 'object') {
            rawEntries.push({
              name: e.name || t.name || '',
              description: e.description || ''
            });
          }
        });
      }
    } catch (err) {
      console.warn('miPlugin_attribution: error al recopilar atribuciones de capas', err);
    }

    // c) Deduplicar entradas por name + description y normalizar color inline
    const seen = new Set();
    const uniqueEntries = [];
    rawEntries.forEach((entry) => {
      let name = (entry.name || '').trim();
      let desc = (entry.description || '').replace(/color:\s*#0000FF/gi, 'color: inherit').trim();
      if (/^<p\b[^>]*>([\s\S]*?)<\/p>$/i.test(desc)) {
        desc = desc.replace(/^<p\b[^>]*>/i, '').replace(/<\/p>$/i, '').trim();
      }
      if (!name && !desc) return;
      const key = JSON.stringify({ name: name, description: desc });
      if (!seen.has(key)) {
        seen.add(key);
        uniqueEntries.push({ name: name, description: desc });
      }
    });

    // d) Construcción del HTML (el título "Crédito" vive en la cabecera del panel)
    let html = '';
    if (uniqueEntries.length === 0) {
      html += '<p class="m-attribution-empty">Sin atribuciones.</p>';
    } else {
      uniqueEntries.forEach((entry) => {
        let row = '<p>';
        if (entry.name) {
          row += '<span class="m-attribution-name">' + entry.name + '</span> ';
        }
        if (entry.description) {
          row += '<span class="m-attribution-desc">' + entry.description + '</span>';
        }
        row += '</p>';
        html += row;
      });
    }

    return html;
  }

  /**
   * Actualiza el contenido del panel de atribución si ya está montado en el DOM.
   * @param {Object} [mapInstance] Instancia del mapa
   */
  refresh(mapInstance) {
    if (this.container_) {
      this.container_.innerHTML = this.buildAttributionsHTML(mapInstance || this.map_);
    }
  }

  /**
   * Devuelve {active, deactive} a partir de un color simple o un objeto.
   * @param {Object|string} c Color (objeto {active,deactive} o string)
   * @returns {Object} {active, deactive}
   */
  resolveColor(c) {
    return (typeof c === 'object' && c !== null)
      ? { active: c.active, deactive: c.deactive }
      : { active: c, deactive: c };
  }

  /**
   * Método de enganche al mapa invocado por mapajs.addPlugin().
   * @param {Object} map Instancia del mapa (IDEE.Map / M.Map)
   */
  addTo(map) {
    const IDEE = api_attribution();
    this.map_ = map;
    this.map = map;

    if (this.mode_ === 'lite') {
      this._setupLiteMode(map, IDEE);
    } else {
      this._setupFullMode(map, IDEE);
    }
  }

  /**
   * Modo 'full' (por defecto): panel colapsable de la API-IDEE con cabecera
   * arrastrable, igual que el resto de plugins del visualizador.
   * @param {Object} map Instancia del mapa (IDEE.Map / M.Map)
   * @param {Object} IDEE API activa
   */
  _setupFullMode(map, IDEE) {
    const self = this;

    // Crear el control de atribución
    const control = new IDEE.Control(new IDEE.impl.Control(), 'controlAttribution');

    // Sobrescribir createView: patrón del resto de plugins del visualizador.
    // Devuelve un div SIN clases (las clases m-control/m-container del framework
    // se posicionan con position:absolute y romperían el flujo del contenido,
    // dejando el panel abierto con altura 0).
    control.createView = function() {
      return document.createElement('div');
    };

    // La API usa equals() para decidir qué controles se van al quitar otro, y lo
    // hace en DOS direcciones distintas:
    //   - IDEE.ui.Panel.removeControls: controlQuitado.equals(controlDelPanel)
    //   - impl.removeControls:           controlDelMapa.equals(controlQuitado)
    // La segunda recorre TODOS los controles del mapa, así que un equals laxo
    // ("other instanceof IDEE.Control") haría que un solo removePlugins se
    // llevara por delante los controles de todos los demás plugins. Estricto a
    // propósito: en ambas llamadas el argumento es el mismo objeto que ya está
    // en la lista, así que la identidad basta y sobra.
    control.equals = function(other) {
      return other === this;
    };

    // Crear el panel de atribución y asociar el control.
    // Patrón "g-herramienta" (igual que el resto de plugins del visualizador):
    // className g-herramienta_* + collapsedButtonClass m-tools + cabecera
    // #m-herramienta-title-* inyectada en .m-panel-controls para poder arrastrar el panel.
    const panel = new IDEE.ui.Panel('toolsExtra_attribution', {
      className: 'g-herramienta_attribution g-panel-lateral',
      collapsible: this.collapsible_,
      collapsed: this.collapsed_,
      collapsedButtonClass: 'm-tools',
      position: IDEE.ui.position[this.position_],
      tooltip: this.tooltip_,
      order: this.order
    });

    panel.addControls([control]);
    map.addPanels(panel);

    // Aplicar colores configurables (color1=fondo, color2=borde, color3=icono)
    // inyectando las 6 variables CSS --g-plugin-* en el panel, igual que el
    // resto de plugins del visualizador (vuelo, selectorCapas).
    const c1 = this.resolveColor(this.color1);
    const c2 = this.resolveColor(this.color2);
    const c3 = this.resolveColor(this.color3);
    const panelEl = panel.getElement ? panel.getElement() : document.querySelector('.m-panel.g-herramienta_attribution');
    if (panelEl) {
      panelEl.style.setProperty('--g-plugin-bg-color', c1.deactive);
      panelEl.style.setProperty('--g-plugin-bg-color-active', c1.active);
      panelEl.style.setProperty('--g-plugin-border-color', c2.deactive);
      panelEl.style.setProperty('--g-plugin-border-color-active', c2.active);
      panelEl.style.setProperty('--g-plugin-icon-color', c3.deactive);
      panelEl.style.setProperty('--g-plugin-icon-color-active', c3.active);
    }

    // HTML del panel con cabecera arrastrable (título "Crédito")
    const htmlPanel =
      '<div aria-label="Atribución y créditos" role="menuitem" ' +
      'id="div-contenedor-herramienta-attribution" class="m-control m-container m-herramienta">' +
      '<header role="heading" tabindex="0" id="m-herramienta-title-attribution" ' +
      'class="m-herramienta-header">Crédito</header>' +
      '<div id="m-herramienta-contents-attribution"></div>' +
      '</div>';

    const panelControls = document.querySelector('.g-herramienta_attribution .m-panel-controls');
    if (panelControls) {
      panelControls.innerHTML = htmlPanel;
    }
    const contentsAttribution = document.querySelector('#m-herramienta-contents-attribution');
    const controlElement = control.getElement();
    if (contentsAttribution && controlElement) {
      // El div del control (limpio, sin clases del framework) recibe la clase
      // de contenido y el HTML de atribuciones. Sin m-control/m-container el
      // framework no lo posiciona en absolute y el panel abre con altura real.
      controlElement.className = 'm-attribution';
      contentsAttribution.appendChild(controlElement);
      this.container_ = controlElement;
    }
    this.refresh(map);

    // Cerrar el panel con Escape (registro único a nivel global).
    // La apertura/cierre normal la gestiona el botón nativo m-panel-btn.
    if (!window.__miPluginAttributionEscapeBound) {
      window.__miPluginAttributionEscapeBound = true;
      document.addEventListener('keydown', function(evt) {
        if (evt.key === 'Escape' || evt.key === 'Esc') {
          const openedPanel = document.querySelector('.m-panel.g-herramienta_attribution.opened');
          if (openedPanel) {
            const closeBtn = openedPanel.querySelector('button.m-panel-btn');
            if (closeBtn) closeBtn.click();
          }
        }
      });
    }

    // Cabecera arrastrable (patrón del resto de plugins)
    if (IDEE.utils && typeof IDEE.utils.draggabillyPlugin === 'function') {
      try {
        IDEE.utils.draggabillyPlugin(panel, '#m-herramienta-title-attribution');
      } catch (err) {
        console.warn('miPlugin_attribution: no se pudo activar el arrastre del panel', err);
      }
    }

    this.controls_ = [control];
    this.control = control;
    this.control_ = control;
    this.panel = panel;
    this.panel_ = panel;
    this.map = map;
    this.map_ = map;

    this._bindLayerEvents(map, IDEE);
  }

  /**
   * Modo 'lite': botón estándar m-tools en el rail (como el resto de plugins
   * del visualizador) + barra de atribuciones que se abre a lo largo de la
   * base del visualizador (borde inferior), en lugar de un panel vertical.
   *
   * Se reutiliza el mecanismo de Panel de la API-IDEE para obtener el botón
   * estándar y su comportamiento de toggle (.opened); la caja del panel se
   * oculta por CSS y el contenido se pinta en una barra anclada al viewport.
   * @param {Object} map Instancia del mapa (IDEE.Map / M.Map)
   * @param {Object} IDEE API activa
   */
  _setupLiteMode(map, IDEE) {
    const self = this;

    // Botón/panel estándar: mismo patrón que el resto de plugins (m-tools).
    const control = new IDEE.Control(new IDEE.impl.Control(), 'controlAttribution');
    control.createView = function() {
      return document.createElement('div');
    };
    // Mismo criterio estricto que en el control del modo normal (ver arriba): un
    // equals laxo haría que quitar la atribución se llevara también los
    // controles de los demás plugins.
    control.equals = function(other) {
      return other === this;
    };

    const panel = new IDEE.ui.Panel('toolsExtra_attribution', {
      className: 'g-herramienta_attribution g-panel-lateral m-attribution-lite',
      collapsible: this.collapsible_,
      collapsed: this.collapsed_,
      collapsedButtonClass: 'm-tools',
      position: IDEE.ui.position.BL,
      tooltip: this.tooltip_,
      order: this.order
    });
    panel.addControls([control]);
    map.addPanels(panel);

    // Colores configurables (mismo patrón que el resto de plugins)
    const c1 = this.resolveColor(this.color1);
    const c2 = this.resolveColor(this.color2);
    const c3 = this.resolveColor(this.color3);
    const panelEl = panel.getElement ? panel.getElement() : document.querySelector('.m-panel.m-attribution-lite');
    if (panelEl) {
      panelEl.style.setProperty('--g-plugin-bg-color', c1.deactive);
      panelEl.style.setProperty('--g-plugin-bg-color-active', c1.active);
      panelEl.style.setProperty('--g-plugin-border-color', c2.deactive);
      panelEl.style.setProperty('--g-plugin-border-color-active', c2.active);
      panelEl.style.setProperty('--g-plugin-icon-color', c3.deactive);
      panelEl.style.setProperty('--g-plugin-icon-color-active', c3.active);
    }

    // Barra horizontal inferior anclada al contenedor del mapa.
    // Resolución robusta: en 2D (OL) el impl expone getViewport(); en 3D
    // (Cesium) ni getViewport ni getTargetElement existen, así que se usa el
    // contenedor raíz .m-api-idee-container como anclaje de la barra.
    let mapImpl = null;
    if (map.getMapImpl && typeof map.getMapImpl === 'function') {
      try {
        mapImpl = map.getMapImpl();
      } catch (e) {
        mapImpl = null;
      }
    }
    let container = null;
    if (mapImpl && typeof mapImpl.getViewport === 'function') {
      container = mapImpl.getViewport();
    } else if (mapImpl && typeof mapImpl.getTargetElement === 'function') {
      container = mapImpl.getTargetElement();
    }
    if (!container || !container.appendChild) {
      container = document.querySelector('.m-api-idee-container') || document.body;
    }
    if (!container) {
      console.warn('miPlugin_attribution: no se encontró el contenedor del mapa');
      return;
    }

    const bar = document.createElement('div');
    bar.className = 'm-attribution-bar';
    bar.hidden = true;

    const barTitle = document.createElement('span');
    barTitle.className = 'm-attribution-bar-title';
    barTitle.textContent = 'Créditos';
    bar.appendChild(barTitle);

    const content = document.createElement('div');
    content.className = 'm-attribution-bar-content';
    bar.appendChild(content);
    this.container_ = content;

    // Botón de cierre ("flechita") para colapsar los créditos
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'm-attribution-bar-close';
    closeBtn.title = 'Cerrar créditos';
    closeBtn.setAttribute('aria-label', 'Cerrar créditos');
    closeBtn.addEventListener('click', function() {
      const btn = panelEl ? panelEl.querySelector('button.m-panel-btn') : null;
      if (btn) {
        btn.click();
        btn.focus();
      }
    });
    bar.appendChild(closeBtn);

    // La barra se cuelga en la banda compartida de controles para que conviva con
    // la escala, las coordenadas o el dial en lugar de repartirse por esquinas.
    // La banda es la extensión ext/areaControls: su JS y su CSS se piden desde
    // aquí (ver _cargarAreaYSoltarBarra), no en el HTML del visualizador. Si no
    // está cargada todavía, la barra se ancla al pie del contenedor mientras
    // tanto, de modo que el plugin sigue funcionando por sí solo.
    let colgada = this._montarBarraEnArea(bar);
    if (!colgada) {
      container.appendChild(bar);
      this._cargarAreaYSoltarBarra(bar);
    }
    this.refresh(map);

    // La barra sigue el estado del panel (abierto/cerrado) vía su clase .opened
    const syncBar = function() {
      bar.hidden = !(panelEl && panelEl.classList.contains('opened'));
    };
    syncBar();
    if (typeof MutationObserver === 'function' && panelEl) {
      this._liteObserver = new MutationObserver(syncBar);
      this._liteObserver.observe(panelEl, { attributes: true, attributeFilter: ['class'] });
    }

    // Cerrar el panel con Escape (registro único a nivel global)
    if (!window.__miPluginAttributionEscapeBound) {
      window.__miPluginAttributionEscapeBound = true;
      document.addEventListener('keydown', function(evt) {
        if (evt.key === 'Escape' || evt.key === 'Esc') {
          const openedPanel = document.querySelector('.m-panel.g-herramienta_attribution.opened');
          if (openedPanel) {
            const closeBtn = openedPanel.querySelector('button.m-panel-btn');
            if (closeBtn) closeBtn.click();
          }
        }
      });
    }

    this.controls_ = [control];
    this.control = control;
    this.control_ = control;
    this.panel = panel;
    this.panel_ = panel;
    this._liteBar = bar;

    this._bindLayerEvents(map, IDEE);
  }

  /**
   * Intenta colgar la barra en la banda compartida de controles.
   * @param {HTMLElement} bar Barra de atribuciones del modo lite.
   * @returns {boolean} true si ha quedado montada en la banda.
   */
  _montarBarraEnArea(bar) {
    if (!bar) return false;
    const Clase = (typeof window !== 'undefined') ? window.miPlugin_areaControls : null;
    if (typeof Clase !== 'function') return false;
    try {
      if (!this._area) {
        this._area = new Clase({ openPosition: this.openPosition_ });
        this._area.addTo(this.map_);
      }
      // La barra va la ÚLTIMA de la banda y a todo el ancho (ver
      // attribution.css): así, al abrirse, cae en su propia fila por debajo
      // de la lectura de mapInfo y del resto de controles, en lugar de
      // meterse a su lado. El `order` del constructor sigue rigiendo el panel
      // del rail, no la barra.
      return this._area.monta(bar, { order: 9999 }) !== null;
    } catch (e) {
      console.warn('miPlugin_attribution: no se pudo colgar la barra en la banda de controles.', e);
      return false;
    }
  }

  /**
   * Pide ext/areaControls (JS y CSS) si aún no está cargada y, cuando esté
   * lista, mueve la barra de su anclaje provisional a la banda compartida.
   * La petición es única por documento (window.cargarAreaControls).
   * @param {HTMLElement} bar Barra de atribuciones del modo lite.
   */
  _cargarAreaYSoltarBarra(bar) {
    if (this.mode_ !== 'lite') return;
    if (typeof window === 'undefined' || typeof window.cargarAreaControls !== 'function') return;
    const self = this;
    window.cargarAreaControls().then(function (Clase) {
      if (typeof Clase !== 'function') return;
      // La instancia pudo destruirse mientras se pedía el script (cambio 2D/3D).
      if (!self.map_ || self._liteBar !== bar) return;
      self._montarBarraEnArea(bar);
    }).catch(function () { /* se queda el anclaje de respaldo */ });
  }

  /**
   * Suscribe eventos de capas para refrescar automáticamente las atribuciones.
   * @param {Object} map Instancia del mapa
   * @param {Object} IDEE API activa
   */
  _bindLayerEvents(map, IDEE) {
    const self = this;
    const evt = (IDEE && IDEE.evt) || (window.M && window.M.evt) || {};
    const onLayerChange = function() {
      self.refresh(map);
    };
    this._onLayerChange = onLayerChange;
    this._boundEvents = [];

    const layerEvents = [
      'ADDED_LAYER',
      'ADDED_QUICK_LAYERS',
      'ADDED_VECTOR_TILE',
      'ADDED_WFS',
      'ADDED_WMS',
      'ADDED_WMTS',
      'ADDED_XYZ',
      'ADDED_TMS',
      'REMOVED_LAYER'
    ];

    if (typeof map.on === 'function') {
      layerEvents.forEach(function(eventName) {
        const eventType = evt[eventName];
        if (eventType) {
          map.on(eventType, onLayerChange);
          self._boundEvents.push(eventType);
        }
      });
    }
  }

  /**
   * Limpia controles y referencias asociadas al mapa.
   */
  destroy() {
    if (this.map_ && typeof this.map_.off === 'function' && this._onLayerChange && Array.isArray(this._boundEvents)) {
      this._boundEvents.forEach((eventType) => {
        try {
          this.map_.off(eventType, this._onLayerChange);
        } catch (e) {
          // Ignorar si el listener ya no está registrado
        }
      });
    }
    this._boundEvents = [];
    this._onLayerChange = null;
    this.container_ = null;

    // Limpieza del modo 'lite' (barra inferior + MutationObserver)
    if (this._liteObserver) {
      try {
        this._liteObserver.disconnect();
      } catch (e) {
        // Ignorar
      }
      this._liteObserver = null;
    }
    // Baja en la banda de controles, si llegó a colgarse en ella. Va antes de
    // anular la referencia a la barra, que es justo lo que necesita desmonta().
    if (this._area && this._liteBar) {
      try {
        this._area.desmonta(this._liteBar);
      } catch (e) {
        // Ignorar
      }
    }
    this._area = null;
    if (this._liteBar && this._liteBar.parentNode) {
      try {
        this._liteBar.parentNode.removeChild(this._liteBar);
      } catch (e) {
        // Ignorar
      }
    }
    this._liteBar = null;

    if (this.map_ && this.control_) {
      try {
        this.map_.removeControls([this.control_]);
      } catch (e) {
        // Ignorar si el mapa o control ya fueron removidos
      }
    }
    this.map = null;
    this.map_ = null;
    this.control = null;
    this.control_ = null;
    this.panel = null;
    this.panel_ = null;
  }
}

// =====================================================================
// DEPENDENCIA COMÚN: BANDA DE CONTROLES (ext/areaControls)
// =====================================================================
// En modo lite la barra se cuelga en la banda compartida de controles. El CSS
// y el JS de esa extensión se piden desde aquí, una sola vez por documento y
// solo cuando el plugin se añade al mapa; las páginas de los visualizadores ya
// no tienen que importar areaControls en su HTML. Si la petición falla, la
// barra se queda con su anclaje de respaldo.
if (typeof window !== 'undefined' && typeof window.cargarAreaControls !== 'function') {
  window.cargarAreaControls = function () {
    if (typeof window.miPlugin_areaControls === 'function') {
      return Promise.resolve(window.miPlugin_areaControls);
    }
    if (window.__cargarAreaControlsPromesa) return window.__cargarAreaControlsPromesa;

    let base = null;
    const scriptsBase = document.getElementsByTagName('script');
    for (let i = scriptsBase.length - 1; i >= 0; i--) {
      const src = scriptsBase[i].src || '';
      if (/(?:^|\/)(?:mapInfo|attribution)\/[^/]+\.js(?:[?#]|$)/.test(src)) {
        base = src;
        break;
      }
    }
    if (!base) {
      for (let j = scriptsBase.length - 1; j >= 0; j--) {
        const src = scriptsBase[j].src || '';
        if (/areaControls\/areaControls\.js(?:[?#]|$)/.test(src)) {
          base = src;
          break;
        }
      }
    }
    if (!base) base = document.baseURI;
    const urlJs = /areaControls\/areaControls\.js(?:[?#]|$)/.test(base)
      ? base.split('#')[0].split('?')[0]
      : new URL('../areaControls/areaControls.js', base).href;
    const urlCss = new URL('areaControls.css', urlJs).href;

    window.__cargarAreaControlsPromesa = new Promise(function (resolver) {
      let pendientes = 0;
      let terminado = false;
      function terminar() {
        if (terminado) return;
        terminado = true;
        const Clase = (typeof window.miPlugin_areaControls === 'function')
          ? window.miPlugin_areaControls : null;
        if (!Clase) {
          console.warn('areaControls: no se pudo cargar ext/areaControls; se usará el anclaje de respaldo.');
        }
        resolver(Clase);
      }
      function pendienteMenos() {
        pendientes -= 1;
        if (pendientes <= 0) terminar();
      }

      // Hoja de estilos: una sola por URL y por documento.
      const cssNorm = urlCss.split('#')[0];
      let cssYa = false;
      const enlaces = document.getElementsByTagName('link');
      for (let k = 0; k < enlaces.length; k++) {
        if (enlaces[k].rel === 'stylesheet' && (enlaces[k].href || '').split('#')[0] === cssNorm) {
          cssYa = true;
          break;
        }
      }
      if (!cssYa) {
        pendientes += 1;
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = urlCss;
        link.onload = pendienteMenos;
        link.onerror = pendienteMenos;
        (document.head || document.documentElement).appendChild(link);
      }

      // Script: si ya está en la página no se duplica (redeclararía la clase).
      if (typeof window.miPlugin_areaControls === 'function') {
        if (pendientes === 0) terminar();
        return;
      }
      const jsNorm = urlJs.split('#')[0];
      let scriptExistente = null;
      const scripts = document.getElementsByTagName('script');
      for (let m = 0; m < scripts.length; m++) {
        if ((scripts[m].src || '').split('#')[0] === jsNorm) {
          scriptExistente = scripts[m];
          break;
        }
      }
      pendientes += 1;
      if (scriptExistente) {
        scriptExistente.addEventListener('load', pendienteMenos);
        scriptExistente.addEventListener('error', pendienteMenos);
        if (scriptExistente.readyState === 'loaded' || scriptExistente.readyState === 'complete') {
          pendienteMenos();
        } else {
          // Si ya terminó sin dejarnos escuchar el evento, no esperar indefinidamente.
          setTimeout(pendienteMenos, 1500);
        }
      } else {
        const s = document.createElement('script');
        s.src = urlJs;
        s.async = false;
        s.onload = pendienteMenos;
        s.onerror = pendienteMenos;
        (document.head || document.documentElement).appendChild(s);
      }
    });
    return window.__cargarAreaControlsPromesa;
  };
}

// Exponer la clase en el namespace IDEE.plugin (y global directo).
if (typeof window !== 'undefined') {
  window.miPlugin_attribution = miPlugin_attribution;
  window.IDEE = window.IDEE || {};
  window.IDEE.plugin = window.IDEE.plugin || {};
  window.IDEE.plugin.miPlugin_attribution = miPlugin_attribution;
  window.M = window.M || {};
  window.M.plugin = window.M.plugin || {};
  window.M.plugin.miPlugin_attribution = miPlugin_attribution;
}
