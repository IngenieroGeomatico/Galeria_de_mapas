
function parseCSV(csvString) {
    const rows = [];
    let currentRow = [];
    let currentField = '';
    let inQuotes = false;

    for (let i = 0; i < csvString.length; i++) {
        const char = csvString[i];
        const nextChar = csvString[i + 1];

        if (inQuotes) {
            if (char === '"' && nextChar === '"') {
                // Handle escaped quotes
                currentField += '"';
                i++; // Skip the next quote
            } else if (char === '"') {
                // End of quoted field
                inQuotes = false;
            } else {
                // Add character to field
                currentField += char;
            }
        } else {
            if (char === '"') {
                // Start of quoted field
                inQuotes = true;
            } else if (char === ',') {
                // End of field
                currentRow.push(currentField);
                currentField = '';
            } else if (char === '\n') {
                // End of row
                currentRow.push(currentField);
                rows.push(currentRow[0]);
                currentRow = [];
                currentField = '';
            } else {
                // Add character to field
                currentField += char;
            }
        }
    }

    // Add the last field and row if present
    if (currentField || currentRow.length) {
        currentRow.push(currentField);
        rows.push(currentRow[0]);
    }

    return rows;
}


/**
 * Convierte una cadena CSV en un objeto JSON.
 * 
 * @param {string} csvString - La cadena CSV que contiene los datos a convertir.
 * @param {string|boolean} [id=false] - El nombre de la columna que se usará como ID único. Si es `false`, se genera un array de objetos.
 * @returns {Object|Array} Un objeto JSON con los datos. Si se especifica un `id`, devuelve un objeto con claves de ID; de lo contrario, devuelve un array de objetos.
 * 
 * @example
 * const csvData = "id;name;age\n1;John;30\n2;Jane;25";
 * const jsonData = csvToJson(csvData, 'id');
 * console.log(jsonData);
 * 
 * const csvData = "id;name;age\n1;John;30\n2;Jane;25";
 * const jsonData = csvToJson(csvData, 'id');
 * console.log(jsonData);
 * // Salida esperada: { "1": { id: "1", name: "John", age: "30" }, "2": { id: "2", name: "Jane", age: "25" } }
 * 
 * 
 * const csvDataNoId = "name;age\nJohn;30\nJane;25";
 * const jsonDataNoId = csvToJson(csvDataNoId);
 * console.log(jsonDataNoId);
 * // Salida esperada: [ { name: "John", age: "30" }, { name: "Jane", age: "25" } ]
 */
function csvToJson(csvString, id = false, headerRow=0) {
    const rows = csvString.split("\n");
    const headers = rows[headerRow].split(";").map(h => h.trim());

    const jsonData = id ? {} : [];

    for (let i = 1; i < rows.length; i++) {
        const values = rows[i].split(";").map(v => v.trim());

        // Validar si la fila tiene el mismo número de valores que los encabezados
        if (values.length !== headers.length) {
            console.warn(`Fila ${i} no tiene el mismo número de valores que los encabezados. Se omite.`);
            continue;
        }

        const obj = {};
        let idKey = null;

        for (let j = 0; j < headers.length; j++) {
            const key = headers[j];
            const value = values[j];

            obj[key] = value;

            if (id && key === id) {
                idKey = value; // Guardar el valor del campo que actúa como ID
            }
        }

        if (id && idKey) {
            jsonData[idKey] = obj; // Asignar el objeto con el valor del campo ID como clave
        } else {
            jsonData.push(obj); // Agregar el objeto al array
        }
    }

    return jsonData;
}


/**
 * Convierte una cadena CSV en un objeto GeoJSON.
 * 
 * @param {string} csvString - La cadena CSV que contiene los datos a convertir.
 * @param {string} [long="long"] - El nombre de la columna que contiene la longitud (eje X).
 * @param {string} [lat="lat"] - El nombre de la columna que contiene la latitud (eje Y).
 * @param {string|boolean} [WKT=false] - El nombre de la columna que contiene datos en formato WKT (Well-Known Text). Si es `false`, se usan las columnas de longitud y latitud.
 * @returns {Object} Un objeto GeoJSON con la información del CSV.
 * 
 * @example
 * const csvData = "name;long;lat\nPoint A;-73.935242;40.730610";
 * const geoJson = csvToGeoJson(csvData);
 * console.log(geoJson);
 */
function csvToGeoJson({csvString, long = "long", lat = "lat", WKT = false, advancedParse = false}) {
    
    if (advancedParse){
        rows = parseCSV(csvString)
        headers = rows[0].split(";").map(h => h.trim());
        
    
    } else {
        rows = csvString.split("\n")
        headers = rows[0].split(";").map(h => h.trim());
    }
        


    const geojsonData = {
        type: "FeatureCollection",
        features: []
    };

    for (let i = 1; i < rows.length; i++) {
        const values = rows[i].split(";").map(v => v.trim());

        if (values.length !== headers.length) {
            console.warn(`Fila ${i} no coincide con los encabezados`);
            continue; // Ignorar filas mal formateadas
        }

        const feature = {
            type: "Feature",
            properties: {},
            geometry: {
                type: "Point",
                coordinates: []
            }
        };

        let geojsonLong = null, geojsonLat = null;

        for (let j = 0; j < headers.length; j++) {
            const key = headers[j];
            const value = values[j];

            if (WKT && key === WKT) {
                feature.geometry = WKTToGeoJson(value);
            } else {
                if (key === long) {
                    geojsonLong = parseFloat(value.replace(",", "."));
                } else if (key === lat) {
                    geojsonLat = parseFloat(value.replace(",", "."));
                } else {
                    feature.properties[key] = value;
                }
            }
        }

        if (!WKT) {
            if (isFinite(geojsonLong) && isFinite(geojsonLat)) {
                feature.geometry.coordinates = [geojsonLong, geojsonLat];
            } else {
                console.warn(`Coordenadas inválidas en fila ${i}`);
                continue; // Ignorar si las coordenadas no son válidas
            }
        }

        geojsonData.features.push(feature);
    }

    return geojsonData;
}

