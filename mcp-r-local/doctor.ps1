[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Split-Path -Parent $MyInvocation.MyCommand.Path)).TrimEnd('\')
$installStatePath = Join-Path $root 'runtime\install-state.json'
if (-not (Test-Path -LiteralPath $installStatePath -PathType Leaf)) {
  throw 'doctor.ps1 debe ejecutarse desde la instalacion final; el clon de trabajo no es una instalacion.'
}
$required = @('package.json','package-lock.json','server.js','environment-version-utils.js','cleanup-older-versions.ps1','runtime-tool-utils.ps1','Instalar.ps1','doctor.ps1','rstudio_bridge.R','.Rprofile.mcp-r-local','MCP-R-Local.Rproj','manifest.json','validar-inspector.ps1','validar-lock.mjs','tests\static-check.mjs','tests\environment-version-utils.test.mjs','codex-mcp-r.toml','runtime\install-state.json')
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

$gitCommand = Get-Command git -ErrorAction SilentlyContinue
if (-not $gitCommand) {
  $failures.Add('Git no esta disponible en PATH')
} else {
  & $gitCommand.Source --version | Out-Null
  if ($LASTEXITCODE -ne 0) { $failures.Add('Git no responde correctamente') }
}
. (Join-Path $root 'runtime-tool-utils.ps1')
foreach ($toolName in @('quarto','julia')) {
  $runtimeTool = Resolve-McpRuntimeTool -Name $toolName
  if (-not $runtimeTool) {
    $failures.Add("$toolName no se encontro en PATH, las ubicaciones de instalacion habituales ni el Registro de Windows")
  } else {
    Write-Host "$toolName detectado: $($runtimeTool.version) ($($runtimeTool.executable))" -ForegroundColor Green
  }
}

if ($node) {
  $nodeLts = (& $node.Source -p "process.release.lts || ''" 2>&1 | Out-String).Trim()
  if ([string]::IsNullOrWhiteSpace($nodeLts)) { $failures.Add('Node.js instalado no corresponde a una version LTS') }
  $nodeVersionText = (& $node.Source -p "process.versions.node" 2>&1 | Out-String).Trim()
  try {
    $nodeVersion = [version]$nodeVersionText
    $systemCaSupported = ($nodeVersion.Major -eq 22 -and $nodeVersion -ge [version]'22.19.0') -or ($nodeVersion.Major -ge 24 -and $nodeVersion -ge [version]'24.6.0')
    if (-not $systemCaSupported) { $failures.Add("Node.js $nodeVersionText no admite NODE_USE_SYSTEM_CA; se requiere 22.19.0+ o 24.6.0+ en una rama LTS") }
  } catch {
    $failures.Add("No se pudo interpretar la version de Node.js: $nodeVersionText")
  }
}

if ($node) {
  & $node.Source (Join-Path $root 'validar-lock.mjs') (Join-Path $root 'package.json') (Join-Path $root 'package-lock.json')
  if ($LASTEXITCODE -ne 0) {
    $failures.Add('La version del SDK no coincide entre package.json y package-lock.json')
  }
}

if (-not (Test-Path -LiteralPath (Join-Path $root 'node_modules\@modelcontextprotocol\sdk') -PathType Container)) {
  $failures.Add('Falta node_modules\@modelcontextprotocol\sdk')
}

if ($node) {
  & $node.Source --check (Join-Path $root 'server.js')
  if ($LASTEXITCODE -ne 0) { $failures.Add('node --check server.js fallo') }
}

if ($node -and (Test-Path -LiteralPath (Join-Path $root 'tests\static-check.mjs') -PathType Leaf)) {
  & $node.Source (Join-Path $root 'tests\static-check.mjs')
  if ($LASTEXITCODE -ne 0) { $failures.Add('La prueba estatica del contrato de herramientas MCP fallo') }
} else {
  $failures.Add('Falta tests\static-check.mjs; no se pudo validar el contrato de herramientas MCP')
}

function Test-McpServerPath([string]$Text, [string]$Label) {
  $section = [regex]::Match($Text, '(?ms)^\s*\[mcp_servers\.r\]\s*(?:#.*)?\r?\n(?<body>.*?)(?=^\s*\[+[^\r\n]*\]+\s*(?:#.*)?$|\z)')
  if (-not $section.Success) {
    $failures.Add("${Label}: no se pudo leer el bloque [mcp_servers.r]")
    return
  }
  $argsLine = [regex]::Match($section.Groups['body'].Value, '(?m)^\s*args\s*=\s*\[\s*"([^"]+)"')
  if (-not $argsLine.Success) {
    $failures.Add("${Label}: no se encontro la ruta de server.js en args")
    return
  }
  try {
    $configuredServer = [IO.Path]::GetFullPath($argsLine.Groups[1].Value.Replace('/','\'))
    $expectedServer = [IO.Path]::GetFullPath((Join-Path $root 'server.js'))
    if (-not [StringComparer]::OrdinalIgnoreCase.Equals($configuredServer, $expectedServer)) {
      $failures.Add("$Label apunta a otra copia de server.js: $configuredServer (se esperaba $expectedServer)")
    }
  } catch {
    $failures.Add("$Label contiene una ruta de server.js no valida: $($_.Exception.Message)")
  }
}

$config = Join-Path $root 'codex-mcp-r.toml'
$configText = ''
if (Test-Path -LiteralPath $config -PathType Leaf) {
  $configText = Get-Content -LiteralPath $config -Raw
  $blockCount = [regex]::Matches($configText, '(?m)^\[mcp_servers\.r\]\s*$').Count
  if ($blockCount -ne 1) { $failures.Add('codex-mcp-r.toml no contiene exactamente un bloque [mcp_servers.r]') }
  foreach ($requiredText in @('command = "node"', 'server.js', 'MCP_R_LOCAL_INPUT', 'MCP_R_LOCAL_OUTPUT', 'MCP_R_LOCAL_RUNTIME', 'RSCRIPT', 'NODE_USE_SYSTEM_CA = "1"')) {
    if (-not $configText.Contains($requiredText)) { $failures.Add("Falta en codex-mcp-r.toml: $requiredText") }
  }
  Test-McpServerPath -Text $configText -Label 'codex-mcp-r.toml'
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

$rstudioCandidates = @(
  (Join-Path $env:ProgramFiles 'RStudio\bin\rstudio.exe'),
  (Join-Path $env:ProgramFiles 'RStudio\rstudio.exe'),
  (Join-Path ([Environment]::GetEnvironmentVariable('ProgramFiles(x86)')) 'RStudio\bin\rstudio.exe'),
  (Join-Path $env:LOCALAPPDATA 'Programs\RStudio\bin\rstudio.exe'),
  (Join-Path $env:LOCALAPPDATA 'Programs\RStudio\rstudio.exe')
)
$rstudioPath = $rstudioCandidates | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
if (-not $rstudioPath) { $failures.Add('No se encontro rstudio.exe') }


$codexConfig = Join-Path $env:USERPROFILE '.codex\config.toml'
if (Test-Path -LiteralPath $codexConfig -PathType Leaf) {
  $userConfigText = Get-Content -LiteralPath $codexConfig -Raw
  $userBlockCount = [regex]::Matches($userConfigText, "(?m)^\s*\[mcp_servers\.r\]\s*(?:#.*)?$").Count
  if ($userBlockCount -ne 1) { $failures.Add('config.toml no contiene exactamente un bloque [mcp_servers.r]') }
  foreach ($requiredText in @('command = "node"', 'server.js', 'MCP_R_LOCAL_INPUT', 'MCP_R_LOCAL_OUTPUT', 'MCP_R_LOCAL_RUNTIME', 'RSCRIPT', 'NODE_USE_SYSTEM_CA = "1"')) {
    if (-not $userConfigText.Contains($requiredText)) { $failures.Add("Falta en config.toml: $requiredText") }
  }
  Test-McpServerPath -Text $userConfigText -Label 'config.toml'
} else {
  $failures.Add('No se encontro la configuracion automatica de Codex')
}


$rPackages = @('jsonlite','later','rstudioapi','devtools','roxygen2')
foreach ($packageName in $rPackages) {
  if (-not (Test-Path -LiteralPath (Join-Path $root "R-library\$packageName") -PathType Container)) {
    $failures.Add("Falta el paquete R requerido: $packageName")
  }
}

Write-Host "Diagnostico MCP R Local: $root" -ForegroundColor Cyan
Write-Host "Paquetes R requeridos: $($rPackages -join ', ')" -ForegroundColor DarkGray
if ($failures.Count -eq 0) {
  Write-Host 'Estado: correcto' -ForegroundColor Green
  Write-Host 'La conexion de Codex fue actualizada automaticamente con [mcp_servers.r].' -ForegroundColor DarkGray
  Write-Host 'MCP Inspector: disponible. ¿Quieres que Codex lo ejecute? Si quieres hacerlo tú, usa .\validar-inspector.ps1.' -ForegroundColor DarkGray
  exit 0
}
Write-Host 'Estado: incompleto' -ForegroundColor Yellow
$failures | ForEach-Object { Write-Host " - $_" -ForegroundColor Yellow }
exit 1
