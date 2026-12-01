[CmdletBinding()]
param(
    [switch]$CheckOnly
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Venv = Join-Path $Root ".venv"
$VenvPython = Join-Path $Venv "Scripts\python.exe"
$AddonSource = Join-Path $Root "freecad_addon\ABCMexicoFreeCADMCP"
$AddonTarget = Join-Path $env:APPDATA "FreeCAD\Mod\ABCMexicoFreeCADMCP"
$BridgeConfigDir = Join-Path $env:APPDATA "FreeCAD\ABCMexicoFreeCADMCP"
$Runtime = Join-Path $Root "runtime"
$Downloads = Join-Path $Root "downloads"

function Find-FreeCAD {
    $found = @()
    $roots = @(
        "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*",
        "HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*",
        "HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*"
    )
    foreach ($root in $roots) {
        Get-ItemProperty $root -ErrorAction SilentlyContinue |
            Where-Object { $_.DisplayName -match "FreeCAD" } |
            ForEach-Object {
                $install = $_.InstallLocation
                if (-not $install -and $_.UninstallString) {
                    $match = [regex]::Match($_.UninstallString, '"([^"]*FreeCAD[^"]*)"', 'IgnoreCase')
                    if ($match.Success) { $install = Split-Path -Parent $match.Groups[1].Value }
                }
                if ($install) {
                    $gui = Join-Path $install "bin\FreeCAD.exe"
                    $cmd = Join-Path $install "bin\FreeCADCmd.exe"
                    if (-not (Test-Path $gui)) { $gui = Join-Path $install "FreeCAD.exe" }
                    if (-not (Test-Path $cmd)) { $cmd = Join-Path $install "FreeCADCmd.exe" }
                    if ((Test-Path $gui) -and (Test-Path $cmd)) {
                        $version = $_.DisplayVersion
                        if (-not $version) { $version = $_.DisplayName -replace '^.*?([0-9]+\.[0-9]+\.[0-9]+).*$', '$1' }
                        $found += [pscustomobject]@{ Gui=$gui; Cmd=$cmd; Version=$version; Source="registry" }
                    }
                }
            }
    }
    foreach ($base in @("C:\Program Files", "C:\Program Files (x86)", "$env:LOCALAPPDATA\Programs")) {
        if (Test-Path $base) {
            Get-ChildItem $base -Directory -Filter "FreeCAD*" -ErrorAction SilentlyContinue | ForEach-Object {
                $gui = Join-Path $_.FullName "bin\FreeCAD.exe"
                $cmd = Join-Path $_.FullName "bin\FreeCADCmd.exe"
                if ((Test-Path $gui) -and (Test-Path $cmd)) {
                    $found += [pscustomobject]@{ Gui=$gui; Cmd=$cmd; Version=$null; Source="common-path" }
                }
            }
        }
    }
    $found | Sort-Object @{Expression={ if ([string]::IsNullOrWhiteSpace($_.Version)) { 1 } else { 0 } }},Gui | Group-Object Gui | ForEach-Object { $_.Group | Select-Object -First 1 }
}

function Get-LatestStableFreeCAD {
    try {
        $page = Invoke-WebRequest -Uri "https://www.freecad.org/downloads.php?lang=es" -UseBasicParsing -TimeoutSec 20
        $match = [regex]::Match($page.Content, '(?:Versión estable actual|Current stable version)\s*:\s*([0-9]+\.[0-9]+\.[0-9]+)', 'IgnoreCase')
        if ($match.Success) { return $match.Groups[1].Value }
    } catch {
        Write-Warning "No se pudo consultar la versión oficial de FreeCAD: $($_.Exception.Message)"
    }
    return $null
}

function Compare-Version([string]$left, [string]$right) {
    try { return ([version]$left).CompareTo([version]$right) }
    catch { return 0 }
}

function Ensure-Python {
    $python = Get-Command python -ErrorAction SilentlyContinue
    if ($python) {
        $text = & $python.Source --version 2>&1 | Out-String
        $match = [regex]::Match($text, '(\d+)\.(\d+)')
        if ($match.Success) {
            $major = [int]$match.Groups[1].Value
            $minor = [int]$match.Groups[2].Value
            if (($major -eq 3) -and ($minor -ge 11) -and ($minor -lt 14)) { return $python.Source }
        }
    }
    Write-Warning "Se requiere Python 3.11, 3.12 o 3.13."
    $answer = Read-Host "¿Deseas instalar Python 3.12 con winget? (S/N)"
    if ($answer -notmatch '^(s|si|sí|y|yes)$') {
        Start-Process "https://www.python.org/downloads/windows/"
        throw "Instala Python compatible y vuelve a ejecutar setup.ps1."
    }
    $winget = Get-Command winget -ErrorAction SilentlyContinue
    if (-not $winget) { throw "winget no está disponible. Usa la página de Python que se abrió." }
    & $winget.Source install --id Python.Python.3.12 --exact --scope user --accept-source-agreements --accept-package-agreements
    if ($LASTEXITCODE -ne 0) { throw "winget no pudo instalar Python." }
    $python = Get-Command python -ErrorAction SilentlyContinue
    if (-not $python) { throw "Reinicia PowerShell para que Python aparezca en PATH." }
    return $python.Source
}

function Install-FreeCAD([string]$version) {
    New-Item -ItemType Directory -Force -Path $Downloads | Out-Null
    $file = "FreeCAD_{0}-Windows-x86_64-py311-installer.exe" -f $version
    $url = "https://sourceforge.net/projects/free-cad/files/$version/$file/download"
    $destination = Join-Path $Downloads $file
    Write-Host "Descargando FreeCAD $version desde SourceForge (distribución enlazada por el proyecto oficial)..."
    Invoke-WebRequest -Uri $url -OutFile $destination -UseBasicParsing
    Write-Host "Se abrirá el instalador oficial de FreeCAD. Completa los pasos y vuelve aquí."
    Start-Process -FilePath $destination -Verb RunAs -Wait
}

if ($CheckOnly) {
    & (Join-Path $Root "doctor.ps1")
    exit $LASTEXITCODE
}

Write-Host "Instalación de FreeCAD MCP" -ForegroundColor Cyan
$pythonPath = Ensure-Python
$installations = @(Find-FreeCAD)
$latest = Get-LatestStableFreeCAD
if ($installations.Count -eq 0) {
    if (-not $latest) { $latest = "1.1.4" }
    $answer = Read-Host "FreeCAD no fue encontrado. ¿Deseas descargar e instalar FreeCAD $latest? (S/N)"
    if ($answer -match '^(s|si|sí|y|yes)$') { Install-FreeCAD $latest }
    else { Start-Process "https://www.freecad.org/downloads.php?lang=es"; Write-Warning "FreeCAD quedó pendiente; el MCP no podrá ejecutar operaciones CAD todavía." }
} elseif ($latest -and $installations[0].Version -and (Compare-Version $installations[0].Version $latest) -lt 0) {
    $answer = Read-Host "Hay una versión estable más reciente ($latest). ¿Deseas actualizar FreeCAD automáticamente? (S/N)"
    if ($answer -match '^(s|si|sí|y|yes)$') { Install-FreeCAD $latest }
    else { Write-Host "No se actualizó FreeCAD. Se conservará la versión instalada." }
}

if (-not (Test-Path $VenvPython)) {
    Write-Host "Creando entorno virtual Python..."
    & $pythonPath -m venv $Venv
}
& $VenvPython -m pip install --upgrade pip --default-timeout 120 --retries 5
& $VenvPython -m pip install --upgrade setuptools wheel --default-timeout 120 --retries 5
& $VenvPython -m pip install -r (Join-Path $Root "requirements.txt") --default-timeout 120 --retries 5
& $VenvPython -m pip install --no-deps --no-build-isolation -e $Root
if ($LASTEXITCODE -ne 0) { throw "No se pudieron instalar las dependencias Python." }

New-Item -ItemType Directory -Force -Path $AddonTarget,$BridgeConfigDir,$Runtime | Out-Null
if (Test-Path $AddonTarget) {
    $old = Join-Path $BridgeConfigDir ("FreeCADMCP-addon-backup-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
    if (Test-Path (Join-Path $AddonTarget "InitGui.py")) { Copy-Item $AddonTarget $old -Recurse -Force }
}
Copy-Item (Join-Path $AddonSource "*") $AddonTarget -Recurse -Force

$freecadConfig = Join-Path $BridgeConfigDir "config.json"
if (Test-Path $freecadConfig) {
    Copy-Item $freecadConfig ("$freecadConfig.bak-" + (Get-Date -Format "yyyyMMdd-HHmmss")) -Force
}
$config = @{ project_root=$Root; runtime_dir=$Runtime; installed_at=(Get-Date).ToString("o") } | ConvertTo-Json
Set-Content -LiteralPath $freecadConfig -Value $config -Encoding UTF8

$codexConfig = Join-Path $env:USERPROFILE ".codex\config.toml"
if (Test-Path $codexConfig) {
    Copy-Item $codexConfig ("$codexConfig.bak-freecad-" + (Get-Date -Format "yyyyMMdd-HHmmss")) -Force
    Write-Host "Copia de seguridad de Codex creada junto a config.toml."
} else {
    Write-Host "No existía config.toml de Codex; se generará cuando pegues el bloque."
}

$escapedPython = $VenvPython.Replace('\','\\')
Write-Host "`nInstalación local completada. Pega este bloque en la configuración MCP de Codex Desktop:`n" -ForegroundColor Green
Write-Host "[mcp_servers.freecad]"
Write-Host "command = `"$escapedPython`""
Write-Host 'args = ["-m", "freecad_mcp.server"]'
Write-Host "`nDespués reinicia Codex Desktop y FreeCAD. Para validar: .\setup.ps1 -CheckOnly`n"

