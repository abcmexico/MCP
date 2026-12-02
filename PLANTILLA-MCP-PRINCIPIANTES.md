# Plantilla de MCP local para principiantes

Versión de la plantilla: 1.2
Uso: copiar esta plantilla para crear o revisar un MCP local para Codex Desktop.
Relación: complementa ESTANDAR-ROBUSTEZ-MCP.md.
Alcance: núcleo reutilizable para cualquier MCP; R y FreeCAD son perfiles opcionales.

## Cómo usar esta plantilla

Esta plantilla define el resultado que debe recibir una persona sin experiencia.
No es solo una lista para el desarrollador: también es la estructura de la
guía que el cliente leerá en GitHub.

Sustituye todos los valores entre <ángulos> y elimina las instrucciones
internas antes de publicar la guía del MCP.

La aceptación debe ejecutarse desde el repositorio publicado en GitHub, usando
la misma ruta que seguirá un cliente nuevo:

    GitHub → PowerShell → Descargas → ChatGPT\MCP → setup.ps1
    → configuración → reinicio → diagnóstico → prueba funcional

Las pruebas desde el checkout del desarrollador sirven para diagnóstico, pero
no sustituyen la aceptación desde GitHub.

## Regla de reutilización

Completa primero el núcleo universal y después agrega solo el perfil que
corresponda a la integración. Esta plantilla no supone que exista una GUI,
FreeCAD, RStudio, un worker o una aplicación externa. Cuando algo no aplique,
escribe `no aplica` y explica por qué.

El núcleo debe distinguir siempre:

```text
installed          archivos y dependencias instalados
configured         cliente configurado con el servidor correcto
runtime_ready      servidor MCP iniciado y capaz de responder
integration_active puente, worker o aplicación externa disponible
```

`integration_active` puede ser `no aplica` para un MCP autónomo. Si existe una
integración externa, completa su ciclo de inicio, disponibilidad, uso, cierre,
detección de proceso huérfano y recuperación antes de redactar la guía.

## Libertad operativa sin acciones irreversibles

El MCP debe exponer las capacidades de la aplicación, no limitar a Codex a los
ejemplos incluidos en esta plantilla. La persona usuaria puede pedir una pieza,
análisis o documento nuevo que no tenga una herramienta con ese nombre.

Completa el perfil con una frontera de seguridad clara:

    Capacidades nativas que el MCP expone:
    Operaciones composables o parámetros libres permitidos:
    Superficie de scripting de la aplicación, si existe:
    Destino por defecto: copia de trabajo | documento nuevo
    Acciones bloqueadas: borrar | sobrescribir original | cerrar sin guardar | procesos externos
    Acciones que requieren confirmación explícita:
    Cómo se informa una capacidad todavía no expuesta:

No conviertas una brecha del MCP en una figura o resultado distinto y lo
presentes como terminado. La guía debe decir qué falta y conservar la
solicitud pendiente. La libertad tampoco permite shell arbitraria: cualquier
script debe estar administrado por el MCP, tener destino controlado, registro,
validación y confirmación.

## 1. Ficha de identidad del MCP

    Nombre visible:
    Nombre exacto del servidor en Codex:
    Nombre del paquete local:
    Aplicación integrada:
    Plataforma:
    Repositorio oficial:
    Rama o versión:
    Carpeta final:
    Herramienta de diagnóstico:
    Herramienta de actualización:
    Herramienta principal de lectura:
    Herramienta principal de escritura:
    Herramienta para abrir o mostrar resultados:
    Contacto o canal de soporte:
    Tipo de transporte: stdio | HTTP | otro
    Tipo de integración: autónomo | worker | API | GUI | puente | otro
    Señal de runtime_ready:
    Señal de integration_active o no aplica:

Texto para el usuario:

    Este MCP se llama <nombre visible>.
    En Codex debes usar exclusivamente el servidor <nombre exacto>.
    El paquete debe quedar en:
    <carpeta final>
    No uses otro MCP con un nombre parecido.

