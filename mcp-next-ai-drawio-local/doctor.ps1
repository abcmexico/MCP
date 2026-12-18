$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath($PSScriptRoot)
$manifest = Get-Content -LiteralPath (Join-Path $root 'manifest.json') -Raw | ConvertFrom-Json
$failures = [System.Collections.Generic.List[string]]::new()
Write-Host "Diagnóstico de $($manifest.display_name)" -ForegroundColor Cyan
Write-Host "Carpeta: $root"

foreach ($relative in @($manifest.required_files)) {
  if (-not (Test-Path -LiteralPath (Join-Path $root $relative) -PathType Leaf)) { $failures.Add("Falta $relative") }
}
$node = Get-Command node.exe -ErrorAction SilentlyContinue
$npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
if ($node) {
  $nodeVersion = (& $node.Source -p 'process.versions.node' 2>&1 | Out-String).Trim()
  $nodeLts = (& $node.Source -p 'process.release.lts || ""' 2>&1 | Out-String).Trim()
  Write-Host "Node.js: $nodeVersion $(if ($nodeLts) { "LTS $nodeLts" } else { 'no LTS' })"
  if (-not $nodeLts) { $failures.Add('Se requiere Node.js LTS.') }
} else { $failures.Add('No se encontró node.exe.') }
if (-not $npm) { $failures.Add('No se encontró npm.cmd.') }

$installedPackage = Join-Path $root 'node_modules\@next-ai-drawio\mcp-server\package.json'
if (Test-Path -LiteralPath $installedPackage) {
  $upstream = Get-Content -LiteralPath $installedPackage -Raw | ConvertFrom-Json
  Write-Host "MCP upstream: $($upstream.version) [$($upstream.license)]"
} else { $failures.Add('No se encontró la dependencia @next-ai-drawio/mcp-server.') }

$installStatePath = Join-Path $root 'runtime\install-state.json'
if (Test-Path -LiteralPath $installStatePath) {
  $state = Get-Content -LiteralPath $installStatePath -Raw | ConvertFrom-Json
  if ($state.ok -ne $true) { $failures.Add('install-state.json no confirma una instalación correcta.') }
  if (-not [StringComparer]::OrdinalIgnoreCase.Equals([IO.Path]::GetFullPath([string]$state.target).TrimEnd('\'), $root.TrimEnd('\'))) { $failures.Add('install-state.json apunta a otra carpeta.') }
  Write-Host "Registro: $($state.installed_at)"
} else { $failures.Add('No existe runtime\install-state.json.') }

$codexConfig = Join-Path $env:USERPROFILE '.codex\config.toml'
$configured = $false
if (Test-Path -LiteralPath $codexConfig) {
  $content = Get-Content -LiteralPath $codexConfig -Raw
  $count = [regex]::Matches($content, '(?m)^\s*\[mcp_servers\.next-ai-drawio\]\s*$').Count
  if ($count -gt 1) { $failures.Add('config.toml contiene bloques duplicados para next-ai-drawio.') }
  $configured = ($count -eq 1)
}
Write-Host "Configuración de Codex: $(if ($configured) { 'encontrada' } else { 'pendiente' })"

try {
  $appState = (& (Join-Path $root 'scripts\app-state.ps1') | Out-String | ConvertFrom-Json)
  Write-Host "Next AI Draw.io Desktop: $(if ($appState.installed) { "instalado $($appState.version)" } else { 'no encontrado; preview web disponible' })"
  if ($appState.visible_pids.Count) { Write-Host "Ventana visible: PID $($appState.visible_pids -join ', ')" }
  if ($appState.hidden_pids.Count) { Write-Warning "Sesión oculta: PID $($appState.hidden_pids -join ', '). No se cerró." }
} catch { Write-Warning "No se pudo revisar Next AI Draw.io Desktop: $($_.Exception.Message)" }

if ($failures.Count) {
  $failures | ForEach-Object { Write-Error $_ }
  exit 1
}
Write-Host 'Diagnóstico correcto.' -ForegroundColor Green
exit 0
