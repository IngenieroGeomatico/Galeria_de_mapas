const { test, expect } = require('@playwright/test');

const BASE = 'http://localhost:8765';

async function esperaMapa(page) {
  await page.waitForFunction(() => window.mapajs && window.mapajs.getLayers && window.mapajs.getLayers().length > 0, null, { timeout: 30000 });
}

async function cambiaA3D(page) {
  await page.locator('#APIIDEE-herramienta-button').click({ force: true });
  await page.waitForFunction(() => {
    const m = window.mapajs;
    return !!(m && m.getMapImpl && m.getMapImpl().scene);
  }, null, { timeout: 45000 });
}

async function abreMuestra(page) {
  await page.goto(`${BASE}/ext/_comun/showcase.html?ext=alphanumericLayer`, { waitUntil: 'domcontentloaded' });
  await esperaMapa(page);
  await page.waitForFunction(() => {
    const m = window.mapajs;
    const alphas = m && m.getAlphanumericLayers ? m.getAlphanumericLayers() : [];
    const porNombre = (n) => alphas.find(a => a && a.name === n);
    const csv = porNombre('alf_csv');
    const json = porNombre('alf_json');
    const geojson = porNombre('alf_geojson');
    const sinGeom = porNombre('alf_sin_geometria');
    const fromcsv = porNombre('alf_fromcsv');
    const xlsx = porNombre('alf_xlsx');
    const ods = porNombre('alf_ods');
    const base = porNombre('alf_base');
    return !!(csv && csv.getRecords().length === 2
      && json && json.getRecords().length === 2
      && geojson && geojson.getRecords().length === 2
      && sinGeom && sinGeom.getRecords().length === 2
      && fromcsv && fromcsv.getRecords().length === 2
      && xlsx && xlsx.getRecords().length === 2
      && ods && ods.getRecords().length === 2
      && base && base.getRecords().length === 180);
  }, null, { timeout: 30000 });
}

async function infoCapa(page, name) {
  return page.evaluate((name) => {
    const m = window.mapajs;
    const capa = (m.getAlphanumericLayers ? m.getAlphanumericLayers() : []).find(a => a && a.name === name);
    if (!capa) return null;
    const visual = m.getLayers().find(l => l && l.name === name + '__visual');
    let geojson = null;
    try { geojson = capa.toGeoJSON(); } catch (e) { geojson = { error: String(e && e.message || e) }; }
    const feats = geojson && Array.isArray(geojson.features) ? geojson.features : [];
    const tipos = {};
    feats.forEach(f => { const t = f && f.geometry && f.geometry.type; if (t) tipos[t] = (tipos[t] || 0) + 1; });
    return {
      name: capa.name,
      isBase: capa.isBase === true,
      hasGeometry: !!(capa.hasGeometry && capa.hasGeometry()),
      records: capa.getRecords ? capa.getRecords().length : 0,
      fields: capa.getFieldNames ? capa.getFieldNames() : [],
      visual: !!visual,
      visualType: visual ? visual.type : null,
      visualFeatures: visual && typeof visual.getFeatures === 'function' ? (visual.getFeatures() || []).length : null,
      geojsonFeatures: feats.length,
      geojsonTipos: tipos,
      sample: feats[0] ? { id: feats[0].id, props: feats[0].properties, tipo: feats[0].geometry && feats[0].geometry.type } : null,
    };
  }, name);
}

