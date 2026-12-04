#requires -Version 5.1
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^[a-f0-9-]{36}$')]
  [string]$JobId
)

$ErrorActionPreference = 'Stop'
$stateRoot = Join-Path $env:LOCALAPPDATA 'mcp-r-local\updates'
$statePath = Join-Path $stateRoot ($JobId.ToLowerInvariant() + '.json')
$lockPath = Join-Path $stateRoot 'active-update.json'
$requestPath = Join-Path $PSScriptRoot 'update-request.json'
$cloneRoot = Join-Path $PSScriptRoot 'MCP'
$request = $null
$manifest = $null
$sourceCommit = $null
$installState = $null
$expectedRoot = $null
$loadedPackageVersion = $null

function Set-UpdateState {
  param(
    [Parameter(Mandatory = $true)][string]$Stage,
    [Parameter(Mandatory = $true)][string]$Message,
    [hashtable]$Extra = @{}
  )
  $record = [ordered]@{
    job_id = $JobId.ToLowerInvariant()
    stage = $Stage
    message = $Message
    updated_at = (Get-Date).ToString('o')
  }
  foreach ($key in $Extra.Keys) { $record[$key] = $Extra[$key] }
  New-Item -ItemType Directory -Path $stateRoot -Force | Out-Null
  $tempPath = $statePath + '.tmp-' + [Guid]::NewGuid().ToString('N')
  $record | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $tempPath -Encoding utf8
  Move-Item -LiteralPath $tempPath -Destination $statePath -Force
}

