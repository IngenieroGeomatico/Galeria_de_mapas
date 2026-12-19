/* =====================================================================
   MVT
   ---------------------------------------------------------------------
   Teselas vectoriales del IGN, capa "municipio" de la tesela. En 3D la
   fachada la aporta ext/MVTLayer, y hay que instalarla antes de crear la capa.
   ===================================================================== */

function mapa() {
  // El servicio de teselas vectoriales manda CORS: se lee directamente.
  prepararFondo();

  mapajs = IDEE.map({
    container: 'mapaDIV',
    zoom: 10,
    center: { x: -413064, y: 4927841 },
  });

  // La extension se instala al cargarse, pero se vuelve a pedir aqui por si el
  // cambio 2D/3D acaba de recargar el bundle de la API.
  if (window.mvtLayer && typeof window.mvtLayer.instalar === 'function') {
    window.mvtLayer.instalar();
  }

  const capa = new IDEE.layer.MVT({
    url: 'https://vt-unidades-administrativas.ign.es/1.0.0/uadministrativa/{z}/{x}/{y}.pbf',
    name: 'Municipios',
    legend: 'Municipios (MVT)',
    layers: 'municipio',
    extract: false,
  }, {});

  mapajs.addLayers(capa);

  anadirPluginsTipos(mapajs, mapa);
  return mapajs;
}

mapa();
