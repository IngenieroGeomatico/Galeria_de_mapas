// eslint.config.js — configuración plana de ESLint del repositorio.
//
// Pensada para el MCP oficial de ESLint (`npx @eslint/mcp@latest`) y para
// `npm run lint`. El repositorio es JavaScript de navegador sin build, así que
// la configuración es deliberadamente ligera: detecta errores reales
// (claves duplicadas, código inalcanzable) y avisa de globals/variables sin
// usar, sin imponer un estilo que el código actual no sigue.

const globals = require('globals');

// Librerías de terceros: no se analizan (builds de OpenLayers, GDAL, jQuery…).
const IGNORADOS = [
  'node_modules/**',
  '**/*.min.js',
  'js/api-idee/**',
  'js/gdal/**',
  'js/geotiff/**',
  'js/h3/**',
  'js/jquery/**',
  'js/jsZIP/**',
  'js/kriging/**',
  'js/turf/**',
];

// Reglas comunes a todos los ficheros.
const REGLAS = {
  'no-dupe-keys': 'error',
  'no-unreachable': 'warn',
  'no-redeclare': 'warn',
  'no-unused-vars': ['warn', {
    args: 'none',
    caughtErrors: 'none',
    ignoreRestSiblings: true,
  }],
};

module.exports = [
  { ignores: IGNORADOS },
  {
    // Código de navegador del repositorio: visualizadores, extensiones y libs propias.
    files: ['mapas/**/*.js', 'ext/**/*.js', 'js/lib/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'script',
      globals: {
        ...globals.browser,
        // Globales de la API-IDEE y alias usados en todo el repositorio.
        IDEE: 'readonly',
        M: 'readonly',
        Cesium: 'readonly',
        ol: 'readonly',
        // Utilidades globales de js/lib/transforms/formats.js.
        parseCSV: 'readonly',
        csvToJson: 'readonly',
        csvToGeoJson: 'readonly',
        WKTToGeoJson: 'readonly',
        jsonToGeoJson_fromLongLat: 'readonly',
        jsonToGeoJson: 'readonly',
        svgToGeoJSON: 'readonly',
        convertJsonLdToGeoJson: 'readonly',
        convertGmsToDecimal: 'readonly',
        parseCRSWKTtoJSON: 'readonly',
      },
    },
    rules: {
      ...REGLAS,
      // Los scripts de navegador comparten globales entre ficheros (funciones
      // cargadas por <script> y helpers de ext/); no-undef aquí es ruido.
      'no-undef': 'off',
    },
  },
  {
    // Scripts y configuración de Node (CommonJS).
    files: ['scripts/**/*.js', '*.config.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: {
        ...globals.node,
      },
    },
    rules: {
      ...REGLAS,
      'no-undef': 'warn',
    },
  },
  {
    // Tests de Node/Playwright. Los callbacks de page.evaluate() se ejecutan
    // en el navegador, por eso también se declaran los globales de navegador.
    files: ['tests/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: {
        ...globals.node,
        ...globals.browser,
      },
    },
    rules: {
      ...REGLAS,
      'no-undef': 'warn',
    },
  },
];
