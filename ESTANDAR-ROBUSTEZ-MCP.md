# Estándar de robustez para MCP locales

Versión del estándar: 1.0
Fecha de consolidación: 2026-12-01
Caso de referencia: `mcp-freecad-local`

## Propósito

Este documento registra los problemas encontrados durante la instalación,
actualización y aceptación del MCP local para FreeCAD, y los convierte en un
estándar reutilizable para los demás MCP del repositorio.

El objetivo no es solamente que una herramienta funcione una vez. El MCP debe
ser instalable por otra persona, identificable cuando existen varios MCP,
recuperable ante errores y verificable desde GitHub.

## Registro de problemas y controles resultantes

### 1. Selección ambigua del MCP

**Problema observado:** instrucciones como “actualiza este MCP” o “usa el MCP
de FreeCAD” no identifican qué servidor debe utilizarse cuando hay varios
servidores conectados.

**Control obligatorio:** toda instrucción de aceptación debe indicar:

- nombre del servidor en Codex;
- nombre del paquete local;
- carpeta esperada;
- herramienta MCP que debe ejecutarse;
- repositorio autorizado.

Ejemplo:

```text
Usa exclusivamente el servidor MCP llamado `freecad`, correspondiente al
paquete local `mcp-freecad-local`. No uses otro MCP. Ejecuta la herramienta
`freecad_update_from_github` con el repositorio oficial indicado.
```

### 2. Actualización mediante movimiento de carpetas

**Problema observado:** `Move-Item` falló porque el proceso MCP activo estaba
usando la carpeta de instalación.

**Control obligatorio:** el actualizador debe:

1. ejecutarse como proceso independiente;
2. conservar Codex abierto durante la copia;
3. crear el respaldo mediante `Copy-Item`;
4. copiar la nueva revisión sobre la carpeta existente;
5. ejecutar el instalador y la verificación;
6. indicar que Codex debe reiniciarse al terminar.

No debe mover ni eliminar la carpeta activa como parte del flujo normal.

### 3. Instalación correcta no equivale a puente activo

**Problema observado:** `FreeCAD.exe`, `FreeCADCmd.exe` y el complemento
estaban instalados, pero FreeCAD había sido abierto antes de instalar el
complemento y no existía `bridge.json`.

**Control obligatorio:** el diagnóstico debe distinguir:

```text
installation_ok: true
ready_for_headless: true
ready_for_visible: false
bridge_active: false
```

`setup.ps1 -CheckOnly` confirma archivos y configuración. El servidor MCP debe
comprobar por separado que el puente responde realmente.

### 4. Ventanas duplicadas y procesos huérfanos

**Problema observado:** el flujo visual intentaba abrir FreeCAD, esperaba el
puente, agotaba el tiempo y permitía reintentos que generaban más ventanas.

**Control obligatorio:** antes de iniciar una GUI:

- reutilizar un puente activo;
- detectar una instancia existente de la aplicación;
- no abrir una segunda instancia si la primera no tiene el complemento activo;
- indicar que la aplicación debe reiniciarse;
- conservar el PID de cualquier proceso iniciado por el MCP;
- terminarlo si no aparece el puente dentro del límite.

Un timeout visual no debe provocar un reintento automático de una operación de
escritura.

### 5. Bloqueo de `FreeCADCmd`

**Problema observado:** las operaciones headless llegaron a esperar 180
segundos aunque las pruebas directas de FreeCADCmd sí podían crear y guardar
un modelo.

**Controles obligatorios:**

- usar configuraciones `user.cfg` y `system.cfg` aisladas por ejecución, con
  estructura válida para la aplicación;
- no compartir esos archivos de configuración con una instancia GUI;
- guardar stdout y stderr en un log por operación;
- vigilar la respuesta JSON mientras el proceso sigue ejecutándose;
- devolver el resultado tan pronto como la respuesta sea válida;
- terminar el proceso si continúa abierto después de responder;
- detenerlo y registrar el log si vence el timeout;
- incluir PID, operación, ruta del log y etapa fallida en el error.

El cliente no debe esperar únicamente a que el proceso termine para revisar la
respuesta.

### 6. Reintentos peligrosos

**Problema observado:** después de un timeout se reintentó la creación y luego
se intentó una ruta visual alternativa sin confirmar si el primer proceso había
dejado un archivo válido.

**Control obligatorio:** para operaciones de escritura:

- un timeout produce estado `unknown`, no “falló sin consecuencias”;
- se comprueba si existe una respuesta válida;
- se inspecciona el archivo antes de repetir;
- no se repite automáticamente una escritura;
- el usuario debe autorizar el reintento si existe incertidumbre.

### 7. Colisión de nombres de salida

**Problema observado:** un documento nuevo podía intentar guardarse siempre como
`SoporteL.FCStd`, aunque ya existiera una versión anterior.

