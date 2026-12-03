# MCP R Local

Este paquete conecta Codex Desktop con RStudio visible en Windows 10 u 11. Está tropicalizado al flujo de mcp-freecad-local y toma como referencia https://github.com/lerlerchan/rstudio-mcp-server.

## Dónde pegar cada bloque

- Los bloques marcados como PowerShell se pegan completos en una ventana nueva de PowerShell.
- Las instrucciones para analizar datos se escriben en una conversación nueva de Codex.
- No pegues las instrucciones de Codex en PowerShell ni en Notepad.
- El código R enviado por Codex se ejecuta en la consola visible de RStudio mediante rstudioapi::sendToConsole.

## Carpeta final

El instalador busca Documentos o Documents y crea:

    C:\Users\TU_USUARIO\OneDrive\Documentos\ChatGPT\MCP\mcp-r-local

Si OneDrive utiliza Documents, se usa esa variante. El clon de trabajo queda fuera de ChatGPT\MCP.

## Requisitos

- Windows 10 u 11.
- Codex Desktop.
- Git.
- Node.js LTS y npm.
- R y Rscript.
- RStudio.
- Quarto.
- Julia.
- Conexión a Internet durante la instalación de dependencias.

## Instalación desde cero

Abre una ventana nueva de PowerShell y pega el siguiente bloque completo:

~~~powershell
$ErrorActionPreference = 'Stop'

$old = 'C:\Downloads\mcp-r-source'
if (Test-Path $old) {
  Rename-Item -LiteralPath $old -NewName ('mcp-r-source-incomplete-' + (Get-Date -Format yyyyMMdd-HHmmss))
}

$work = 'C:\Downloads\mcp-r-source'
$repo = Join-Path $work 'MCP'

New-Item -ItemType Directory -Path $work -Force | Out-Null
git clone --depth 1 https://github.com/abcmexico/MCP.git $repo

$source = Join-Path $repo 'mcp-r-local'
$required = @(
  'manifest.json',
  'package.json',
  'package-lock.json',
  'server.js',
  'Instalar.ps1',
  'doctor.ps1',
  'rstudio_bridge.R',
  'validar-inspector.ps1',
  'validar-lock.mjs'
)

foreach ($name in $required) {
  if (-not (Test-Path -LiteralPath (Join-Path $source $name) -PathType Leaf)) {
    throw "El clon está incompleto: falta $name"
  }
}

Set-Location -LiteralPath $source
Write-Host "Fuente verificada: $source" -ForegroundColor Green

$chatgptOptions = @(
  (Join-Path $env:USERPROFILE 'OneDrive\Documentos\ChatGPT'),
  (Join-Path $env:USERPROFILE 'OneDrive\Documents\ChatGPT'),
  (Join-Path $env:USERPROFILE 'Documents\ChatGPT')
)
$chatgptRoot = $chatgptOptions | Where-Object { Test-Path -LiteralPath $_ -PathType Container } | Select-Object -First 1
$finalTarget = if ($chatgptRoot) { Join-Path $chatgptRoot 'MCP\mcp-r-local' } else { $null }

$installOk = $false
try {
  & .\Instalar.ps1
  if (-not $finalTarget -or -not (Test-Path -LiteralPath (Join-Path $finalTarget 'runtime\install-state.json') -PathType Leaf)) {
    throw 'El instalador no confirmo una instalacion final correcta.'
  }
  $installOk = $true
} catch {
  Write-Host "INSTALACION DETENIDA: $($_.Exception.Message)" -ForegroundColor Red
}

