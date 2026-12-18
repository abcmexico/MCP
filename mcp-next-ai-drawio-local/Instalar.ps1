#requires -Version 5.1
[CmdletBinding()]
param([switch]$CheckOnly, [switch]$Update)

$ErrorActionPreference = 'Stop'
$sourceRoot = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\')
$manifestPath = Join-Path $sourceRoot 'manifest.json'
if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) { throw "No se encontró manifest.json en $sourceRoot" }
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
if ($manifest.name -ne 'mcp-next-ai-drawio-local') { throw 'El manifiesto no corresponde a mcp-next-ai-drawio-local.' }
if ($CheckOnly) { & (Join-Path $sourceRoot 'doctor.ps1'); exit $LASTEXITCODE }

foreach ($file in @($manifest.required_files)) {
  if (-not (Test-Path -LiteralPath (Join-Path $sourceRoot $file) -PathType Leaf)) { throw "Fuente incompleta: falta $file. No se modificó la instalación." }
}
$package = Get-Content -LiteralPath (Join-Path $sourceRoot 'package.json') -Raw | ConvertFrom-Json
if ($package.name -ne $manifest.name -or $package.version -ne $manifest.version) { throw 'package.json y manifest.json no coinciden.' }

$node = Get-Command node.exe -ErrorAction SilentlyContinue
$npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $node -or -not $npm) { throw 'Instala Node.js LTS desde https://nodejs.org/ y vuelve a ejecutar Instalar.ps1.' }
$lts = (& $node.Source -p 'process.release.lts || ""' 2>&1 | Out-String).Trim()
if (-not $lts) { throw 'La versión instalada de Node.js no es LTS. Instala Node.js LTS y vuelve a ejecutar.' }
$nodeVersionText = (& $node.Source -p 'process.versions.node' 2>&1 | Out-String).Trim()
try { $nodeVersion = [version]$nodeVersionText } catch { throw "No se pudo interpretar la versión de Node.js: $nodeVersionText" }
$systemCaSupported = ($nodeVersion.Major -eq 22 -and $nodeVersion -ge [version]'22.19.0') -or ($nodeVersion.Major -eq 24 -and $nodeVersion -ge [version]'24.6.0') -or ($nodeVersion.Major -gt 24)
if (-not $systemCaSupported) { throw "Node.js $nodeVersionText no admite la configuración de certificados del sistema necesaria para npm. Instala Node.js LTS 22.19.0+ o 24.6.0+." }

