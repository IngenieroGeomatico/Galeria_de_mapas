// tests/estilos.spec.js
// Comprueba que las hojas de estilo de ext/ no se escapan de su plugin:
//
//   1. Auditoría estática de los .css (no necesita navegador):
//      - nada de selectores de elemento ni `*` sueltos (button, div, h2...);
//      - nada de IDs sin prefijo ni anclados a un contenedor propio;
//      - las variables de :root/html llevan prefijo;
//      - los @import y url() locales apuntan a ficheros que existen;
//      - no se repite el mismo @import dentro de un fichero.
//   2. Aislamiento real: se carga una página anfitriona "hostil"
//      (tests/fixtures/aislamiento.html) con los nombres genéricos que usaban las
//      extensiones antes de encapsularse (button, .step, #play, #popup-box...),
//      se mide el estilo calculado de todo el documento y se vuelve a medir tras
//      cargar cada hoja de ext/. Si algo cambia, la hoja se está escapando.
//
// Requiere el repositorio servido por HTTP en el puerto 8765:
//   npx playwright test tests/estilos.spec.js
//   npm run test:estilos
//
// Por qué importa: al añadir un visualizador a una página web, sus CSS viajan
// con él. Un `button { ... }` o un `.step { ... }` en ext/ reescribe los botones
// o los pasos de la web anfitriona sin que nadie lo pida.

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

const BASE = 'http://localhost:8765';
const RAIZ = path.join(__dirname, '..');
const EXT = path.join(RAIZ, 'ext');

// IDs de la página anfitriona que las extensiones SÍ pueden tocar: los crea el
// propio visualizador (mapas/*/js/mapa.js) y son el contrato con el anfitrión.
const IDS_PERMITIDOS = ['cargaSVG', 'controlToast'];

// Prefijos admitidos en variables y clases propias.
const PREFIJOS = ['m-', 'g-', 'cmpv-', 'ls-', 'supra-', 'cat-', 'bl-', 'dash-', 'gr-', 'vf-', 'gp-', 'bq-', 'leyenda-', 'cam-', 'fph-'];

const ETIQUETAS = new Set(('html body div span p a ul ol li table thead tbody tr td th h1 h2 h3 h4 h5 h6 ' +
  'button input select textarea label img svg canvas iframe form section header footer nav main aside ' +
  'figure figcaption code pre strong em small br hr').split(' '));

// Clases genéricas: si aparecen sin anclar, afectan a la página anfitriona.
const GENERICAS = new Set(('step chapters navContent navStep navPointer mainStoryMap contentStoryMap ' +
  'header_contentStoryMap player-btn buttonDelay speed-menu speed-option arrowScroll center-cursor ' +
  'main header footer container row col panel button title content active open visible hidden icon ' +
  'text label popup-section popup-title popup-box opened collapsed campo-form buttonHerramienta').split(' '));

function hojasCss(dir = EXT, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) hojasCss(p, acc);
    else if (e.name.toLowerCase().endsWith('.css')) acc.push(p);
  }
  return acc;
}

// Hojas de las extensiones (la muestra común no viaja con el plugin).
const HOJAS = hojasCss().filter(f => f.replace(/\\/g, '/').indexOf('/ext/_comun/') === -1);

function relativo(abs) {
  return path.relative(RAIZ, abs).replace(/\\/g, '/');
}

// Selectores de un CSS, ignorando comentarios y el interior de @keyframes.
function selectores(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const salida = [];
  let buffer = '', profundidad = 0, clave = 0;
  for (const c of css) {
    if (c === '{') {
      const sel = buffer.trim();
      buffer = '';
      profundidad++;
      if (/^@(?:-webkit-)?keyframes\b/i.test(sel)) { clave = profundidad; continue; }
      if (sel && !clave) salida.push(sel);
      continue;
    }
    if (c === '}') { profundidad--; if (clave && profundidad < clave) clave = 0; buffer = ''; continue; }
    if (c === ';') { buffer = ''; continue; }
    buffer += c;
  }
  return salida;
}

function partes(selector) {
  const salida = [];
  let profundidad = 0, buffer = '';
  for (const c of selector) {
    if (c === '(' || c === '[') profundidad++;
    else if (c === ')' || c === ']') profundidad--;
    if (c === ',' && !profundidad) { salida.push(buffer); buffer = ''; continue; }
    buffer += c;
  }
  salida.push(buffer);
  return salida.map(s => s.trim()).filter(Boolean);
}

