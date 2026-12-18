$ErrorActionPreference = 'Stop'
$uninstallRoots = @(
  'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
)
$records = @(Get-ItemProperty $uninstallRoots -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -match '^Next AI Draw\.io(?:\s|$)' })
$exeCandidates = @(
  (Join-Path $env:ProgramFiles 'Next AI Draw.io\Next AI Draw.io.exe'),
  (Join-Path $env:LOCALAPPDATA 'Programs\Next AI Draw.io\Next AI Draw.io.exe')
)
foreach ($record in $records) {
  if ($record.InstallLocation) { $exeCandidates += Join-Path $record.InstallLocation 'Next AI Draw.io.exe' }
  if ($record.DisplayIcon) {
    $iconPath = ([string]$record.DisplayIcon -replace ',\d+$','').Trim('"')
    if ($iconPath) { $exeCandidates += $iconPath }
  }
}
$exe = $exeCandidates | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
$processes = @()
try {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DrawioWindowState {
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
}
'@ -ErrorAction SilentlyContinue
  $processes = @(Get-Process -Name 'Next AI Draw.io' -ErrorAction SilentlyContinue | ForEach-Object {
    $visible = $false
    if ($_.MainWindowHandle -ne 0) { $visible = [DrawioWindowState]::IsWindowVisible($_.MainWindowHandle) }
    [pscustomobject]@{ pid = $_.Id; executable = $_.Path; window_title = $_.MainWindowTitle; visible = $visible }
  })
} catch { }
$visiblePids = @($processes | Where-Object visible | ForEach-Object pid)
$hiddenPids = @($processes | Where-Object { -not $_.visible } | ForEach-Object pid)
[pscustomobject]@{
  supported = $true
  installed = [bool]$exe
  version = if ($records.Count) { [string]$records[0].DisplayVersion } else { $null }
  executable = $exe
  running = ($processes.Count -gt 0)
  visible = ($visiblePids.Count -gt 0)
  pids = @($processes | ForEach-Object pid)
  visible_pids = $visiblePids
  hidden_pids = $hiddenPids
  processes = $processes
} | ConvertTo-Json -Depth 5 -Compress
