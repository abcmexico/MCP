#requires -Version 5.1
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$sourceRoot = [IO.Path]::GetFullPath((Split-Path -Parent $MyInvocation.MyCommand.Path)).TrimEnd('\')
$manifestPath = Join-Path $sourceRoot 'manifest.json'
$required = @('package.json','package-lock.json','server.js','Instalar.ps1','doctor.ps1','rstudio_bridge.R','.Rprofile.mcp-r-local','MCP-R-Local.Rproj','manifest.json')

if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) {
  throw "Fuente incompleta: falta manifest.json en $sourceRoot"
}
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
if ($manifest.name -ne 'mcp-r-local') { throw 'El manifiesto no corresponde a mcp-r-local.' }
if ($manifest.version -ne '0.7.0') { throw "Versión no esperada: $($manifest.version)." }

foreach ($name in $required) {
  if (-not (Test-Path -LiteralPath (Join-Path $sourceRoot $name) -PathType Leaf)) {
    throw "Fuente incompleta: falta $name. No se creó ni modificó la instalación."
  }
}
foreach ($name in @($manifest.required_files)) {
  if (-not (Test-Path -LiteralPath (Join-Path $sourceRoot $name) -PathType Leaf)) {
    throw "El manifiesto declara un archivo ausente: $name."
  }
}

$node = Get-Command node -ErrorAction SilentlyContinue
$npm = Get-Command npm -ErrorAction SilentlyContinue
if (-not $node) { throw 'No se encontró Node.js LTS.' }
if (-not $npm) { throw 'No se encontró npm.' }

