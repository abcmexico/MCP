#requires -Version 5.1
[CmdletBinding()]
param(
  [Parameter(Mandatory)][ValidateSet('Inventory','Execute')][string]$Mode,
  [string]$InstallRoot,
  [string]$PlanPath,
  [string]$JobPath,
  [string]$JobId,
  [string]$StartGatePath,
  [switch]$Confirmed
)

$ErrorActionPreference = 'Stop'

function Get-Component([string]$displayName) {
  if ($displayName -match '(?i)^(?:R for Windows|R x64|R \(x64\)|R\s+\d)') { return 'r' }
  if ($displayName -match '(?i)^(?:RStudio|Posit Desktop)') { return 'rstudio' }
  if ($displayName -match '(?i)^Quarto(?:\s|$)') { return 'quarto' }
  if ($displayName -match '(?i)^Julia(?:\s|$)') { return 'julia' }
  return $null
}

function Get-UninstallerPath([string]$uninstallString) {
  if ([string]::IsNullOrWhiteSpace($uninstallString)) { return $null }
  $expanded = [Environment]::ExpandEnvironmentVariables($uninstallString.Trim())
  $match = [regex]::Match($expanded, '^\s*"([^"]+\.exe)"', 'IgnoreCase')
  if (-not $match.Success) { $match = [regex]::Match($expanded, '^\s*(.+?\.exe)(?:\s|$)', 'IgnoreCase') }
  if (-not $match.Success) { return $null }
  return $match.Groups[1].Value.Trim()
}

function Get-UninstallInventory {
  $roots = @(
    'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
    'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
    'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall'
  )
  $items = @(
    foreach ($root in $roots) {
      if (-not (Test-Path -LiteralPath $root)) { continue }
      foreach ($key in (Get-ChildItem -LiteralPath $root -ErrorAction SilentlyContinue)) {
        $entry = Get-ItemProperty -LiteralPath $key.PSPath -ErrorAction SilentlyContinue
        $displayName = [string]$entry.DisplayName
        $component = Get-Component $displayName
        if (-not $component) { continue }
        $uninstallString = [string]$entry.UninstallString
        $uninstallerPath = $null
        $signatureStatus = $null
        $signer = $null
        $productCode = $null
        $keyName = [string]$key.PSChildName
        $isMsi = ([int]$entry.WindowsInstaller -eq 1)
        if ($isMsi -and $keyName -match '^\{[0-9a-f-]{36}\}$') {
          $productCode = $keyName
        } elseif (-not $isMsi) {
          $uninstallerPath = Get-UninstallerPath $uninstallString
          if ($uninstallerPath -and (Test-Path -LiteralPath $uninstallerPath -PathType Leaf)) {
            $signature = Get-AuthenticodeSignature -LiteralPath $uninstallerPath
            $signatureStatus = [string]$signature.Status
            if ($signature.SignerCertificate) { $signer = [string]$signature.SignerCertificate.Subject }
          }
        }
        [PSCustomObject]@{
          component = $component
          display_name = $displayName
          version = [string]$entry.DisplayVersion
          publisher = [string]$entry.Publisher
          install_location = [Environment]::ExpandEnvironmentVariables([string]$entry.InstallLocation)
          registry_key = [string]$key.Name
          windows_installer = $isMsi
          product_code = $productCode
          uninstall_string = $uninstallString
          uninstaller_path = $uninstallerPath
          signature_status = $signatureStatus
          signer = $signer
        }
      }
    }
  )
  return $items
}

function Write-JobState($state) {
  $parent = Split-Path -Parent $JobPath
  if (-not (Test-Path -LiteralPath $parent -PathType Container)) { throw 'No existe la carpeta runtime del trabajo.' }
  $temp = $JobPath + '.tmp-' + [guid]::NewGuid().ToString('N')
  $state.updated_at = [DateTime]::UtcNow.ToString('o')
  $json = $state | ConvertTo-Json -Depth 10
  [IO.File]::WriteAllText($temp, $json, [Text.UTF8Encoding]::new($false))
  Move-Item -LiteralPath $temp -Destination $JobPath -Force
  Add-Content -LiteralPath ($JobPath + '.log') -Encoding UTF8 -Value ("{0} {1}" -f [DateTime]::UtcNow.ToString('o'), [string]$state.stage)
}