## Perfil universal de integración

Completar una vez por MCP y mantenerlo junto con la documentación técnica:

    Aplicación o servicio externo:
    Quién inicia el proceso: cliente MCP | servidor MCP | aplicación | usuario
    Quién lo detiene:
    Señal de inicio aceptada:
    Señal de disponibilidad/readiness:
    Estados: cerrado | iniciando | activo | sin puente | desconocido
    PID o identificador que debe conservarse:
    Timeout de inicio:
    Timeout de operación:
    Ruta de logs:
    Operaciones que se pueden reintentar:
    Operaciones que requieren confirmación después de timeout:
    Estrategia de respaldo:
    Estrategia de recuperación:
    Requisito de visibilidad: sí | no | opcional
    Capacidades expuestas sin limitarse a ejemplos:
    Acciones irreversibles bloqueadas:
    Confirmación requerida para:

Regla para principiantes: Codex debe iniciar y administrar el proceso durante
el uso normal. Si el usuario tiene que abrir manualmente una aplicación,
worker o puente, la guía debe explicar por qué, cómo comprobarlo y cómo cerrar
la sesión sin perder trabajo.

## 2. Estructura mínima del paquete

    <paquete-mcp>/
    ├── README.md
    ├── DISCLAIMER.md
    ├── setup.ps1
    ├── doctor.ps1
    ├── update.ps1 o actualizador independiente
    ├── requirements.txt, package.json o equivalente
    ├── codex-mcp-<nombre>.toml
    ├── <modulo-del-servidor>/
    ├── addon/ o plugin/ si la aplicación lo requiere
    ├── docs/
    │   ├── instalacion-principiantes.md
    │   ├── actualizacion.md
    │   ├── validacion-aceptacion.md
    │   └── solucion-problemas.md
    ├── tests/
    └── runtime/ ignorado por Git

El paquete no debe contener credenciales, rutas del autor, archivos del
cliente, bases de datos de prueba, entornos virtuales, descargas ni resultados
generados.

## 3. Qué instala

Texto para el README:

    Este MCP conecta Codex Desktop con <aplicación>.
    Codex inicia el servidor automáticamente; el usuario no necesita abrir
    otra consola ni mantener un proceso auxiliar abierto durante el uso normal.

    Incluye:
    - diagnóstico de instalación y ejecución;
    - herramientas de lectura;
    - herramientas de escritura con confirmación;
    - copias de trabajo;
    - resultados verificables;
    - actualización desde GitHub;
    - respaldo y recuperación;
    - documentación para principiantes.

## 4. Requisitos y detección guiada

    Windows 10 u 11 de 64 bits:
    <Sí/No>

    Codex Desktop:
    <Sí/No>

    Python:
    <versión aceptada o No aplica>

    Node.js:
    <versión aceptada o No aplica>

    Aplicación externa:
    <nombre y versión mínima>

    Git:
    <necesario/opcional>

El instalador debe comprobar cada requisito y explicar:

    Detectado:
    Falta:
    Versión encontrada:
    Versión requerida:
    Acción siguiente:

Si falta una dependencia, debe:

1. nombrarla;
2. explicar por qué se necesita;
3. ofrecer instalación guiada o abrir la página oficial;
4. pedir confirmación antes de instalar software;
5. volver a comprobarla;
6. detenerse si no quedó lista.

No debe instalar silenciosamente una aplicación ni asumir que el usuario sabe
reiniciar PowerShell para actualizar PATH.

## 5. Instalación desde GitHub para principiantes

La guía debe explicar que el clon o ZIP en Descargas es una fuente temporal y
que la instalación final va en ChatGPT\MCP.

### Paso 1. Abrir PowerShell

    Puedes presionar Win + R, escribir powershell y presionar Enter.
    No abras todavía la carpeta de instalación final.

