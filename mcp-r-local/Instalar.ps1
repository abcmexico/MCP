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
foreach ($name in $required) {
  $file = Join-Path $sourceRoot $name
  if (-not (Test-Path -LiteralPath $file -PathType Leaf)) {
    throw "Fuente incompleta: falta $name. No se creó ni modificó la instalación."
  }
}
if ($manifest.name -ne 'mcp-r-local') { throw 'El manifiesto no corresponde a mcp-r-local.' }
if ($manifest.version -ne '0.7.0') { throw "Versión no esperada: $($manifest.version)." }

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
if ([StringComparer]::OrdinalIgnoreCase.Equals($sourceRoot, $targetRoot)) {
  throw 'Ejecuta Instalar.ps1 desde una fuente temporal, no desde la instalación final.'
}
$chatgptFull = [IO.Path]::GetFullPath($chatgptRoot).TrimEnd('\')
if ($sourceRoot.StartsWith($chatgptFull + '\', [StringComparison]::OrdinalIgnoreCase)) {
  throw 'La fuente está dentro de ChatGPT. Usa C:\Downloads\mcp-r-source.'
}

Write-Host 'MCP R Local 0.7.0 - instalación endurecida' -ForegroundColor Cyan
Write-Host "Fuente verificada: $sourceRoot" -ForegroundColor Green
Write-Host "Destino: $targetRoot" -ForegroundColor DarkGray
Write-Host "Rscript: $rscriptPath" -ForegroundColor Green

if (Test-Path -LiteralPath $targetRoot) {
  $answer = Read-Host 'La instalación existe. Escribe RESPALDAR para crear una copia verificada y continuar'
  if ($answer -cne 'RESPALDAR') { throw 'Cancelado: no se modificó la instalación existente.' }
  $backup = "$targetRoot-backup-$(Get-Date -Format yyyyMMdd-HHmmss)"
  Copy-Item -LiteralPath $targetRoot -Destination $backup -Recurse -Force
  foreach ($name in $required) {
    if (-not (Test-Path -LiteralPath (Join-Path $backup $name) -PathType Leaf)) {
      throw "Respaldo incompleto: falta $name. Se detuvo antes de reemplazar."
    }
  }
  Write-Host "Respaldo verificado: $backup" -ForegroundColor Yellow
}

New-Item -ItemType Directory -Path $targetRoot -Force | Out-Null
$excluded = @('node_modules','build','runtime','entrada','salidas','R-library','codex-mcp-r.toml','.git')
Get-ChildItem -LiteralPath $sourceRoot -Force |
  Where-Object { $excluded -notcontains $_.Name } |
  ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $targetRoot -Recurse -Force }

foreach ($name in $required) {
  if (-not (Test-Path -LiteralPath (Join-Path $targetRoot $name) -PathType Leaf)) {
    throw "Copia incompleta: falta $name. No se ejecutó npm ni se generó configuración."
  }
}

$inputDir = Join-Path $targetRoot 'entrada'
$outputDir = Join-Path $targetRoot 'salidas'
$libraryDir = Join-Path $targetRoot 'R-library'
$runtimeDir = Join-Path $targetRoot 'runtime'
New-Item -ItemType Directory -Path $inputDir,$outputDir,$libraryDir,$runtimeDir,(Join-Path $runtimeDir 'rstudio\requests') -Force | Out-Null

Write-Host 'Instalando dependencias fijadas con npm ci...' -ForegroundColor Yellow
Push-Location $targetRoot
try {
  & npm ci --ignore-scripts --no-audit --no-fund --fetch-timeout=60000 --fetch-retries=2 --fetch-retry-mintimeout=1000 --fetch-retry-maxtimeout=10000
  if ($LASTEXITCODE -ne 0) { throw "npm ci terminó con código $LASTEXITCODE. La instalación no quedó habilitada." }
  & node --check (Join-Path $targetRoot 'server.js')
  if ($LASTEXITCODE -ne 0) { throw 'node --check server.js falló.' }
} finally {
  Pop-Location
}

$previousLib = $env:R_LIBS_USER
$env:R_LIBS_USER = $libraryDir
try {
  Write-Host 'Instalando/verificando paquetes R del puente...' -ForegroundColor Yellow
  $expr = "pkgs <- commandArgs(trailingOnly=TRUE); dir.create(Sys.getenv('R_LIBS_USER'), recursive=TRUE, showWarnings=FALSE); missing <- pkgs[!vapply(pkgs, requireNamespace, logical(1), quietly=TRUE)]; if (length(missing)) install.packages(missing, lib=Sys.getenv('R_LIBS_USER'), repos='https://cloud.r-project.org', dependencies=TRUE); bad <- pkgs[!vapply(pkgs, requireNamespace, logical(1), quietly=TRUE)]; if (length(bad)) quit(status=3)"
  & $rscriptPath --vanilla -e $expr jsonlite later rstudioapi
  if ($LASTEXITCODE -ne 0) { throw 'No se pudieron verificar jsonlite, later y rstudioapi.' }
} finally {
  $env:R_LIBS_USER = $previousLib
}

$serverToml = (Join-Path $targetRoot 'server.js').Replace('\','/')
$inputToml = $inputDir.Replace('\','/')
$outputToml = $outputDir.Replace('\','/')
$libraryToml = $libraryDir.Replace('\','/')
$runtimeToml = $runtimeDir.Replace('\','/')
$rscriptToml = $rscriptPath.Replace('\','/')
$configPath = Join-Path $targetRoot 'codex-mcp-r.toml'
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
  config = $configPath
  updated_at = (Get-Date).ToString('o')
}
$state | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $runtimeDir 'install-state.json') -Encoding utf8
Write-Host 'Instalación verificada.' -ForegroundColor Green
Write-Host "Configuración: $configPath" -ForegroundColor Green
Write-Host 'Siguiente paso: copia únicamente [mcp_servers.r] a la configuración de Codex.' -ForegroundColor Green