function Normalize-Version([string]$value) {
  $match = [regex]::Match($value, '\d+(?:\.\d+){1,3}(?:\+\d+)?')
  if (-not $match.Success) { return $null }
  return $match.Value
}

function Compare-ProductVersion([string]$left, [string]$right) {
  $leftText = Normalize-Version $left
  $rightText = Normalize-Version $right
  if (-not $leftText -or -not $rightText) { throw 'No se pudo comparar la versión del producto.' }
  $leftCore = ($leftText -split '\+')[0]
  $rightCore = ($rightText -split '\+')[0]
  $parts = @($leftCore.Split('.') | ForEach-Object { [int]$_ })
  $rightParts = @($rightCore.Split('.') | ForEach-Object { [int]$_ })
  while ($parts.Count -lt 4) { $parts += 0 }
  while ($rightParts.Count -lt 4) { $rightParts += 0 }
  $leftVersion = [version]::new($parts[0], $parts[1], $parts[2], $parts[3])
  $rightVersion = [version]::new($rightParts[0], $rightParts[1], $rightParts[2], $rightParts[3])
  if ($leftVersion -lt $rightVersion) { return -1 }
  if ($leftVersion -gt $rightVersion) { return 1 }
  $leftBuildMatch = [regex]::Match($leftText, '\+(\d+)$')
  $rightBuildMatch = [regex]::Match($rightText, '\+(\d+)$')
  $leftBuild = if ($leftBuildMatch.Success) { [int]$leftBuildMatch.Groups[1].Value } else { 0 }
  $rightBuild = if ($rightBuildMatch.Success) { [int]$rightBuildMatch.Groups[1].Value } else { 0 }
  if ($leftBuild -lt $rightBuild) { return -1 }
  if ($leftBuild -gt $rightBuild) { return 1 }
  return 0
}

function Test-TrustedPublisher([string]$component, [string]$publisher) {
  switch ($component) {
    'r' { return $publisher -match '(?i)R Foundation' }
    'rstudio' { return $publisher -match '(?i)Posit Software|RStudio\s*,?\s*PBC' }
    'quarto' { return $publisher -match '(?i)Posit Software|RStudio\s*,?\s*PBC' }
    'julia' { return $publisher -match '(?i)JuliaLang|Julia Computing|Julia Language|Julia Team' }
    default { return $false }
  }
}