### Paso 2. Crear la carpeta temporal

    $descargas = (New-Object -ComObject Shell.Application).Namespace('shell:Downloads').Self.Path
    if ([string]::IsNullOrWhiteSpace($descargas)) {
      $descargas = Join-Path $env:USERPROFILE 'Downloads'
    }
    $marca = Get-Date -Format 'yyyyMMdd-HHmmss'
    $fuente = Join-Path $descargas ('<paquete-mcp>-source-{0}' -f $marca)
    New-Item -ItemType Directory -Path $fuente -Force | Out-Null
    Set-Location -LiteralPath $fuente
    Write-Host "Carpeta de trabajo: $fuente" -ForegroundColor Green

Resultado esperado:

    La consola debe mostrar una ruta dentro de Descargas.

### Paso 3. Descargar desde GitHub

    git clone <repositorio oficial>
    $origen = Join-Path $fuente '<subcarpeta del paquete>'
    if (-not (Test-Path -LiteralPath $origen)) {
      throw "No se encontró el paquete en $origen"
    }
    Set-Location -LiteralPath $origen
    Write-Host "Paquete encontrado: $((Get-Location).Path)" -ForegroundColor Green

Debe existir una alternativa documentada mediante ZIP para usuarios que no
tengan Git.

### Paso 4. Copiar a ChatGPT\MCP

    $opciones = @(
      (Join-Path $env:USERPROFILE 'OneDrive\Documentos\ChatGPT\MCP'),
      (Join-Path $env:USERPROFILE 'OneDrive\Documents\ChatGPT\MCP'),
      (Join-Path $env:USERPROFILE 'Documents\ChatGPT\MCP')
    )
    $chatgptMcp = $opciones | Where-Object {
      Test-Path -LiteralPath $_
    } | Select-Object -First 1
    if (-not $chatgptMcp) {
      $chatgptMcp = $opciones[0]
      New-Item -ItemType Directory -Path $chatgptMcp -Force | Out-Null
    }
    $destino = Join-Path $chatgptMcp '<paquete-mcp>'
    if (Test-Path -LiteralPath $destino) {
      throw "Ya existe $destino. Usa la sección de respaldo o actualización."
    }
    New-Item -ItemType Directory -Path $destino -Force | Out-Null
    Copy-Item -Path (Join-Path $origen '*') -Destination $destino -Recurse -Force
    Set-Location -LiteralPath $destino
    if (-not (Test-Path -LiteralPath '.\setup.ps1')) {
      throw "No se encontró setup.ps1 en la carpeta final."
    }
    Write-Host "Instalación ubicada en: $((Get-Location).Path)" -ForegroundColor Green

Resultado esperado:

    La ruta debe terminar en ChatGPT\MCP\<paquete-mcp>.
    setup.ps1 encontrado: True

### Paso 5. Ejecutar el instalador

    Set-ExecutionPolicy -Scope Process Bypass
    .\setup.ps1

El instalador debe:

- crear un entorno privado;
- instalar dependencias;
- instalar el complemento si aplica;
- respaldar la configuración del cliente;
- crear el archivo TOML;
- mostrar exactamente dónde pegarlo;
- ofrecer actualizar la aplicación externa, pero pedir confirmación;
- indicar cuándo reiniciar.

### Paso 6. Configurar Codex

    notepad .\codex-mcp-<nombre>.toml

El usuario copia el bloque completo desde [mcp_servers.<servidor>] hasta el
final del archivo y lo pega en:

    %USERPROFILE%\.codex\config.toml

La guía debe decir:

- no borrar otros MCP;
- no duplicar la sección;
- guardar el archivo;
- cerrar el Bloc de notas;
- reiniciar Codex Desktop.

## 6. Diagnóstico de instalación y ejecución

### Diagnóstico estático

    .\setup.ps1 -CheckOnly

Debe mostrar:

    Aplicación:
    Ejecutable principal:
    Ejecutable de comandos:
    Python o Node.js:
    Entorno privado: encontrado
    Dependencias: OK
    Complemento: instalado o no aplica
    Configuración del puente: encontrada o no aplica
    Configuración de Codex: encontrada

