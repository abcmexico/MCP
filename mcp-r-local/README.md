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
  'rstudio_bridge.R'
)

foreach ($name in $required) {
  if (-not (Test-Path -LiteralPath (Join-Path $source $name) -PathType Leaf)) {
    throw "El clon está incompleto: falta $name"
  }
}

Set-Location -LiteralPath $source
Write-Host "Fuente verificada: $source" -ForegroundColor Green

& .\Instalar.ps1
if ($LASTEXITCODE -ne 0) {
  throw 'Instalar.ps1 fallo. Deten el proceso.'
}

$chatgptOptions = @(
  (Join-Path $env:USERPROFILE 'OneDrive\Documentos\ChatGPT'),
  (Join-Path $env:USERPROFILE 'OneDrive\Documents\ChatGPT'),
  (Join-Path $env:USERPROFILE 'Documents\ChatGPT')
)
$chatgptRoot = $chatgptOptions | Where-Object { Test-Path -LiteralPath $_ -PathType Container } | Select-Object -First 1
if (-not $chatgptRoot) { throw 'No se encontro la carpeta ChatGPT.' }
$final = Join-Path $chatgptRoot 'MCP\mcp-r-local'
if (-not (Test-Path -LiteralPath $final -PathType Container)) { throw "No se encontro la instalacion final: $final" }
Set-Location -LiteralPath $final
Write-Host "Instalacion final: $((Get-Location).Path)" -ForegroundColor Green

& .\doctor.ps1
if ($LASTEXITCODE -ne 0) {
  throw 'El diagnostico no aprobo la instalacion.'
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
- Si RStudio permanece abierto desde una sesión anterior de Codex, ciérralo y vuelve a solicitar rstudio_start_visible_session.
- Conserva la ventana de PowerShell y el mensaje completo de cualquier error.

## Seguridad y licencia

La instalación utiliza staging, respaldo, rollback, dependencias fijadas, límites de entrada y un token de sesión entre Node y RStudio. El proyecto upstream declara licencia MIT; consulta UPSTREAM.md.