function Test-ContainedPath([string]$candidate, [string]$root) {
  if ([string]::IsNullOrWhiteSpace($candidate) -or [string]::IsNullOrWhiteSpace($root)) { return $false }
  try {
    $candidatePath = [IO.Path]::GetFullPath($candidate).TrimEnd('\')
    $rootPath = [IO.Path]::GetFullPath($root).TrimEnd('\')
    return $candidatePath.Equals($rootPath, [StringComparison]::OrdinalIgnoreCase) -or
      $candidatePath.StartsWith($rootPath + '\', [StringComparison]::OrdinalIgnoreCase)
  } catch { return $false }
}

function Get-CurrentEntry([string]$registryKey) {
  foreach ($item in (Get-UninstallInventory)) {
    if ($item.registry_key -eq $registryKey) { return $item }
  }
  return $null
}

function Assert-NoActiveTarget($target) {
  $names = switch ([string]$target.component) {
    'r' { @('rsession') }
    'rstudio' { @('rstudio') }
    'quarto' { @('quarto') }
    'julia' { @('julia') }
    default { @() }
  }
  $running = @(
    foreach ($name in $names) {
      Get-Process -Name $name -ErrorAction SilentlyContinue | ForEach-Object {
        $exe = $null
        try { $exe = [string]$_.Path } catch {}
        [PSCustomObject]@{ name = $_.ProcessName; executable = $exe }
      }
    }
  )
  if (-not $running.Count) { return }

  if ($target.component -eq 'r') {
    $bridgePath = Join-Path $InstallRoot 'runtime\rstudio\bridge-state.json'
    if (Test-Path -LiteralPath $bridgePath -PathType Leaf) {
      try {
        $bridge = Get-Content -LiteralPath $bridgePath -Raw | ConvertFrom-Json
        $bridgeFresh = ((Get-Item -LiteralPath $bridgePath).LastWriteTimeUtc -gt [DateTime]::UtcNow.AddSeconds(-15))
        if ($bridgeFresh -and [string]$bridge.r_version -and [string]$bridge.r_version -ne [string]$target.version) { return }
      } catch {}
    }
    throw "Hay una sesión rsession activa o no verificable; no se retirará R $($target.version). Cierra o cambia la sesión y vuelve a comprobar."
  }

  $matching = @($running | Where-Object { -not $_.executable -or [IO.Path]::GetFullPath($_.executable).Equals([IO.Path]::GetFullPath([string]$target.executable), [StringComparison]::OrdinalIgnoreCase) })
  if ($matching.Count) { throw "$($target.display_name) $($target.version) está en uso; cierra esa aplicación antes de retirarla." }
}

function Assert-VerifiedTarget($target) {
  $entry = Get-CurrentEntry ([string]$target.registry_key)
  if (-not $entry) { throw "No se encontró el registro de $($target.display_name); no se ejecutó su desinstalador." }
  if ($entry.component -ne $target.component -or $entry.display_name -ne $target.display_name -or $entry.publisher -ne $target.publisher) {
    throw "El producto registrado cambió desde la confirmación; se detuvo el proceso."
  }
  if ((Normalize-Version $entry.version) -ne (Normalize-Version $target.version)) { throw 'La versión del producto cambió; se detuvo el proceso.' }
  if (-not (Test-TrustedPublisher $entry.component $entry.publisher)) { throw 'El editor registrado no coincide con el proveedor oficial; se detuvo el proceso.' }
  if ((Compare-ProductVersion $entry.version $target.latest_version) -ge 0) { throw 'El destino ya no es una versión anterior verificable; se detuvo el proceso.' }

  if ($entry.windows_installer) {
    if (-not $entry.product_code -or $entry.uninstall_string -notmatch '(?i)msiexec(?:\.exe)?' -or $entry.uninstall_string -notmatch [regex]::Escape($entry.product_code)) {
      throw 'El código de producto o la orden oficial de Windows Installer no se pudo verificar.'
    }
    return @{ kind = 'msi'; executable = Join-Path $env:SystemRoot 'System32\msiexec.exe'; arguments = @('/x', $entry.product_code) }
  }

  $publisherOk = Test-TrustedPublisher $entry.component $entry.publisher
  $signatureOk = $entry.signature_status -eq 'Valid' -and (Test-TrustedPublisher $entry.component $entry.signer)
  $contained = Test-ContainedPath $entry.uninstaller_path $entry.install_location
  if (-not $contained -and $target.install_root) { $contained = Test-ContainedPath $entry.uninstaller_path $target.install_root }
  if (-not $publisherOk -or -not $signatureOk -or -not $contained -or -not (Test-Path -LiteralPath $entry.uninstaller_path -PathType Leaf)) {
    throw 'No se pudo verificar firma, editor y ubicación del desinstalador oficial.'
  }
  return @{ kind = 'signed_exe'; executable = $entry.uninstaller_path; arguments = @() }
}

if ($Mode -eq 'Inventory') {
  $items = @(Get-UninstallInventory)
  $items | ConvertTo-Json -Compress -Depth 5
  exit 0
}

if (-not $Confirmed) { throw 'Se requiere -Confirmed después de la confirmación explícita del usuario.' }
if (-not (Test-Path -LiteralPath $PlanPath -PathType Leaf)) { throw 'No se encontró el plan confirmado.' }
$runtimeRoot = [IO.Path]::GetFullPath((Join-Path $InstallRoot 'runtime')).TrimEnd('\') + '\'
$planFullPath = [IO.Path]::GetFullPath($PlanPath)
$jobFullPath = [IO.Path]::GetFullPath($JobPath)
$gateFullPath = [IO.Path]::GetFullPath($StartGatePath)
if (-not $planFullPath.StartsWith($runtimeRoot, [StringComparison]::OrdinalIgnoreCase) -or -not $jobFullPath.StartsWith($runtimeRoot, [StringComparison]::OrdinalIgnoreCase) -or -not $gateFullPath.StartsWith($runtimeRoot, [StringComparison]::OrdinalIgnoreCase)) {
  throw 'El plan, la autorización de inicio y el estado deben permanecer dentro de runtime de esta instalación.'
}
$plan = Get-Content -LiteralPath $PlanPath -Raw | ConvertFrom-Json
$targets = @($plan.targets)
if ($plan.job_id -ne $JobId -or $targets.Count -eq 0) { throw 'El plan de desinstalación no coincide con el trabajo solicitado.' }
$gateDeadline = (Get-Date).AddSeconds(20)
while (-not (Test-Path -LiteralPath $gateFullPath -PathType Leaf) -and (Get-Date) -lt $gateDeadline) { Start-Sleep -Milliseconds 200 }
if (-not (Test-Path -LiteralPath $gateFullPath -PathType Leaf) -or (Get-Content -LiteralPath $gateFullPath -Raw).Trim() -ne $JobId) {
  throw 'El MCP no verificó el proceso PowerShell; el desinstalador no se ejecutó.'
}
$state = [ordered]@{
  job_id = $JobId
  stage = 'running'
  complete = $false
  failed = $false
  total = $targets.Count
  current_index = 0
  current = $null
  completed = @()
  error = $null
  started_at = [DateTime]::UtcNow.ToString('o')
  updated_at = [DateTime]::UtcNow.ToString('o')
}
Write-JobState $state
Write-Host "Retiro de versiones antiguas de mcp-r-local. Se usarán solo desinstaladores verificados." -ForegroundColor Cyan

try {
  for ($index = 0; $index -lt $targets.Count; $index++) {
    $target = $targets[$index]
    $state.current_index = $index + 1
    $state.current = @{ component = $target.component; version = $target.version; display_name = $target.display_name }
    Write-JobState $state
    Write-Host "[$($index + 1)/$($targets.Count)] Comprobando $($target.display_name) $($target.version)..." -ForegroundColor Yellow
    Assert-NoActiveTarget $target
    $uninstaller = Assert-VerifiedTarget $target
    if (-not (Test-Path -LiteralPath $target.executable -PathType Leaf)) { throw "La instalación objetivo ya no existe: $($target.executable)" }
    Write-Host "Ejecutando desinstalador oficial verificado para $($target.display_name)..." -ForegroundColor Cyan
    if ($uninstaller.arguments.Count) {
      $process = Start-Process -FilePath $uninstaller.executable -ArgumentList $uninstaller.arguments -PassThru -Wait
    } else {
      $process = Start-Process -FilePath $uninstaller.executable -PassThru -Wait
    }
    if ($process.ExitCode -notin @(0, 3010)) { throw "El desinstalador de $($target.display_name) terminó con código $($process.ExitCode). Se detuvieron las demás versiones." }
    $stillRegistered = Get-CurrentEntry ([string]$target.registry_key)
    $stillInstalled = Test-Path -LiteralPath $target.executable -PathType Leaf
    if ($stillRegistered -or $stillInstalled) { throw "No se pudo verificar la retirada de $($target.display_name). Se detuvieron las demás versiones." }
    $state.completed += @{ component = $target.component; version = $target.version; verified = $true; reboot_required = ($process.ExitCode -eq 3010) }
    $state.current = $null
    Write-JobState $state
    Write-Host "Retirada verificada: $($target.display_name) $($target.version)." -ForegroundColor Green
  }
  $state.stage = 'complete'
  $state.complete = $true
  Write-Host 'Todas las desinstalaciones seleccionadas terminaron y fueron verificadas.' -ForegroundColor Green
} catch {
  $state.stage = 'failed'
  $state.failed = $true
  $state.error = $_.Exception.Message
  Write-Host "PROCESO DETENIDO: $($state.error)" -ForegroundColor Red
}
Write-JobState $state
Write-Host "Estado guardado en: $JobPath" -ForegroundColor DarkGray