### Diagnóstico vivo

En una conversación nueva:

    Usa exclusivamente el servidor MCP <servidor>.
    Ejecuta <servidor>_health_check.
    Reporta instalación, versión, ruta del paquete, proceso,
    integración visible y la acción siguiente.

Debe distinguir:

    instalación correcta;
    servidor cargado;
    aplicación instalada;
    aplicación activa;
    puente activo;
    operación headless disponible;
    operación visible disponible.

No se debe confundir “complemento instalado” con “puente activo”.

## 7. Actualización recomendada desde Codex

Esta es la ruta principal para un usuario inexperto después de la instalación
inicial. La ruta de PowerShell se conserva para recuperación.

Prompt para publicar en el README:

    Actualiza exclusivamente el servidor MCP llamado <servidor>,
    correspondiente al paquete local <paquete-mcp> instalado en
    ChatGPT\MCP\<paquete-mcp>.

    Usa únicamente este repositorio oficial:
    <repositorio oficial>

    Ejecuta la herramienta <servidor>_update_from_github.
    Antes de iniciar, explica qué vas a actualizar y pide mi confirmación.
    Crea y verifica un respaldo antes de copiar archivos.
    No uses otro MCP.
    Avísame cuando deba reiniciar Codex Desktop y la aplicación integrada.

El actualizador debe:

1. validar la URL autorizada;
2. pedir confirmación;
3. descargar a una carpeta temporal;
4. iniciar un proceso independiente si necesita reemplazar archivos que el
   servidor está usando;
5. crear el respaldo;
6. verificar el respaldo;
7. copiar la revisión nueva sin usar Move-Item;
8. ejecutar setup.ps1 o la actualización equivalente;
9. ejecutar CheckOnly;
10. informar el reinicio requerido;
11. devolver el resultado sin afirmar éxito prematuramente.

Codex puede permanecer abierto durante el proceso si el actualizador es
independiente. Después de terminar, el usuario debe reiniciar Codex. Si se
actualiza un complemento, también debe reiniciar la aplicación integrada.

### Recuperación manual

La guía debe conservar un bloque de PowerShell que:

- se ejecute desde fuera de la instalación;
- cree una fuente temporal nueva;
- cree el respaldo mediante Copy-Item;
- compruebe el respaldo;
- copie la revisión nueva;
- ejecute setup.ps1 y CheckOnly;
- no mueva ni elimine la instalación activa.

Si hay un bloqueo de archivo, se debe detener el proceso, explicar qué
aplicación puede mantenerlo abierto y no afirmar que la actualización terminó.

## 8. Diseño de herramientas para agentes

Cada herramienta debe tener nombre inequívoco, descripción de cuándo usarla,
parámetros tipados, valores por defecto seguros y salida estructurada.

### Contrato universal recomendado

La nomenclatura puede adaptarse al MCP, pero el conjunto funcional debe quedar
cubierto, aunque varias capacidades estén agrupadas:

    <server>_health_check       estado de instalación y runtime
    listar_<recurso>             descubrimiento seguro
    leer_<resultado>             lectura sin modificar datos
    crear_<objeto>               escritura con confirmación
    abrir_<resultado>            apertura o visualización, si aplica
    <server>_update_from_github  actualización con respaldo y confirmación
    <server>_recover             recuperación, si aplica

Toda salida de error debe incluir `ok`, `stage`, `message`, `next_action`,
`no_files_created` cuando sea conocido, `process_state` cuando aplique y la
ruta del log o de la evidencia. Un timeout de escritura debe dejar estado
`unknown`; nunca se debe reintentar automáticamente.

Contrato recomendado:

    Herramienta de salud:
    <servidor>_health_check

    Herramientas de descubrimiento:
    listar_entradas, inspeccionar_<formato>

    Herramientas de lectura:
    leer_<resultado>, resumen_<formato>

    Herramientas de instalación controlada:
    instalar_dependencias, instalar_paquetes_<ecosistema>

    Herramientas de escritura:
    crear_<objeto>, analizar_<datos>, exportar_<resultado>

    Herramientas de apertura:
    abrir_<resultado>, mostrar_<objeto>

    Herramienta de actualización:
    <servidor>_update_from_github

