# Estándar de robustez para MCP locales

Versión del estándar: 1.6
Fecha de consolidación: 2026-12-01
Caso de referencia: `mcp-freecad-local`
Alcance: cualquier MCP local; FreeCAD es únicamente el caso de referencia.

## Propósito

Este documento registra los problemas encontrados durante la instalación,
actualización y aceptación del MCP local para FreeCAD, y los convierte en un
estándar reutilizable para los demás MCP del repositorio.

El objetivo no es solamente que una herramienta funcione una vez. El MCP debe
ser instalable por otra persona, identificable cuando existen varios MCP,
recuperable ante errores y verificable desde GitHub.

## Regla de generalidad

Este estándar tiene un núcleo independiente de la aplicación. Debe poder
aplicarse a un MCP de CAD, datos, RStudio, documentos, API, worker, GUI o
servicio local sin copiar supuestos de FreeCAD. En el núcleo se usan estos
marcadores:

```text
<APP_NAME>       aplicación integrada, si existe
<SERVER_NAME>    nombre exacto del servidor MCP
<PACKAGE_NAME>   nombre del paquete local
<PACKAGE_ROOT>   carpeta de instalación
<REPO_URL>       repositorio oficial autorizado
<HEALTH_TOOL>    herramienta de diagnóstico
<UPDATE_TOOL>    herramienta de actualización
<READ_TOOL>      herramienta principal de lectura
<WRITE_TOOL>     herramienta principal de escritura
<OPEN_TOOL>      herramienta para abrir o mostrar, si aplica
```

El contrato universal separa cuatro estados que no deben mezclarse:

```text
installed          archivos y dependencias instalados
configured         cliente MCP configurado con el servidor correcto
runtime_ready      el proceso principal puede iniciar y responder
integration_active la aplicación externa, puente o worker responde, si aplica
```

Un MCP sin aplicación externa puede marcar `integration_active` como
`not_applicable`. Una GUI, un puente, un worker, RStudio o un servicio remoto
debe documentar su propio criterio de disponibilidad bajo un perfil de
integración. Las secciones específicas no pueden convertir una dependencia
opcional en requisito universal.

## Principio de libertad operativa

Un MCP es un adaptador de capacidades de la aplicación, no un catálogo cerrado
de ejemplos. No debe limitar a Codex a las operaciones que el autor haya
demostrado en un caso anterior, como cajas, cilindros o soportes en L.

El diseño debe permitir, según las capacidades reales de la aplicación:

- componer operaciones nativas con parámetros tipados;
- usar geometría, curvas, transformaciones, propiedades visuales, materiales,
  componentes y vistas cuando la aplicación los soporte;
- recibir una descripción nueva del usuario sin exigir que exista una
  herramienta con el nombre exacto de esa pieza;
- informar con precisión qué capacidad falta, sin fabricar un resultado que no
  representa la solicitud;
- mantener visible la diferencia entre una limitación de seguridad y una
  limitación accidental del adaptador.

La libertad operativa no autoriza acciones irreversibles. El MCP debe bloquear
o exigir confirmación explícita para borrar, sobrescribir un original, cerrar
documentos con trabajo no guardado, ejecutar procesos externos, escribir fuera
del destino autorizado o modificar configuración del sistema. La capacidad
normal debe ejercerse sobre una copia o documento nuevo, con rutas y resultados
verificables.

Las descripciones de las herramientas deben explicar estas fronteras, no
restringirlas a un ejemplo comercial. Si existe una superficie de scripting de
la aplicación, debe estar controlada por el MCP, con destino administrado,
registro, validación y confirmación; no debe convertirse en shell arbitraria.

## Regla operativa: la prueba debe recorrer el camino del cliente

La aceptación de un MCP destinado a clientes no puede hacerse desde el entorno
de desarrollo del autor ni copiando archivos directamente desde una carpeta
local preparada. La prueba debe iniciar en el repositorio publicado en GitHub y
seguir exactamente el recorrido que hará una persona principiante:

```text
GitHub
  ↓
PowerShell abierto fuera de la instalación
  ↓
carpeta temporal en Descargas
  ↓
clon o ZIP del repositorio
  ↓
ChatGPT\MCP\<paquete>
  ↓
setup.ps1 guiado
  ↓
configuración del cliente MCP
  ↓
reinicio requerido
  ↓
doctor/health check
  ↓
prueba funcional con datos de copia
```

Esta regla es obligatoria para declarar una revisión aceptada. Las pruebas
rápidas desde el checkout del desarrollador son útiles para diagnosticar, pero
no sustituyen la prueba de instalación desde GitHub.

La guía para principiantes debe decir, antes de cada bloque:

- desde qué carpeta debe estar PowerShell;
- qué hace el bloque en lenguaje sencillo;
- qué resultado debe aparecer;
- qué hacer si aparece un error;
- en qué punto debe detenerse el usuario.

No se deben pedir comandos que requieran que la persona entienda variables,
rutas relativas, procesos, ramas de Git o recuperación manual. Los bloques
deben poder copiarse y pegarse completos, uno por uno, y deben detenerse con
mensajes claros cuando una condición no sea segura.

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

### 6A. Fallback silencioso entre visible y headless

**Problema observado:** una solicitud que pedía crear y mostrar un modelo no
encontró el puente visual. El agente cambió silenciosamente a FreeCADCmd,
esperó 180 segundos y después informó que no podía mostrar el resultado. El
cliente perdió tiempo y no obtuvo un archivo verificable.

**Control obligatorio:** el modo `auto` no debe convertir una solicitud visible
en una operación headless sin informar y sin autorización. Para una solicitud
que incluya mostrar, visualizar, abrir en la interfaz o trabajar en FreeCAD:

- ejecutar primero el health check;
- exigir `bridge_active: true` antes de escribir;
- detenerse antes de crear archivos si el puente no está activo;
- informar que no se creó modelo ni BOM;
- explicar que se debe cerrar y abrir la aplicación;
- no esperar el timeout headless como sustituto;
- permitir headless solamente cuando el usuario lo solicite explícitamente.

Cuando el flujo solicitado contiene varias etapas, debe existir una
herramienta orquestadora que ejecute creación, validación, apertura y
exportación con el mismo modo visible. La herramienta debe devolver, si falla:

    {
      "ok": false,
      "blocked": true,
      "stage": "visible_preflight",
      "no_files_created": true,
      "message": "Explicación en lenguaje sencillo",
      "next_action": "Corrección concreta"
    }

### 6B. Mensajes de error accionables

Todo error que llegue al usuario debe responder:

1. qué falló;
2. en qué etapa falló;
3. si se creó o modificó algún archivo;
4. qué debe hacer ahora;
5. si es seguro o no reintentar.

No son suficientes mensajes como timeout, falló la operación o revisa la
configuración. Un error debe conservar el log, PID, operación y ruta de
evidencia cuando exista.

### 6C. Aplicación cerrada, abierta u oculta

**Problema observado:** el usuario indicó que FreeCAD estaba cerrado, pero
quedaba un proceso sin ventana o sin puente. El diagnóstico solo decía que el
puente no estaba activo y pedía abrir FreeCAD, sin distinguir si el MCP podía
iniciarlo.

**Control obligatorio:** el health check debe devolver:

- si FreeCAD está instalado;
- si existe un proceso;
- los PID encontrados;
- si hay una ventana visible;
- si el puente responde.

El flujo visible debe:

- iniciar FreeCAD mediante una herramienta MCP si no existe ningún proceso;
- esperar y verificar el puente;
- no abrir una segunda instancia;
- no cerrar automáticamente un proceso oculto que pudiera tener trabajo sin
  guardar;
- informar el PID y la acción concreta cuando exista un proceso sin puente;
- continuar con la creación solo cuando el puente esté activo.