/**
 * Convierte una cadena en formato WKT a un objeto GeoJSON.
 * 
 * @param {string} wktString - La cadena WKT que representa un objeto geométrico.
 * @returns {Object} Un objeto GeoJSON equivalente a la geometría del WKT.
 * 
 * @example
 * const wkt = "POINT(-73.935242 40.730610)";
 * const geoJson = WKTToGeoJson(wkt);
 * console.log(geoJson);
 */
function WKTToGeoJson(wktString) {
    // Extraer el tipo de geometría (ej: POINT, LINESTRING, etc.)
    const geometryType = wktString.match(/^[A-Z]+/)[0];
    
    // Extraer las coordenadas
    const coordinatesString = wktString.match(/\((.+)\)/)[1];
    let coordinates;

    switch (geometryType) {
        case "POINT":
            coordinates = coordinatesString
                .split(" ")
                .map(Number);
            return {
                type: "Point",
                coordinates: coordinates
            };

        case "LINESTRING":
            coordinates = coordinatesString
                .split(",")
                .map(coord => coord.trim().split(" ").map(Number));
            return {
                type: "LineString",
                coordinates: coordinates
            };

        case "POLYGON":
            coordinates = coordinatesString
                .split("),(") // Divide en cada anillo exterior/interior
                .map(ring => ring.replace(/[()]/g, "").split(",").map(coord => coord.trim().split(" ").map(Number)));
            return {
                type: "Polygon",
                coordinates: coordinates
            };

        case "MULTIPOINT":
            coordinates = coordinatesString
                .split(",")
                .map(coord => coord.trim().split(" ").map(Number));
            return {
                type: "MultiPoint",
                coordinates: coordinates
            };

        case "MULTILINESTRING":
            coordinates = coordinatesString
                .split("),(")
                .map(line => line.replace(/[()]/g, "").split(",").map(coord => coord.trim().split(" ").map(Number)));
            return {
                type: "MultiLineString",
                coordinates: coordinates
            };

        case "MULTIPOLYGON":
            coordinates = coordinatesString
                .split(")),((") // Divide en polígonos
                .map(polygon => polygon.replace(/[()]/g, "").split("),(").map(ring => ring.split(",").map(coord => coord.trim().split(" ").map(Number))));
            return {
                type: "MultiPolygon",
                coordinates: coordinates
            };

        default:
            throw new Error(`Tipo de geometría no soportado: ${geometryType}`);
    }
}

/**
 * Convierte un array de objetos JSON a un objeto GeoJSON de tipo FeatureCollection.
 *
 * @param {Array<Object>} jsonArray - Array de objetos JSON que contiene los datos a convertir a GeoJSON.
 * @param {string} latKey - Nombre de la propiedad en los objetos JSON que contiene la latitud.
 * @param {string} lonKey - Nombre de la propiedad en los objetos JSON que contiene la longitud.
 * @returns {Object} Un objeto GeoJSON de tipo FeatureCollection con cada elemento del array como una Feature.
 *
 * @example
 * const jsonArray = [
 *   { id: "A", name: "Location1", latitude: 0, longitude: 0, population: 500 },
 *   { id: "B", name: "Location2", latitude: 1, longitude: 1, population: 1000 }
 * ];
 * 
 * const geoJson = jsonToGeoJson_fromLongLat(jsonArray, 'latitude', 'longitude');
 * // Resultado esperado:
 * // {
 * //   type: "FeatureCollection",
 * //   features: [
 * //     { type: "Feature", properties: { id: "A", name: "Location1", population: 500 }, geometry: { type: "Point", coordinates: [0, 0] } },
 * //     { type: "Feature", properties: { id: "B", name: "Location2", population: 1000 }, geometry: { type: "Point", coordinates: [1, 1] } }
 * //   ]
 * // }
 */
function jsonToGeoJson_fromLongLat(jsonArray, lonKey, latKey) {
    return {
        type: "FeatureCollection",
        features: jsonArray.map(item => {
            const { [latKey]: lat, [lonKey]: lon, ...properties } = item;
            return {
                type: "Feature",
                properties: properties,
                geometry: {
                    type: "Point",
                    coordinates: [lon, lat]
                }
            };
        })
    };
}