test.describe('auditoría estática de ext/*.css', () => {
  test('sin selectores de elemento ni * sueltos', () => {
    const fallos = [];
    for (const hoja of HOJAS) {
      for (const sel of selectores(fs.readFileSync(hoja, 'utf8'))) {
        for (const parte of partes(sel)) {
          const primero = parte.split(/[\s>+~]+/)[0];
          if (primero === '*' || ETIQUETAS.has(primero.toLowerCase())) {
            fallos.push(relativo(hoja) + '  ' + parte);
          }
        }
      }
    }
    expect(fallos, 'selectores que alcanzan a cualquier página anfitriona').toEqual([]);
  });

  test('sin IDs genéricos ni anclados al anfitrión', () => {
    const fallos = [];
    for (const hoja of HOJAS) {
      for (const sel of selectores(fs.readFileSync(hoja, 'utf8'))) {
        for (const parte of partes(sel)) {
          const primero = parte.split(/[\s>+~]+/)[0];
          if (!primero.startsWith('#')) continue;
          const id = primero.slice(1).split(/[.:[]/)[0];
          if (IDS_PERMITIDOS.indexOf(id) !== -1) continue;
          // Se admite si lleva prefijo propio del plugin.
          if (PREFIJOS.some(p => id.startsWith(p))) continue;
          fallos.push(relativo(hoja) + '  #' + id + '  (' + parte + ')');
        }
      }
    }
    expect(fallos, 'IDs sin prefijo; añádelos a IDS_PERMITIDOS si son hooks del anfitrión').toEqual([]);
  });

  test('sin clases genéricas sin anclar', () => {
    const fallos = [];
    for (const hoja of HOJAS) {
      for (const sel of selectores(fs.readFileSync(hoja, 'utf8'))) {
        for (const parte of partes(sel)) {
          const primero = parte.split(/[\s>+~]+/)[0];
          if (!primero.startsWith('.')) continue;
          const clase = primero.slice(1).split(/[.:[>]/)[0];
          if (!GENERICAS.has(clase)) continue;
          fallos.push(relativo(hoja) + '  .' + clase + '  (' + parte + ')');
        }
      }
    }
    expect(fallos, 'clases genéricas sin contenedor propio delante').toEqual([]);
  });

  test('variables :root con prefijo', () => {
    const fallos = [];
    for (const hoja of HOJAS) {
      const css = fs.readFileSync(hoja, 'utf8');
      const rx = /(:root|html)\s*\{([^}]*)\}/gi;
      let m;
      while ((m = rx.exec(css))) {
        for (const v of m[2].matchAll(/(--[A-Za-z0-9_-]+)\s*:/g)) {
          if (PREFIJOS.some(p => v[1].startsWith('--' + p))) continue;
          fallos.push(relativo(hoja) + '  ' + v[1]);
        }
      }
    }
    expect(fallos, 'variables globales sin prefijo').toEqual([]);
  });

  test('@import y url() locales apuntan a ficheros existentes', () => {
    const fallos = [];
    for (const hoja of HOJAS) {
      const css = fs.readFileSync(hoja, 'utf8');
      const importados = new Set();
      for (const m of css.matchAll(/@import\s+(?:url\()?["']([^"']+)["']/g)) {
        const destino = m[1];
        if (/^(https?:)?\/\//.test(destino) || destino.startsWith('data:')) continue;
        const abs = path.resolve(path.dirname(hoja), destino.split('?')[0]);
        if (!fs.existsSync(abs)) fallos.push(relativo(hoja) + '  @import ' + destino);
        const clave = path.relative(RAIZ, abs).toLowerCase();
        if (importados.has(clave)) fallos.push(relativo(hoja) + '  @import repetido ' + destino);
        importados.add(clave);
      }
      for (const m of css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
        const destino = m[1].trim();
        if (/^(https?:)?\/\//.test(destino) || /^(data|blob):/.test(destino) || destino.startsWith('#')) continue;
        const abs = path.resolve(path.dirname(hoja), destino.split('?')[0].split('#')[0]);
        if (!fs.existsSync(abs)) fallos.push(relativo(hoja) + '  url(' + destino + ')');
      }
    }
    expect(fallos, '@import/url() locales rotos').toEqual([]);
  });

  test('los html de ext/ no enlazan ficheros inexistentes', () => {
    const fallos = [];
    const htmls = [];
    (function recorrer(dir) {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) recorrer(p);
        else if (e.name.toLowerCase().endsWith('.html')) htmls.push(p);
      }
    })(EXT);
    for (const html of htmls) {
      const texto = fs.readFileSync(html, 'utf8');
      for (const m of texto.matchAll(/(?:href|src)\s*=\s*["']([^"']+)["']/g)) {
        const destino = m[1].trim();
        if (!destino || destino.startsWith('#') || /^(https?:)?\/\//.test(destino) || /^(data|mailto|javascript|blob):/.test(destino)) continue;
        const abs = path.resolve(path.dirname(html), destino.split('?')[0].split('#')[0]);
        if (!fs.existsSync(abs)) fallos.push(relativo(html) + '  ' + destino);
      }
    }
    expect(fallos, 'enlaces locales rotos en los html de ext/').toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Aislamiento real: la página anfitriona no puede cambiar de aspecto.
// ---------------------------------------------------------------------------

// Propiedades que se comparan. Son las que delatan un selector que se escapa:
// tipografía, cajas, colores y posición.
const PROPIEDADES = ['color', 'backgroundColor', 'backgroundImage', 'fontFamily', 'fontSize',
  'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'textAlign', 'textTransform',
  'textDecorationLine', 'whiteSpace', 'display', 'position', 'top', 'right', 'bottom', 'left',
  'marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'paddingTop', 'paddingRight',
  'paddingBottom', 'paddingLeft', 'width', 'height', 'borderTopWidth', 'borderRightWidth',
  'borderBottomWidth', 'borderLeftWidth', 'borderTopStyle', 'borderRightStyle',
  'borderBottomStyle', 'borderLeftStyle', 'borderTopColor', 'borderRightColor',
  'borderBottomColor', 'borderLeftColor', 'borderRadius', 'boxShadow', 'opacity',
  'visibility', 'transform', 'overflow', 'float', 'verticalAlign', 'zIndex', 'cursor',
  'listStyleType', 'boxSizing'];

// Instantánea del estilo calculado de todos los elementos del documento, en
// orden de aparición (una lista, no un objeto, para no depender de ids).
function instantanea(propiedades) {
  const nodos = Array.from(document.body.querySelectorAll('*')).filter(el => {
    return ['SCRIPT', 'LINK', 'STYLE', 'META'].indexOf(el.tagName) === -1;
  });
  return nodos.map(el => {
    const cs = getComputedStyle(el);
    const valores = {};
    for (const prop of propiedades) valores[prop] = cs[prop];
    return {
      etiqueta: el.tagName + (el.id ? '#' + el.id : '') + (el.className ? '.' + String(el.className).trim().split(/\s+/).join('.') : ''),
      valores
    };
  });
}

test('la página anfitriona no cambia al cargar cada hoja de ext/', async ({ page }) => {
  test.setTimeout(180000);
  await page.goto(BASE + '/tests/fixtures/aislamiento.html', { waitUntil: 'load' });

  const lineas = await page.evaluate(instantanea, PROPIEDADES);
  expect(lineas.length, 'la página de prueba debe tener elementos').toBeGreaterThan(10);

  const fugas = [];
  for (const hoja of HOJAS) {
    const url = '/' + relativo(hoja).split('/').map(encodeURIComponent).join('/');
    await page.evaluate(async href => {
      const enlace = document.createElement('link');
      enlace.rel = 'stylesheet';
      enlace.href = href;
      enlace.setAttribute('data-prueba', '1');
      const listo = new Promise(resolve => { enlace.onload = resolve; enlace.onerror = resolve; });
      document.head.appendChild(enlace);
      await listo;
    }, url);

    const despues = await page.evaluate(instantanea, PROPIEDADES);

    for (let i = 0; i < lineas.length; i++) {
      if (!despues[i]) continue;
      const antes = lineas[i].valores;
      const ahora = despues[i].valores;
      for (const prop of PROPIEDADES) {
        if (antes[prop] !== ahora[prop]) {
          fugas.push(relativo(hoja) + '  ' + lineas[i].etiqueta + '  ' + prop + ': ' + antes[prop] + ' -> ' + ahora[prop]);
        }
      }
    }

    // Se retira la hoja y se vuelve a la línea base para medir la siguiente.
    await page.evaluate(() => {
      document.querySelectorAll('link[data-prueba]').forEach(l => l.remove());
    });
  }

  // Se agrupa para que el mensaje no repita la misma hoja cien veces.
  const resumen = fugas.slice(0, 40);
  expect(fugas, 'fugas de estilo (primeras 40):\n  ' + resumen.join('\n  ')).toEqual([]);
});
