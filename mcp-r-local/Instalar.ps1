#requires -Version 5.1
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$sourceRoot = [IO.Path]::GetFullPath((Split-Path -Parent $MyInvocation.MyCommand.Path)).TrimEnd('\')
$manifestPath = Join-Path $sourceRoot 'manifest.json'
$required = @('package.json','package-lock.json','server.js','environment-version-utils.js','cleanup-older-versions.ps1','runtime-tool-utils.ps1','Instalar.ps1','doctor.ps1','rstudio_bridge.R','.Rprofile.mcp-r-local','MCP-R-Local.Rproj','manifest.json','validar-inspector.ps1','validar-lock.mjs','tests\static-check.mjs','tests\environment-version-utils.test.mjs','fixtures\datos_validacion.csv','DISCLAIMER.md','LICENSE','docs\actualizacion-desde-github.md','actualizar-desde-github.ps1')

if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) {
  throw "Fuente incompleta: falta manifest.json en $sourceRoot"
}
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
if ($manifest.name -ne 'mcp-r-local') { throw 'El manifiesto no corresponde a mcp-r-local.' }
$packagePath = Join-Path $sourceRoot 'package.json'
if (-not (Test-Path -LiteralPath $packagePath -PathType Leaf)) {
  throw "Fuente incompleta: falta package.json en $sourceRoot"
}
$package = Get-Content -LiteralPath $packagePath -Raw | ConvertFrom-Json
if ($package.name -ne $manifest.name) {
  throw 'package.json no corresponde al paquete declarado en manifest.json.'
}
if ([string]$package.version -ne [string]$manifest.version) {
  throw "Version inconsistente: manifest.json=$($manifest.version); package.json=$($package.version)."
}

foreach ($name in $required) {
  if (-not (Test-Path -LiteralPath (Join-Path $sourceRoot $name) -PathType Leaf)) {
    throw "Fuente incompleta: falta $name. No se creo ni modifico la instalacion."
  }
}
foreach ($name in @($manifest.required_files)) {
  if (-not (Test-Path -LiteralPath (Join-Path $sourceRoot $name) -PathType Leaf)) {
    throw "El manifiesto declara un archivo ausente: $name."
  }
}

$node = Get-Command node -ErrorAction SilentlyContinue
$npm = Get-Command npm -ErrorAction SilentlyContinue
if (-not $node) { throw 'No se encontro Node.js LTS.' }
if (-not $npm) { throw 'No se encontro npm.' }

$nodeLts = (& $node.Source -p "process.release.lts || ''" 2>&1 | Out-String).Trim()
if ([string]::IsNullOrWhiteSpace($nodeLts)) { throw 'Node.js instalado no corresponde a una version LTS.' }
$nodeVersionText = (& $node.Source -p "process.versions.node" 2>&1 | Out-String).Trim()
try { $nodeVersion = [version]$nodeVersionText } catch { throw "No se pudo interpretar la version de Node.js: $nodeVersionText" }
$systemCaSupported = ($nodeVersion.Major -eq 22 -and $nodeVersion -ge [version]'22.19.0') -or ($nodeVersion.Major -ge 24 -and $nodeVersion -ge [version]'24.6.0')
if (-not $systemCaSupported) { throw "Node.js $nodeVersionText no admite NODE_USE_SYSTEM_CA. Instala Node.js LTS 22.19.0+ o 24.6.0+." }

. (Join-Path $sourceRoot 'runtime-tool-utils.ps1')
$gitCommand = Get-Command git -ErrorAction SilentlyContinue
if (-not $gitCommand) { throw 'Git no esta disponible en PATH.' }
& $gitCommand.Source --version | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Git no responde correctamente.' }
foreach ($toolName in @('quarto','julia')) {
  $runtimeTool = Resolve-McpRuntimeTool -Name $toolName
  if (-not $runtimeTool) { throw "$toolName no se encontro en PATH, las ubicaciones de instalacion habituales ni el Registro de Windows." }
  Write-Host "$toolName detectado: $($runtimeTool.version) ($($runtimeTool.executable))" -ForegroundColor Green
}