/**
 * Convierte un array de objetos JSON en un GeoJSON de tipo FeatureCollection.
 *
 * @param {Object[]} jsonArray - Array de objetos JSON que contienen datos geoespaciales.
 * @param {string} geometryField - Nombre del campo que contiene la geometría en formato GeoJSON.
 * @returns {Object} Un objeto GeoJSON de tipo FeatureCollection.
 *
 * @example
 * const data = [
 *   {
 *     id: 1,
 *     name: "Punto A",
 *     geometry: { type: "Point", coordinates: [40.4168, -3.7038] }
 *   },
 *   {
 *     id: 2,
 *     name: "Punto B",
 *     geometry: { type: "Point", coordinates: [40.4178, -3.7048] }
 *   }
 * ];
 * 
 * const geojson = jsonToGeoJson(data, "geometry");
 * console.log(geojson);
 * 
 * // Salida:
 * // {
 * //   "type": "FeatureCollection",
 * //   "features": [
 * //     {
 * //       "type": "Feature",
 * //       "properties": { "id": 1, "name": "Punto A" },
 * //       "geometry": { "type": "Point", "coordinates": [40.4168, -3.7038] }
 * //     },
 * //     {
 * //       "type": "Feature",
 * //       "properties": { "id": 2, "name": "Punto B" },
 * //       "geometry": { "type": "Point", "coordinates": [40.4178, -3.7048] }
 * //     }
 * //   ]
 * // }
 */
function jsonToGeoJson(jsonArray, geometryField) {
    return {
      type: "FeatureCollection",
      features: jsonArray.map(item => {
        const geometryGJSON = item[geometryField]
        // Desestructuramos item y excluimos geometry
        const { geometry: _, ...properties } = item; // _ se usa para ignorar la propiedad geometry
        return {
          type: "Feature",
          properties: properties, // Solo las propiedades sin geometry
          geometry: geometryGJSON // Se asigna el geometry que se pasa como argumento
        };
      })
    };
  }


/**
 * Convierte un SVG en formato de texto en un objeto GeoJSON.
 *
 * @param {string} svgText - El SVG en formato de texto.
 * @param {Array} bbox - La extensión geográfica [minLng, minLat, maxLng, maxLat].
 * @returns {Object} - El objeto en formato GeoJSON.
 */

