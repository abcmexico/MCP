# Instalacion de MCP local para FreeCAD

Este paquete conecta Codex Desktop con FreeCAD en Windows 10 u 11. Incluye el instalador, el servidor MCP, el complemento de FreeCAD, la generacion de BOM y la documentacion.

## Carpeta final

Cada MCP debe tener su propia subcarpeta dentro de ChatGPT\MCP. Este MCP debe quedar en:

    C:\Users\TU_USUARIO\OneDrive\Documentos\ChatGPT\MCP\mcp-freecad-local

Si tu OneDrive usa Documents, utiliza esa variante. No mezcles este contenido con otro MCP.

## Requisitos

- Windows 10 u 11 de 64 bits.
- Codex Desktop.
- Conexion a Internet durante la instalacion.
- Git es opcional si prefieres descargar el ZIP.
- Python 3.11, 3.12 o 3.13. Si falta, el instalador te guiara.
- FreeCAD. Si falta, el instalador preguntara si deseas descargarlo.
- Node.js no es necesario para esta version.

## Instalacion recomendada mediante clonacion

La siguiente opcion clona el repositorio en una carpeta de trabajo. Despues copia el paquete a la carpeta final del usuario y deja PowerShell posicionado en el lugar correcto.

### 1. Abre PowerShell

Puedes presionar Win + X y seleccionar Terminal, presionar Win + R y escribir powershell, o abrir una carpeta y elegir Abrir en Terminal.

### 2. Elige una carpeta de trabajo para el clon

El clon es solo la fuente de instalacion. No lo coloques dentro de ChatGPT\MCP.

Copia y pega este bloque completo:

    $descargas = (New-Object -ComObject Shell.Application).Namespace('shell:Downloads').Self.Path
    if ([string]::IsNullOrWhiteSpace($descargas)) { $descargas = Join-Path $env:USERPROFILE 'Downloads' }
    $fuente = Join-Path $descargas 'mcp-freecad-local-source'
    New-Item -ItemType Directory -Path $fuente -Force | Out-Null
    Set-Location -LiteralPath $fuente
    Write-Host "Carpeta de Descargas detectada: $descargas"
    Write-Host "Carpeta de trabajo: $fuente"

### 3. Clona el repositorio y copia el paquete a la carpeta final

    git clone https://github.com/abcmexico/MCP.git
    Set-Location -LiteralPath (Join-Path $fuente 'MCP\mcp-freecad-local')

Ahora ejecuta este bloque. Busca Documentos o Documents, crea ChatGPT\MCP\mcp-freecad-local, copia el paquete y deja PowerShell en la carpeta final:

    $origen = (Get-Location).Path
    $opciones = @(
      (Join-Path $env:USERPROFILE 'OneDrive\Documentos\ChatGPT'),
      (Join-Path $env:USERPROFILE 'OneDrive\Documents\ChatGPT'),
      (Join-Path $env:USERPROFILE 'Documents\ChatGPT')
    )
    $chatgpt = $opciones | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if (-not $chatgpt) {
      $chatgpt = $opciones[0]
      New-Item -ItemType Directory -Path $chatgpt -Force | Out-Null
    }
    $destino = Join-Path $chatgpt 'MCP\mcp-freecad-local'
    if (Test-Path -LiteralPath $destino) {
      Write-Host "Ya existe $destino." -ForegroundColor Yellow
      $respuesta = Read-Host "Escribe RESPALDAR para moverla a una copia de seguridad y continuar"
      if ($respuesta -ne 'RESPALDAR') {
        throw "No se modifico la carpeta existente. Vuelve a ejecutar este bloque cuando estes listo."
      }
      $respaldo = "{0}-backup-{1}" -f $destino, (Get-Date -Format 'yyyyMMdd-HHmmss')
      Move-Item -LiteralPath $destino -Destination $respaldo
      Write-Host "Copia de seguridad creada en: $respaldo" -ForegroundColor Yellow
    }
    New-Item -ItemType Directory -Path $destino -Force | Out-Null
    Copy-Item -Path (Join-Path $origen '*') -Destination $destino -Recurse -Force
    Set-Location -LiteralPath $destino
    Write-Host "Carpeta de instalacion: $((Get-Location).Path)" -ForegroundColor Green
    Write-Host "setup.ps1 encontrado: $((Test-Path -LiteralPath '.\setup.ps1'))" -ForegroundColor Green