No se deben usar nombres genéricos como query, run, execute o process si el
agente no puede saber su alcance por el nombre.

## 9. Perfil opcional: MCP de R

Usar cuando el MCP trabaje con R, datos o reportes:

- transporte stdio para que Codex inicie y detenga el proceso;
- entrada autorizada separada de salidas;
- listar entradas antes de analizar;
- inspeccionar estructura, tipos, faltantes y muestra;
- trabajar sobre copias temporales;
- conservar originales fuera del espacio de escritura;
- verificar hashes antes y después;
- guardar resultados en una carpeta de salidas;
- listar y leer resultados mediante herramientas MCP;
- instalar paquetes en una biblioteca privada del MCP;
- nunca instalar paquetes globalmente sin confirmación;
- no permitir shell, system, system2, file.remove, file.rename, file.copy,
  download.file o código equivalente sin una política explícita;
- reportar discrepancias sin sustituir la salida del servidor con cálculos del
  chat;
- conservar análisis reproducibles y rutas de salida.

Si se usa RStudio, el código principal debe aparecer visiblemente en Console:

    rstudioapi::sendToConsole(code, execute = TRUE, echo = TRUE)

Los procesos largos deben mostrar inicio, progreso, advertencias, errores y
finalización. La aceptación debe comprobar que el comando quedó registrado en
el historial de la consola; no se debe afirmar que fue visible sin verificarlo.

## 10. Perfil opcional: MCP de FreeCAD/CAD

Usar cuando el MCP trabaje con una aplicación CAD o GUI:

- separar health check, creación headless y apertura visible;
- comprobar FreeCAD y FreeCADCmd por separado;
- aislar user.cfg y system.cfg en ejecuciones headless;
- usar rutas absolutas para source_path, save_path, catalog_path y output_path;
- leer la respuesta JSON antes de esperar únicamente al cierre del proceso;
- registrar PID, operación, timeout y log;
- limpiar procesos huérfanos iniciados por el MCP;
- impedir ventanas duplicadas;
- generar nombres únicos cuando el archivo de salida ya existe;
- trabajar sobre copias de cliente y proyecto;
- abrir visualmente mediante una herramienta MCP dedicada;
- informar si el complemento está instalado pero el puente no está activo;
- generar BOM en Excel, CSV y Markdown;
- reportar materiales, cantidades, unidades y costos cuando existan;
- no modificar silenciosamente el archivo original.

## 11. Flujo común para cualquier MCP

    1. Identificar el servidor exacto.
    2. Ejecutar health check.
    3. Validar entradas y dependencias.
    4. Crear copia de trabajo.
    5. Pedir confirmación antes de escribir.
    6. Ejecutar con logs y progreso.
    7. Validar la respuesta estructurada.
    8. Validar archivos y hashes.
    9. Publicar salidas con rutas completas.
    10. Mostrar visualmente solo mediante la herramienta MCP propia.

La diferencia principal es la salida:

    R:
    datos, tablas, gráficos, modelos y reportes reproducibles.

    FreeCAD:
    documentos FCStd, geometría, árbol de objetos, vista y BOM.

La protección común es la misma: entradas autorizadas, copias, confirmación,
validación posterior y evidencia.

## 12. Prompt de aceptación para el cliente

Prompt base:

    Usa exclusivamente el servidor MCP llamado <servidor>, correspondiente al
    paquete local <paquete-mcp>. No uses otro MCP, Chrome o CUA. No uses
    shell ni cálculos manuales para sustituir las herramientas del MCP; la
    shell solo se permite para los pasos documentados de instalación,
    diagnóstico o recuperación.

    Primero ejecuta <servidor>_health_check. Si no está listo, detente y
    explica la corrección necesaria.

    Trabaja únicamente sobre una copia para:
    Cliente: <cliente>
    Proyecto: <proyecto>

    Antes de cualquier escritura, pide confirmación.

    Usa las capacidades disponibles del MCP para resolver la solicitud aunque
    no coincida con uno de los ejemplos de la documentación. No sustituyas una
    capacidad faltante por un resultado visual o analítico distinto.

    <descripción de la operación>

    Valida el resultado, conserva el original sin cambios y reporta las rutas
    completas de todos los archivos generados.