$chatgptOptions = @(
  (Join-Path $env:USERPROFILE 'OneDrive\Documentos\ChatGPT'),
  (Join-Path $env:USERPROFILE 'OneDrive\Documents\ChatGPT'),
  (Join-Path $env:USERPROFILE 'Documents\ChatGPT')
)
$chatgptRoot = $chatgptOptions | Where-Object { Test-Path -LiteralPath $_ -PathType Container } | Select-Object -First 1
if (-not $chatgptRoot) { $chatgptRoot = $chatgptOptions[0]; New-Item -ItemType Directory -Path $chatgptRoot -Force | Out-Null }
$targetRoot = [IO.Path]::GetFullPath((Join-Path $chatgptRoot 'MCP\mcp-next-ai-drawio-local')).TrimEnd('\')
if ([StringComparer]::OrdinalIgnoreCase.Equals($sourceRoot, $targetRoot)) { throw 'Ejecuta el instalador desde la copia descargada o clonada, no desde la carpeta final.' }
if ($sourceRoot.StartsWith($targetRoot + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'La fuente está dentro de la instalación final; descarga una copia limpia del repositorio.' }

$codexDir = Join-Path $env:USERPROFILE '.codex'
$codexConfig = Join-Path $codexDir 'config.toml'
$configText = if (Test-Path -LiteralPath $codexConfig) { Get-Content -LiteralPath $codexConfig -Raw } else { '' }
$blockCount = [regex]::Matches($configText, '(?m)^\s*\[mcp_servers\.next-ai-drawio\]\s*$').Count
$officialDrawioCount = [regex]::Matches($configText, '(?m)^\s*\[mcp_servers\.drawio\]\s*$').Count
if ($blockCount -gt 1) { throw 'config.toml contiene bloques next-ai-drawio duplicados. No se modificó la instalación; elimina el duplicado manualmente y vuelve a ejecutar.' }
if ($officialDrawioCount -gt 1) { throw 'config.toml contiene bloques drawio duplicados. No se modificó nada; elimina el duplicado manualmente y vuelve a ejecutar.' }
if ($blockCount -gt 0 -and $officialDrawioCount -gt 0) { throw 'Codex ya contiene los servidores drawio y next-ai-drawio; detente y elimina la entrada que no quieras conservar antes de instalar.' }
if ($officialDrawioCount -eq 1) {
  $replaceOfficial = Read-Host 'Ya existe el servidor MCP oficial llamado drawio. Reemplazarlo elimina sus ajustes específicos de env; se respaldará config.toml. ¿Escribe REEMPLAZAR para continuar; otra respuesta cancela'
  if ($replaceOfficial -cne 'REEMPLAZAR') { throw 'Instalación cancelada; se conservó el servidor drawio existente.' }
}

if (Test-Path -LiteralPath $targetRoot) {
  $serverPathForScan = [IO.Path]::GetFullPath((Join-Path $targetRoot 'server.js'))
  try {
    $activeMcp = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -and ([string]$_.CommandLine).IndexOf($serverPathForScan, [StringComparison]::OrdinalIgnoreCase) -ge 0 })
  } catch { $activeMcp = @(); Write-Warning "No se pudo revisar si el MCP existente sigue activo: $($_.Exception.Message)" }
  if ($activeMcp.Count) { throw "El servidor MCP instalado sigue activo (PID $($activeMcp.ProcessId -join ', ')). Reinicia o detén solo next-ai-drawio desde Codex y vuelve a ejecutar el instalador." }
}

try {
  $appState = (& (Join-Path $sourceRoot 'scripts\app-state.ps1') | Out-String | ConvertFrom-Json)
  Write-Host "Next AI Draw.io Desktop: $(if ($appState.installed) { "instalado $($appState.version)" } else { 'no encontrado; el preview del MCP funciona en navegador' })"
  if ($appState.visible_pids.Count) { Write-Host "Ventana visible detectada (PID $($appState.visible_pids -join ', ')); se conservará abierta." -ForegroundColor Yellow }
  if ($appState.hidden_pids.Count) {
    Write-Warning "Sesión oculta detectada en PID $($appState.hidden_pids -join ', '). Cerrar puede perder cambios no guardados."
    $close = Read-Host '¿Quieres cerrar esos procesos ocultos? Escribe CERRAR para autorizarlos; cualquier otra respuesta los conserva'
    if ($close -ceq 'CERRAR') {
      foreach ($hiddenPid in $appState.hidden_pids) { & taskkill.exe /PID $hiddenPid /T /F | Out-Null; if ($LASTEXITCODE -ne 0) { throw "No se pudo cerrar el proceso oculto PID $hiddenPid." } }
      Write-Host 'Se cerraron los procesos ocultos autorizados.' -ForegroundColor Yellow
    } else { Write-Host 'Los procesos ocultos se conservarán.' -ForegroundColor Yellow }
  }
} catch { Write-Warning "No se pudo comprobar el estado de la aplicación: $($_.Exception.Message)" }

