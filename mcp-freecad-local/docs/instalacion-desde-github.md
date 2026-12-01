# Instalacion y aceptacion desde GitHub

Esta es la prueba que cuenta para aceptar el MCP. Los archivos deben obtenerse del repositorio publico.

Repositorio: https://github.com/abcmexico/MCP

## Instalacion recomendada mediante clonacion

### 1. Abre PowerShell

Presiona Win + X y selecciona Terminal o PowerShell. Normalmente no necesitas permisos de administrador.

### 2. Crea una carpeta de trabajo

Copia y pega:

    $descargas = (New-Object -ComObject Shell.Application).Namespace('shell:Downloads').Self.Path
    if ([string]::IsNullOrWhiteSpace($descargas)) { $descargas = Join-Path $env:USERPROFILE 'Downloads' }
    $fuente = Join-Path $descargas 'mcp-freecad-local-source'
    New-Item -ItemType Directory -Path $fuente -Force | Out-Null
    Set-Location -LiteralPath $fuente
    Write-Host "Carpeta de trabajo: $fuente"

El clon es solo la fuente de instalacion y no debe quedar dentro de ChatGPT\MCP.

### 3. Clona y copia el MCP a la carpeta final

    git clone https://github.com/abcmexico/MCP.git
    Set-Location -LiteralPath (Join-Path $fuente 'MCP\mcp-freecad-local')

Ahora copia y pega este bloque:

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
      $respuesta = Read-Host "Escribe RESPALDAR para copiarla a una copia de seguridad y continuar"
      if ($respuesta -ne 'RESPALDAR') {
        throw "No se modifico la carpeta existente. Vuelve a ejecutar este bloque cuando estes listo."
      }
      $respaldo = "{0}-backup-{1}" -f $destino, (Get-Date -Format 'yyyyMMdd-HHmmss')
      Copy-Item -LiteralPath $destino -Destination $respaldo -Recurse -Force
      if (-not (Test-Path -LiteralPath $respaldo)) { throw "No se pudo crear la copia de seguridad: $respaldo" }
      Write-Host "Copia de seguridad creada en: $respaldo" -ForegroundColor Yellow
    }
    New-Item -ItemType Directory -Path $destino -Force | Out-Null
    Copy-Item -Path (Join-Path $origen '*') -Destination $destino -Recurse -Force
    Set-Location -LiteralPath $destino
    Write-Host "Carpeta de instalacion: $((Get-Location).Path)" -ForegroundColor Green
    Write-Host "setup.ps1 encontrado: $((Test-Path -LiteralPath '.\setup.ps1'))" -ForegroundColor Green

La ruta debe terminar en ChatGPT\MCP\mcp-freecad-local y setup.ps1 encontrado debe mostrar True.

Si no escribes RESPALDAR o aparece un error, detente y no ejecutes las siguientes lineas por separado. La carpeta existente no se modificara.

### 4. Comprueba requisitos

    git --version
    py -3 --version

Si falta Git, descargalo desde https://git-scm.com/download/win. Si falta Python, setup.ps1 ofrecera instalar Python 3.12. Si falta FreeCAD, setup.ps1 preguntara si deseas descargarlo desde https://www.freecad.org/downloads.php.

### 5. Ejecuta el instalador

    Set-ExecutionPolicy -Scope Process Bypass
    .\setup.ps1

El instalador crea el entorno privado, instala dependencias, instala el complemento, respalda Codex, pregunta antes de actualizar FreeCAD y crea codex-mcp-freecad.toml.

### 6. Conecta Codex Desktop

    notepad .\codex-mcp-freecad.toml

Copia el bloque desde [mcp_servers.freecad]. Despues abre:

    notepad (Join-Path $env:USERPROFILE '.codex\config.toml')

Pega el bloque al final sin borrar otros MCP ni duplicar [mcp_servers.freecad]. Guarda y reinicia Codex Desktop.

## Verificacion

Desde mcp-freecad-local ejecuta:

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

`setup.ps1 -CheckOnly` confirma la instalacion del complemento y su configuracion, pero no demuestra que una instancia ya abierta de FreeCAD haya cargado el complemento. Despues de abrir FreeCAD nuevamente, pide a Codex `Ejecuta freecad_health_check` y confirma que el resultado incluya `bridge_active: true`.

En una conversacion nueva de Codex solicita:

    Usa exclusivamente el servidor MCP llamado `freecad`, correspondiente al paquete local `mcp-freecad-local`. No uses otro MCP de FreeCAD.
    Comprueba primero la instalacion de FreeCAD. Crea un soporte en L con una placa base, una placa vertical y dos perforaciones. Trabaja en una copia para el cliente Demo y el proyecto Soporte-L, muestralo en FreeCAD y genera su BOM en Excel, CSV y Markdown.

## Actualizar a la ultima revision desde GitHub

