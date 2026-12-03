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

$node = Get-Command node -ErrorAction SilentlyContinue
$npm = Get-Command npm -ErrorAction SilentlyContinue
if (-not $node) { $failures.Add('Node.js no esta disponible') }
if (-not $npm) { $failures.Add('npm no esta disponible') }

if ($node) {
  $packagePath = Join-Path $root 'package.json'
  $lockPath = Join-Path $root 'package-lock.json'
  $nodeCheck = 'const fs=require("fs"); const [p,l]=process.argv.slice(1); const pkg=JSON.parse(fs.readFileSync(p,"utf8")); const lock=JSON.parse(fs.readFileSync(l,"utf8")); const a=pkg.dependencies["@modelcontextprotocol/sdk"]; const b=lock.packages[""].dependencies["@modelcontextprotocol/sdk"]; const c=lock.packages["node_modules/@modelcontextprotocol/sdk"].version; if (a!==b || a!==c) { console.error(a+" / "+b+" / "+c); process.exit(2); }'
  & $node.Source -e $nodeCheck $packagePath $lockPath
  if ($LASTEXITCODE -ne 0) {
    $failures.Add('La version del SDK no coincide entre package.json y package-lock.json')
  }
}

if (-not (Test-Path -LiteralPath (Join-Path $root 'node_modules\@modelcontextprotocol\sdk') -PathType Container)) {
  $failures.Add('Falta node_modules\@modelcontextprotocol\sdk')
}

$node = Get-Command node -ErrorAction SilentlyContinue
$npm = Get-Command npm -ErrorAction SilentlyContinue
if (-not $node) { $failures.Add('Node.js no esta disponible') }
if (-not $npm) { $failures.Add('npm no esta disponible') }
if ($node) {
  & node --check (Join-Path $root 'server.js')
  if ($LASTEXITCODE -ne 0) { $failures.Add('node --check server.js fallo') }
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
    if ($state.ok -ne $true) { $failures.Add('install-state.json no esta marcado como correcto') }
    if ($state.codex_config_updated -ne $true) { $failures.Add('install-state.json no confirma la actualizacion automatica de Codex') }
    if (-not [StringComparer]::OrdinalIgnoreCase.Equals($expectedRoot, $stateRoot)) {
      $failures.Add('install-state.json apunta a un destino distinto de la instalacion actual')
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
if (-not $rscriptPath) { $failures.Add('No se encontro un Rscript.exe utilizable') }

$codexConfig = Join-Path $env:USERPROFILE '.codex\config.toml'
if (Test-Path -LiteralPath $codexConfig -PathType Leaf) {
  $userConfigText = Get-Content -LiteralPath $codexConfig -Raw
  $userBlockCount = [regex]::Matches($userConfigText, "(?m)^\[mcp_servers\.r\]\s*$").Count
  if ($userBlockCount -ne 1) { $failures.Add('config.toml no contiene exactamente un bloque [mcp_servers.r]') }
  foreach ($requiredText in @('command = "node"', 'server.js', 'MCP_R_LOCAL_INPUT', 'MCP_R_LOCAL_OUTPUT', 'MCP_R_LOCAL_RUNTIME', 'RSCRIPT')) {
    if (-not $userConfigText.Contains($requiredText)) { $failures.Add("Falta en config.toml: $requiredText") }
  }
} else {
  $failures.Add('No se encontro la configuracion automatica de Codex')
}


foreach ($packageName in @('jsonlite','later','rstudioapi')) {
  if (-not (Test-Path -LiteralPath (Join-Path $root "R-library\$packageName") -PathType Container)) {
    $failures.Add("Falta el paquete R privado: $packageName")
  }
}

Write-Host "Diagnostico MCP R Local: $root" -ForegroundColor Cyan
if ($failures.Count -eq 0) {
  Write-Host 'Estado: correcto' -ForegroundColor Green
  Write-Host 'La conexion de Codex fue actualizada automaticamente con [mcp_servers.r].' -ForegroundColor DarkGray
  exit 0
}
Write-Host 'Estado: incompleto' -ForegroundColor Yellow
$failures | ForEach-Object { Write-Host " - $_" -ForegroundColor Yellow }
exit 1