if (Test-Path -LiteralPath $targetRoot) {
  Write-Host "Ya existe una instalación: $targetRoot" -ForegroundColor Yellow
  $prompt = if ($Update) { 'Escribe RESPALDAR para conservar una copia y actualizar; cualquier otra respuesta cancela' } else { 'Escribe RESPALDAR para conservar una copia y continuar; cualquier otra respuesta cancela' }
  $answer = Read-Host $prompt
  if ($answer -cne 'RESPALDAR') { throw 'Operación cancelada; no se reemplazó la carpeta existente.' }
  $backup = '{0}-backup-{1}' -f $targetRoot, (Get-Date -Format 'yyyyMMdd-HHmmss')
  Copy-Item -LiteralPath $targetRoot -Destination $backup -Recurse
  if (-not (Test-Path -LiteralPath $backup)) { throw "No se pudo verificar el respaldo $backup." }
  Write-Host "Respaldo creado: $backup" -ForegroundColor Yellow
}

if (Test-Path -LiteralPath $codexConfig) {
  New-Item -ItemType Directory -Path $codexDir -Force | Out-Null
  $configBackup = '{0}.backup-{1}' -f $codexConfig, (Get-Date -Format 'yyyyMMdd-HHmmss')
  Copy-Item -LiteralPath $codexConfig -Destination $configBackup
  Write-Host "Respaldo de Codex: $configBackup"
}
New-Item -ItemType Directory -Path $targetRoot -Force | Out-Null
Get-ChildItem -LiteralPath $sourceRoot -Force | Where-Object { $_.Name -notin @('.git', 'node_modules', 'runtime') } | Copy-Item -Destination $targetRoot -Recurse -Force
New-Item -ItemType Directory -Path (Join-Path $targetRoot 'runtime') -Force | Out-Null

Push-Location $targetRoot
try {
  Write-Host 'Instalando dependencias bloqueadas en package-lock.json...' -ForegroundColor Cyan
  $env:NODE_USE_SYSTEM_CA = '1'
  & $npm.Source ci --omit=dev
  if ($LASTEXITCODE -ne 0) { throw 'npm ci falló. Revisa Internet y conserva el registro antes de reintentar.' }
} finally { Pop-Location }

$installState = [ordered]@{ ok = $true; package = $manifest.name; version = $manifest.version; target = $targetRoot; installed_at = [DateTime]::UtcNow.ToString('o'); upstream = '@next-ai-drawio/mcp-server@0.4.15' }
$installStateJson = $installState | ConvertTo-Json
[IO.File]::WriteAllText((Join-Path $targetRoot 'runtime\install-state.json'), $installStateJson, [Text.UTF8Encoding]::new($false))

New-Item -ItemType Directory -Path $codexDir -Force | Out-Null
$serverPath = (Join-Path $targetRoot 'server.js').Replace('\','\\').Replace('"','\"')
$dataDir = (Join-Path $env:USERPROFILE '.next-ai-drawio-local').Replace('\','\\').Replace('"','\"')
$block = "[mcp_servers.next-ai-drawio]`r`ncommand = `"node`"`r`nargs = [`"$serverPath`"]`r`nenv = { DRAWIO_DATA_DIR = `"$dataDir`" }"
$dataFolder = Join-Path $env:USERPROFILE '.next-ai-drawio-local'
New-Item -ItemType Directory -Path $dataFolder -Force | Out-Null
$managedPattern = '(?ms)^\s*\[mcp_servers\.(?:next-ai-drawio|drawio)(?:\.[^\]]+)?\]\s*.*?(?=^\s*\[|\z)'
$configText = [regex]::Replace($configText, $managedPattern, '')
if ($configText -and -not $configText.EndsWith("`n")) { $configText += "`r`n" }
$configText += "`r`n$block`r`n"
[IO.File]::WriteAllText($codexConfig, $configText, [Text.UTF8Encoding]::new($false))

& (Join-Path $targetRoot 'doctor.ps1')
if ($LASTEXITCODE -ne 0) { throw 'El diagnóstico posterior a la instalación falló. Revisa los mensajes anteriores y conserva el respaldo.' }
Write-Host "Instalación completada: $targetRoot" -ForegroundColor Green
Write-Host 'Reinicia únicamente el servidor MCP next-ai-drawio desde Codex para cargarlo.' -ForegroundColor Green
