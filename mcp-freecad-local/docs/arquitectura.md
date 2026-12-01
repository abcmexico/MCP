# Arquitectura inicial

## Componentes

1. **Servidor MCP en Python**: proceso `stdio` administrado por Codex Desktop.
2. **Puente GUI de FreeCAD**: complemento Python instalado en la carpeta de
   módulos del usuario de FreeCAD. Escucha únicamente en `127.0.0.1` y usa un
   token local.
3. **Ejecutor headless**: `FreeCADCmd` procesa una solicitud independiente y
   termina; no requiere que el usuario mantenga una consola abierta.
4. **Motor de operaciones validadas**: recibe nombres de operación y parámetros
   tipados; no acepta código Python arbitrario.
5. **Motor BOM**: extrae propiedades, cantidades, geometría, densidad, costo y
   moneda; genera las salidas solicitadas.

## Modos de ejecución

### Visible

El servidor usa el puente de una instancia abierta. Si no existe y no hay otra
instancia de FreeCAD en ejecución, puede iniciar una instancia controlada y
esperar a que el puente esté listo. Si FreeCAD ya está abierto sin el puente,
no abre una segunda ventana: informa que debe reiniciarse para cargar el
complemento. Las operaciones se envían al hilo principal mediante una señal Qt.

Las operaciones de creación usan `FreeCADCmd` por defecto. Para mostrar el
resultado se crea y valida primero el archivo y después se llama a
`freecad_open_document`. Así un fallo visual no deja una creación a medias ni
provoca reintentos que abran varias ventanas.

### Sin interfaz

El servidor localiza `FreeCADCmd`, crea una solicitud temporal y ejecuta un
worker controlado. El proceso devuelve JSON y termina. No se usa
`FreeCADGui`, por lo que las operaciones que dependan exclusivamente de la
interfaz no estarán disponibles en este modo. Cada ejecución usa archivos de
configuración aislados y conserva un log en `runtime/logs`. El cliente lee la
respuesta JSON antes de esperar la terminación del proceso y detiene el proceso
si continúa abierto después de responder.

## Protección de archivos

Las operaciones de escritura reciben un destino explícito. Por defecto se crea
una copia en `projects/<cliente>/<proyecto>/work`. El original se conserva en
su ruta de origen. Si el usuario autoriza escribir sobre el original, se crea
primero un respaldo en `backups` y se requiere confirmación.

## BOM

La extracción intenta usar, en este orden, propiedades del objeto y después el
catálogo `catalogs/materials.csv`:

- `PartNumber`, `Description`, `Material`, `Quantity`, `UnitCost`, `Currency`;
- volumen y caja envolvente de `Shape`;
- densidad y costo unitario del catálogo.

La agrupación usa `PartNumber` cuando existe y, como alternativa, la etiqueta
del objeto. Si no hay densidad, peso y cantidad física no se estiman. El BOM
jerárquico conserva niveles; el BOM plano suma cantidades por clave.