Para R, la operación puede pedir inspección, análisis, salidas y reporte.
Para FreeCAD, puede pedir creación, apertura visible y BOM.

## 13. Matriz corta de aceptación

    [ ] Instalación limpia desde GitHub.
    [ ] Dependencias faltantes informadas.
    [ ] Instalador guiado completado.
    [ ] Configuración respaldada.
    [ ] Servidor correcto visible en Codex.
    [ ] CheckOnly correcto.
    [ ] Health check correcto.
    [ ] Estado installed separado de configured.
    [ ] Estado runtime_ready demostrado.
    [ ] Estado integration_active demostrado o marcado no aplica.
    [ ] Actualización desde Codex con confirmación.
    [ ] Respaldo de actualización verificado.
    [ ] Reinicio indicado y realizado.
    [ ] Operación sobre copia.
    [ ] Original sin cambios.
    [ ] Timeout y proceso huérfano controlados.
    [ ] Timeout de escritura deja estado unknown sin reintento automático.
    [ ] Colisión de nombres protegida.
    [ ] Salida estructurada validada.
    [ ] Resultados listables y legibles.
    [ ] Visualización realizada por el MCP, si aplica.
    [ ] Logs y rutas conservados.
    [ ] Recuperación probada.

## 14. Mensajes de error para principiantes

Cada error debe responder tres preguntas:

    Qué ocurrió:
    Por qué importa:
    Qué debe hacer ahora:

Ejemplo:

    Qué ocurrió: FreeCAD está instalado, pero el puente no responde.
    Por qué importa: todavía no puedo mostrar el documento en la interfaz.
    Qué debe hacer ahora: cierre todas las ventanas de FreeCAD, ábralo
    nuevamente y después ejecute freecad_health_check. Codex puede permanecer
    abierto.

Nunca se debe decir solamente “falló”, “timeout” o “revisa la configuración”.

Mensajes universales que cada perfil debe adaptar:

    Instalado, pero no listo: los archivos existen; falta <dependencia o configuración>.
    Runtime activo, integración inactiva: el servidor responde, pero <puente/worker/app> no.
    Proceso huérfano: existe <PID>; no se repetirá una escritura hasta verificar el estado.
    Resultado incierto: venció el timeout; revisa <archivo/log> antes de reintentar.

## 15. Evidencia de aceptación

    Repositorio:
    Revisión o commit:
    Fecha:
    Windows:
    Dependencias:
    Servidor:
    Paquete:
    Carpeta final:
    Transporte:
    Tipo de integración:
    Estado installed:
    Estado configured:
    Estado runtime_ready:
    Estado integration_active o no aplica:
    Resultado de instalación:
    Resultado de CheckOnly:
    Resultado de health check:
    Confirmación solicitada:
    Respaldo:
    Reinicios:
    Copia de trabajo:
    Original protegido:
    Salidas:
    Logs:
    Resultado:

La evidencia no debe contener credenciales ni datos privados del cliente.

## 16. Criterio de terminado

La plantilla está correctamente implementada cuando una persona sin experiencia
puede instalar, configurar, diagnosticar, actualizar, recuperar y usar el MCP
siguiendo exclusivamente la documentación publicada en GitHub.

El MCP no está terminado si requiere que el cliente:

- abra manualmente un worker;
- inicie un puente;
- adivine una ruta;
- edite código;
- cierre procesos sin explicación;
- repita una escritura después de un timeout incierto;
- use otro MCP para completar la operación;
- acepte éxito sin un archivo o salida verificable.