if ($installOk) {
  $chatgptOptions = @(
    (Join-Path $env:USERPROFILE 'OneDrive\Documentos\ChatGPT'),
    (Join-Path $env:USERPROFILE 'OneDrive\Documents\ChatGPT'),
    (Join-Path $env:USERPROFILE 'Documents\ChatGPT')
  )
  $chatgptRoot = $chatgptOptions | Where-Object { Test-Path -LiteralPath $_ -PathType Container } | Select-Object -First 1
  if (-not $chatgptRoot) {
    Write-Host 'INSTALACION DETENIDA: no se encontro la carpeta ChatGPT.' -ForegroundColor Red
  } else {
    $final = Join-Path $chatgptRoot 'MCP\mcp-r-local'
    if (Test-Path -LiteralPath $final -PathType Container) {
      Set-Location -LiteralPath $final
      Write-Host "Instalacion final: $((Get-Location).Path)" -ForegroundColor Green
      & .\doctor.ps1
      if ($LASTEXITCODE -ne 0) {
        Write-Host 'DIAGNOSTICO FALLIDO: conserva este mensaje y detente.' -ForegroundColor Red
      }
    } else {
      Write-Host "INSTALACION DETENIDA: no se encontro el destino final $final" -ForegroundColor Red
    }
  }
} else {
  Write-Host 'No ejecutes los pasos de destino ni doctor.ps1. Corrige el error anterior y vuelve a empezar.' -ForegroundColor Yellow
}
~~~

Si una línea muestra un error, detén el proceso y no ejecutes las líneas siguientes manualmente. El diagnóstico se ejecuta desde la carpeta final, no desde la carpeta de clon.

Si ya existe la instalación final, el instalador ofrece dos rutas:

- RESPALDAR: conserva la instalación anterior y la reemplaza después de validar la nueva.
- NO: solicita escribir CONTINUAR-SIN-RESPALDO y continúa bajo responsabilidad del usuario. En este modo no existe recuperación automática de la instalación anterior.

La nueva versión se prepara en una carpeta aislada y solo se promueve después de completar las validaciones. El respaldo de config.toml de Codex se conserva de todos modos.

## Configuración automática de Codex

Instalar.ps1 actualiza automáticamente:

    %USERPROFILE%\.codex\config.toml

El instalador:

1. Crea un respaldo de config.toml.
2. Conserva todos los demás MCP.
3. Inserta o reemplaza únicamente [mcp_servers.r].
4. Se detiene sin modificar el archivo si encuentra bloques duplicados.
5. Informa la ruta del respaldo y solicita reiniciar Codex Desktop.

No necesitas abrir Notepad ni copiar manualmente el bloque.

## Verificar la instalación

Después de reiniciar Codex Desktop, abre una conversación nueva y escribe:

~~~text
Usa exclusivamente el servidor MCP llamado r.
Ejecuta mcp_r_local_health_check.
Después ejecuta rstudio_health_check.
Si RStudio está cerrado, usa rstudio_start_visible_session.
~~~

La respuesta debe informar la instalación, el proceso visible de RStudio y el estado del puente.

Si RStudio ya está abierto, el MCP intenta reutilizar primero una sesión visible cuyo puente ya esté activo. Si detecta una ventana visible sin puente, no la cierra ni la modifica a la fuerza: indica que debes abrir `MCP-R-Local.Rproj` o reiniciar RStudio para cargar el puente. Si no hay una sesión visible, `analizar_rstudio` puede iniciar automáticamente RStudio con el proyecto MCP. El código se envía a la consola visible con `rstudioapi::sendToConsole(code, execute=TRUE, echo=TRUE)`, por lo que puedes observar cómo se crean o modifican objetos y resultados.

## Verificación del entorno

Desde una conversación nueva de Codex puedes escribir:

~~~text
Usa exclusivamente el servidor MCP llamado r.
Ejecuta r_environment_health_check.
Verifica R/RStudio, Quarto, Julia, los paquetes R del puente,
Git, Node.js LTS y npm.
Informa versiones instaladas, versiones estables oficiales,
paquetes faltantes y la referencia de compatibilidad.
Si existe una actualización, pregúntame antes de abrir instaladores.
~~~

