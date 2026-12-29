# Estilo de capa COPC (`ext/copcEstilo`)

Plugin de API-IDEE/API-CNIG que añade un panel colapsable para cambiar el
estilo de color de una capa `IDEE.layer.COPC` entre **color natural (RGB)** y
**clasificación LAS**. Hereda de `miPlugin_base` (`ext/pluginBase`) el panel
lateral, la integración con el supraplugin y el contrato de estado 2D/3D.

## Uso

```html
<link rel="stylesheet" href="../../ext/pluginBase/pluginBase.css" />
<link rel="stylesheet" href="../../ext/copcEstilo/copcEstilo.css" />
<script src="../../ext/pluginBase/pluginBase.js"></script>
<script src="../../ext/copcEstilo/copcEstilo.js"></script>

<script>
  map.addPlugin(new IDEE.plugin.miPlugin_copcEstilo({
    capa: 'COPC',          // legend/name de la capa COPC (o la propia capa)
    modo: 'rgb',           // 'rgb' | 'classification'
    position: 'TL',
  }));
</script>
```

## Notas

- El `CopcDataSource` de `copcesium` (guardado en `capa._copcDs`) expone el
  setter `colorMode` (`rgb`, `intensity`, `classification`, `elevation`).
- La leyenda usa la paleta de clasificación de `ext/copcLayer/copcesium.js`.
- La carga del COPC es asíncrona: el plugin guarda la preferencia en
  `capa._copcOpciones.colorMode` y la aplica cuando el datasource está listo.
- El estado del plugin (`modo` y `capa`) se conserva al cambiar 2D/3D
  mediante `getState`/`setState` de `miPlugin_base`.