function svgToGeoJSON(svgInput, bbox) {
  const [minLng, minLat, maxLng, maxLat] = bbox;

  // 1) Aceptar tanto texto SVG como elemento <svg>
  let svgEl;
  if (typeof svgInput === 'string') {
    const doc = new DOMParser().parseFromString(svgInput, 'image/svg+xml');
    const err = doc.querySelector('parsererror');
    if (err) throw new Error('Error al parsear SVG: ' + (err.textContent || '').trim());
    svgEl = doc.documentElement;
  } else if (
    svgInput &&
    svgInput.nodeType === 1 && // Nodo elemento
    String(svgInput.tagName).toLowerCase() === 'svg'
  ) {
    svgEl = svgInput;
  } else {
    throw new Error('svgInput debe ser texto SVG o un elemento <svg> válido.');
  }

  // 2) Obtener viewBox (incluyendo offset x/y). Fallback a width/height o getBBox.
  const vb = svgEl.viewBox?.baseVal;
  let vbX = vb ? vb.x : 0;
  let vbY = vb ? vb.y : 0;
  let vbW = vb ? vb.width : parseFloat(svgEl.getAttribute('width') || svgEl.clientWidth || 0);
  let vbH = vb ? vb.height : parseFloat(svgEl.getAttribute('height') || svgEl.clientHeight || 0);

  if (!vbW || !vbH) {
    // Si faltan dimensiones, intentamos con getBBox (puede fallar si no está en árbol renderizable)
    try {
      const b = svgEl.getBBox();
      vbX = b.x; vbY = b.y; vbW = b.width; vbH = b.height;
      // Opcional: fijar viewBox para consistencia
      svgEl.setAttribute('viewBox', `${vbX} ${vbY} ${vbW} ${vbH}`);
    } catch (e) {
      throw new Error('No se pudieron determinar las dimensiones del SVG (viewBox/width/height/getBBox).');
    }
  }

  // 3) Escalas (teniendo en cuenta el offset del viewBox)
  const scaleX = x => minLng + ((x - vbX) / vbW) * (maxLng - minLng);
  const scaleY = y => maxLat - ((y - vbY) / vbH) * (maxLat - minLat); // invertimos Y

  // Tolerancia (en unidades SVG) para convertir curvas en polilíneas sin
  // generar puntos redundantes ni perder detalle.
  const tolerancia = Math.max(vbW, vbH) / 2000;

  // ---------------------------------------------------------------------------
  // Matrices affine de SVG [a, b, c, d, e, f]:
  //   x' = a*x + c*y + e
  //   y' = b*x + d*y + f
  // ---------------------------------------------------------------------------
  const multiplicar = (A, B) => [
    A[0] * B[0] + A[2] * B[1],
    A[1] * B[0] + A[3] * B[1],
    A[0] * B[2] + A[2] * B[3],
    A[1] * B[2] + A[3] * B[3],
    A[0] * B[4] + A[2] * B[5] + A[4],
    A[1] * B[4] + A[3] * B[5] + A[5],
  ];

  const parsearTransform = (texto) => {
    let matriz = [1, 0, 0, 1, 0, 0];
    if (!texto) return matriz;
    const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
    let coincidencia;
    while ((coincidencia = re.exec(texto)) !== null) {
      const tipo = coincidencia[1];
      const numeros = (coincidencia[2].match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || [])
        .map(Number);
      let t = [1, 0, 0, 1, 0, 0];
      switch (tipo) {
        case 'matrix':
          if (numeros.length >= 6) t = numeros.slice(0, 6);
          break;
        case 'translate':
          t = [1, 0, 0, 1, numeros[0] || 0, numeros.length > 1 ? numeros[1] : 0];
          break;
        case 'scale':
          t = [numeros[0] || 1, 0, 0, numeros.length > 1 ? numeros[1] : (numeros[0] || 1), 0, 0];
          break;
        case 'rotate': {
          const ang = (numeros[0] || 0) * Math.PI / 180;
          const cos = Math.cos(ang), sin = Math.sin(ang);
          const rot = [cos, sin, -sin, cos, 0, 0];
          if (numeros.length >= 3) {
            const cx = numeros[1], cy = numeros[2];
            t = multiplicar(
              multiplicar([1, 0, 0, 1, cx, cy], rot),
              [1, 0, 0, 1, -cx, -cy]
            );
          } else {
            t = rot;
          }
          break;
        }
        case 'skewX':
          t = [1, 0, Math.tan((numeros[0] || 0) * Math.PI / 180), 1, 0, 0];
          break;
        case 'skewY':
          t = [1, Math.tan((numeros[0] || 0) * Math.PI / 180), 0, 1, 0, 0];
          break;
        default:
          break;
      }
      matriz = multiplicar(matriz, t);
    }
    return matriz;
  };

  const matrizDePath = (path) => {
    let matriz = [1, 0, 0, 1, 0, 0];
    let nodo = path;
    while (nodo && nodo !== svgEl) {
      const tr = nodo.getAttribute && nodo.getAttribute('transform');
      if (tr) matriz = multiplicar(parsearTransform(tr), matriz);
      nodo = nodo.parentElement;
    }
    return matriz;
  };

  // ---------------------------------------------------------------------------
  // Muestreo de curvas (Bézier cúbica/cuadrática y arco elíptico)
  // ---------------------------------------------------------------------------
  const distanciaASegmento = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const largo2 = dx * dx + dy * dy;
    if (largo2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
    let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / largo2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  };

  const subdividirCubica = (p0, p1, p2, p3, profundidad, salida) => {
    const desvio = Math.max(
      distanciaASegmento(p1, p0, p3),
      distanciaASegmento(p2, p0, p3)
    );
    if (profundidad >= 10 || desvio <= tolerancia) {
      salida.push(p3);
      return;
    }
    const p01 = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
    const p12 = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
    const p23 = [(p2[0] + p3[0]) / 2, (p2[1] + p3[1]) / 2];
    const p012 = [(p01[0] + p12[0]) / 2, (p01[1] + p12[1]) / 2];
    const p123 = [(p12[0] + p23[0]) / 2, (p12[1] + p23[1]) / 2];
    const p0123 = [(p012[0] + p123[0]) / 2, (p012[1] + p123[1]) / 2];
    subdividirCubica(p0, p01, p012, p0123, profundidad + 1, salida);
    subdividirCubica(p0123, p123, p23, p3, profundidad + 1, salida);
  };

  const subdividirCuadratica = (p0, p1, p2, profundidad, salida) => {
    if (profundidad >= 10 || distanciaASegmento(p1, p0, p2) <= tolerancia) {
      salida.push(p2);
      return;
    }
    const p01 = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
    const p12 = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
    const p012 = [(p01[0] + p12[0]) / 2, (p01[1] + p12[1]) / 2];
    subdividirCuadratica(p0, p01, p012, profundidad + 1, salida);
    subdividirCuadratica(p012, p12, p2, profundidad + 1, salida);
  };

  // Convierte un arco elíptico SVG (parametrización de punto final) en puntos.
  const muestrearArco = (x0, y0, rx, ry, rotacion, arcoMayor, barrido, x, y) => {
    rx = Math.abs(rx);
    ry = Math.abs(ry);
    if (rx === 0 || ry === 0) return [[x, y]];
    if (x0 === x && y0 === y) return [];
    const phi = rotacion * Math.PI / 180;
    const cosPhi = Math.cos(phi), sinPhi = Math.sin(phi);
    const dx2 = (x0 - x) / 2, dy2 = (y0 - y) / 2;
    const x1p = cosPhi * dx2 + sinPhi * dy2;
    const y1p = -sinPhi * dx2 + cosPhi * dy2;
    const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
    if (lambda > 1) {
      const raiz = Math.sqrt(lambda);
      rx *= raiz;
      ry *= raiz;
    }
    const numerador = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
    const denominador = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
    const signo = arcoMayor === barrido ? -1 : 1;
    const coef = denominador === 0 ? 0 : signo * Math.sqrt(Math.max(0, numerador / denominador));
    const cxp = coef * (rx * y1p / ry);
    const cyp = coef * (-ry * x1p / rx);
    const cx = cosPhi * cxp - sinPhi * cyp + (x0 + x) / 2;
    const cy = sinPhi * cxp + cosPhi * cyp + (y0 + y) / 2;
    const vectorAngulo = (ux, uy, vx, vy) => {
      const dot = ux * vx + uy * vy;
      const le = Math.hypot(ux, uy) * Math.hypot(vx, vy);
      let ang = Math.acos(Math.max(-1, Math.min(1, le === 0 ? 0 : dot / le)));
      if (ux * vy - uy * vx < 0) ang = -ang;
      return ang;
    };
    const theta1 = vectorAngulo(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
    let deltaTheta = vectorAngulo(
      (x1p - cxp) / rx, (y1p - cyp) / ry,
      (-x1p - cxp) / rx, (-y1p - cyp) / ry
    );
    if (!barrido && deltaTheta > 0) deltaTheta -= 2 * Math.PI;
    if (barrido && deltaTheta < 0) deltaTheta += 2 * Math.PI;

    const radioMax = Math.max(rx, ry);
    const anguloPaso = radioMax > 0
      ? Math.min(Math.PI / 8, 2 * Math.acos(Math.max(-1, Math.min(1, 1 - tolerancia / radioMax))))
      : Math.PI / 8;
    const pasos = Math.max(2, Math.min(360, Math.ceil(Math.abs(deltaTheta) / Math.max(anguloPaso, 0.01))));
    const salida = [];
    for (let k = 1; k <= pasos; k++) {
      const ang = theta1 + deltaTheta * (k / pasos);
      const lx = rx * Math.cos(ang) * cosPhi - ry * Math.sin(ang) * sinPhi;
      const ly = rx * Math.cos(ang) * sinPhi + ry * Math.sin(ang) * cosPhi;
      salida.push([cx + lx, cy + ly]);
    }
    // El último punto debe coincidir exactamente con el punto final.
    if (salida.length) salida[salida.length - 1] = [x, y];
    return salida;
  };

  // ---------------------------------------------------------------------------
  // Tokenizador de `d` y construcción de anillos por subtrazado
  // ---------------------------------------------------------------------------
  const parsearPathData = (d) => {
    const tokens = [];
    let i = 0;
    while (i < d.length) {
      const c = d[i];
      if (/\s|,/.test(c)) { i++; continue; }
      if (/[a-zA-Z]/.test(c)) {
        tokens.push({ tipo: 'cmd', valor: c });
        i++;
        continue;
      }
      if (/[0-9+\-.]/.test(c)) {
        const inicio = i;
        if (d[i] === '+' || d[i] === '-') i++;
        let conDigito = false;
        while (i < d.length && /[0-9]/.test(d[i])) { i++; conDigito = true; }
        if (d[i] === '.') {
          i++;
          while (i < d.length && /[0-9]/.test(d[i])) { i++; conDigito = true; }
        }
        if (!conDigito) { i = inicio + 1; continue; }
        if (d[i] === 'e' || d[i] === 'E') {
          const guardado = i;
          i++;
          if (d[i] === '+' || d[i] === '-') i++;
          let conExp = false;
          while (i < d.length && /[0-9]/.test(d[i])) { i++; conExp = true; }
          if (!conExp) i = guardado;
        }
        tokens.push({ tipo: 'num', valor: parseFloat(d.slice(inicio, i)) });
        continue;
      }
      i++;
    }
    return tokens;
  };

  // ---------------------------------------------------------------------------
  // Recorrer paths y construir GeoJSON (soporta transform, curvas y huecos)
  // ---------------------------------------------------------------------------
  const features = [];
  const paths = svgEl.querySelectorAll('path');

  paths.forEach(path => {
    const d = path.getAttribute('d');
    if (!d) return;

    const matriz = matrizDePath(path);
    const transformarPunto = (px, py) => {
      const tx = matriz[0] * px + matriz[2] * py + matriz[4];
      const ty = matriz[1] * px + matriz[3] * py + matriz[5];
      return [scaleX(tx), scaleY(ty)];
    };

    const tokens = parsearPathData(d);
    const subcaminos = [];
    let x = 0, y = 0;
    let sx = 0, sy = 0;
    let actual = null;
    let comando = null;
    let ultimoTipo = '';
    let ctrlCubico = null;
    let ctrlCuadratico = null;
    let i = 0;

    const asegurarSubcamino = () => {
      if (!actual) {
        sx = x;
        sy = y;
        actual = [transformarPunto(x, y)];
      }
    };

    const cerrarSubcamino = (porZ) => {
      if (actual && actual.length > 0) {
        // Limpiar puntos consecutivos duplicados
        const limpio = [];
        for (let k = 0; k < actual.length; k++) {
          const p = actual[k];
          const previo = limpio[limpio.length - 1];
          if (!previo || Math.abs(p[0] - previo[0]) > 1e-12 || Math.abs(p[1] - previo[1]) > 1e-12) {
            limpio.push(p);
          }
        }
        if (limpio.length >= 3) {
          const primero = limpio[0];
          const ultimo = limpio[limpio.length - 1];
          if (Math.abs(primero[0] - ultimo[0]) > 1e-12 || Math.abs(primero[1] - ultimo[1]) > 1e-12) {
            limpio.push([primero[0], primero[1]]);
          }
          if (limpio.length >= 4) subcaminos.push(limpio);
        }
      }
      actual = null;
      if (porZ) {
        x = sx;
        y = sy;
      }
    };

    const moverA = (nx, ny) => {
      cerrarSubcamino(false);
      x = nx;
      y = ny;
      sx = nx;
      sy = ny;
      actual = [transformarPunto(x, y)];
    };

    const lineaA = (nx, ny) => {
      asegurarSubcamino();
      x = nx;
      y = ny;
      actual.push(transformarPunto(x, y));
    };

    const emitirPuntos = (puntos) => {
      for (let k = 0; k < puntos.length; k++) {
        x = puntos[k][0];
        y = puntos[k][1];
        actual.push(transformarPunto(x, y));
      }
    };

    while (i < tokens.length) {
      if (tokens[i].tipo === 'cmd') {
        comando = tokens[i].valor;
        i++;
      }
      if (!comando) { i++; continue; }
      const relativo = comando === comando.toLowerCase();
      const tipo = comando.toUpperCase();
      const aridad = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }[tipo];
      if (aridad === undefined) {
        comando = null;
        continue;
      }
      if (aridad === 0) {
        cerrarSubcamino(true);
        ctrlCubico = null;
        ctrlCuadratico = null;
        ultimoTipo = 'Z';
        comando = null;
        continue;
      }
      let hayNumeros = true;
      for (let k = 0; k < aridad; k++) {
        if (!tokens[i + k] || tokens[i + k].tipo !== 'num') { hayNumeros = false; break; }
      }
      if (!hayNumeros) {
        comando = null;
        continue;
      }
      const v = [];
      for (let k = 0; k < aridad; k++) v.push(tokens[i + k].valor);
      i += aridad;

      switch (tipo) {
        case 'M': {
          let nx = v[0], ny = v[1];
          if (relativo) { nx += x; ny += y; }
          moverA(nx, ny);
          ctrlCubico = null;
          ctrlCuadratico = null;
          ultimoTipo = 'M';
          // Pares siguientes = lineto implícito (relativo o absoluto según la letra)
          comando = relativo ? 'l' : 'L';
          break;
        }
        case 'L': {
          let nx = v[0], ny = v[1];
          if (relativo) { nx += x; ny += y; }
          lineaA(nx, ny);
          ctrlCubico = null;
          ctrlCuadratico = null;
          ultimoTipo = 'L';
          break;
        }
        case 'H': {
          let nx = v[0];
          if (relativo) nx += x;
          lineaA(nx, y);
          ctrlCubico = null;
          ctrlCuadratico = null;
          ultimoTipo = 'H';
          break;
        }
        case 'V': {
          let ny = v[0];
          if (relativo) ny += y;
          lineaA(x, ny);
          ctrlCubico = null;
          ctrlCuadratico = null;
          ultimoTipo = 'V';
          break;
        }
        case 'C': {
          const p0 = [x, y];
          const p1 = [v[0] + (relativo ? x : 0), v[1] + (relativo ? y : 0)];
          const p2 = [v[2] + (relativo ? x : 0), v[3] + (relativo ? y : 0)];
          const p3 = [v[4] + (relativo ? x : 0), v[5] + (relativo ? y : 0)];
          asegurarSubcamino();
          const salida = [];
          subdividirCubica(p0, p1, p2, p3, 0, salida);
          emitirPuntos(salida);
          ctrlCubico = p2;
          ctrlCuadratico = null;
          ultimoTipo = 'C';
          break;
        }
        case 'S': {
          const p0 = [x, y];
          const p1 = (ultimoTipo === 'C' || ultimoTipo === 'S') && ctrlCubico
            ? [2 * x - ctrlCubico[0], 2 * y - ctrlCubico[1]]
            : [x, y];
          const p2 = [v[0] + (relativo ? x : 0), v[1] + (relativo ? y : 0)];
          const p3 = [v[2] + (relativo ? x : 0), v[3] + (relativo ? y : 0)];
          asegurarSubcamino();
          const salida = [];
          subdividirCubica(p0, p1, p2, p3, 0, salida);
          emitirPuntos(salida);
          ctrlCubico = p2;
          ctrlCuadratico = null;
          ultimoTipo = 'S';
          break;
        }
        case 'Q': {
          const p0 = [x, y];
          const p1 = [v[0] + (relativo ? x : 0), v[1] + (relativo ? y : 0)];
          const p2 = [v[2] + (relativo ? x : 0), v[3] + (relativo ? y : 0)];
          asegurarSubcamino();
          const salida = [];
          subdividirCuadratica(p0, p1, p2, 0, salida);
          emitirPuntos(salida);
          ctrlCuadratico = p1;
          ctrlCubico = null;
          ultimoTipo = 'Q';
          break;
        }
        case 'T': {
          const p0 = [x, y];
          const p1 = (ultimoTipo === 'Q' || ultimoTipo === 'T') && ctrlCuadratico
            ? [2 * x - ctrlCuadratico[0], 2 * y - ctrlCuadratico[1]]
            : [x, y];
          const p2 = [v[0] + (relativo ? x : 0), v[1] + (relativo ? y : 0)];
          asegurarSubcamino();
          const salida = [];
          subdividirCuadratica(p0, p1, p2, 0, salida);
          emitirPuntos(salida);
          ctrlCuadratico = p1;
          ctrlCubico = null;
          ultimoTipo = 'T';
          break;
        }
        case 'A': {
          const nx = v[5] + (relativo ? x : 0);
          const ny = v[6] + (relativo ? y : 0);
          asegurarSubcamino();
          const puntos = muestrearArco(x, y, v[0], v[1], v[2], v[3] !== 0, v[4] !== 0, nx, ny);
          emitirPuntos(puntos);
          ctrlCubico = null;
          ctrlCuadratico = null;
          ultimoTipo = 'A';
          break;
        }
        default:
          break;
      }
    }
    cerrarSubcamino(false);

    if (!subcaminos.length) return;

    // Separar anillos exteriores y agujeros por contención (como compuestos SVG).
    const areas = subcaminos.map(anillo => {
      let a = 0;
      for (let k = 0; k < anillo.length - 1; k++) {
        a += anillo[k][0] * anillo[k + 1][1] - anillo[k + 1][0] * anillo[k][1];
      }
      return a / 2;
    });

    const puntoEnAnillo = (pt, anillo) => {
      let dentro = false;
      for (let k = 0; k < anillo.length - 1; k++) {
        const a = anillo[k], b = anillo[k + 1];
        const intersecta = ((a[1] > pt[1]) !== (b[1] > pt[1])) &&
          (pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]);
        if (intersecta) dentro = !dentro;
      }
      return dentro;
    };

    const padre = subcaminos.map(() => -1);
    for (let k = 0; k < subcaminos.length; k++) {
      const areaK = Math.abs(areas[k]);
      let mejor = -1;
      let mejorArea = Infinity;
      const punto = subcaminos[k][0];
      for (let j = 0; j < subcaminos.length; j++) {
        if (j === k) continue;
        const areaJ = Math.abs(areas[j]);
        if (areaJ <= areaK + 1e-14 || areaJ >= mejorArea) continue;
        if (puntoEnAnillo(punto, subcaminos[j])) {
          mejor = j;
          mejorArea = areaJ;
        }
      }
      padre[k] = mejor;
    }

    const profundidad = (idx) => {
      let d0 = 0;
      let p = padre[idx];
      while (p !== -1) {
        d0++;
        p = padre[p];
        if (d0 > subcaminos.length) break;
      }
      return d0;
    };

    const orientar = (anillo, ccw) => {
      const indice = subcaminos.indexOf(anillo);
      const area = areas[indice];
      const esCcw = area > 0;
      if (esCcw !== ccw) return anillo.slice().reverse();
      return anillo;
    };

    for (let k = 0; k < subcaminos.length; k++) {
      if (profundidad(k) % 2 !== 0) continue; // es agujero de otro anillo
      const exterior = orientar(subcaminos[k], true);
      const huecos = [];
      for (let j = 0; j < subcaminos.length; j++) {
        if (padre[j] === k) huecos.push(orientar(subcaminos[j], false));
      }
      features.push({
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [exterior, ...huecos] },
        properties: { id: path.id || null }
      });
    }
  });

  return { type: 'FeatureCollection', features };
}