La ultima linea debe mostrar True y la ruta debe terminar en ChatGPT\MCP\mcp-freecad-local.

Si no escribes RESPALDAR o aparece un error, detente y no ejecutes las siguientes lineas por separado. La carpeta existente no se modificara.

### 4. Comprueba los requisitos

    git --version
    py -3 --version

Si Python no aparece, setup.ps1 ofrecera instalar Python 3.12 con winget. Si FreeCAD falta, setup.ps1 preguntara si deseas descargarlo desde https://www.freecad.org/downloads.php.

Git puede descargarse desde https://git-scm.com/download/win. Si utilizas el ZIP, Git no es necesario.

### 5. Ejecuta el instalador

Desde la carpeta final mcp-freecad-local, copia y pega:

    Set-ExecutionPolicy -Scope Process Bypass
    .\setup.ps1

El instalador crea el entorno privado, instala dependencias, instala el complemento, respalda la configuracion de Codex, pregunta antes de actualizar FreeCAD y crea codex-mcp-freecad.toml.

### 6. Conecta el MCP con Codex

Abre el archivo creado por el instalador:

    notepad .\codex-mcp-freecad.toml

Copia el bloque desde [mcp_servers.freecad]. Despues abre:

    notepad (Join-Path $env:USERPROFILE '.codex\config.toml')

Pega el bloque al final, sin borrar otros MCP y sin duplicar [mcp_servers.freecad]. Guarda, cierra el Bloc de notas y reinicia Codex Desktop.

### 7. Verificacion

    .\setup.ps1 -CheckOnly

Debe mostrar FreeCAD, FreeCADCmd, el entorno virtual, Dependencias Python: dependencias OK, el complemento y la configuracion del puente. Node.js es informativo y puede no aparecer si no esta instalado.

Un resultado correcto se parece a este. Las rutas y las versiones pueden cambiar:

    Diagnostico MCP local para FreeCAD
    Ruta del proyecto: C:\Users\TU_USUARIO\OneDrive\Documentos\ChatGPT\MCP\mcp-freecad-local
    Windows: Microsoft Windows 11 Home (64-bit)
    Python: Python 3.12.10 [C:\Users\TU_USUARIO\AppData\Local\Programs\Python\Python312\python.exe]
    Node.js: v24.14.0 [C:\Program Files\nodejs\node.exe]
    FreeCAD: 1.1.4 [C:\Program Files\FreeCAD 1.1\bin\FreeCAD.exe]
    FreeCADCmd: C:\Program Files\FreeCAD 1.1\bin\FreeCADCmd.exe
    Entorno virtual: encontrado
    Dependencias Python: dependencias OK
    Complemento FreeCAD: instalado
    Configuracion del puente: encontrada
    Configuracion de Codex: encontrada; el bloque debe pegarse manualmente

Lo importante es que aparezcan `encontrado`, `OK`, `instalado` y `encontrada` en las lineas anteriores. Si falta una de ellas, no continues con la prueba funcional.

`setup.ps1 -CheckOnly` confirma la instalacion del complemento y su configuracion, pero no demuestra que el puente este activo. Pide a Codex `Ejecuta freecad_health_check`. El resultado debe indicar si FreeCAD esta cerrado, si existe un proceso oculto o si el puente ya responde.

En una conversacion nueva de Codex solicita:

    Usa exclusivamente el servidor MCP llamado `freecad`, correspondiente al paquete local `mcp-freecad-local`. No uses otro MCP de FreeCAD ni control externo de la computadora.
    Ejecuta primero `freecad_health_check`. Si FreeCAD esta cerrado y `bridge_active` es false, usa `freecad_start_visible_session` para iniciarlo mediante el MCP. Si existe un proceso oculto de FreeCAD sin puente, informa el PID, pide confirmacion y usa `freecad_reset_stale_session`; no lo cierres sin autorizacion. No hagas fallback silencioso a `FreeCADCmd`.
    Después ejecuta `freecad_capabilities` para consultar las operaciones disponibles y usa `freecad_create_model` para componer el modelo solicitado. Los flujos especializados, como `freecad_create_l_bracket_workflow`, son atajos y no limitan el modelado general.
    Para piezas de MDF, madera o lámina, consulta `freecad_cutting_capabilities` y usa `freecad_optimize_sheet_layout`; el resultado puede incluir DXF, SVG, CSV y JSON. DWG depende de un conversor compatible instalado.
    Para arquitectura consulta `freecad_bim_capabilities`; para ensamblajes consulta `freecad_assembly_capabilities`. Ambos se componen mediante `freecad_create_model` y reportan sus límites actuales.
    Trabaja en una copia para el cliente Demo y el proyecto Soporte-L, muéstralo en FreeCAD y genera su BOM en Excel, CSV y Markdown.
    Antes de cualquier escritura pide confirmación. Si falla una etapa, informa la etapa, el error, si se creó algún archivo y la acción siguiente. No reintentes automáticamente una escritura.

