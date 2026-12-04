function Add-McpExecutableCandidate {
  param([System.Collections.Generic.List[string]]$Candidates, [string]$Path)
  if ([string]::IsNullOrWhiteSpace($Path)) { return }
  $candidate = [Environment]::ExpandEnvironmentVariables($Path.Trim().Trim([char]34).Trim([char]39))
  try { $candidate = [IO.Path]::GetFullPath($candidate) } catch { return }
  if (-not (Test-Path -LiteralPath $candidate -PathType Leaf)) { return }
  if (-not ($Candidates | Where-Object { [StringComparer]::OrdinalIgnoreCase.Equals($_, $candidate) })) {
    $null = $Candidates.Add($candidate)
  }
}

function Add-McpRegisteredExecutableCandidates {
  param(
    [System.Collections.Generic.List[string]]$Candidates,
    [string]$DisplayNamePattern,
    [string]$ExecutableName
  )
  $roots = @(
    'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
    'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
    'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall'
  )
  foreach ($root in $roots) {
    if (-not (Test-Path -LiteralPath $root)) { continue }
    foreach ($key in (Get-ChildItem -LiteralPath $root -ErrorAction SilentlyContinue)) {
      $entry = Get-ItemProperty -LiteralPath $key.PSPath -ErrorAction SilentlyContinue
      if ([string]$entry.DisplayName -notmatch $DisplayNamePattern) { continue }
      $location = [Environment]::ExpandEnvironmentVariables([string]$entry.InstallLocation).Trim()
      if ($location) {
        if ((Split-Path -Leaf $location) -ieq 'bin') {
          Add-McpExecutableCandidate $Candidates (Join-Path $location $ExecutableName)
        } else {
          Add-McpExecutableCandidate $Candidates (Join-Path $location (Join-Path 'bin' $ExecutableName))
          Add-McpExecutableCandidate $Candidates (Join-Path $location $ExecutableName)
        }
      }
      if ($entry.DisplayIcon) {
        $icon = ([string]$entry.DisplayIcon -replace ',\s*-?\d+$','').Trim().Trim([char]34)
        if ((Split-Path -Leaf $icon) -ieq $ExecutableName) { Add-McpExecutableCandidate $Candidates $icon }
      }
    }
  }
}

function Get-McpRuntimeToolCandidates {
  param([Parameter(Mandatory)][ValidateSet('quarto','julia')][string]$Name)
  $candidates = New-Object 'System.Collections.Generic.List[string]'
  foreach ($command in @(Get-Command -Name $Name -All -ErrorAction SilentlyContinue)) {
    if ($command.Source) { Add-McpExecutableCandidate $candidates ([string]$command.Source) }
    elseif ($command.Path) { Add-McpExecutableCandidate $candidates ([string]$command.Path) }
  }

  if ($Name -eq 'quarto') {
    $roots = @(
      (Join-Path $env:ProgramFiles 'Quarto'),
      (Join-Path ([Environment]::GetEnvironmentVariable('ProgramFiles(x86)')) 'Quarto'),
      (Join-Path $env:LOCALAPPDATA 'Programs\Quarto'),
      (Join-Path $env:LOCALAPPDATA 'Quarto')
    )
    foreach ($root in $roots) {
      Add-McpExecutableCandidate $candidates (Join-Path $root 'bin\quarto.exe')
      Add-McpExecutableCandidate $candidates (Join-Path $root 'quarto.exe')
    }
    Add-McpRegisteredExecutableCandidates $candidates '(?i)^Quarto(?:\s|$)' 'quarto.exe'
  } else {
    $roots = @(
      (Join-Path $env:LOCALAPPDATA 'Programs'),
      $env:ProgramFiles,
      [Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
    ) | Where-Object { -not [string]::IsNullOrWhiteSpace([string]$_) } | Select-Object -Unique
    foreach ($root in $roots) {
      Add-McpExecutableCandidate $candidates (Join-Path $root 'Julia\bin\julia.exe')
      foreach ($directory in (Get-ChildItem -LiteralPath $root -Directory -Filter 'Julia*' -ErrorAction SilentlyContinue)) {
        Add-McpExecutableCandidate $candidates (Join-Path $directory.FullName 'bin\julia.exe')
        Add-McpExecutableCandidate $candidates (Join-Path $directory.FullName 'julia.exe')
      }
    }
    Add-McpRegisteredExecutableCandidates $candidates '(?i)^Julia(?:\s|$)' 'julia.exe'
  }
  return @($candidates)
}

function Resolve-McpRuntimeTool {
  param([Parameter(Mandatory)][ValidateSet('quarto','julia')][string]$Name)
  $detections = @(
    foreach ($candidate in (Get-McpRuntimeToolCandidates -Name $Name)) {
      try {
        $output = (& $candidate --version 2>&1 | Out-String).Trim()
        $exitCode = $LASTEXITCODE
        $match = [regex]::Match($output, '\d+(?:\.\d+){1,3}')
        if ($exitCode -eq 0 -and $match.Success) {
          $version = [version]$match.Value
          [PSCustomObject]@{ name = $Name; version = $version; executable = $candidate; output = $output }
        }
      } catch {}
    }
  )
  if (-not $detections.Count) { return $null }
  return $detections | Sort-Object -Property @{ Expression = { $_.version }; Descending = $true }, @{ Expression = { $_.executable }; Descending = $false } | Select-Object -First 1
}
