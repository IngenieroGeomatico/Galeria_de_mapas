const { test, expect } = require('@playwright/test');

const BASE = 'http://localhost:8765';

test.describe('MVTLayer base (muestra)', () => {
  test('crearCapasBaseTipos ofrece una capa MVT base cuando MVT está disponible', async ({ page }) => {
    await page.goto(`${BASE}/ext/_comun/showcase.html?ext=MVTLayer`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.mapajs && window.mapajs.getLayers && window.mapajs.getLayers().length > 0, null, { timeout: 30000 });
    await page.waitForTimeout(3000);
    const bases = await page.evaluate(() => {
      if (typeof window.crearCapasBaseTipos !== 'function') return [];
      return window.crearCapasBaseTipos().map(b => ({
        id: b.id,
        title: b.title,
        layerNames: (b.layers || []).map(l => (l && (l.name || l.legend || l.type)) || null),
        isBase: (b.layers || []).map(l => !!(l && l.isBase === true)),
      }));
    });
    const mvt = bases.find(b => b.id === 'mvtbase' || (b.title || '').toLowerCase().includes('mvt'));
    expect(mvt).toBeTruthy();
    expect(mvt.layerNames.join(' ')).toMatch(/MVT|BTN/i);
    expect(mvt.isBase.some(Boolean)).toBe(true);
  });
});