Usa este procedimiento para validar una nueva revision del MCP. Codex Desktop puede permanecer abierto porque la carpeta anterior se copia a un respaldo y la nueva revision se copia en la misma ubicacion. Reinicia Codex Desktop al finalizar; si FreeCAD esta abierto, reinicialo antes de usar el complemento actualizado.

### 1. Clona la nueva revision

Abre PowerShell y copia este bloque:

    $descargas = (New-Object -ComObject Shell.Application).Namespace('shell:Downloads').Self.Path
    if ([string]::IsNullOrWhiteSpace($descargas)) { $descargas = Join-Path $env:USERPROFILE 'Downloads' }
    $marca = Get-Date -Format 'yyyyMMdd-HHmmss'
    $fuente = Join-Path $descargas ("mcp-freecad-local-update-{0}" -f $marca)
    New-Item -ItemType Directory -Path $fuente -Force | Out-Null
    Set-Location -LiteralPath $fuente
    git clone https://github.com/abcmexico/MCP.git
    $origen = Join-Path $fuente 'MCP\mcp-freecad-local'

### 2. Respalda y actualiza la instalacion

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

### 3. Ejecuta el instalador y verifica

    Set-ExecutionPolicy -Scope Process Bypass
    .\setup.ps1
    .\setup.ps1 -CheckOnly

La ruta final conserva el mismo nombre, por lo que normalmente no necesitas cambiar `config.toml`. Si aparece un bloque nuevo, no dupliques `[mcp_servers.freecad]`. Reinicia Codex Desktop y repite la prueba funcional del soporte en L.

La configuracion instalada no garantiza que el puente este activo. Si FreeCAD estaba abierto durante la instalacion o actualizacion del complemento, cierra sus ventanas y abre FreeCAD nuevamente; Codex Desktop puede permanecer abierto. Para una prueba visible, el MCP debe crear y validar primero con `FreeCADCmd` y despues llamar a `freecad_open_document`.

Si `Copy-Item` informa que un archivo esta siendo usado por otro proceso, detente. No muevas ni elimines la carpeta final. Identifica la aplicacion que mantiene el archivo abierto, cierrala solo si es necesario y vuelve a ejecutar el bloque desde una ventana de PowerShell ubicada fuera de `mcp-freecad-local`.

### Actualizacion solicitada desde Codex mediante una URL

Tambien puedes pedir a Codex:

    Usa exclusivamente el servidor MCP llamado `freecad`, correspondiente al paquete local `mcp-freecad-local` instalado en `ChatGPT\\MCP\\mcp-freecad-local`. No uses otro MCP de FreeCAD. Ejecuta la herramienta `freecad_update_from_github` con la URL `https://github.com/abcmexico/MCP`, pide confirmacion antes de iniciar y avísame cuando deba reiniciar Codex Desktop.

El MCP descarga la revision en una carpeta temporal, inicia un actualizador independiente, crea el respaldo, actualiza los archivos en sitio y ejecuta `setup.ps1` y `-CheckOnly`. Codex puede permanecer abierto durante ese proceso. Cuando el actualizador indique que termino, reinicia Codex Desktop.

## Lista de aceptacion funcional

- [ ] El repositorio utilizado es abcmexico/MCP.
- [ ] La carpeta final es mcp-freecad-local.
- [ ] Python fue detectado o instalado con ayuda del instalador.
- [ ] FreeCAD fue detectado o instalado con ayuda del instalador.
- [ ] El instalador pregunto antes de actualizar FreeCAD.
- [ ] setup.ps1 -CheckOnly muestra dependencias OK.
- [ ] El bloque fue pegado una sola vez en Codex.
- [ ] Codex fue reiniciado y muestra el MCP.
- [ ] freecad_health_check confirma que FreeCAD esta disponible.
- [ ] Crear geometria pide confirmacion.
- [ ] El archivo original se conserva y se usa una copia de trabajo.
- [ ] El BOM se genera en Excel, CSV y Markdown.

## Solucion de problemas

- No se reconoce git: instala Git, abre una nueva PowerShell y repite el paso 3.
- No se reconoce setup.ps1: ejecuta Get-Location y revisa que estes en mcp-freecad-local.
- Faltan dependencias: ejecuta setup.ps1 con Internet disponible y repite -CheckOnly.
- Codex no muestra el servidor: revisa %USERPROFILE%\.codex\config.toml, evita duplicar el bloque y reinicia Codex.
- FreeCAD aparece instalado pero el puente no esta activo: cierra todas las ventanas de FreeCAD, abre FreeCAD nuevamente y ejecuta `freecad_health_check`. Codex Desktop puede permanecer abierto.
- Aparecen varias ventanas de FreeCAD: detente y no repitas la operacion; el MCP debe informar el error y limpiar la instancia que haya iniciado.
- La carpeta final ya existe: renombrala como mcp-freecad-local-backup; no mezcles carpetas.