$rstudioCandidates = @(
  (Join-Path $env:ProgramFiles 'RStudio\bin\rstudio.exe'),
  (Join-Path $env:ProgramFiles 'RStudio\rstudio.exe'),
  (Join-Path ([Environment]::GetEnvironmentVariable('ProgramFiles(x86)')) 'RStudio\bin\rstudio.exe'),
  (Join-Path $env:LOCALAPPDATA 'Programs\RStudio\bin\rstudio.exe'),
  (Join-Path $env:LOCALAPPDATA 'Programs\RStudio\rstudio.exe')
)
$rstudioPath = $rstudioCandidates | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
if (-not $rstudioPath) { throw 'No se encontro rstudio.exe.' }


$rscriptPath = $null
$rscriptCandidates = @()
if ($env:RSCRIPT) {
  $configuredRscript = ([string]$env:RSCRIPT).Trim().Trim([char]34).Trim([char]39)
  if ($configuredRscript) { $rscriptCandidates += $configuredRscript }
}
if ($env:R_HOME) {
  $rscriptCandidates += Join-Path $env:R_HOME 'bin\x64\Rscript.exe'
  $rscriptCandidates += Join-Path $env:R_HOME 'bin\Rscript.exe'
}
$command = Get-Command Rscript -ErrorAction SilentlyContinue
if ($command -and $command.Source) { $rscriptCandidates += $command.Source }
try {
  foreach ($candidate in @(& where.exe Rscript.exe 2>$null)) {
    if ($candidate) { $rscriptCandidates += [string]$candidate }
  }
} catch {}