/**
 * Convierte un JSON-LD a un GeoJSON válido.
 * 
 * El JSON-LD debe tener un campo `@graph` que contenga los datos. El parámetro `confJSON_LD` especifica 
 * el tipo de geometría, el campo de las coordenadas dentro de `@graph`, y los nombres de los subcampos 
 * que contienen la latitud y longitud.
 * 
 * @param {Object} jsonLd - El objeto JSON-LD a convertir.
 * @param {Object} confJSON_LD - Un objeto con el tipo de geometría, el campo de coordenadas y los subcampos de latitud y longitud.
 * @param {string} confJSON_LD.type - El tipo de geometría (por ejemplo, "Point", "LineString", "Polygon").
 * @param {string} confJSON_LD.field - El nombre del campo dentro de `@graph` que contiene las coordenadas.
 * @param {string} confJSON_LD.lat - El subcampo para la latitud (por defecto "latitude").
 * @param {string} confJSON_LD.long - El subcampo para la longitud (por defecto "longitude").
 * @returns {Object} - Un objeto GeoJSON válido.
 * @throws {Error} Si el formato del JSON-LD no es válido o faltan datos.
 */
function convertJsonLdToGeoJson(jsonLd, confJSON_LD) {
    // Validar que el JSON-LD contiene el campo @graph
    if (!jsonLd || !Array.isArray(jsonLd["@graph"])) {
        throw new Error('El JSON-LD debe contener un campo "@graph" con un array de datos.');
    }

    // Validar que confJSON_LD tenga los parámetros esperados
    if (!confJSON_LD || !confJSON_LD.type || !confJSON_LD.field) {
        throw new Error('El parámetro confJSON_LD debe contener "type" y "field".');
    }

    // Si el tipo es "Point", validar que existan latitud y longitud
    if (confJSON_LD.type === "Point" && (!confJSON_LD.lat || !confJSON_LD.long)) {
        throw new Error('Para el tipo "Point", confJSON_LD debe contener "lat" y "long".');
    }

    // Convertir cada elemento del @graph a un feature GeoJSON
    const features = jsonLd["@graph"].map(item => {
        // console.log(item)
        const geometryData = item[confJSON_LD.field];
        
        // Si las coordenadas no existen, se ignoran este elemento y se sigue con el siguiente
        if (!geometryData || geometryData[confJSON_LD.lat] == null || geometryData[confJSON_LD.long] == null) {
            console.warn(`Coordenadas faltantes para el campo "${confJSON_LD.field}" en el elemento con ID "${item["@id"]}". Se ignorará este elemento.`);
            return null;  // Retorna null para este elemento y se ignorará en el resultado final
        }

        // Crear el Feature con la geometría correspondiente
        const geometry = {
            type: confJSON_LD.type,
            coordinates: [geometryData[confJSON_LD.long], geometryData[confJSON_LD.lat]]
        };

        // Crear un feature GeoJSON
        return {
            type: "Feature",
            geometry,
            properties: Object.fromEntries(
                Object.entries(item).filter(([key]) => key !== confJSON_LD.field)
            )
        };
    });

    // Retornar el GeoJSON
    return {
        type: "FeatureCollection",
        features: features.filter(item => item !== null)
    };
}