El MCP consulta CRAN para R, Posit para RStudio, Quarto y Node.js, Julia, Git for Windows y npm usando sus fuentes oficiales. También revisa los paquetes `jsonlite`, `later` y `rstudioapi`; `devtools` y `roxygen2` se reportan como opcionales para las operaciones de paquetes. La referencia de compatibilidad mantenida es R 4.6.1, RStudio 2026.09.0+174, Quarto 1.10.19, Julia 1.12.7, Git 2.56.0, Node.js 24.14.0 y npm 11.9.0 en Windows 10/11. La detección y comparación no actualizan nada.

Solo después de que el usuario confirme se puede solicitar:

~~~text
Usa exclusivamente el servidor MCP llamado r.
Ejecuta r_environment_update con component="both" y confirm=true.
~~~

La actualización solo cubre R y RStudio: descarga únicamente instaladores oficiales y los abre de forma interactiva. No usa instalación silenciosa, no cierra RStudio automáticamente y no afirma que una actualización terminó. Para Quarto, Julia, Git, Node.js, npm o paquetes R, el diagnóstico informa la versión y la fuente oficial para que la actualización se decida por separado.

## Validación adicional con MCP Inspector

Esta validación es opcional y no forma parte de la instalación normal. Desde la carpeta final, en una ventana nueva de PowerShell, ejecuta:

~~~powershell
Set-Location 'C:\Users\TU_USUARIO\OneDrive\Documentos\ChatGPT\MCP\mcp-r-local'
.\validar-inspector.ps1
~~~

El script usa MCP Inspector en modo CLI para comprobar el protocolo MCP mediante `initialize` y `tools/list`. No ejecuta herramientas R, no inicia RStudio y no modifica datos. La primera ejecución puede descargar temporalmente MCP Inspector mediante `npx`.


## Usar un CSV

Copia el archivo CSV con el Explorador de archivos o desde PowerShell a:

    C:\Users\TU_USUARIO\OneDrive\Documentos\ChatGPT\MCP\mcp-r-local\entrada

Después, en la conversación de Codex, escribe:

~~~text
Usa exclusivamente el servidor MCP llamado r.
Ejecuta analizar_rstudio sobre entrada\data.csv.
Calcula las filas y la suma de la primera columna.
Guarda el resultado usando:
write.csv(resultado, mcp_output_file("aceptacion.csv"))
Devuelve el resultado completo.
~~~

El archivo generado queda dentro de la carpeta de salidas de la instalación. Las escrituras R solo se permiten mediante mcp_output_file con nombres de archivo seguros.

La respuesta debe incluir:

- mode: rstudio_visible
- history_verified: true
- original_integrity: verified

## Capacidades R

Las instrucciones para estas operaciones se escriben en Codex:

- r_execute
- r_environment_health_check
- r_environment_update
- r_list_packages
- r_workspace_ls
- r_test_package
- r_document_package
- r_check_package
- r_build_package
- inspeccionar_csv

El MCP no ejecuta código R en segundo plano: el puente lo envía a la consola visible de RStudio con execute=TRUE y echo=TRUE.

## Solución de problemas

- Si falta mcp-r-local, confirma que clonaste https://github.com/abcmexico/MCP.git y que la ruta termina en mcp-r-local.
- Si falta Node.js, npm, R o RStudio, instala el requisito y vuelve a ejecutar Instalar.ps1.
- Si el diagnóstico indica bloques duplicados, corrige config.toml manualmente o restaura el respaldo creado por el instalador.
- Si RStudio está visible sin puente, abre MCP-R-Local.Rproj o reinicia RStudio; el MCP no cierra esa sesión automáticamente.
- Si falta Quarto, Julia o Git, instala el requisito y vuelve a ejecutar el diagnóstico.
- Si faltan paquetes R, ejecuta Instalar.ps1 para reconstruir la biblioteca privada del MCP.
- Si el Inspector falla, revisa Node.js y npx; la validación es opcional y no invalida por sí sola la instalación del MCP.
- Conserva la ventana de PowerShell y el mensaje completo de cualquier error.

## Seguridad y licencia

La instalación utiliza staging, respaldo, rollback, dependencias fijadas, límites de entrada y un token de sesión entre Node y RStudio. El proyecto upstream declara licencia MIT; consulta UPSTREAM.md.
