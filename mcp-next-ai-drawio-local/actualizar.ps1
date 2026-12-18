#requires -Version 5.1
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$sourceRoot = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\')
$repository = 'https://github.com/abcmexico/MCP'
$expected = 'mcp-next-ai-drawio-local'
if ((Split-Path -Leaf $sourceRoot) -ne $expected) { throw "La fuente debe terminar en $expected. Descarga primero el paquete desde $repository." }
$git = Get-Command git.exe -ErrorAction SilentlyContinue
if (-not $git) { throw 'Se requiere Git para validar la fuente de actualización.' }
$origin = (& $git.Source -C $sourceRoot remote get-url origin 2>$null | Out-String).Trim().TrimEnd('/')
if ($origin -notin @('https://github.com/abcmexico/MCP.git', 'https://github.com/abcmexico/MCP')) { throw "La fuente no corresponde al repositorio oficial autorizado: $repository" }

$chatgptOptions = @(
  (Join-Path $env:USERPROFILE 'OneDrive\Documentos\ChatGPT'),
  (Join-Path $env:USERPROFILE 'OneDrive\Documents\ChatGPT'),
  (Join-Path $env:USERPROFILE 'Documents\ChatGPT')
)
$chatgptRoot = $chatgptOptions | Where-Object { Test-Path -LiteralPath $_ -PathType Container } | Select-Object -First 1
if (-not $chatgptRoot) { throw 'No se encontró ChatGPT. Ejecuta primero Instalar.ps1.' }
$targetRoot = [IO.Path]::GetFullPath((Join-Path $chatgptRoot 'MCP\mcp-next-ai-drawio-local')).TrimEnd('\')
if (-not (Test-Path -LiteralPath (Join-Path $targetRoot 'runtime\install-state.json'))) { throw "No existe una instalación verificable en $targetRoot." }
if ([StringComparer]::OrdinalIgnoreCase.Equals($sourceRoot, $targetRoot)) { throw 'Ejecuta actualizar.ps1 desde una descarga nueva, no desde la carpeta instalada.' }

$serverPath = [IO.Path]::GetFullPath((Join-Path $targetRoot 'server.js'))
$active = @()
try {
  $active = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -and ([string]$_.CommandLine).IndexOf($serverPath, [StringComparison]::OrdinalIgnoreCase) -ge 0 })
} catch { Write-Warning "No se pudo revisar si Codex tiene cargado el MCP: $($_.Exception.Message)" }
if ($active.Count) { throw "El MCP sigue activo (PID $($active.ProcessId -join ', ')). Reinicia o detén solo next-ai-drawio en Codex, y vuelve a ejecutar actualizar.ps1." }

$installScript = Join-Path $sourceRoot 'Instalar.ps1'
& $installScript -Update
if ($LASTEXITCODE -ne 0) { throw 'La actualización no terminó correctamente. Conserva el respaldo que creó Instalar.ps1.' }
Write-Host 'Actualización verificada. Conserva la ruta del respaldo que mostró Instalar.ps1.' -ForegroundColor Green