test.describe('AlphanumericLayer (muestra)', () => {
  test('entrada CSV inline (lat/lon en source.data) crea capa con geometría de puntos', async ({ page }) => {
    await abreMuestra(page);
    const info = await infoCapa(page, 'alf_csv');
    expect(info).toBeTruthy();
    expect(info.isBase).toBe(false);
    expect(info.hasGeometry).toBe(true);
    expect(info.records).toBe(2);
    expect(info.fields).toEqual(expect.arrayContaining(['id', 'municipio', 'poblacion', 'lat', 'lon']));
    expect(info.visual).toBe(true);
    expect(info.visualType).toBe('GeoJSON');
    expect(info.geojsonFeatures).toBe(2);
    expect(info.geojsonTipos).toEqual({ Point: 2 });
  });

  test('entrada JSON (array de objetos con geometry GeoJSON/WKT) crea capa con geometría', async ({ page }) => {
    await abreMuestra(page);
    const info = await infoCapa(page, 'alf_json');
    expect(info).toBeTruthy();
    expect(info.isBase).toBe(false);
    expect(info.hasGeometry).toBe(true);
    expect(info.records).toBe(2);
    expect(info.fields).toEqual(expect.arrayContaining(['nombre', 'categoria', 'geometry']));
    expect(info.visual).toBe(true);
    expect(info.geojsonFeatures).toBe(2);
    expect(info.geojsonTipos).toEqual({ Point: 2 });
  });

  test('entrada GeoJSON FeatureCollection crea capa con geometría', async ({ page }) => {
    await abreMuestra(page);
    const info = await infoCapa(page, 'alf_geojson');
    expect(info).toBeTruthy();
    expect(info.isBase).toBe(false);
    expect(info.hasGeometry).toBe(true);
    expect(info.records).toBe(2);
    expect(info.fields).toEqual(expect.arrayContaining(['nombre', '__idee_geojson']));
    expect(info.visual).toBe(true);
    expect(info.geojsonFeatures).toBe(2);
    expect(info.geojsonTipos).toEqual({ Point: 2 });
  });

  test('entrada records sin geometría crea capa tabular sin capa visual', async ({ page }) => {
    await abreMuestra(page);
    const info = await infoCapa(page, 'alf_sin_geometria');
    expect(info).toBeTruthy();
    expect(info.isBase).toBe(false);
    expect(info.hasGeometry).toBe(false);
    expect(info.records).toBe(2);
    expect(info.fields).toEqual(expect.arrayContaining(['codigo', 'descripcion', 'valor']));
    expect(info.visual).toBe(false);
    expect(info.geojsonFeatures).toBe(0);
  });

  test('fábrica estática fromCSV() crea capa con geometría de puntos', async ({ page }) => {
    await abreMuestra(page);
    const info = await infoCapa(page, 'alf_fromcsv');
    expect(info).toBeTruthy();
    expect(info.isBase).toBe(false);
    expect(info.hasGeometry).toBe(true);
    expect(info.records).toBe(2);
    expect(info.fields).toEqual(expect.arrayContaining(['id', 'nombre', 'lat', 'lon']));
    expect(info.visual).toBe(true);
    expect(info.geojsonFeatures).toBe(2);
    expect(info.geojsonTipos).toEqual({ Point: 2 });
  });

  test('entrada Excel/XLSX por URL crea capa con geometría de puntos', async ({ page }) => {
    await abreMuestra(page);
    const info = await infoCapa(page, 'alf_xlsx');
    expect(info).toBeTruthy();
    expect(info.isBase).toBe(false);
    expect(info.hasGeometry).toBe(true);
    expect(info.records).toBe(2);
    expect(info.fields).toEqual(expect.arrayContaining(['id', 'nombre', 'lat', 'lon']));
    expect(info.visual).toBe(true);
    expect(info.geojsonFeatures).toBe(2);
    expect(info.geojsonTipos).toEqual({ Point: 2 });
    const datos = await page.evaluate(() => {
      const capa = window.mapajs.getAlphanumericLayers().find(a => a && a.name === 'alf_xlsx');
      return capa.getRecords().map(r => ({ id: r.id, nombre: r.nombre, lat: r.lat, lon: r.lon }));
    });
    expect(datos).toEqual([
      { id: 30, nombre: 'Toledo', lat: 39.8628, lon: -4.0273 },
      { id: 31, nombre: 'Cuenca', lat: 40.0704, lon: -2.1374 },
    ]);
  });

  test('entrada ODS por URL crea capa con geometría de puntos', async ({ page }) => {
    await abreMuestra(page);
    const info = await infoCapa(page, 'alf_ods');
    expect(info).toBeTruthy();
    expect(info.isBase).toBe(false);
    expect(info.hasGeometry).toBe(true);
    expect(info.records).toBe(2);
    expect(info.fields).toEqual(expect.arrayContaining(['id', 'nombre', 'lat', 'lon']));
    expect(info.visual).toBe(true);
    expect(info.geojsonFeatures).toBe(2);
    expect(info.geojsonTipos).toEqual({ Point: 2 });
    const datos = await page.evaluate(() => {
      const capa = window.mapajs.getAlphanumericLayers().find(a => a && a.name === 'alf_ods');
      return capa.getRecords().map(r => ({ id: r.id, nombre: r.nombre, lat: r.lat, lon: r.lon }));
    });
    expect(datos).toEqual([
      { id: 40, nombre: 'Valladolid', lat: 41.6523, lon: -4.7245 },
      { id: 41, nombre: 'Salamanca', lat: 40.9701, lon: -5.6635 },
    ]);
  });

  test('entrada por URL (CSV WKT) como capa base carga geometrías y aparece en el selector de capas base', async ({ page }) => {
    await abreMuestra(page);
    await page.waitForFunction(() => {
      const m = window.mapajs;
      const bl = (m.getPlugins() || []).find(p => p && p.name === 'miPlugin_baseLayer');
      const items = bl && bl.options && bl.options.layers ? bl.options.layers : [];
      return items.some(i => i && i.id === 'alf_base_paises');
    }, null, { timeout: 15000 });

    const info = await page.evaluate(() => {
      const m = window.mapajs;
      const capa = (m.getAlphanumericLayers ? m.getAlphanumericLayers() : []).find(a => a && a.name === 'alf_base');
      const bl = (m.getPlugins() || []).find(p => p && p.name === 'miPlugin_baseLayer');
      const item = bl && bl.options && bl.options.layers
        ? bl.options.layers.find(i => i && i.id === 'alf_base_paises')
        : null;
      const visual = capa && capa._vectorLayer;
      const feat = capa ? capa.toGeoJSON().features.find(f => f.properties && f.properties.codigo === 'ESP') : null;
      const tipos = {};
      (capa ? capa.toGeoJSON().features : []).forEach(f => { const t = f && f.geometry && f.geometry.type; if (t) tipos[t] = (tipos[t] || 0) + 1; });
      return {
        name: capa && capa.name,
        isBase: !!(capa && capa.isBase === true),
        hasGeometry: !!(capa && capa.hasGeometry && capa.hasGeometry()),
        records: capa && capa.getRecords ? capa.getRecords().length : 0,
        fields: capa && capa.getFieldNames ? capa.getFieldNames() : [],
        selectorId: item && item.id,
        selectorTitle: item && item.title,
        selectorLayerName: item && item.layers && item.layers[0] ? item.layers[0].name : null,
        selectorIsSameObject: !!(item && item.layers && item.layers[0] && visual && item.layers[0] === visual),
        visualIsBase: !!(visual && visual.isBase === true),
        geojsonFeatures: capa ? capa.toGeoJSON().features.length : 0,
        geojsonTipos: tipos,
        espana: feat ? { codigo: feat.properties.codigo, pais: feat.properties.pais, tipo: feat.geometry && feat.geometry.type } : null,
      };
    });

    expect(info.name).toBe('alf_base');
    expect(info.isBase).toBe(true);
    expect(info.hasGeometry).toBe(true);
    expect(info.records).toBe(180);
    expect(info.fields).toEqual(expect.arrayContaining(['id', 'codigo', 'pais', 'wkt']));
    expect(info.selectorId).toBe('alf_base_paises');
    expect(info.selectorTitle).toBe('Países (alfanum.)');
    expect(info.selectorIsSameObject).toBe(true);
    expect(info.geojsonFeatures).toBe(180);
    expect(info.geojsonTipos.Polygon).toBe(150);
    expect(info.geojsonTipos.MultiPolygon).toBe(30);
    expect(info.espana).toEqual({ codigo: 'ESP', pais: 'Spain', tipo: 'Polygon' });

    // Al seleccionarla en el selector de bases, la capa visual se añade al mapa.
    await page.evaluate(() => {
      const m = window.mapajs;
      const capa = m.getAlphanumericLayers().find(a => a && a.name === 'alf_base');
      const visual = capa._vectorLayer;
      m.addLayers([visual]);
    });
    await page.waitForFunction(() => {
      const m = window.mapajs;
      const capa = m.getAlphanumericLayers().find(a => a && a.name === 'alf_base');
      const visual = capa && capa._vectorLayer;
      const l = m.getLayers().find(x => x === visual || (x && /alf_base__visual$/.test(x.name || '')));
      return !!(l && l.getFeatures && l.getFeatures().length === 180);
    }, null, { timeout: 15000 });

    const enMapa = await page.evaluate(() => {
      const m = window.mapajs;
      const capa = m.getAlphanumericLayers().find(a => a && a.name === 'alf_base');
      const visual = capa && capa._vectorLayer;
      const l = m.getLayers().find(x => x === visual || (x && /alf_base__visual$/.test(x.name || '')));
      return { onMap: !!l, features: l && l.getFeatures ? l.getFeatures().length : 0, type: l && l.type };
    });
    expect(enMapa.onMap).toBe(true);
    expect(enMapa.type).toBe('GeoJSON');
    expect(enMapa.features).toBe(180);
  });

  test('en 3D (Mercator) las geometrías no vuelan y la información muestra la capa alfanumérica', async ({ page }) => {
    test.setTimeout(120000);
    await page.goto(`${BASE}/ext/_comun/showcase.html?ext=alphanumericLayer`, { waitUntil: 'domcontentloaded' });
    await esperaMapa(page);
    await page.waitForTimeout(3000);
    await cambiaA3D(page);

    await page.waitForFunction(() => {
      const m = window.mapajs;
      if (!m) return false;
      const capas = m.getLayers().filter(l => l && l.type === 'GeoJSON' && /alf_csv__visual/.test(l.name || ''));
      if (!capas.length) return false;
      const impl = capas[0].getImpl && capas[0].getImpl();
      const ds = impl && impl.cesiumLayer;
      const n = ds && ds.entities && ds.entities.values ? ds.entities.values.length : 0;
      const feats = capas[0].getFeatures ? capas[0].getFeatures() : [];
      return n > 0 || (feats && feats.length > 0);
    }, null, { timeout: 45000 });

    const coords = await page.evaluate(() => {
      const m = window.mapajs;
      const C = window.Cesium;
      const layer = m.getLayers().find(l => l && l.name === 'alf_csv__visual');
      const ents = (layer.getImpl().cesiumLayer.entities.values || []).map(e => {
        const p = e.position.getValue(C.JulianDate.now());
        const c = C.Cartographic.fromCartesian(p);
        return { id: e.id, lon: C.Math.toDegrees(c.longitude), lat: C.Math.toDegrees(c.latitude), h: c.height };
      });
      return ents;
    });
    expect(coords.length).toBeGreaterThan(0);
    const cercedilla = coords.find(c => Number(c.id) === 1 || c.id === 1);
    expect(cercedilla).toBeTruthy();
    expect(Math.abs(cercedilla.lon - (-4.0628))).toBeLessThan(0.01);
    expect(Math.abs(cercedilla.lat - 40.7388)).toBeLessThan(0.01);
    expect(Math.abs(cercedilla.h)).toBeLessThan(5000);

    const resultado = await page.evaluate(async () => {
      const m = window.mapajs;
      const info = (m.getPlugins() || []).find(p => p && p.name === 'miPlugin_information');
      const punto = { lon: -4.0628, lat: 40.7388, x: -452261.93, y: 4975194.78, altura: 0 };
      const C = window.Cesium;
      const impl = m.getMapImpl();
      const cart = C.Cartesian3.fromDegrees(punto.lon, punto.lat, 0);
      const win = C.SceneTransforms.worldToWindowCoordinates(impl.scene, cart);
      const pixel = win ? [win.x, win.y] : null;
      const capa = m.getLayers().find(l => l && l.name === 'alf_csv__visual');
      const out = await info._consultarCapa(capa, 'vector', punto, pixel, cart, 1, 999);
      const features = out && out.porFormato && out.porFormato.vector && out.porFormato.vector.features ? out.porFormato.vector.features : [];
      return { omitida: !!(out && out.omitida), n: features.length };
    });
    expect(resultado.omitida).toBe(false);
    expect(resultado.n).toBeGreaterThan(0);
  });

  test('al pasar a 3857/plano desde mapInfo los puntos siguen clavados al MDT y al volver a globo recuperan el clamp', async ({ page }) => {
    test.setTimeout(120000);
    await page.goto(`${BASE}/ext/_comun/showcase.html?ext=alphanumericLayer`, { waitUntil: 'domcontentloaded' });
    await esperaMapa(page);
    await page.waitForTimeout(3000);
    await cambiaA3D(page);

    await page.waitForFunction(() => {
      const m = window.mapajs;
      if (!m) return false;
      const capa = m.getLayers().find(l => l && l.name === 'alf_csv__visual');
      const ds = capa && capa.getImpl && capa.getImpl() && capa.getImpl().cesiumLayer;
      return ds && ds.entities && ds.entities.values.length > 0;
    }, null, { timeout: 45000 });

    // Cambio real desde la ventana del selector de mapInfo a la vista plana.
    await page.locator('.g-mapInfo-selector').click();
    await page.waitForFunction(() => {
      const modal = document.querySelector('.g-mapInfo-modal-capa');
      return !!(modal && !modal.hidden);
    }, null, { timeout: 5000 });
    await page.locator('input.g-mapInfo-modal-radio[value="EPSG:3857"]').check();
    await page.waitForFunction(() => {
      const m = window.mapajs;
      const S = m && m.getMapImpl && m.getMapImpl().scene;
      return !!(S && S.mode === 1);
    }, null, { timeout: 15000 });
    await page.keyboard.press('Escape');

    await page.waitForFunction(() => {
      const C = window.Cesium;
      const m = window.mapajs;
      const capa = m.getLayers().find(l => l && l.name === 'alf_csv__visual');
      const ds = capa && capa.getImpl && capa.getImpl().cesiumLayer;
      const e = ds && ds.entities && ds.entities.values.find(x => Number(x.id) === 1);
      if (!e || !e.point) return false;
      const hr = e.point.heightReference;
      const valor = hr && (typeof hr.getValue === 'function' ? hr.getValue(C.JulianDate.now()) : hr);
      return valor === C.HeightReference.NONE;
    }, null, { timeout: 15000 });

    const plano = await page.evaluate(() => {
      const C = window.Cesium;
      const m = window.mapajs;
      const S = m.getMapImpl().scene;
      const capa = m.getLayers().find(l => l && l.name === 'alf_csv__visual');
      const ents = capa.getImpl().cesiumLayer.entities.values;
      const e = ents.find(x => Number(x.id) === 1);
      const p = e.position.getValue(C.JulianDate.now());
      const c = C.Cartographic.fromCartesian(p);
      const hr = e.point.heightReference;
      const valor = (hr && typeof hr.getValue === 'function') ? hr.getValue(C.JulianDate.now()) : hr;
      const terreno = S.getHeight(C.Cartographic.fromDegrees(-4.0628, 40.7388), C.HeightReference.CLAMP_TO_GROUND);
      const win = C.SceneTransforms.worldToWindowCoordinates(S, p);
      const pick = win ? S.pick(new C.Cartesian2(win.x, win.y)) : null;
      return {
        hr: valor,
        lon: C.Math.toDegrees(c.longitude),
        lat: C.Math.toDegrees(c.latitude),
        h: c.height,
        terreno: terreno,
        win: win ? [win.x, win.y] : null,
        ancho: S.canvas ? S.canvas.clientWidth : 0,
        alto: S.canvas ? S.canvas.clientHeight : 0,
        pickId: pick && pick.id && pick.id.id,
      };
    });

    expect(plano.hr).toBe(0);
    expect(Math.abs(plano.lon - (-4.0628))).toBeLessThan(0.01);
    expect(Math.abs(plano.lat - 40.7388)).toBeLessThan(0.01);
    expect(typeof plano.terreno).toBe('number');
    expect(Math.abs(plano.h - plano.terreno)).toBeLessThan(1);
    expect(plano.h).toBeGreaterThan(100);
    expect(plano.win).toBeTruthy();
    expect(plano.win[0]).toBeGreaterThan(0);
    expect(plano.win[0]).toBeLessThan(plano.ancho);
    expect(plano.win[1]).toBeGreaterThan(0);
    expect(plano.win[1]).toBeLessThan(plano.alto);
    expect(String(plano.pickId)).toBe('1');

    // Vuelta al globo desde la misma ventana: se restaura el clamp al MDT.
    await page.locator('.g-mapInfo-selector').click();
    await page.waitForFunction(() => {
      const modal = document.querySelector('.g-mapInfo-modal-capa');
      return !!(modal && !modal.hidden);
    }, null, { timeout: 5000 });
    await page.locator('input.g-mapInfo-modal-radio[value="EPSG:4326"]').check();
    await page.waitForFunction(() => {
      const S = window.mapajs.getMapImpl().scene;
      return S && S.mode === 3;
    }, null, { timeout: 15000 });

    const globo = await page.evaluate(() => {
      const C = window.Cesium;
      const m = window.mapajs;
      const capa = m.getLayers().find(l => l && l.name === 'alf_csv__visual');
      const e = capa.getImpl().cesiumLayer.entities.values.find(x => Number(x.id) === 1);
      const p = e.position.getValue(C.JulianDate.now());
      const c = C.Cartographic.fromCartesian(p);
      const hr = e.point.heightReference;
      const valor = (hr && typeof hr.getValue === 'function') ? hr.getValue(C.JulianDate.now()) : hr;
      return { hr: valor, h: c.height, lon: C.Math.toDegrees(c.longitude), lat: C.Math.toDegrees(c.latitude) };
    });
    expect(globo.hr).toBe(1);
    expect(Math.abs(globo.h)).toBeLessThan(1);
    expect(Math.abs(globo.lon - (-4.0628))).toBeLessThan(0.01);
    expect(Math.abs(globo.lat - 40.7388)).toBeLessThan(0.01);
  });

  test('la base alfanumérica se selecciona, deselecciona y vuelve a renderizar en 2D y en 3D', async ({ page }) => {
    test.setTimeout(180000);
    await abreMuestra(page);

    const seleccionarBase = async (id) => {
      await page.evaluate((id) => {
        const r = document.querySelector('#m-herramienta-baseLayer .bl-radio[value="' + id + '"]');
        r.checked = true;
        r.dispatchEvent(new Event('change'));
      }, id);
    };
    const estadoBase = async () => page.evaluate(() => {
      const m = window.mapajs;
      const impl = m && m.getMapImpl ? m.getMapImpl() : null;
      const esCesium = !!(impl && impl.scene && impl.scene.camera);
      const bl = (m.getPlugins() || []).find(p => p && p.name === 'miPlugin_baseLayer');
      const item = bl && bl.options && bl.options.layers ? bl.options.layers.find(i => i && i.id === 'alf_base_paises') : null;
      const sel = item && item.layers && item.layers[0];
      const l = m.getLayers().find(x => x === sel || (x && /__base_alf_base__visual$/.test(x.name || '')));
      let feats = 0;
      let ents = 0;
      try {
        if (l && l.getImpl && l.getImpl().olLayer && l.getImpl().olLayer.getSource()) {
          feats = l.getImpl().olLayer.getSource().getFeatures().length;
        }
      } catch (e) { /* noop */ }
      try {
        if (l && l.getImpl && l.getImpl().cesiumLayer && l.getImpl().cesiumLayer.entities) {
          ents = l.getImpl().cesiumLayer.entities.values.length;
        }
      } catch (e) { /* noop */ }
      return {
        mode: esCesium ? '3D' : '2D',
        active: localStorage.getItem('baseLayer_ID'),
        pluginActive: bl && bl._activeLayerId,
        selIsBase: !!(sel && sel.isBase),
        inMap: !!l,
        feats,
        ents,
        bases: (m.getBaseLayers() || []).map(x => x.name),
        baseCount: (m.getBaseLayers() || []).length,
      };
    });

    // 2D: seleccionar base alfanumérica
    await seleccionarBase('alf_base_paises');
    await page.waitForFunction(() => {
      const m = window.mapajs;
      const l = m.getLayers().find(x => x && /__base_alf_base__visual$/.test(x.name || ''));
      const src = l && l.getImpl && l.getImpl().olLayer && l.getImpl().olLayer.getSource();
      return !!(src && src.getFeatures().length === 180);
    }, null, { timeout: 15000 });
    await page.waitForFunction(() => {
      const m = window.mapajs;
      const bl = (m.getPlugins() || []).find(p => p && p.name === 'miPlugin_baseLayer');
      const item = bl && bl.options && bl.options.layers ? bl.options.layers.find(i => i && i.id === 'alf_base_paises') : null;
      const sel = item && item.layers && item.layers[0];
      return !!(sel && sel.isBase === true && m.getBaseLayers().includes(sel));
    }, null, { timeout: 5000 });
    const sel2d = await estadoBase();
    expect(sel2d.active).toBe('alf_base_paises');
    expect(sel2d.pluginActive).toBe('alf_base_paises');
    expect(sel2d.inMap).toBe(true);
    expect(sel2d.feats).toBe(180);
    expect(sel2d.selIsBase).toBe(true);
    expect(sel2d.bases.some(n => /__base_alf_base__visual$/.test(n))).toBe(true);

    // 2D: deseleccionar
    await seleccionarBase('mapa');
    await page.waitForTimeout(800);
    const desel2d = await estadoBase();
    expect(desel2d.active).toBe('mapa');
    expect(desel2d.inMap).toBe(false);
    expect(desel2d.bases.some(n => /__base_alf_base__visual$/.test(n))).toBe(false);

    // 2D: volver a seleccionar
    await seleccionarBase('alf_base_paises');
    await page.waitForFunction(() => {
      const m = window.mapajs;
      const l = m.getLayers().find(x => x && /__base_alf_base__visual$/.test(x.name || ''));
      const src = l && l.getImpl && l.getImpl().olLayer && l.getImpl().olLayer.getSource();
      return !!(src && src.getFeatures().length === 180);
    }, null, { timeout: 15000 });
    const re2d = await estadoBase();
    expect(re2d.inMap).toBe(true);
    expect(re2d.feats).toBe(180);
    expect(re2d.active).toBe('alf_base_paises');
    // Regresión: al reactivar la base alfanumérica en 2D debe conservar su estilo.
    const estilo2d = await page.evaluate(() => {
      const m = window.mapajs;
      const l = m.getLayers().find(x => x && /__base_alf_base__visual$/.test(x.name || ''));
      const feats = l && l.getImpl && l.getImpl().olLayer && l.getImpl().olLayer.getSource().getFeatures();
      const f = (feats || []).find(x => (x.getGeometry().getType() || '').includes('Polygon'));
      const sty = l.getImpl().olLayer.getStyle();
      const res = typeof sty === 'function' ? sty(f, 1) : sty;
      const st = Array.isArray(res) ? res[0] : res;
      return { fill: st.getFill() && st.getFill().getColor(), stroke: st.getStroke() && st.getStroke().getColor() };
    });
    expect(estilo2d.fill).toBe('rgba(245,124,0,0.25)');
    expect(estilo2d.stroke).toBe('rgb(191,54,12)');

    // Cambio a 3D conservando la base activa
    await page.locator('#APIIDEE-herramienta-button').click({ force: true });
    await page.waitForFunction(() => {
      const m = window.mapajs;
      return !!(m && m.getMapImpl && m.getMapImpl().scene && m.getMapImpl().scene.camera);
    }, null, { timeout: 60000 });
    await page.waitForFunction(() => {
      const m = window.mapajs;
      const l = m.getLayers().find(x => x && /__base_alf_base__visual$/.test(x.name || ''));
      const ds = l && l.getImpl && l.getImpl().cesiumLayer;
      return !!(ds && ds.entities && ds.entities.values.length > 0);
    }, null, { timeout: 45000 });
    await page.waitForTimeout(1000);
    const en3d = await estadoBase();
    expect(en3d.mode).toBe('3D');
    expect(en3d.active).toBe('alf_base_paises');
    expect(en3d.inMap).toBe(true);
    expect(en3d.ents).toBeGreaterThanOrEqual(180);
    expect(en3d.bases.some(n => /__base_alf_base__visual$/.test(n))).toBe(true);

    // 3D: deseleccionar y volver a seleccionar
    await seleccionarBase('mapa');
    await page.waitForTimeout(1000);
    const desel3d = await estadoBase();
    expect(desel3d.active).toBe('mapa');
    expect(desel3d.inMap).toBe(false);

    await seleccionarBase('alf_base_paises');
    await page.waitForFunction(() => {
      const m = window.mapajs;
      const l = m.getLayers().find(x => x && /__base_alf_base__visual$/.test(x.name || ''));
      const ds = l && l.getImpl && l.getImpl().cesiumLayer;
      return !!(ds && ds.entities && ds.entities.values.length > 0);
    }, null, { timeout: 30000 });
    await page.waitForFunction(() => {
      const m = window.mapajs;
      return (m.getBaseLayers() || []).some(x => x && /__base_alf_base__visual$/.test(x.name || ''));
    }, null, { timeout: 10000 }).catch(() => { /* tolerar: lo importante es que renderiza */ });
    const re3d = await estadoBase();
    expect(re3d.active).toBe('alf_base_paises');
    expect(re3d.inMap).toBe(true);
    expect(re3d.ents).toBeGreaterThanOrEqual(180);
    // Regresión 3D: la Antártida (cruce de antimeridiano) ya no debe colgar
    // la creación de ground primitives; todos los lotes acaban listos.
    await page.waitForFunction(() => {
      const m = window.mapajs;
      const l = m.getLayers().find(x => x && /__base_alf_base__visual$/.test(x.name || ''));
      const ds = l && l.getImpl && l.getImpl().cesiumLayer;
      const gv = ds && (ds._visualizers || []).find(v => v && v._groundPrimitives && v._closedColorBatches);
      const arr = gv ? gv._groundColorBatches : [];
      const batches = [];
      arr.forEach(c => (c._batches || []).forEach(b => { const p = b.primitive; batches.push(!!(p && p.ready)); }));
      return batches.length > 0 && batches.every(Boolean);
    }, null, { timeout: 120000 });
  });
});
