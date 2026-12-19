'use strict';

function initMap() {
  updateConfigBaseLayer();

  const mapajs = M.map({
    container: 'mapaID',
    zoom: 2,
  });
  window.mapajs = mapajs;

  mapajs.addPlugin(new IDEE.plugin.miPlugin_cambioImpl({
    buttonTitle: 'Cambiar implementación',
    mapsFunction: initMap,
    sameMap: true,
    shareView: true,
    shareLayers: true,
  }));
  // GeoTIFF en 3D. En 2D no hace nada: lo dibuja OpenLayers con
  // ol.source.GeoTIFF. En 3D instala la implementación de Cesium, que es la que
  // falta en el bundle (medido: IDEE.impl.layer.GeoTIFF es undefined ahí).
  if (window.geotiffLayer && typeof window.geotiffLayer.instalar === 'function') {
    window.geotiffLayer.instalar();
  }

  mapajs.addPlugin(new IDEE.plugin.miPlugin_baseLayer({ rows: 1 }));
  mapajs.addPlugin(new IDEE.plugin.miPlugin_layerSwitcher());

  // Restaurar capas cargadas dinámicamente si las hay (tras swap 2D/3D)
  if (typeof window.aplicarCapasSubidas === 'function') {
    setTimeout(() => {
      window.aplicarCapasSubidas(mapajs);
    }, 300);
  }

  return mapajs;
}

function updateConfigBaseLayer() {
  const Base_IGNBaseTodo_TMS_2 = new IDEE.layer.TMS({
    url: 'https://tms-ign-base.idee.es/1.0.0/IGNBaseTodo/{z}/{x}/{-y}.jpeg',
    legend: 'IGNBaseTodo_2',
    visible: true,
    isBase: true,
    tileGridMaxZoom: 17,
    name: 'IGNBaseTodo_2',
    attribution: '<p><b>Mapa base</b>: <a style="color: #0000FF" href="https://www.scne.es" target="_blank">SCNE</a></p>',
  }, {
    crossOrigin: 'anonymous',
    displayInLayerSwitcher: false,
  });

  IDEE.addQuickLayers({
    Base_IGNBaseTodo_TMS_2: Base_IGNBaseTodo_TMS_2,
  });

  const tms_2 = {
    base: 'QUICK*Base_IGNBaseTodo_TMS_2',
  };

  IDEE.config('tms', tms_2);
  IDEE.config.backgroundlayers = [
    {
      id: 'mapa',
      title: 'Callejero',
      imgPreview: 'img/IGNBase.png',
      layers: [
        'QUICK*Base_IGNBaseTodo_TMS_2',
      ],
    },
    {
      id: 'imagen',
      title: 'Imagen',
      imgPreview: 'img/imagen.png',
      layers: [
        'QUICK*BASE_PNOA_MA_TMS',
      ],
    },
  ];

  IDEE.proxy(false);
}

initMap();