El mensaje debe distinguir entre:

    FreeCAD está instalado y cerrado; el MCP puede iniciarlo.
    FreeCAD está ejecutándose sin puente; revise el PID antes de reintentar.
    FreeCAD está activo y el puente responde; puede comenzar la operación.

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
process_state
    ├── FreeCAD cerrado → iniciar sesión visible mediante MCP
    ├── proceso sin puente → informar PID y detenerse
    └── puente activo → continuar
    ↓
confirmación de escritura
    ↓
creación y validación dentro de FreeCAD visible
    ↓
apertura y visualización mediante herramienta MCP
    ↓
exportación de resultados y BOM
```

La creación headless es una ruta explícita para procesos que no requieren
interfaz. No debe ser el fallback silencioso de una solicitud visible. Un fallo
de la GUI no debe producir una espera headless de 180 segundos ni declarar un
archivo inexistente.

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

Además de las pruebas propias de la aplicación, todo perfil debe comprobar el
ciclo universal siguiente:

```text
[ ] installed: instalación limpia desde el repositorio autorizado
[ ] configured: servidor y paquete correctos, sin duplicados
[ ] runtime_ready: el proceso MCP inicia y responde
[ ] integration_active: puente, worker o aplicación responde; o not_applicable
[ ] lectura: una operación segura devuelve salida estructurada
[ ] escritura: requiere confirmación y trabaja sobre una copia
[ ] timeout: deja estado unknown y no repite escritura automáticamente
[ ] proceso huérfano: se informa el identificador y existe recuperación segura
[ ] colisión: no sobrescribe resultados sin autorización
[ ] actualización: respaldo verificable, diagnóstico y reinicio indicado
[ ] logs: etapa, operación, identificador y ruta de evidencia
[ ] privacidad: sin secretos, credenciales ni datos de cliente en GitHub
[ ] libertad: una solicitud fuera de los ejemplos usa capacidades disponibles
[ ] seguridad: la libertad no permite borrar, sobrescribir o actuar fuera del destino
```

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

## Perfil de integración reutilizable

Cada MCP debe completar este perfil, aunque alguno de sus campos sea
`not_applicable`. Así se documentan por separado el servidor MCP y cualquier
proceso que el servidor administre:

```text
Tipo de integración: stdio | worker | API | GUI | puente | RStudio | otro
Aplicación o servicio externo:
Quién inicia el proceso: cliente MCP | servidor MCP | aplicación | usuario
Quién lo detiene:
Señal de inicio aceptada:
Señal de disponibilidad/readiness:
Herramienta de health check:
Estados observables: cerrado | iniciando | activo | sin puente | desconocido
PID o identificador que debe conservarse:
Timeout de inicio:
Timeout de operación:
Ruta de logs:
Qué se puede reintentar de forma segura:
Qué requiere confirmación después de un timeout:
Respaldo y recuperación:
Requisito de visibilidad: sí | no | opcional
```

El perfil debe explicar el ciclo completo: iniciar, comprobar disponibilidad,
usar, cerrar, detectar proceso huérfano y recuperarse. No se debe pedir al
principiante que abra manualmente un worker o un puente si el MCP puede
administrarlo. Si la integración no tiene GUI, la documentación debe decir
explícitamente `no aplica` en lugar de inventar una prueba visual.

## Estructura detallada de un MCP robusto

Esta estructura separa el producto que recibe el cliente, el código del
servidor, el instalador, la configuración, la documentación y la evidencia de
prueba. Cada MCP puede agregar carpetas específicas, pero no debe eliminar los
contratos mínimos.

### 1. Estructura recomendada del repositorio

    MCP/
    └── <paquete-mcp>/
        ├── README.md
        ├── DISCLAIMER.md
        ├── setup.ps1
        ├── doctor.ps1
        ├── update.ps1                    # recomendado; puede sustituirse por una herramienta MCP
        ├── requirements.txt              # Python, si aplica
        ├── pyproject.toml                 # Python, si aplica
        ├── package.json                   # Node.js, si aplica
        ├── codex-mcp-<nombre>.toml       # bloque generado, sin secretos
        ├── <paquete_servidor>/
        │   ├── __init__.py
        │   ├── server.py
        │   ├── config.py
        │   ├── client.py
        │   ├── validation.py
        │   └── errors.py
        ├── addon/                         # si la aplicación requiere complemento
        ├── docs/
        │   ├── instalacion-principiantes.md
        │   ├── actualizacion.md
        │   ├── validacion-aceptacion.md
        │   ├── arquitectura.md
        │   └── solucion-problemas.md
        ├── tests/
        │   ├── test_health.py
        │   ├── test_paths.py
        │   ├── test_update.py
        │   └── test_acceptance_smoke.py
        └── runtime/                       # generado en ejecución; ignorado por Git
            ├── logs/
            ├── requests/
            └── responses/

runtime/, entornos virtuales, descargas, respaldos locales, bases de datos,
credenciales y archivos de trabajo del cliente no deben publicarse en GitHub.
Las rutas del autor tampoco deben aparecer en el código ni en la documentación.

### 2. Contrato del README para principiantes

El README es el producto de instalación. Debe contener, en este orden:

1. Qué hace el MCP y para qué aplicación sirve.
2. Nombre exacto del servidor en Codex.
3. Nombre exacto del paquete local.
4. Carpeta final esperada.
5. Requisitos y qué ocurre si falta cada uno.
6. Instalación desde GitHub mediante PowerShell.
7. Configuración del cliente y ubicación exacta donde pegarla.
8. Verificación estática con setup.ps1 -CheckOnly.
9. Verificación viva con health_check.
10. Prueba funcional de aceptación.
11. Actualización desde GitHub.
12. Recuperación desde respaldo.
13. Solución de problemas y criterios para detenerse.
14. Licencia, exclusiones y aviso de responsabilidad.

Cada bloque de PowerShell debe:

- comenzar posicionando PowerShell en la carpeta correcta o indicar que se
  ejecuta desde cualquier carpeta;
- usar rutas absolutas después de resolver la carpeta de instalación;
- comprobar las condiciones previas;
- usar $ErrorActionPreference = 'Stop' en operaciones de actualización;
- mostrar qué está haciendo y qué debe observar el usuario;
- comprobar el resultado antes de permitir el siguiente paso;
- terminar con un mensaje accionable si algo falla.

La guía no debe asumir que la persona sabe encontrar ChatGPT, MCP,
Downloads, Documents, OneDrive, Git o Python. Debe incluir una variante
para OneDrive\Documentos, otra para OneDrive\Documents y otra para
Documents.

### 3. Instalación reproducible desde GitHub

La instalación de aceptación debe usar una carpeta temporal en Descargas y no
el checkout de desarrollo. El flujo mínimo es:

    1. Abrir PowerShell.
    2. Detectar Descargas.
    3. Crear una carpeta temporal con nombre único.
    4. Clonar o descargar el repositorio publicado.
    5. Entrar en el subdirectorio del MCP.
    6. Resolver ChatGPT\MCP.
    7. Copiar el paquete a ChatGPT\MCP\<paquete>.
    8. Ejecutar setup.ps1.
    9. Generar el bloque de configuración.
    10. Ejecutar CheckOnly.
    11. Reiniciar solamente los procesos que deban recargar el MCP.
    12. Ejecutar la prueba funcional.

La instalación no debe declarar éxito por haber copiado archivos. Debe
comprobar que el instalador existe, que el entorno se creó, que las
dependencias se instalaron, que la aplicación se detectó y que el bloque de
configuración corresponde al servidor correcto.

Cuando falte una dependencia, el instalador debe:

- identificarla por nombre;
- explicar para qué se necesita;
- ofrecer una instalación guiada o abrir la página oficial;
- pedir confirmación antes de instalar software;
- indicar si es necesario abrir una nueva PowerShell;
- volver a comprobarla;
- detenerse si la comprobación no es satisfactoria.

### 4. Actualización robusta desde GitHub

La actualización debe tener dos rutas equivalentes:

- una ruta manual documentada para que el cliente la pueda ejecutar desde
  GitHub con PowerShell;
- una ruta solicitada desde el cliente MCP, con la misma lógica y las mismas
  comprobaciones.

La solicitud debe identificar siempre los cuatro elementos:

    Servidor: freecad
    Paquete: mcp-freecad-local
    Carpeta: ChatGPT\MCP\mcp-freecad-local
    Repositorio autorizado: https://github.com/abcmexico/MCP

La herramienta de actualización debe pedir confirmación justo antes de
descargar y modificar la instalación. Debe informar los estados:

    preflight
    backup_created
    source_downloaded
    copy_started
    setup_started
    check_passed
    restart_required

El flujo seguro es:

1. Recibir y validar la URL contra el repositorio autorizado.
2. Resolver la instalación actual y confirmar que existe.
3. Crear una carpeta temporal nueva fuera de ChatGPT\MCP.
4. Descargar o clonar la revisión nueva.
5. Crear un respaldo verificable con Copy-Item.
6. Confirmar que el respaldo existe y contiene archivos.
7. Copiar la revisión nueva sobre la carpeta activa.
8. Ejecutar el instalador o la actualización de dependencias.
9. Ejecutar el diagnóstico.
10. Informar que Codex Desktop debe reiniciarse.
11. Reiniciar la aplicación anfitriona antes de la prueba funcional.

La operación normal no debe usar Move-Item, cambiar el nombre de la carpeta
activa ni borrar la instalación anterior. Esto evita el error de Windows
cuando Codex, OneDrive, antivirus o un proceso del MCP mantiene un archivo
abierto.

Si se solicita la actualización desde el propio MCP, la operación que
reemplaza archivos debe ejecutarse en un proceso independiente. El proceso del
servidor no debe intentar reemplazar su propio ejecutable, entorno virtual o
carpeta mientras los está usando. Si no existe un actualizador independiente,
la herramienta debe detenerse y entregar la ruta manual de PowerShell.

Codex Desktop puede permanecer abierto durante la descarga y la copia cuando
el actualizador sea independiente. La documentación debe distinguir:

- reinicio de Codex: necesario para cargar la nueva versión del servidor;
- reinicio de FreeCAD: necesario para cargar o recargar el complemento;
- cierre de PowerShell: no debe ser requisito salvo que se esté ejecutando el
  proceso que mantiene el archivo bloqueado.

Si falla la copia, el proceso debe:

- no borrar el respaldo;
- no afirmar que la actualización terminó;
- indicar el archivo o etapa fallida;
- sugerir cerrar el proceso que lo mantiene abierto;
- conservar la instalación anterior cuando sea posible;
- ofrecer recuperación mediante el respaldo.

### 5. Configuración del cliente MCP

El instalador debe generar un archivo de ejemplo, por ejemplo
codex-mcp-<nombre>.toml, y explicar:

    1. Qué archivo contiene el bloque.
    2. Qué archivo de configuración del cliente se debe abrir.
    3. Dónde pegarlo.
    4. Que no se deben borrar otros MCP.
    5. Que no se debe duplicar la misma sección.
    6. Que debe reiniciarse el cliente.

El bloque debe usar el nombre exacto del servidor y rutas resueltas para la
máquina del usuario. No debe incluir claves, contraseñas ni rutas del autor.

El instalador debe respaldar la configuración existente antes de proponer
cambios. La copia debe conservarse junto al archivo original con fecha y no
debe sobrescribir silenciosamente una configuración previa.

### 6. Diagnóstico en dos niveles

Todo MCP local debe separar:

Diagnóstico de instalación:

    setup.ps1 -CheckOnly

Comprueba archivos, versiones, entorno, dependencias, complemento y bloque de
configuración.

Diagnóstico de ejecución:

    <servidor>_health_check

Comprueba que el servidor correcto esté cargado, que el proceso pueda iniciar,
que la aplicación externa responda y que el puente o integración esté activo.

El diagnóstico debe distinguir explícitamente:

    {
      "server_name": "freecad",
      "package_name": "mcp-freecad-local",
      "mcp_release": "1.31.0",
      "installation_ok": true,
      "ready_for_headless": true,
      "ready_for_visible": false,
      "bridge_active": false
    }

installation_ok: true no autoriza a declarar que una operación visible
funcionará. El mensaje siguiente debe decir qué hacer, por ejemplo: cerrar y
abrir FreeCAD para cargar el complemento.

### 7. Flujo seguro de cada operación

Toda herramienta debe seguir este orden:

    identificar servidor
        ↓
    validar parámetros
        ↓
    resolver rutas absolutas
        ↓
    comprobar dependencias y procesos
        ↓
    determinar lectura o escritura
        ↓
    pedir confirmación si escribe
        ↓
    crear o usar copia de trabajo
        ↓
    ejecutar operación controlada
        ↓
    validar el archivo o resultado
        ↓
    exportar resultados
        ↓
    abrir visualmente solo mediante herramienta MCP
        ↓
    devolver rutas, evidencias y estado

Un fallo visual no debe invalidar automáticamente un archivo headless válido.
La creación y la apertura visual deben ser herramientas o etapas separadas.
Un timeout de escritura debe quedar como unknown hasta inspeccionar la
respuesta, el proceso y el archivo generado.

### 8. Procesos externos, timeouts y logs

Si el MCP inicia FreeCADCmd, una aplicación GUI, un worker o un proceso
auxiliar debe conservar:

- PID;
- operación;
- hora de inicio;
- timeout aplicado;
- ruta del log;
- archivo de solicitud;
- archivo de respuesta;
- etapa en que terminó.

El cliente debe leer una respuesta estructurada válida mientras el proceso
continúa activo. Si la respuesta ya llegó, debe devolverla y limpiar el
proceso que quedó abierto. Si vence el timeout, debe terminar el proceso que
inició, guardar el log y explicar la causa probable.

Los logs deben ser útiles para diagnosticar, pero no deben contener secretos,
tokens ni archivos completos del cliente. Los archivos temporales deben
limpiarse únicamente después de conservar la evidencia necesaria.

### 9. Perfil específico de FreeCAD (caso de referencia)

Esta sección no amplía los requisitos de otros MCP. Es la implementación del
perfil anterior para FreeCAD y sirve como ejemplo de cómo registrar una
integración GUI/CAD concreta.

El perfil FreeCAD no debe limitarse a primitivas de demostración. Debe poder
componer, cuando FreeCAD lo permita, curvas y superficies, colocación y
rotación, simetría, colores, transparencias, materiales, gemas o componentes
independientes y vistas. Si una de esas capacidades todavía no está expuesta,
el diagnóstico debe decirlo como brecha del MCP; no debe convertir la petición
en una forma geométrica distinta y presentarla como terminada.

La aceptación de FreeCAD debe comprobar, en este orden:

1. freecad_health_check.
2. Detección de FreeCAD.exe y FreeCADCmd.exe.
3. Creación headless de un documento de prueba.
4. Validación de que el documento se puede abrir y recomputar.
5. Copia por cliente y proyecto.
6. Confirmación antes de escribir.
7. Apertura visible con freecad_open_document.
8. Validación visual del árbol y de la geometría.
9. Generación de BOM.
10. Existencia y lectura de Excel, CSV y Markdown.
11. Confirmación de que el original no cambió.

El caso mínimo de referencia es un soporte en L con una placa base, una placa
vertical y dos perforaciones. La prueba debe reportar dimensiones, ruta del
FCStd, cliente, proyecto, componentes de la BOM y rutas de los tres formatos
exportados.

La prueba debe usar exclusivamente el servidor MCP declarado. Chrome, CUA,
automatización externa o una herramienta genérica no son sustitutos de la
herramienta visual del MCP. Si el servidor no puede mostrar el documento, debe
informar el bloqueo sin fabricar un archivo ni declarar éxito.

### 10. Matriz de aceptación obligatoria

Antes de publicar una revisión, probar desde GitHub:

Instalación y dependencias:

- instalación limpia en Windows 10;
- instalación limpia en Windows 11;
- Python ausente;
- FreeCAD ausente;
- dependencia Python ausente;
- Git ausente usando la alternativa ZIP;
- PowerShell iniciado desde una carpeta distinta;
- OneDrive con Documentos;
- OneDrive con Documents;
- carpeta ChatGPT\MCP inexistente;
- carpeta final ya existente.

Actualización y recuperación:

- actualización con Codex abierto;
- actualización con FreeCAD cerrado;
- actualización con archivo bloqueado;
- respaldo creado y comprobado;
- revisión nueva incompatible;
- fallo de setup.ps1;
- diagnóstico posterior fallido;
- recuperación usando el respaldo;
- solicitud de actualización con URL no autorizada;
- actualización solicitada desde Codex con confirmación;
- reinicio posterior de Codex y FreeCAD.

Ejecución y datos:

- health check con puente activo;
- aplicación instalada pero puente inactivo;
- GUI abierta sin puente;
- GUI abierta con puente;
- operación headless sin GUI;
- operación headless con GUI;
- timeout;
- proceso huérfano;
- respuesta válida antes de terminar el proceso;
- ruta relativa;
- ruta absoluta;
- archivo de salida existente;
- copia de cliente y proyecto;
- original protegido;
- exportación Excel, CSV y Markdown.

Una revisión no se acepta si solo pasa la prueba del desarrollador o si
CheckOnly pasa pero el health check y la operación funcional no se pueden
demostrar.

### 11. Evidencia que debe conservarse

Cada aceptación debe registrar:

    Repositorio y revisión probados:
    Fecha:
    Windows:
    Python:
    Aplicación externa y versión:
    Servidor MCP:
    Paquete local:
    Ruta de instalación:
    Resultado de setup.ps1 -CheckOnly:
    Resultado de health_check:
    Respaldo creado:
    Reinicio realizado:
    Archivo de trabajo:
    Original protegido:
    Archivos exportados:
    Logs relevantes:
    Resultado final:

La evidencia debe contener salidas resumidas y rutas, no secretos ni datos
innecesarios del cliente. Un error debe conservarse como evidencia de
aceptación fallida y convertirse en una mejora del estándar o del MCP.

### 12. Definición de terminado

Un MCP robusto está terminado cuando una persona sin experiencia puede:

- llegar al repositorio correcto;
- copiar los bloques de PowerShell en el orden indicado;
- instalar o recibir ayuda para instalar dependencias;
- identificar el servidor correcto entre varios MCP;
- configurar el cliente sin editar código;
- ejecutar un diagnóstico entendible;
- actualizar desde GitHub sin perder la instalación anterior;
- recuperar la versión anterior;
- ejecutar una operación de lectura;
- confirmar una operación de escritura;
- trabajar sobre una copia;
- obtener un resultado verificable;
- saber qué hacer cuando la aplicación está instalada pero no activa.

El estándar no considera suficiente que el código funcione en la computadora
del autor, que exista un instalador sin comprobaciones o que el usuario deba
resolver por intuición una ruta, un bloqueo de proceso o una configuración
duplicada.

## Estado del caso FreeCAD

La validación adicional del caso documentó también:

- instalación del complemento en la ruta heredada y en la ruta versionada de
  FreeCAD 1.x (`v<major>-<minor>\Mod`);
- configuración y runtime con rutas absolutas, sin convertir una cadena vacía
  en `Path('.')` ni resolver archivos relativos desde `runtime\requests`;
- arranque explícito mediante bootstrap, señal de disponibilidad y bucle de
  eventos visible;
- conservación del PID del proceso iniciado por el MCP y limpieza segura ante
  fallo de arranque;
- una prueba en la misma sesión del servidor MCP que confirmó puente visible,
  apertura del documento y generación de FCStd y BOM.

Estos puntos son evidencia del perfil FreeCAD, no dependencias del estándar
universal. Otro MCP debe registrar sus propias rutas, señales, procesos y
pruebas equivalentes.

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
