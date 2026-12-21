# API-IDEE 1.2.0 — copia local

Esta carpeta contiene una copia local de la API-IDEE **1.2.0** (descargada desde
`https://componentes.idee.es/api-idee/`), para que la Galería de mapas no dependa de la disponibilidad
del servicio de la IDEE.

## Consultar la versión vigente en el servidor

Endpoint oficial del estado de versiones de la API-IDEE:

```
https://componentes.idee.es/api-idee/api/actions/version
```

- `number`: versión de la API-IDEE
- `number-ol`: versión de OpenLayers integrada
- `number-cesium`: versión de CesiumJS integrada

## Archivos incluidos (origen: https://componentes.idee.es/api-idee/)

| Archivo | Tamaño |
|---|---|
| `apiidee-1.2.0.cesium.min.js` | 8 092 189 bytes |
| `apiidee-1.2.0.ol.min.js` | 5 008 630 bytes |
| `apiidee-1.2.0.cesium.min.css` | 572 290 bytes |
| `apiidee-1.2.0.ol.min.css` | 555 115 bytes |
| `configuration-1.2.0.js` | 4 674 bytes |
| `browser-polyfill.js` | 66 968 bytes |

## Cómo actualizar esta copia

Si el servicio de la IDEE publica una versión nueva (`number` distinto de 1.2.0 en el endpoint
anterior), descargar los archivos correspondientes con el nuevo número de versión en el nombre
y actualizar las referencias en los `index.html` de la galería (patrón `../../js/api-idee/...`).
