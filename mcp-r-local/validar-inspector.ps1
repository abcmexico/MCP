#requires -Version 5.1
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Split-Path -Parent $MyInvocation.MyCommand.Path)).TrimEnd('\')
$server = Join-Path $root 'server.js'

if (-not (Test-Path -LiteralPath $server -PathType Leaf)) {
  throw "No se encontro server.js en $root"
}

$node = Get-Command node -ErrorAction SilentlyContinue
$npx = Get-Command npx -ErrorAction SilentlyContinue
if (-not $node) { throw 'No se encontro Node.js.' }
if (-not $npx) { throw 'No se encontro npx.' }

$nodeVersionText = (& $node.Source --version 2>&1 | Out-String).Trim()
$nodeVersionMatch = [regex]::Match($nodeVersionText, 'v(\d+\.\d+\.\d+)')
if (-not $nodeVersionMatch.Success) {
  throw "No se pudo detectar la version de Node.js: $nodeVersionText"
}
$nodeVersion = [version]$nodeVersionMatch.Groups[1].Value
$minimumInspectorNode = [version]'22.23.4'
if ($nodeVersion -lt $minimumInspectorNode) {
  throw "MCP Inspector actual requiere Node.js $minimumInspectorNode o posterior. Detectado: $nodeVersion"
}

Write-Host "Validando MCP Inspector contra: $server" -ForegroundColor Cyan
Write-Host 'La validacion solo ejecuta initialize y tools/list. No ejecuta herramientas R ni inicia RStudio.' -ForegroundColor DarkGray
Write-Host "Node.js: $nodeVersion" -ForegroundColor DarkGray

$inspectorArgs = @(
  '--yes',
  '@modelcontextprotocol/inspector',
  '--cli',
  'node',
  $server,
  '--method',
  'tools/list'
)
$output = & $npx.Source @inspectorArgs 2>&1
$exitCode = $LASTEXITCODE
$output | ForEach-Object { Write-Host $_ }

if ($exitCode -ne 0) {
  throw "MCP Inspector termino con codigo $exitCode."
}

Write-Host 'Validacion MCP Inspector completada: initialize/tools/list.' -ForegroundColor Green
exit 0
