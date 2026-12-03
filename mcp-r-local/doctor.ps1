[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Split-Path -Parent $MyInvocation.MyCommand.Path)).TrimEnd('\')
$required = @('package.json','package-lock.json','server.js','Instalar.ps1','doctor.ps1','rstudio_bridge.R','.Rprofile.mcp-r-local','MCP-R-Local.Rproj','manifest.json','codex-mcp-r.toml')
$failures = New-Object System.Collections.Generic.List[string]

foreach ($name in $required) {
  if (-not (Test-Path -LiteralPath (Join-Path $root $name) -PathType Leaf)) {
    $failures.Add("Falta $name")
  }
}
if (-not (Test-Path -LiteralPath (Join-Path $root 'node_modules\@modelcontextprotocol\sdk') -PathType Container)) {
  $failures.Add('Falta node_modules\@modelcontextprotocol\sdk')
}
$config = Join-Path $root 'codex-mcp-r.toml'
if (Test-Path -LiteralPath $config -PathType Leaf) {
  $configText = Get-Content -LiteralPath $config -Raw
  $blockCount = [regex]::Matches($configText, '(?m)^\[mcp_servers\.r\]\s*$').Count
  if ($blockCount -ne 1) { $failures.Add('codex-mcp-r.toml no contiene exactamente un bloque [mcp_servers.r]') }
}
$node = Get-Command node -ErrorAction SilentlyContinue
$npm = Get-Command npm -ErrorAction SilentlyContinue
if (-not $node) { $failures.Add('Node.js no está disponible') }
if (-not $npm) { $failures.Add('npm no está disponible') }
$rscript = Get-Command Rscript -ErrorAction SilentlyContinue
if (-not $rscript) { $failures.Add('Rscript no está en PATH; ejecuta Instalar.ps1 o instala R') }

Write-Host "Diagnóstico MCP R Local: $root" -ForegroundColor Cyan
if ($failures.Count -eq 0) {
  Write-Host 'Estado: correcto' -ForegroundColor Green
  Write-Host 'La conexión de Codex se configura manualmente con [mcp_servers.r].' -ForegroundColor DarkGray
  exit 0
}
Write-Host 'Estado: incompleto' -ForegroundColor Yellow
$failures | ForEach-Object { Write-Host " - $_" -ForegroundColor Yellow }
exit 1