La primera operacion de escritura debe pedir confirmacion y conservar el archivo original.

## Actualizar a la ultima revision desde GitHub

Usa este procedimiento cuando se publique una nueva version del MCP. Conserva la misma carpeta final y crea un respaldo antes de reemplazarla.

### 1. Mantén Codex Desktop abierto si lo deseas

El actualizador trabaja en un proceso independiente y actualiza los archivos en la misma ubicacion. Codex Desktop puede permanecer abierto durante la descarga y la copia. Al terminar, reinicia Codex Desktop para que cargue la nueva revision. Si FreeCAD esta abierto, reinicialo antes de usar el complemento actualizado.

### 2. Descarga una copia nueva desde GitHub

Abre PowerShell y copia este bloque. Crea una carpeta temporal con fecha en Descargas para no mezclarla con la instalacion anterior:

    $descargas = (New-Object -ComObject Shell.Application).Namespace('shell:Downloads').Self.Path
    if ([string]::IsNullOrWhiteSpace($descargas)) { $descargas = Join-Path $env:USERPROFILE 'Downloads' }
    $marca = Get-Date -Format 'yyyyMMdd-HHmmss'
    $fuente = Join-Path $descargas ("mcp-freecad-local-update-{0}" -f $marca)
    New-Item -ItemType Directory -Path $fuente -Force | Out-Null
    Set-Location -LiteralPath $fuente
    git clone https://github.com/abcmexico/MCP.git
    $origen = Join-Path $fuente 'MCP\mcp-freecad-local'

### 3. Respalda y actualiza la carpeta final

El bloque hace una copia de respaldo y actualiza los archivos en la misma ubicacion; no intenta mover la carpeta. Codex Desktop puede permanecer abierto, pero debes reiniciarlo al terminar para que cargue la nueva revision. Si FreeCAD esta abierto, reinicialo antes de usar el complemento actualizado.

    $opciones = @(
      (Join-Path $env:USERPROFILE 'OneDrive\Documentos\ChatGPT\MCP'),
      (Join-Path $env:USERPROFILE 'OneDrive\Documents\ChatGPT\MCP'),
      (Join-Path $env:USERPROFILE 'Documents\ChatGPT\MCP')
    )
    $chatgptMcp = $opciones | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if (-not $chatgptMcp) { throw 'No se encontro la carpeta ChatGPT\MCP. Usa primero la instalacion inicial.' }
    $destino = Join-Path $chatgptMcp 'mcp-freecad-local'
    if (-not (Test-Path -LiteralPath $destino)) { throw "No se encontro la instalacion: $destino" }
    $respaldo = "{0}-backup-{1}" -f $destino, $marca
    $ErrorActionPreference = 'Stop'
    Copy-Item -LiteralPath $destino -Destination $respaldo -Recurse -Force
    if (-not (Test-Path -LiteralPath $respaldo)) { throw "No se pudo crear el respaldo: $respaldo" }
    Copy-Item -Path (Join-Path $origen '*') -Destination $destino -Recurse -Force
    Set-Location -LiteralPath $destino
    Write-Host "Respaldo creado en: $respaldo" -ForegroundColor Yellow
    Write-Host "Carpeta actualizada: $((Get-Location).Path)" -ForegroundColor Green

### 4. Reinstala dependencias y valida

    Set-ExecutionPolicy -Scope Process Bypass
    .\setup.ps1
    .\setup.ps1 -CheckOnly