$programRoots = @(
  [Environment]::GetFolderPath('ProgramFiles'),
  [Environment]::GetEnvironmentVariable('ProgramW6432'),
  [Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
) | Where-Object { $_ } | Select-Object -Unique
foreach ($programRoot in $programRoots) {
  $rRoot = Join-Path $programRoot 'R'
  if (Test-Path -LiteralPath $rRoot -PathType Container) {
    foreach ($installation in (Get-ChildItem -LiteralPath $rRoot -Directory -ErrorAction SilentlyContinue)) {
      $rscriptCandidates += Join-Path $installation.FullName 'bin\x64\Rscript.exe'
      $rscriptCandidates += Join-Path $installation.FullName 'bin\Rscript.exe'
    }
  }
}

$rscriptRecords = @(
  foreach ($candidate in ($rscriptCandidates | Where-Object { $_ } | Select-Object -Unique)) {
    if (Test-Path -LiteralPath $candidate -PathType Leaf) {
      $versionText = (& $candidate --version 2>&1 | Out-String).Trim()
      if ($LASTEXITCODE -eq 0) {
        $versionMatch = [regex]::Match($versionText, '(?<!\d)(\d+\.\d+\.\d+)(?!\d)')
        if ($versionMatch.Success) {
          [PSCustomObject]@{
            Path = $candidate
            Version = [version]$versionMatch.Groups[1].Value
          }
        }
      }
    }
  }
)
$selectedR = $rscriptRecords | Sort-Object -Property @{ Expression = { $_.Version }; Descending = $true } | Select-Object -First 1
if ($selectedR) { $rscriptPath = $selectedR.Path }
if (-not $rscriptPath) { throw 'No se encontro un Rscript.exe utilizable en PATH, R_HOME o las ubicaciones estandar de Windows.' }
Write-Host "Rscript seleccionado: $rscriptPath (R $($selectedR.Version))" -ForegroundColor Green

$chatgptOptions = @(
  (Join-Path $env:USERPROFILE 'OneDrive\Documentos\ChatGPT'),
  (Join-Path $env:USERPROFILE 'OneDrive\Documents\ChatGPT'),
  (Join-Path $env:USERPROFILE 'Documents\ChatGPT')
)
$chatgptRoot = $chatgptOptions | Where-Object { Test-Path -LiteralPath $_ -PathType Container } | Select-Object -First 1
if (-not $chatgptRoot) {
  $chatgptRoot = $chatgptOptions[0]
  New-Item -ItemType Directory -Path $chatgptRoot -Force | Out-Null
}

$targetRoot = [IO.Path]::GetFullPath((Join-Path $chatgptRoot 'MCP\mcp-r-local')).TrimEnd('\')
$previousMcpProcessIds = @()
$previousMcpProcessScan = 'complete'
try {
  $targetServerPath = [IO.Path]::GetFullPath((Join-Path $targetRoot 'server.js')).Replace('/','\')
  $previousMcpProcessIds = @(
    Get-CimInstance -ClassName Win32_Process -Filter "Name='node.exe'" -ErrorAction Stop |
      Where-Object {
        $commandLine = [string]$_.CommandLine
        if ([string]::IsNullOrWhiteSpace($commandLine)) { return $false }
        $commandLine.Replace('/','\').IndexOf($targetServerPath, [StringComparison]::OrdinalIgnoreCase) -ge 0
      } |
      Select-Object -ExpandProperty ProcessId
  )
} catch {
  $previousMcpProcessScan = 'unavailable'
  Write-Warning "No se pudo comprobar si una instancia anterior de MCP sigue activa: $($_.Exception.Message)"
}
$chatgptFull = [IO.Path]::GetFullPath($chatgptRoot).TrimEnd('\')
if ($sourceRoot.StartsWith($chatgptFull + '\', [StringComparison]::OrdinalIgnoreCase)) {
  throw 'La fuente esta dentro de ChatGPT. Usa C:\Downloads\mcp-r-source.'
}
if ([StringComparer]::OrdinalIgnoreCase.Equals($sourceRoot, $targetRoot)) {
  throw 'Ejecuta Instalar.ps1 desde una fuente temporal, no desde la instalacion final.'
}

Write-Host "MCP R Local $($manifest.version) - instalacion aislada y endurecida" -ForegroundColor Cyan
Write-Host "Fuente verificada: $sourceRoot" -ForegroundColor Green
Write-Host "Destino final: $targetRoot" -ForegroundColor DarkGray
Write-Host "Rscript: $rscriptPath" -ForegroundColor Green

function Update-CodexConfig([string]$SnippetPath) {
  $codexDir = Join-Path $env:USERPROFILE '.codex'
  $codexConfig = Join-Path $codexDir 'config.toml'
  New-Item -ItemType Directory -Path $codexDir -Force | Out-Null

  $snippet = (Get-Content -LiteralPath $SnippetPath -Raw).Trim()
  $snippetHeaders = [regex]::Matches($snippet, "(?m)^\s*\[mcp_servers\.r\]\s*(?:#.*)?$").Count
  if ($snippetHeaders -ne 1) {
    throw 'El archivo generado debe contener exactamente un bloque [mcp_servers.r].'
  }

  $existing = if (Test-Path -LiteralPath $codexConfig -PathType Leaf) {
    Get-Content -LiteralPath $codexConfig -Raw
  } else {
    ''
  }
  $headerCount = [regex]::Matches($existing, "(?m)^\s*\[mcp_servers\.r\]\s*(?:#.*)?$").Count
  if ($headerCount -gt 1) {
    throw 'config.toml contiene mas de un bloque [mcp_servers.r]. Se detuvo sin modificarlo.'
  }

  $pattern = "(?ms)^\s*\[mcp_servers\.r\]\s*(?:#.*)?\r?\n.*?(?=^\s*\[+[^\r\n]*\]+\s*(?:#.*)?$|\z)"
  $match = [regex]::Match($existing, $pattern)
  if ($headerCount -eq 1 -and -not $match.Success) {
    throw 'No se pudo delimitar el bloque [mcp_servers.r]. Se detuvo sin modificar config.toml.'
  }

  if ($match.Success) {
    $newContent = $existing.Remove($match.Index, $match.Length).Insert($match.Index, $snippet + "`r`n")
  } elseif ([string]::IsNullOrWhiteSpace($existing)) {
    $newContent = $snippet + "`r`n"
  } else {
    $separator = if ($existing.EndsWith("`n")) { '' } else { "`r`n" }
    $newContent = $existing + $separator + $snippet + "`r`n"
  }

  $backupPath = $null
  if (Test-Path -LiteralPath $codexConfig -PathType Leaf) {
    $backupPath = "$codexConfig.bak-mcp-r-$(Get-Date -Format yyyyMMdd-HHmmss)-$([Guid]::NewGuid().ToString('N').Substring(0,8))"
    Copy-Item -LiteralPath $codexConfig -Destination $backupPath -Force
  }

  $tempPath = "$codexConfig.tmp-$([Guid]::NewGuid().ToString('N'))"
  try {
    Set-Content -LiteralPath $tempPath -Value $newContent -Encoding utf8
    Move-Item -LiteralPath $tempPath -Destination $codexConfig -Force
  } finally {
    if (Test-Path -LiteralPath $tempPath) {
      Remove-Item -LiteralPath $tempPath -Force
    }
  }

  Write-Host "Configuracion de Codex actualizada automaticamente: $codexConfig" -ForegroundColor Green
  if ($backupPath) {
    Write-Host "Respaldo de config.toml: $backupPath" -ForegroundColor Yellow
  }
  return [pscustomobject]@{
    path = $codexConfig
    backup = $backupPath
    block_count = 1
  }
}

$stageRoot = Join-Path $chatgptRoot ('.mcp-r-local-stage-' + [Guid]::NewGuid().ToString('N'))
$retiredRoot = $null
$noBackupAccepted = $false
$backupChoice = if (Test-Path -LiteralPath $targetRoot -PathType Container) { 'pending' } else { 'not_applicable' }
$promoted = $false

try {
  New-Item -ItemType Directory -Path $stageRoot -Force | Out-Null
  $excluded = @('node_modules','build','runtime','entrada','salidas','R-library','codex-mcp-r.toml','.git')
  Get-ChildItem -LiteralPath $sourceRoot -Force |
    Where-Object { $excluded -notcontains $_.Name } |
    ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $stageRoot -Recurse -Force }

  foreach ($name in $required) {
    if (-not (Test-Path -LiteralPath (Join-Path $stageRoot $name) -PathType Leaf)) {
      throw "Copia aislada incompleta: falta $name. El destino final aun no se modifico."
    }
  }

  $stageInputDir = Join-Path $stageRoot 'entrada'
  $stageOutputDir = Join-Path $stageRoot 'salidas'
  $stageLibraryDir = Join-Path $stageRoot 'R-library'
  $stageRuntimeDir = Join-Path $stageRoot 'runtime'
  New-Item -ItemType Directory -Path $stageInputDir,$stageOutputDir,$stageLibraryDir,$stageRuntimeDir,(Join-Path $stageRuntimeDir 'rstudio\requests') -Force | Out-Null
  Copy-Item -LiteralPath (Join-Path $stageRoot 'fixtures\datos_validacion.csv') -Destination (Join-Path $stageInputDir 'datos_validacion.csv') -Force

  Write-Host 'Instalando dependencias Node fijadas en una carpeta aislada...' -ForegroundColor Yellow
  Push-Location $stageRoot
  try {
    & npm ci --ignore-scripts --no-audit --no-fund --fetch-timeout=60000 --fetch-retries=2 --fetch-retry-mintimeout=1000 --fetch-retry-maxtimeout=10000
    if ($LASTEXITCODE -ne 0) { throw "npm ci termino con codigo $LASTEXITCODE." }
    & node --check (Join-Path $stageRoot 'server.js')
    if ($LASTEXITCODE -ne 0) { throw 'node --check server.js fallo.' }
    & npm test
    if ($LASTEXITCODE -ne 0) { throw 'La prueba estatica de npm fallo.' }
  } finally {
    Pop-Location
  }

  $previousLib = $env:R_LIBS_USER
  $env:R_LIBS_USER = $stageLibraryDir
  try {
    Write-Host 'Instalando/verificando paquetes R del puente en la carpeta aislada...' -ForegroundColor Yellow
    $expr = "pkgs <- commandArgs(trailingOnly=TRUE); dir.create(Sys.getenv('R_LIBS_USER'), recursive=TRUE, showWarnings=FALSE); missing <- pkgs[!vapply(pkgs, requireNamespace, logical(1), quietly=TRUE)]; if (length(missing)) install.packages(missing, lib=Sys.getenv('R_LIBS_USER'), repos='https://cloud.r-project.org', dependencies=c('Depends','Imports','LinkingTo')); bad <- pkgs[!vapply(pkgs, requireNamespace, logical(1), quietly=TRUE)]; if (length(bad)) quit(status=3)"
    & $rscriptPath --vanilla -e $expr jsonlite later rstudioapi devtools roxygen2
    if ($LASTEXITCODE -ne 0) { throw 'No se pudieron instalar o verificar los paquetes R requeridos.' }
  } finally {
    $env:R_LIBS_USER = $previousLib
  }

  $serverToml = (Join-Path $targetRoot 'server.js').Replace('\','/')
  $inputToml = (Join-Path $targetRoot 'entrada').Replace('\','/')
  $outputToml = (Join-Path $targetRoot 'salidas').Replace('\','/')
  $libraryToml = (Join-Path $targetRoot 'R-library').Replace('\','/')
  $runtimeToml = (Join-Path $targetRoot 'runtime').Replace('\','/')
  $rscriptToml = $rscriptPath.Replace('\','/')
  $configPath = Join-Path $stageRoot 'codex-mcp-r.toml'
  @"
# El instalador integra este bloque en %USERPROFILE%\.codex\config.toml.
[mcp_servers.r]
command = "node"
args = ["$serverToml"]
env = { MCP_R_LOCAL_INPUT = "$inputToml", MCP_R_LOCAL_OUTPUT = "$outputToml", MCP_R_LOCAL_R_LIBRARY = "$libraryToml", MCP_R_LOCAL_RUNTIME = "$runtimeToml", RSCRIPT = "$rscriptToml", NODE_USE_SYSTEM_CA = "1" }
"@ | Set-Content -LiteralPath $configPath -Encoding utf8

  $state = [ordered]@{
    ok = $true
    version = $manifest.version
    source = $sourceRoot
    target = $targetRoot
    config = (Join-Path $targetRoot 'codex-mcp-r.toml')
    activation_confirmation_required = $true
    activation_expected_version = $manifest.version
    previous_mcp_process_detected = ($previousMcpProcessIds.Count -gt 0)
    previous_mcp_process_ids = @($previousMcpProcessIds)
    previous_mcp_process_scan = $previousMcpProcessScan
    updated_at = (Get-Date).ToString('o')
  }
  $state | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $stageRuntimeDir 'install-state.json') -Encoding utf8

  if (Test-Path -LiteralPath $targetRoot -PathType Container) {
    foreach ($folderName in @('entrada','salidas')) {
      $existingFolder = Join-Path $targetRoot $folderName
      $stagedFolder = Join-Path $stageRoot $folderName
      if (Test-Path -LiteralPath $existingFolder -PathType Container) {
        Get-ChildItem -LiteralPath $existingFolder -Force |
          Where-Object { -not ($folderName -eq 'entrada' -and $_.Name -ieq 'datos_validacion.csv') } |
          ForEach-Object {
            Copy-Item -LiteralPath $_.FullName -Destination $stagedFolder -Recurse -Force
          }
      }
    }
    Write-Host 'Se conservaron los archivos existentes de entrada y salidas.' -ForegroundColor Green
  }

  if (Test-Path -LiteralPath $targetRoot) {
    $answer = Read-Host 'La instalacion actual esta lista para ser reemplazada. Escribe RESPALDAR para conservarla o NO para continuar bajo tu responsabilidad'
    if ($answer -cne 'RESPALDAR') {
      $risk = Read-Host 'No se creara respaldo de la instalacion. Escribe CONTINUAR-SIN-RESPALDO para asumir el riesgo'
      if ($risk -cne 'CONTINUAR-SIN-RESPALDO') { throw 'Cancelado: la instalacion existente no se modifico.' }
      $noBackupAccepted = $true
      $backupChoice = 'skipped_by_user'
      Write-Warning 'Continuando sin respaldo de la instalacion existente por solicitud del usuario.'
    } else {
      $retiredRoot = "$targetRoot-backup-$([Guid]::NewGuid().ToString('N'))"
      Move-Item -LiteralPath $targetRoot -Destination $retiredRoot
      $backupCoreFiles = @('package.json','server.js','codex-mcp-r.toml')
      foreach ($name in $backupCoreFiles) {
        if (-not (Test-Path -LiteralPath (Join-Path $retiredRoot $name) -PathType Leaf)) {
          throw "El respaldo no contiene el archivo esencial $name. Se intentara restaurar la instalacion anterior."
        }
      }
      $backupChoice = 'created'
      Write-Host "Respaldo conservado y verificado: $retiredRoot" -ForegroundColor Yellow
    }
  }

  if ($noBackupAccepted) {
    Get-ChildItem -LiteralPath $stageRoot -Force | ForEach-Object {
      Copy-Item -LiteralPath $_.FullName -Destination $targetRoot -Recurse -Force
    }
  } else {
    Move-Item -LiteralPath $stageRoot -Destination $targetRoot
  }
  $promoted = $true

  $installStatePath = Join-Path $targetRoot 'runtime\install-state.json'
  $installState = Get-Content -LiteralPath $installStatePath -Raw | ConvertFrom-Json
  $installState | Add-Member -NotePropertyName backup_choice -NotePropertyValue $backupChoice -Force
  $installState | Add-Member -NotePropertyName backup_created -NotePropertyValue ([bool]$retiredRoot) -Force
  $installState | Add-Member -NotePropertyName backup_path -NotePropertyValue $retiredRoot -Force
  $installState | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $installStatePath -Encoding utf8

  $codexResult = Update-CodexConfig -SnippetPath (Join-Path $targetRoot 'codex-mcp-r.toml')
  $statePath = Join-Path $targetRoot 'runtime\install-state.json'
  $state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
  $state | Add-Member -NotePropertyName codex_config_updated -NotePropertyValue $true -Force
  $state | Add-Member -NotePropertyName codex_config_path -NotePropertyValue $codexResult.path -Force
  $state | ConvertTo-Json | Set-Content -LiteralPath $statePath -Encoding utf8

  & (Join-Path $targetRoot 'doctor.ps1')
  if ($LASTEXITCODE -ne 0) { throw 'El diagnostico de la instalacion final fallo.' }

  Write-Host 'Instalacion promovida, conectada y verificada.' -ForegroundColor Green
  Write-Host "Version instalada: $($manifest.version)" -ForegroundColor Green
  Write-Host "Configuracion: $($codexResult.path)" -ForegroundColor Green
  if ($previousMcpProcessIds.Count -gt 0) {
    Write-Host "Instancias anteriores de mcp-r-local detectadas; PID(s): $($previousMcpProcessIds -join ', ')" -ForegroundColor Yellow
  } elseif ($previousMcpProcessScan -eq 'complete') {
    Write-Host 'No se detecto una instancia anterior de mcp-r-local en ejecucion.' -ForegroundColor Green
  }
  Write-Host 'El instalador no termina procesos MCP. Usa este bloque en Codex para comprobar y activar la version instalada:' -ForegroundColor Yellow
  $activationPrompt = @"
Usa exclusivamente el servidor MCP llamado r.
La version instalada en disco es $($manifest.version). Ejecuta primero mcp_r_local_capabilities.
Compara package_version con $($manifest.version) y revisa activation_required.
Si la version cargada es anterior, no coincide, activation_required es true o la comparacion no se puede verificar, no ejecutes r_environment_health_check ni analisis. Informa ambas versiones y preguntame si autorizo reiniciar solo el servidor MCP r para cargar la nueva version.
No cierres Codex ni RStudio. No uses Stop-Process ni PowerShell para terminar el servidor.
Despues de mi autorizacion, reinicia unicamente r desde Codex > Configuracion > Servidores MCP > Restart. Ejecuta mcp_r_local_capabilities otra vez y continua solo cuando package_version sea $($manifest.version) y activation_required sea false.
Solo entonces ejecuta r_environment_health_check. Muestra todas las versiones instaladas de R, RStudio, Quarto y Julia, marca la más reciente que se usará y distingue la versión activa. RStudio administrado debe iniciar con el R más reciente; Quarto debe quedar fijado al R y Julia más recientes. Si una sesión visible usa una versión anterior, no analices: pregúntame si autorizo solicitar su cierre normal y abrir una sesión administrada nueva.
Si hay versiones anteriores, presenta una sola lista y pregúntame cuáles retirar. Recomienda dejar solo la más reciente, pero no retires nada hasta mi confirmación explícita. Después de confirmar, usa únicamente r_environment_cleanup con los cleanup_id seleccionados. El MCP debe comprobar editor, firma, versión y ruta del desinstalador oficial, abrirlos uno por uno en PowerShell visible y verificar cada retiro. Si alguna comprobación falla, detente. Nunca borres carpetas de aplicaciones.
"@
  Write-Host $activationPrompt -ForegroundColor Cyan
} catch {
  if ($retiredRoot -and (Test-Path -LiteralPath $retiredRoot) -and -not (Test-Path -LiteralPath $targetRoot)) {
    Move-Item -LiteralPath $retiredRoot -Destination $targetRoot -Force
    Write-Host 'La instalacion anterior fue restaurada.' -ForegroundColor Yellow
  }
  throw
} finally {
  if (Test-Path -LiteralPath $stageRoot) {
    Remove-Item -LiteralPath $stageRoot -Recurse -Force
  }
}