$jobCompleted = $false
try {
  if (-not (Test-Path -LiteralPath $requestPath -PathType Leaf)) {
    throw 'No se encontró la solicitud temporal de actualización.'
  }
  $request = Get-Content -LiteralPath $requestPath -Raw | ConvertFrom-Json
  if ($request.loaded_package_version) { $loadedPackageVersion = [string]$request.loaded_package_version }
  if ($request.job_id -ne $JobId.ToLowerInvariant()) { throw 'El identificador de solicitud no coincide.' }
  if ($request.repository_url -ne 'https://github.com/abcmexico/MCP' -or $request.branch -ne 'main') {
    throw 'La solicitud no apunta al repositorio autorizado y a la rama main.'
  }

  $expectedRoot = [IO.Path]::GetFullPath([string]$request.expected_install_root).TrimEnd('\')
  if ((Split-Path -Leaf $expectedRoot) -ne 'mcp-r-local' -or
      $expectedRoot -notmatch '[\\/]ChatGPT[\\/]MCP[\\/]mcp-r-local$') {
    throw 'La ruta final no coincide con ChatGPT\MCP\mcp-r-local.'
  }

  $chatgptOptions = @(
    (Join-Path $env:USERPROFILE 'OneDrive\Documentos\ChatGPT'),
    (Join-Path $env:USERPROFILE 'OneDrive\Documents\ChatGPT'),
    (Join-Path $env:USERPROFILE 'Documents\ChatGPT')
  )
  $chatgptRoot = $chatgptOptions | Where-Object { Test-Path -LiteralPath $_ -PathType Container } | Select-Object -First 1
  if (-not $chatgptRoot) { throw 'No se encontró la carpeta ChatGPT. Ejecuta primero la instalación normal.' }
  $discoveredRoot = [IO.Path]::GetFullPath((Join-Path $chatgptRoot 'MCP\mcp-r-local')).TrimEnd('\')
  if (-not [StringComparer]::OrdinalIgnoreCase.Equals($discoveredRoot, $expectedRoot)) {
    throw 'La instalación activa no coincide con la ruta que encontró el instalador.'
  }
  if (-not (Test-Path -LiteralPath (Join-Path $expectedRoot 'manifest.json') -PathType Leaf)) {
    throw 'No se encontró la instalación actual de mcp-r-local.'
  }

  $openProcesses = @(Get-Process -Name rstudio,rsession -ErrorAction SilentlyContinue)
  if ($openProcesses.Count -gt 0) {
    throw 'Cierra RStudio antes de actualizar. El actualizador no cerrará procesos.'
  }

  Set-UpdateState -Stage 'cloning' -Message 'Clonando main desde el repositorio oficial de ABCMéxico.'
  Write-Host 'Clonando https://github.com/abcmexico/MCP, rama main...' -ForegroundColor Cyan
  & git clone --depth 1 --single-branch --branch main 'https://github.com/abcmexico/MCP.git' $cloneRoot
  if ($LASTEXITCODE -ne 0) { throw "git clone terminó con código $LASTEXITCODE." }

  $sourceRoot = Join-Path $cloneRoot 'mcp-r-local'
  $manifestPath = Join-Path $sourceRoot 'manifest.json'
  if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) { throw 'El clon no contiene mcp-r-local\manifest.json.' }
  $manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
  if ($manifest.name -ne 'mcp-r-local') { throw 'El manifiesto descargado no corresponde a mcp-r-local.' }
  $required = @('manifest.json','Instalar.ps1','doctor.ps1','server.js','actualizar-desde-github.ps1','DISCLAIMER.md','LICENSE')
  $required += @($manifest.required_files)
  foreach ($name in ($required | Select-Object -Unique)) {
    $candidate = Join-Path $sourceRoot $name
    if (-not (Test-Path -LiteralPath $candidate -PathType Leaf)) {
      throw "El clon está incompleto: falta $name."
    }
  }
  $sourceCommit = (& git -C $cloneRoot rev-parse HEAD 2>&1 | Out-String).Trim()
  if ($LASTEXITCODE -ne 0 -or $sourceCommit -notmatch '^[a-f0-9]{40}$') {
    throw 'No se pudo identificar el commit descargado.'
  }

  Set-UpdateState -Stage 'installing' -Message 'La fuente fue validada. Instalar.ps1 preparará, respaldará y verificará la nueva instalación.' -Extra @{
    source_commit = $sourceCommit
    source_version = [string]$manifest.version
    install_root = $expectedRoot
  }
  Write-Host "Commit descargado: $sourceCommit" -ForegroundColor Green
  Write-Host 'El instalador abrirá las opciones de respaldo en esta ventana.' -ForegroundColor Yellow
  Write-Host 'Responde allí RESPALDAR o NO y, si elegiste NO, CONTINUAR-SIN-RESPALDO.' -ForegroundColor Yellow

  Set-Location -LiteralPath $sourceRoot
  & (Join-Path $sourceRoot 'Instalar.ps1')

  $installStatePath = Join-Path $expectedRoot 'runtime\install-state.json'
  if (-not (Test-Path -LiteralPath $installStatePath -PathType Leaf)) {
    throw 'El instalador terminó sin crear runtime\install-state.json.'
  }
  $installState = Get-Content -LiteralPath $installStatePath -Raw | ConvertFrom-Json
  if ($installState.ok -ne $true -or
      -not [StringComparer]::OrdinalIgnoreCase.Equals([IO.Path]::GetFullPath([string]$installState.target).TrimEnd('\'), $expectedRoot)) {
    throw 'install-state.json no confirma la instalación final esperada.'
  }

  Set-UpdateState -Stage 'verifying' -Message 'Ejecutando doctor.ps1 en la carpeta final.' -Extra @{
    source_commit = $sourceCommit
    source_version = [string]$manifest.version
    installed_version = [string]$installState.version
    install_root = $expectedRoot
    loaded_package_version = $loadedPackageVersion
    backup_created = [bool]$installState.backup_created
    backup_path = [string]$installState.backup_path
    backup_choice = [string]$installState.backup_choice
  }
  Set-Location -LiteralPath $expectedRoot
  & (Join-Path $expectedRoot 'doctor.ps1')
  if ($LASTEXITCODE -ne 0) { throw "doctor.ps1 terminó con código $LASTEXITCODE." }

  Set-UpdateState -Stage 'completed' -Message 'Actualización instalada y diagnóstico correcto. Pide confirmación para que Codex termine el proceso MCP r actual e inicie el actualizado desde Configuración > Servidores MCP > Restart.' -Extra @{
    source_commit = $sourceCommit
    source_version = [string]$manifest.version
    installed_version = [string]$installState.version
    install_root = $expectedRoot
    loaded_package_version = $loadedPackageVersion
    backup_created = [bool]$installState.backup_created
    backup_path = [string]$installState.backup_path
    backup_choice = [string]$installState.backup_choice
    restart_mcp_server_required = $true
    restart_mcp_server_confirmation_required = $true
    restart_codex_required = $false
    next_action = 'Pide confirmación al usuario para que Codex termine el proceso MCP r actual e inicie el actualizado. Después selecciona Restart únicamente en el servidor MCP r desde Codex > Configuración > Servidores MCP.'
  }
  $jobCompleted = $true
  Write-Host 'ACTUALIZACION COMPLETADA Y VERIFICADA.' -ForegroundColor Green
  Write-Host 'El proceso MCP anterior sigue activo hasta que confirmes que Codex lo termine e inicie el actualizado.' -ForegroundColor Yellow
  Write-Host 'Después de tu confirmación, en Codex selecciona Configuración > Servidores MCP > Restart para r; esa acción termina el proceso anterior e inicia el actualizado.' -ForegroundColor Green
} catch {
  $message = $_.Exception.Message
  $stage = if ($message -like 'Cancelado:*') { 'cancelled' } else { 'failed' }
  $extra = @{
    install_root = [string]$request.expected_install_root
    loaded_package_version = $loadedPackageVersion
    source_commit = [string]$sourceCommit
    source_version = [string]$manifest.version
    installed_version = $null
    backup_created = $false
    backup_path = $null
    backup_choice = $null
    install_promoted = $false
  }
  try {
    $installStatePath = Join-Path ([string]$request.expected_install_root) 'runtime\install-state.json'
    if ($manifest -and (Test-Path -LiteralPath $installStatePath -PathType Leaf)) {
      $candidateState = Get-Content -LiteralPath $installStatePath -Raw | ConvertFrom-Json
      $expectedRootFull = [IO.Path]::GetFullPath([string]$request.expected_install_root).TrimEnd('\')
      $stateRootFull = [IO.Path]::GetFullPath([string]$candidateState.target).TrimEnd('\')
      if ([string]$candidateState.version -eq [string]$manifest.version -and
          [StringComparer]::OrdinalIgnoreCase.Equals($expectedRootFull, $stateRootFull)) {
        $extra.installed_version = [string]$candidateState.version
        $extra.backup_created = [bool]$candidateState.backup_created
        $extra.backup_path = [string]$candidateState.backup_path
        $extra.backup_choice = [string]$candidateState.backup_choice
        $extra.install_promoted = $true
      }
    }
  } catch {}
  try {
    Set-UpdateState -Stage $stage -Message $message -Extra $extra
  } catch {}
  Write-Host "ACTUALIZACION $($stage.ToUpperInvariant()): $message" -ForegroundColor Red
  Write-Host 'Conserva esta ventana y el mensaje. No vuelvas a ejecutar el actualizador.' -ForegroundColor Yellow
} finally {
  try {
    $lock = Get-Content -LiteralPath $lockPath -Raw -ErrorAction Stop | ConvertFrom-Json
    if ($lock.job_id -eq $JobId.ToLowerInvariant()) { Remove-Item -LiteralPath $lockPath -Force }
  } catch {}
}
Write-Host 'El estado queda registrado para que Codex pueda consultarlo.' -ForegroundColor DarkGray
Write-Host 'Cuando hayas leído el resultado, puedes cerrar esta ventana.' -ForegroundColor DarkGray