**Control obligatorio:** si el destino ya existe, el MCP debe crear un nombre
único con fecha y sufijo, o pedir confirmación antes de sobrescribirlo. Nunca
debe reemplazar silenciosamente un resultado anterior.

### 8. Rutas relativas en workers

**Problema observado:** un archivo relativo se resolvía desde
`runtime\requests`, no desde la carpeta del proyecto.

**Control obligatorio:** el servidor debe convertir a rutas absolutas, antes de
enviar la solicitud al worker, todos los parámetros de ruta relevantes:

- `source_path`;
- `save_path`;
- `catalog_path`;
- `output_path`.

### 9. Uso de control externo de la computadora

**Problema observado:** cuando el puente no respondió, el flujo intentó usar
inspección visual o automatización de la interfaz.

**Control obligatorio:** un MCP local debe resolver la operación por sus propias
herramientas. Si la función visual no está disponible, debe informar el bloqueo
y no cambiar a Chrome, CUA u otra integración para fabricar un resultado.

## Arquitectura estándar recomendada

Para una operación que crea y muestra un archivo:

```text
health_check
    ↓
preflight de dependencia y proceso
    ↓
operación headless controlada
    ↓
validación del archivo generado
    ↓
exportación de resultados
    ↓
apertura visual mediante herramienta MCP separada
```

La creación headless y la visualización deben ser herramientas o etapas
separadas. Un fallo de la GUI no debe invalidar un archivo headless ya creado.

## Contrato mínimo de diagnóstico

Todo MCP local debe poder informar, como mínimo:

```json
{
  "server_name": "freecad",
  "package_name": "mcp-freecad-local",
  "package_root": "...",
  "server_module": "...",
  "python_executable": "...",
  "mcp_release": "...",
  "installation_ok": true,
  "ready_for_headless": true,
  "ready_for_visible": false,
  "bridge_active": false
}
```

Los diagnósticos deben indicar la acción siguiente en lenguaje sencillo. Por
ejemplo: “FreeCAD está instalado, pero el puente no está activo. Cierra y abre
FreeCAD nuevamente; Codex Desktop puede permanecer abierto”.

## Requisitos de actualización

Cada MCP debe incluir:

- actualización desde el repositorio oficial;
- validación estricta de la URL autorizada;
- confirmación explícita antes de iniciar;
- respaldo verificable;
- actualización en sitio o estrategia equivalente segura;
- ejecución de diagnóstico después de actualizar;
- instrucciones para reiniciar únicamente los procesos que deban recargar el
  código;
- recuperación mediante el respaldo.

El prompt de actualización debe identificar el servidor. No debe depender de
“este MCP”, “el MCP anterior” o una descripción visual ambigua.

## Matriz mínima de aceptación

Antes de publicar una revisión, probar:

- instalación limpia desde GitHub;
- `CheckOnly` exitoso;
- servidor correcto identificado cuando existen otros MCP;
- operación headless sin GUI abierta;
- operación headless con GUI abierta;
- operación visible con puente activo;
- GUI abierta sin puente;
- timeout del worker;
- proceso huérfano;
- respuesta válida antes de terminar el proceso;
- archivo de salida ya existente;
- ruta relativa y ruta absoluta;
- actualización con Codex abierto;
- respaldo creado y verificable;
- reinicio posterior del cliente y recarga del complemento.

Una aceptación no debe declarar éxito solo porque la aplicación está instalada.
Debe existir un archivo verificable, una respuesta estructurada y, cuando se
solicite visualización, un puente activo confirmado.

## Plantilla para otros MCP

Al crear o revisar otro MCP, copiar esta lista y completar los valores:

```text
Servidor en Codex:
Paquete local:
Carpeta de instalación:
Repositorio oficial:
Herramienta de diagnóstico:
Herramienta de actualización:
Proceso externo administrado:
Archivo de log:
Tiempo de inicio:
Tiempo máximo de operación:
Estrategia de respaldo:
Estrategia de recuperación:
Prueba headless:
Prueba visible:
Mensaje cuando falta una dependencia:
Mensaje cuando el proceso está instalado pero no activo:
```

## Estado del caso FreeCAD

La revisión de referencia incorporó:

- actualización independiente sin mover la carpeta activa;
- creación headless por defecto;
- herramienta visual separada;
- detección de instancias FreeCAD existentes;
- limpieza de procesos iniciados por el MCP;
- estado explícito del puente;
- normalización de rutas;
- aislamiento de configuración de `FreeCADCmd`;
- lectura temprana de respuestas;
- logs por operación;
- nombres únicos ante colisiones;
- instrucciones de aceptación que identifican el servidor `freecad`.

Este estándar debe revisarse cuando una nueva aceptación descubra un fallo de
ciclo de vida, instalación, actualización, diagnóstico o recuperación.