El archivo `config.toml` de Codex normalmente no necesita cambios porque la ruta final permanece igual. Si el instalador genera un bloque nuevo, verifica que no exista ya otro bloque `[mcp_servers.freecad]` antes de pegarlo.

Si la verificacion muestra `dependencias OK`, `Complemento FreeCAD: instalado` y `Configuracion del puente: encontrada`, reinicia Codex Desktop y realiza nuevamente la prueba funcional.

La configuracion instalada no garantiza que el puente este activo. Si FreeCAD estaba abierto durante la instalacion o actualizacion del complemento, cierra sus ventanas y abre FreeCAD nuevamente; Codex Desktop puede permanecer abierto. Si FreeCAD esta cerrado, el MCP debe poder iniciarlo con `freecad_start_visible_session`. Para una prueba visible, el MCP debe comprobar primero el estado del puente y ejecutar la creación, validación, apertura y BOM mediante FreeCAD visible. No debe iniciar una creación headless de 180 segundos como sustituto silencioso.

Si `Copy-Item` informa que un archivo esta siendo usado por otro proceso, detente. No muevas ni elimines la carpeta final. Identifica la aplicacion que mantiene el archivo abierto, cierrala solo si es necesario y vuelve a ejecutar el bloque desde una ventana de PowerShell ubicada fuera de `mcp-freecad-local`.

### Actualizacion solicitada desde Codex mediante una URL

Tambien puedes pedir a Codex:

    Usa exclusivamente el servidor MCP llamado `freecad`, correspondiente al paquete local `mcp-freecad-local` instalado en `ChatGPT\\MCP\\mcp-freecad-local`. No uses otro MCP de FreeCAD. Ejecuta la herramienta `freecad_update_from_github` con la URL `https://github.com/abcmexico/MCP`, pide confirmacion antes de iniciar y avísame cuando deba reiniciar Codex Desktop.

El MCP descarga la revision en una carpeta temporal, inicia un actualizador independiente, crea el respaldo, actualiza los archivos en sitio y ejecuta `setup.ps1` y `-CheckOnly`. Codex puede permanecer abierto durante ese proceso. Cuando el actualizador indique que termino, reinicia Codex Desktop.

## Instalacion alternativa mediante ZIP

Descarga https://github.com/abcmexico/MCP/archive/refs/heads/main.zip, descomprime el archivo y abre PowerShell dentro de la carpeta mcp-freecad-local. Ejecuta el bloque de copia del paso 3 usando esa carpeta como origen.

## Solucion de problemas

- No se reconoce git: instala Git, abre una nueva PowerShell y repite el paso 3.
- No se reconoce setup.ps1: ejecuta Get-Location y comprueba que la ruta termina en mcp-freecad-local.
- Falta Python: acepta la instalacion propuesta, abre una nueva PowerShell y repite el paso 5.
- Falta FreeCAD: instala FreeCAD o acepta su descarga y repite setup.ps1.
- Faltan dependencias: ejecuta setup.ps1 con Internet disponible; no continues hasta que -CheckOnly diga dependencias OK.
- Codex no muestra el servidor: revisa %USERPROFILE%\.codex\config.toml, evita duplicar el bloque y reinicia Codex.
- FreeCAD aparece instalado pero el puente no esta activo: ejecuta `freecad_health_check`. Si `process_state.running` es false, usa `freecad_start_visible_session`; si hay un PID oculto sin puente, conserva el trabajo, pide confirmacion y usa `freecad_reset_stale_session`. Codex Desktop puede permanecer abierto.
- Aparecen varias ventanas de FreeCAD: detente y no repitas la operacion; el MCP debe informar el error y limpiar la instancia que haya iniciado.
- La carpeta final ya existe: renombrala como mcp-freecad-local-backup; no mezcles carpetas.

## Seguridad, licencia y responsabilidad

Las consultas son de solo lectura por defecto. Las escrituras requieren confirmacion y el destino predeterminado es una copia de trabajo. El MCP no ejecuta Python arbitrario enviado por el modelo.

Consulta la [licencia vigente](LICENCIA-VIGENTE.md): CC BY-NC 4.0 es el estándar para los aportes originales de Ernesto MC Flores. Los permisos [MIT](LICENSE) previamente otorgados siguen disponibles. Lee el [aviso sin garantías](DISCLAIMER.md).