$rscriptPath = $null
$command = Get-Command Rscript -ErrorAction SilentlyContinue
if ($command) {
  $rscriptPath = $command.Source
} else {
  $roots = @()
  $pf = [Environment]::GetFolderPath('ProgramFiles')
  if ($pf) { $roots += Join-Path $pf 'R' }
  $pfx86 = [Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
  if ($pfx86) { $roots += Join-Path $pfx86 'R' }
  $candidates = foreach ($root in $roots) {
    if (Test-Path -LiteralPath $root) {
      Get-ChildItem -LiteralPath $root -Filter Rscript.exe -File -Recurse -ErrorAction SilentlyContinue
    }
  }
  $selected = $candidates | Where-Object FullName -Match '\\bin\\x64\\Rscript.exe$' | Select-Object -First 1
  if (-not $selected) { $selected = $candidates | Select-Object -First 1 }
  if ($selected) { $rscriptPath = $selected.FullName }
}
if (-not $rscriptPath) { throw 'No se encontró Rscript.exe.' }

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
$chatgptFull = [IO.Path]::GetFullPath($chatgptRoot).TrimEnd('\')
if ($sourceRoot.StartsWith($chatgptFull + '\', [StringComparison]::OrdinalIgnoreCase)) {
  throw 'La fuente está dentro de ChatGPT. Usa C:\Downloads\mcp-r-source.'
}
if ([StringComparer]::OrdinalIgnoreCase.Equals($sourceRoot, $targetRoot)) {
  throw 'Ejecuta Instalar.ps1 desde una fuente temporal, no desde la instalación final.'
}

Write-Host 'MCP R Local 0.7.0 - instalación aislada y endurecida' -ForegroundColor Cyan
Write-Host "Fuente verificada: $sourceRoot" -ForegroundColor Green
Write-Host "Destino final: $targetRoot" -ForegroundColor DarkGray
Write-Host "Rscript: $rscriptPath" -ForegroundColor Green

function Update-CodexConfig([string]$SnippetPath) {
  $codexDir = Join-Path $env:USERPROFILE '.codex'
  $codexConfig = Join-Path $codexDir 'config.toml'
  New-Item -ItemType Directory -Path $codexDir -Force | Out-Null

  $snippet = (Get-Content -LiteralPath $SnippetPath -Raw).Trim()
  if (-not [regex]::IsMatch($snippet, '(?m)^\[mcp_servers\.r\]\s*
$retiredRoot = $null
$promoted = $false

try {
  New-Item -ItemType Directory -Path $stageRoot -Force | Out-Null
  $excluded = @('node_modules','build','runtime','entrada','salidas','R-library','codex-mcp-r.toml','.git')
  Get-ChildItem -LiteralPath $sourceRoot -Force |
    Where-Object { $excluded -notcontains $_.Name } |
    ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $stageRoot -Recurse -Force }

  foreach ($name in $required) {
    if (-not (Test-Path -LiteralPath (Join-Path $stageRoot $name) -PathType Leaf)) {
      throw "Copia aislada incompleta: falta $name. El destino final aún no se modificó."
    }
  }

  $stageInputDir = Join-Path $stageRoot 'entrada'
  $stageOutputDir = Join-Path $stageRoot 'salidas'
  $stageLibraryDir = Join-Path $stageRoot 'R-library'
  $stageRuntimeDir = Join-Path $stageRoot 'runtime'
  New-Item -ItemType Directory -Path $stageInputDir,$stageOutputDir,$stageLibraryDir,$stageRuntimeDir,(Join-Path $stageRuntimeDir 'rstudio\requests') -Force | Out-Null

  Write-Host 'Instalando dependencias Node fijadas en una carpeta aislada...' -ForegroundColor Yellow
  Push-Location $stageRoot
  try {
    & npm ci --ignore-scripts --no-audit --no-fund --fetch-timeout=60000 --fetch-retries=2 --fetch-retry-mintimeout=1000 --fetch-retry-maxtimeout=10000
    if ($LASTEXITCODE -ne 0) { throw "npm ci terminó con código $LASTEXITCODE." }
    & node --check (Join-Path $stageRoot 'server.js')
    if ($LASTEXITCODE -ne 0) { throw 'node --check server.js falló.' }
    & npm test
    if ($LASTEXITCODE -ne 0) { throw 'La prueba estática de npm falló.' }
  } finally {
    Pop-Location
  }

  $previousLib = $env:R_LIBS_USER
  $env:R_LIBS_USER = $stageLibraryDir
  try {
    Write-Host 'Instalando/verificando paquetes R del puente en la carpeta aislada...' -ForegroundColor Yellow
    $expr = "pkgs <- commandArgs(trailingOnly=TRUE); dir.create(Sys.getenv('R_LIBS_USER'), recursive=TRUE, showWarnings=FALSE); missing <- pkgs[!vapply(pkgs, requireNamespace, logical(1), quietly=TRUE)]; if (length(missing)) install.packages(missing, lib=Sys.getenv('R_LIBS_USER'), repos='https://cloud.r-project.org', dependencies=TRUE); bad <- pkgs[!vapply(pkgs, requireNamespace, logical(1), quietly=TRUE)]; if (length(bad)) quit(status=3)"
    & $rscriptPath --vanilla -e $expr jsonlite later rstudioapi
    if ($LASTEXITCODE -ne 0) { throw 'No se pudieron verificar jsonlite, later y rstudioapi.' }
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
# Copia esta sección a %USERPROFILE%\.codex\config.toml.
[mcp_servers.r]
command = "node"
args = ["$serverToml"]
env = { MCP_R_LOCAL_INPUT = "$inputToml", MCP_R_LOCAL_OUTPUT = "$outputToml", MCP_R_LOCAL_R_LIBRARY = "$libraryToml", MCP_R_LOCAL_RUNTIME = "$runtimeToml", RSCRIPT = "$rscriptToml" }
"@ | Set-Content -LiteralPath $configPath -Encoding utf8

  $state = [ordered]@{
    ok = $true
    version = $manifest.version
    source = $sourceRoot
    target = $targetRoot
    config = (Join-Path $targetRoot 'codex-mcp-r.toml')
    updated_at = (Get-Date).ToString('o')
  }
  $state | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $stageRuntimeDir 'install-state.json') -Encoding utf8

  if (Test-Path -LiteralPath $targetRoot) {
    $answer = Read-Host 'La instalación actual está lista para ser reemplazada. Escribe RESPALDAR para conservarla y continuar'
    if ($answer -cne 'RESPALDAR') { throw 'Cancelado: la instalación existente no se modificó.' }

    $retiredRoot = "$targetRoot-backup-$([Guid]::NewGuid().ToString('N'))"
    Move-Item -LiteralPath $targetRoot -Destination $retiredRoot
    foreach ($name in $required) {
      if (-not (Test-Path -LiteralPath (Join-Path $retiredRoot $name) -PathType Leaf)) {
        throw "El respaldo no contiene $name. Se intentará restaurar la instalación anterior."
      }
    }
    Write-Host "Respaldo conservado y verificado: $retiredRoot" -ForegroundColor Yellow
  }

  Move-Item -LiteralPath $stageRoot -Destination $targetRoot
  $promoted = $true

  $codexResult = Update-CodexConfig -SnippetPath (Join-Path $targetRoot 'codex-mcp-r.toml')
  $statePath = Join-Path $targetRoot 'runtime\install-state.json'
  $state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
  $state | Add-Member -NotePropertyName codex_config_updated -NotePropertyValue $true -Force
  $state | Add-Member -NotePropertyName codex_config_path -NotePropertyValue $codexResult.path -Force
  $state | ConvertTo-Json | Set-Content -LiteralPath $statePath -Encoding utf8

  Write-Host 'Instalación promovida y conectada con Codex.' -ForegroundColor Green
  Write-Host "Configuración: $($codexResult.path)" -ForegroundColor Green
  Write-Host 'Reinicia Codex Desktop para cargar el MCP actualizado.' -ForegroundColor Green
} catch {
  if ($retiredRoot -and (Test-Path -LiteralPath $retiredRoot) -and -not (Test-Path -LiteralPath $targetRoot)) {
    Move-Item -LiteralPath $retiredRoot -Destination $targetRoot -Force
    Write-Host 'La instalación anterior fue restaurada.' -ForegroundColor Yellow
  }
  throw
} finally {
  if (Test-Path -LiteralPath $stageRoot) {
    Remove-Item -LiteralPath $stageRoot -Recurse -Force
  }
}
)) {
    throw 'El archivo generado no contiene exactamente el bloque [mcp_servers.r].'
  }

  $existing = if (Test-Path -LiteralPath $codexConfig -PathType Leaf) {
    Get-Content -LiteralPath $codexConfig -Raw
  } else {
    ''
  }
  $headerCount = [regex]::Matches($existing, '(?m)^\[mcp_servers\.r\]\s*
$retiredRoot = $null
$promoted = $false

try {
  New-Item -ItemType Directory -Path $stageRoot -Force | Out-Null
  $excluded = @('node_modules','build','runtime','entrada','salidas','R-library','codex-mcp-r.toml','.git')
  Get-ChildItem -LiteralPath $sourceRoot -Force |
    Where-Object { $excluded -notcontains $_.Name } |
    ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $stageRoot -Recurse -Force }

  foreach ($name in $required) {
    if (-not (Test-Path -LiteralPath (Join-Path $stageRoot $name) -PathType Leaf)) {
      throw "Copia aislada incompleta: falta $name. El destino final aún no se modificó."
    }
  }

  $stageInputDir = Join-Path $stageRoot 'entrada'
  $stageOutputDir = Join-Path $stageRoot 'salidas'
  $stageLibraryDir = Join-Path $stageRoot 'R-library'
  $stageRuntimeDir = Join-Path $stageRoot 'runtime'
  New-Item -ItemType Directory -Path $stageInputDir,$stageOutputDir,$stageLibraryDir,$stageRuntimeDir,(Join-Path $stageRuntimeDir 'rstudio\requests') -Force | Out-Null

  Write-Host 'Instalando dependencias Node fijadas en una carpeta aislada...' -ForegroundColor Yellow
  Push-Location $stageRoot
  try {
    & npm ci --ignore-scripts --no-audit --no-fund --fetch-timeout=60000 --fetch-retries=2 --fetch-retry-mintimeout=1000 --fetch-retry-maxtimeout=10000
    if ($LASTEXITCODE -ne 0) { throw "npm ci terminó con código $LASTEXITCODE." }
    & node --check (Join-Path $stageRoot 'server.js')
    if ($LASTEXITCODE -ne 0) { throw 'node --check server.js falló.' }
    & npm test
    if ($LASTEXITCODE -ne 0) { throw 'La prueba estática de npm falló.' }
  } finally {
    Pop-Location
  }

  $previousLib = $env:R_LIBS_USER
  $env:R_LIBS_USER = $stageLibraryDir
  try {
    Write-Host 'Instalando/verificando paquetes R del puente en la carpeta aislada...' -ForegroundColor Yellow
    $expr = "pkgs <- commandArgs(trailingOnly=TRUE); dir.create(Sys.getenv('R_LIBS_USER'), recursive=TRUE, showWarnings=FALSE); missing <- pkgs[!vapply(pkgs, requireNamespace, logical(1), quietly=TRUE)]; if (length(missing)) install.packages(missing, lib=Sys.getenv('R_LIBS_USER'), repos='https://cloud.r-project.org', dependencies=TRUE); bad <- pkgs[!vapply(pkgs, requireNamespace, logical(1), quietly=TRUE)]; if (length(bad)) quit(status=3)"
    & $rscriptPath --vanilla -e $expr jsonlite later rstudioapi
    if ($LASTEXITCODE -ne 0) { throw 'No se pudieron verificar jsonlite, later y rstudioapi.' }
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
# Copia esta sección a %USERPROFILE%\.codex\config.toml.
[mcp_servers.r]
command = "node"
args = ["$serverToml"]
env = { MCP_R_LOCAL_INPUT = "$inputToml", MCP_R_LOCAL_OUTPUT = "$outputToml", MCP_R_LOCAL_R_LIBRARY = "$libraryToml", MCP_R_LOCAL_RUNTIME = "$runtimeToml", RSCRIPT = "$rscriptToml" }
"@ | Set-Content -LiteralPath $configPath -Encoding utf8

  $state = [ordered]@{
    ok = $true
    version = $manifest.version
    source = $sourceRoot
    target = $targetRoot
    config = (Join-Path $targetRoot 'codex-mcp-r.toml')
    updated_at = (Get-Date).ToString('o')
  }
  $state | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $stageRuntimeDir 'install-state.json') -Encoding utf8

  if (Test-Path -LiteralPath $targetRoot) {
    $answer = Read-Host 'La instalación actual está lista para ser reemplazada. Escribe RESPALDAR para conservarla y continuar'
    if ($answer -cne 'RESPALDAR') { throw 'Cancelado: la instalación existente no se modificó.' }

    $retiredRoot = "$targetRoot-backup-$([Guid]::NewGuid().ToString('N'))"
    Move-Item -LiteralPath $targetRoot -Destination $retiredRoot
    foreach ($name in $required) {
      if (-not (Test-Path -LiteralPath (Join-Path $retiredRoot $name) -PathType Leaf)) {
        throw "El respaldo no contiene $name. Se intentará restaurar la instalación anterior."
      }
    }
    Write-Host "Respaldo conservado y verificado: $retiredRoot" -ForegroundColor Yellow
  }

  Move-Item -LiteralPath $stageRoot -Destination $targetRoot
  $promoted = $true
  Write-Host 'Instalación promovida de forma completa.' -ForegroundColor Green
  Write-Host "Configuración: $(Join-Path $targetRoot 'codex-mcp-r.toml')" -ForegroundColor Green
  Write-Host 'Siguiente paso: copia únicamente [mcp_servers.r] a la configuración de Codex.' -ForegroundColor Green
} catch {
  if ($retiredRoot -and (Test-Path -LiteralPath $retiredRoot) -and -not (Test-Path -LiteralPath $targetRoot)) {
    Move-Item -LiteralPath $retiredRoot -Destination $targetRoot -Force
    Write-Host 'La instalación anterior fue restaurada.' -ForegroundColor Yellow
  }
  throw
} finally {
  if (Test-Path -LiteralPath $stageRoot) {
    Remove-Item -LiteralPath $stageRoot -Recurse -Force
  }
}
).Count
  if ($headerCount -gt 1) {
    throw 'config.toml contiene más de un bloque [mcp_servers.r]. Se detuvo sin modificarlo.'
  }

  $pattern = '(?ms)^\[mcp_servers\.r\]\s*\r?\n.*?(?=^\s*\[[^\]]+\]\s*$|\z)'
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
    $backupPath = "$codexConfig.bak-mcp-r-$(Get-Date -Format yyyyMMdd-HHmmss)"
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

  Write-Host "Configuración de Codex actualizada automáticamente: $codexConfig" -ForegroundColor Green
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
$promoted = $false

try {
  New-Item -ItemType Directory -Path $stageRoot -Force | Out-Null
  $excluded = @('node_modules','build','runtime','entrada','salidas','R-library','codex-mcp-r.toml','.git')
  Get-ChildItem -LiteralPath $sourceRoot -Force |
    Where-Object { $excluded -notcontains $_.Name } |
    ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $stageRoot -Recurse -Force }

  foreach ($name in $required) {
    if (-not (Test-Path -LiteralPath (Join-Path $stageRoot $name) -PathType Leaf)) {
      throw "Copia aislada incompleta: falta $name. El destino final aún no se modificó."
    }
  }

  $stageInputDir = Join-Path $stageRoot 'entrada'
  $stageOutputDir = Join-Path $stageRoot 'salidas'
  $stageLibraryDir = Join-Path $stageRoot 'R-library'
  $stageRuntimeDir = Join-Path $stageRoot 'runtime'
  New-Item -ItemType Directory -Path $stageInputDir,$stageOutputDir,$stageLibraryDir,$stageRuntimeDir,(Join-Path $stageRuntimeDir 'rstudio\requests') -Force | Out-Null

  Write-Host 'Instalando dependencias Node fijadas en una carpeta aislada...' -ForegroundColor Yellow
  Push-Location $stageRoot
  try {
    & npm ci --ignore-scripts --no-audit --no-fund --fetch-timeout=60000 --fetch-retries=2 --fetch-retry-mintimeout=1000 --fetch-retry-maxtimeout=10000
    if ($LASTEXITCODE -ne 0) { throw "npm ci terminó con código $LASTEXITCODE." }
    & node --check (Join-Path $stageRoot 'server.js')
    if ($LASTEXITCODE -ne 0) { throw 'node --check server.js falló.' }
    & npm test
    if ($LASTEXITCODE -ne 0) { throw 'La prueba estática de npm falló.' }
  } finally {
    Pop-Location
  }

  $previousLib = $env:R_LIBS_USER
  $env:R_LIBS_USER = $stageLibraryDir
  try {
    Write-Host 'Instalando/verificando paquetes R del puente en la carpeta aislada...' -ForegroundColor Yellow
    $expr = "pkgs <- commandArgs(trailingOnly=TRUE); dir.create(Sys.getenv('R_LIBS_USER'), recursive=TRUE, showWarnings=FALSE); missing <- pkgs[!vapply(pkgs, requireNamespace, logical(1), quietly=TRUE)]; if (length(missing)) install.packages(missing, lib=Sys.getenv('R_LIBS_USER'), repos='https://cloud.r-project.org', dependencies=TRUE); bad <- pkgs[!vapply(pkgs, requireNamespace, logical(1), quietly=TRUE)]; if (length(bad)) quit(status=3)"
    & $rscriptPath --vanilla -e $expr jsonlite later rstudioapi
    if ($LASTEXITCODE -ne 0) { throw 'No se pudieron verificar jsonlite, later y rstudioapi.' }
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
# Copia esta sección a %USERPROFILE%\.codex\config.toml.
[mcp_servers.r]
command = "node"
args = ["$serverToml"]
env = { MCP_R_LOCAL_INPUT = "$inputToml", MCP_R_LOCAL_OUTPUT = "$outputToml", MCP_R_LOCAL_R_LIBRARY = "$libraryToml", MCP_R_LOCAL_RUNTIME = "$runtimeToml", RSCRIPT = "$rscriptToml" }
"@ | Set-Content -LiteralPath $configPath -Encoding utf8

  $state = [ordered]@{
    ok = $true
    version = $manifest.version
    source = $sourceRoot
    target = $targetRoot
    config = (Join-Path $targetRoot 'codex-mcp-r.toml')
    updated_at = (Get-Date).ToString('o')
  }
  $state | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $stageRuntimeDir 'install-state.json') -Encoding utf8

  if (Test-Path -LiteralPath $targetRoot) {
    $answer = Read-Host 'La instalación actual está lista para ser reemplazada. Escribe RESPALDAR para conservarla y continuar'
    if ($answer -cne 'RESPALDAR') { throw 'Cancelado: la instalación existente no se modificó.' }

    $retiredRoot = "$targetRoot-backup-$([Guid]::NewGuid().ToString('N'))"
    Move-Item -LiteralPath $targetRoot -Destination $retiredRoot
    foreach ($name in $required) {
      if (-not (Test-Path -LiteralPath (Join-Path $retiredRoot $name) -PathType Leaf)) {
        throw "El respaldo no contiene $name. Se intentará restaurar la instalación anterior."
      }
    }
    Write-Host "Respaldo conservado y verificado: $retiredRoot" -ForegroundColor Yellow
  }

  Move-Item -LiteralPath $stageRoot -Destination $targetRoot
  $promoted = $true
  Write-Host 'Instalación promovida de forma completa.' -ForegroundColor Green
  Write-Host "Configuración: $(Join-Path $targetRoot 'codex-mcp-r.toml')" -ForegroundColor Green
  Write-Host 'Siguiente paso: copia únicamente [mcp_servers.r] a la configuración de Codex.' -ForegroundColor Green
} catch {
  if ($retiredRoot -and (Test-Path -LiteralPath $retiredRoot) -and -not (Test-Path -LiteralPath $targetRoot)) {
    Move-Item -LiteralPath $retiredRoot -Destination $targetRoot -Force
    Write-Host 'La instalación anterior fue restaurada.' -ForegroundColor Yellow
  }
  throw
} finally {
  if (Test-Path -LiteralPath $stageRoot) {
    Remove-Item -LiteralPath $stageRoot -Recurse -Force
  }
}