/**
 * Convierte una coordenada en formato grados, minutos y segundos (GMS) a grados decimales (DD).
 *
 * @param {string} gms - La coordenada en formato "GG°MM'SS,S\"[N|S|E|W]".
 * @returns {number} La coordenada convertida a grados decimales.
 *
 * @example
 * // Convertir una latitud en formato GMS a decimal
 * const lat = convertGmsToDecimal("40°28'45,0\"N");
 * console.log(lat); // 40.479167
 *
 * // Convertir una longitud en formato GMS a decimal
 * const lon = convertGmsToDecimal("03°22'40,0\"W");
 * console.log(lon); // -3.377778
 */
function convertGmsToDecimal(gms) {

    if (typeof gms !== "string") {
        console.warn("El parámetro gms debe ser una cadena de texto.");
        return
    }

    const regex = /(\d+)°(\d+)'(\d+[\.,]?\d*)['"\s]*([NSEW])/;
    const match = gms.match(regex);

    if (!match) {
        throw new Error("Formato de coordenadas inválido: " + gms);
    }

    let [_, degrees, minutes, seconds, direction] = match;
    degrees = parseInt(degrees, 10);
    minutes = parseInt(minutes, 10);
    seconds = parseFloat(seconds.replace(",", "."));

    let decimal = degrees + minutes / 60 + seconds / 3600;

    if (direction === "S" || direction === "W") {
        decimal *= -1;
    }

    return decimal;
}

