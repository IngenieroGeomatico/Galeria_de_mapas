const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

// Regresión: en ext/_comun/showcase.html?ext=cambioImpl el ejemplo genérico no
// pasaba `mapsFunction`, y al pulsar el botón fallaba con
// "TypeError: mapsFunction.same is not a function".
test('showcase: el ejemplo de cambioImpl pasa mapsFunction a window.mapa', () => {
  const fuente = fs.readFileSync('./ext/_comun/showcase.js', 'utf8');
  const inicio = fuente.indexOf("if (ext === 'cambioImpl')");
  const fin = fuente.indexOf("return 'const plugin = new IDEE.plugin.miPlugin_' + suffix", inicio);
  assert.ok(inicio !== -1 && fin > inicio, 'debe existir el caso específico de cambioImpl');
  const bloque = fuente.slice(inicio, fin);
  assert.match(bloque, /mapsFunction:\s*window\.mapa/);
});

// Regresión: al alternar 2D/3D la función de arranque recrea el mapa y el botón
// puede no existir todavía cuando el plugin intenta marcarlo; no debe lanzar
// "Cannot read properties of null (reading 'classList')".
test('cambioImpl: activate y deactivate toleran que el botón aún no exista', () => {
  const fuente = fs.readFileSync('./ext/cambioImpl/cambioImpl.js', 'utf8');
  assert.match(fuente, /if \(btn\) await btn\.classList\.add\("activated"\)/);
  assert.match(fuente, /if \(btn\) await btn\.classList\.remove\("activated"\)/);
});
