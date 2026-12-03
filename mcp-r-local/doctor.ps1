[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Split-Path -Parent $MyInvocation.MyCommand.Path)).TrimEnd('\')
$required = @('package.json','package-lock.json','server.js','Instalar.ps1','doctor.ps1','rstudio_bridge.R','.Rprofile.mcp-r-local','MCP-R-Local.Rproj','manifest.json','codex-mcp-r.toml','runtime\install-state.json')
$failures = New-Object System.Collections.Generic.List[string]

foreach ($name in $required) {
  if (-not (Test-Path -LiteralPath (Join-Path $root $name) -PathType Leaf)) {
    $failures.Add("Falta $name")
  }
}

$package = $null
$lock = $null
try {
  $package = Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
  $lock = Get-Content -LiteralPath (Join-Path $root 'package-lock.json') -Raw | ConvertFrom-Json
  $packageSdk = [string]$package.dependencies.'@modelcontextprotocol/sdk'
  $lockRootProperty = $lock.packages.PSObject.Properties | Where-Object { [string]::IsNullOrEmpty($_.Name) } | Select-Object -First 1
  $lockRootSdk = if ($lockRootProperty) { [string]$lockRootProperty.Value.dependencies.'@modelcontextprotocol/sdk' } else { '' }
  $resolvedSdkProperty = $lock.packages.PSObject.Properties | Where-Object Name -eq 'node_modules/@modelcontextprotocol/sdk' | Select-Object -First 1
  $resolvedSdk = if ($resolvedSdkProperty) { [string]$resolvedSdkProperty.Value.version } else { '' }
  if ($packageSdk -ne $lockRootSdk -or $packageSdk -ne $resolvedSdk) {
    $failures.Add("La versión del SDK no coincide entre package.json y package-lock.json ($packageSdk / $lockRootSdk / $resolvedSdk)")
  }
} catch {
  $failures.Add("No se pudieron leer package.json y package-lock.json: $($_.Exception.Message)")
}

if (-not (Test-Path -LiteralPath (Join-Path $root 'node_modules\@modelcontextprotocol\sdk') -PathType Container)) {
  $failures.Add('Falta node_modules\@modelcontextprotocol\sdk')
}

$node = Get-Command node -ErrorAction SilentlyContinue
$npm = Get-Command npm -ErrorAction SilentlyContinue
if (-not $node) { $failures.Add('Node.js no está disponible') }
if (-not $npm) { $failures.Add('npm no está disponible') }
if ($node) {
  & node --check (Join-Path $root 'server.js')
  if ($LASTEXITCODE -ne 0) { $failures.Add('node --check server.js falló') }
}

$config = Join-Path $root 'codex-mcp-r.toml'
$configText = ''
if (Test-Path -LiteralPath $config -PathType Leaf) {
  $configText = Get-Content -LiteralPath $config -Raw
  $blockCount = [regex]::Matches($configText, '(?m)^\[mcp_servers\.r\]\s*$').Count
  if ($blockCount -ne 1) { $failures.Add('codex-mcp-r.toml no contiene exactamente un bloque [mcp_servers.r]') }
  foreach ($requiredText in @('command = "node"', 'server.js', 'MCP_R_LOCAL_INPUT', 'MCP_R_LOCAL_OUTPUT', 'MCP_R_LOCAL_RUNTIME', 'RSCRIPT')) {
    if (-not $configText.Contains($requiredText)) { $failures.Add("Falta en codex-mcp-r.toml: $requiredText") }
  }
}

$statePath = Join-Path $root 'runtime\install-state.json'
if (Test-Path -LiteralPath $statePath -PathType Leaf) {
  try {
    $state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
    $expectedRoot = [IO.Path]::GetFullPath($root).TrimEnd('\')
    $stateRoot = [IO.Path]::GetFullPath([string]$state.target).TrimEnd('\')
    if ($state.ok -ne $true) { $failures.Add('install-state.json no está marcado como correcto') }
    if ($state.codex_config_updated -ne $true) { $failures.Add('install-state.json no confirma la actualización automática de Codex') }
    if (-not [StringComparer]::OrdinalIgnoreCase.Equals($expectedRoot, $stateRoot)) {
      $failures.Add('install-state.json apunta a un destino distinto de la instalación actual')
    }
  } catch {
    $failures.Add("No se pudo leer runtime\install-state.json: $($_.Exception.Message)")
  }
}

$rscriptPath = $null
$rscriptCommand = Get-Command Rscript -ErrorAction SilentlyContinue
if ($rscriptCommand) {
  $rscriptPath = $rscriptCommand.Source
} elseif ($configText) {
  $match = [regex]::Match($configText, 'RSCRIPT\s*=\s*"([^"]+)"')
  if ($match.Success) {
    $candidate = $match.Groups[1].Value.Replace('/','\')
    if (Test-Path -LiteralPath $candidate -PathType Leaf) { $rscriptPath = $candidate }
  }
}
if (-not $rscriptPath) { $failures.Add('No se encontró un Rscript.exe utilizable') }

$codexConfig = Join-Path $env:USERPROFILE '.codex\config.toml'
if (Test-Path -LiteralPath $codexConfig -PathType Leaf) {
  $userConfigText = Get-Content -LiteralPath $codexConfig -Raw
  $userBlockCount = [regex]::Matches($userConfigText, "(?m)^\[mcp_servers\.r\]\s*$").Count
  if ($userBlockCount -ne 1) { $failures.Add('config.toml no contiene exactamente un bloque [mcp_servers.r]') }
  foreach ($requiredText in @('command = "node"', 'server.js', 'MCP_R_LOCAL_INPUT', 'MCP_R_LOCAL_OUTPUT', 'MCP_R_LOCAL_RUNTIME', 'RSCRIPT')) {
    if (-not $userConfigText.Contains($requiredText)) { $failures.Add("Falta en config.toml: $requiredText") }
  }
} else {
  $failures.Add('No se encontró la configuración automática de Codex')
}


foreach ($packageName in @('jsonlite','later','rstudioapi')) {
  if (-not (Test-Path -LiteralPath (Join-Path $root "R-library\$packageName") -PathType Container)) {
    $failures.Add("Falta el paquete R privado: $packageName")
  }
}

Write-Host "Diagnóstico MCP R Local: $root" -ForegroundColor Cyan
if ($failures.Count -eq 0) {
  Write-Host 'Estado: correcto' -ForegroundColor Green
  Write-Host 'La conexión de Codex fue actualizada automáticamente con [mcp_servers.r].' -ForegroundColor DarkGray
  exit 0
}
Write-Host 'Estado: incompleto' -ForegroundColor Yellow
$failures | ForEach-Object { Write-Host " - $_" -ForegroundColor Yellow }
exit 1