/**
 * Este método convierte una cadena WKT (Well-Known Text) de un sistema de
 * referencia de coordenadas (CRS) en un objeto JSON estructurado,
 * interpretando correctamente jerarquías, claves repetidas y valores anidados.
 *
 * - Si una clave aparece varias veces (como MEMBER), se agrupa en un array.
 * - Si un valor no tiene clave explícita, se asigna a "name".
 * - Si hay dos valores simples, se convierten en un objeto { clave: valor }.
 * - Si hay un solo valor, se devuelve directamente.
 *
 * @function
 * @param {string} wkt Cadena WKT que representa un sistema de referencia de coordenadas.
 * @returns {Object} Objeto JSON estructurado equivalente al WKT.
 */
function parseCRSWKTtoJSON(wkt) {
  const tokens = wkt.match(/"[^"]*"|[\[\],]|[^\s\[\],]+/g);
  let index = 0;

  function parseArrayOrObject(parentKey) {
    const values = [];
    let hasNested = false;

    while (index < tokens.length) {
      const token = tokens[index];

      if (token === ']') {
        index++;
        break;
      } else if (token === ',') {
        index++;
        continue;
      } else if (tokens[index + 1] === '[') {
        const key = tokens[index++];
        index++; // skip '['
        const value = parseArrayOrObject(key);
        values.push({ [key]: value });
        hasNested = true;
      } else {
        const value = parseValue(tokens[index++]);
        values.push(value);
      }
    }

    if (!hasNested) {
      if (values.length === 1) {
        return values[0];
      } else if (values.length === 2 && typeof values[0] !== 'object') {
        return { [values[0]]: values[1] };
      } else {
        return values;
      }
    } else {
      const obj = {};
      if (values.length > 0 && typeof values[0] !== 'object') {
        obj.name = values.shift();
      }
      for (const item of values) {
        if (typeof item === 'object' && !Array.isArray(item)) {
          const key = Object.keys(item)[0];
          const value = item[key];

          if (obj.hasOwnProperty(key)) {
            if (!Array.isArray(obj[key])) {
              obj[key] = [obj[key]];
            }
            obj[key].push(value);
          } else {
            obj[key] = value;
          }
        }
      }
      return obj;
    }
  }

  function parseValue(token) {
    if (token.startsWith('"') && token.endsWith('"')) {
      return token.slice(1, -1);
    } else if (!isNaN(token)) {
      return Number(token);
    } else {
      return token;
    }
  }

  function parseRoot() {
    const key = tokens[index++];
    index++; // skip first '['
    const value = parseArrayOrObject(key);
    return { [key]: value };
  }

  return parseRoot();
}




