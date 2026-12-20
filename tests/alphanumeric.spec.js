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

test.describe('AlphanumericLayer (muestra)', () => {
  test('muestra incluye una capa de cada tipo (CSV, JSON, GeoJSON, sin geometría y base)', async ({ page }) => {
    await page.goto(`${BASE}/ext/_comun/showcase.html?ext=alphanumericLayer`, { waitUntil: 'domcontentloaded' });
    await esperaMapa(page);
    await page.waitForTimeout(3000);
    const info = await page.evaluate(() => {
      const m = window.mapajs;
      const alphas = (m.getAlphanumericLayers ? m.getAlphanumericLayers() : []).map(a => ({
        name: a.name,
        isBase: a.isBase === true,
        hasGeometry: !!(a.hasGeometry && a.hasGeometry()),
        records: a.getRecords ? a.getRecords().length : 0,
      }));
      return { alphas };
    });
    const nombres = info.alphas.map(a => a.name);
    expect(nombres).toContain('alf_csv');
    expect(nombres).toContain('alf_json');
    expect(nombres).toContain('alf_geojson');
    expect(nombres).toContain('alf_sin_geometria');
    expect(nombres).toContain('alf_fromcsv');
    expect(nombres).toContain('alf_base');

    const csv = info.alphas.find(a => a.name === 'alf_csv');
    const json = info.alphas.find(a => a.name === 'alf_json');
    const geojson = info.alphas.find(a => a.name === 'alf_geojson');
    const sinGeom = info.alphas.find(a => a.name === 'alf_sin_geometria');
    const fromcsv = info.alphas.find(a => a.name === 'alf_fromcsv');
    const base = info.alphas.find(a => a.name === 'alf_base');

    expect(csv.hasGeometry).toBe(true);
    expect(csv.records).toBe(2);
    expect(json.hasGeometry).toBe(true);
    expect(json.records).toBe(2);
    expect(geojson.hasGeometry).toBe(true);
    expect(geojson.records).toBe(2);
    expect(sinGeom.hasGeometry).toBe(false);
    expect(sinGeom.records).toBe(2);
    expect(fromcsv.hasGeometry).toBe(true);
    expect(fromcsv.records).toBe(2);
    expect(base.isBase).toBe(true);
    expect(base.hasGeometry).toBe(true);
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
});
