[CmdletBinding()]
param()

$ErrorActionPreference = "Continue"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$VenvPython = Join-Path $Root ".venv\Scripts\python.exe"
$healthy = $true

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
        $match = [regex]::Match($page.Content, '(?:VersiÃ³n estable actual|Current stable version)\s*:\s*([0-9]+\.[0-9]+\.[0-9]+)', 'IgnoreCase')
        if ($match.Success) { return $match.Groups[1].Value }
    } catch {
        return $null
    }
    return $null
}

Write-Host "DiagnÃ³stico MCP local para FreeCAD" -ForegroundColor Cyan
Write-Host "Ruta del proyecto: $Root"

$os = Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue
if ($os) {
    Write-Host ("Windows: {0} ({1})" -f $os.Caption, $os.OSArchitecture)
}

$python = Get-Command python -ErrorAction SilentlyContinue
if ($python) {
    $pythonVersion = & $python.Source --version 2>&1
    Write-Host "Python: $pythonVersion [$($python.Source)]"
} else {
    Write-Warning "Python no se encontrÃ³ en PATH"
    $healthy = $false
}

$node = Get-Command node -ErrorAction SilentlyContinue
if ($node) {
    Write-Host "Node.js: $(& $node.Source --version) [$($node.Source)]"
} else {
    Write-Host "Node.js: no requerido por esta implementaciÃ³n" -ForegroundColor DarkGray
}

$installations = @(Find-FreeCAD)
if ($installations.Count -gt 0) {
    foreach ($item in $installations) {
        Write-Host "FreeCAD: $($item.Version) [$($item.Gui)]" -ForegroundColor Green
        Write-Host "FreeCADCmd: $($item.Cmd)" -ForegroundColor Green
    }
    $latest = Get-LatestStableFreeCAD
    if ($latest) { Write-Host "Ãšltima estable oficial detectada: $latest" }
} else {
    Write-Warning "No se encontrÃ³ FreeCAD en el registro ni en rutas habituales"
    $healthy = $false
}

if (Test-Path $VenvPython) {
    Write-Host "Entorno virtual: encontrado" -ForegroundColor Green
    $importResult = & $VenvPython -c "import mcp, openpyxl; print('dependencias OK')" 2>&1
    if ($LASTEXITCODE -eq 0) { Write-Host "Dependencias Python: $importResult" -ForegroundColor Green }
    else { Write-Warning "Dependencias Python incompletas: $importResult"; $healthy = $false }
} else {
    Write-Warning "Entorno virtual no encontrado: ejecuta .\setup.ps1"
    $healthy = $false
}

$addon = Join-Path $env:APPDATA "FreeCAD\Mod\ABCMexicoFreeCADMCP"
if (Test-Path (Join-Path $addon "InitGui.py")) { Write-Host "Complemento FreeCAD: instalado" -ForegroundColor Green }
else { Write-Warning "Complemento FreeCAD: no instalado"; $healthy = $false }

$freecadConfig = Join-Path $env:APPDATA "FreeCAD\ABCMexicoFreeCADMCP\config.json"
if (Test-Path $freecadConfig) { Write-Host "ConfiguraciÃ³n del puente: encontrada" -ForegroundColor Green }
else { Write-Warning "ConfiguraciÃ³n del puente: no encontrada"; $healthy = $false }

$codexConfig = Join-Path $env:USERPROFILE ".codex\config.toml"
if (Test-Path $codexConfig) { Write-Host "ConfiguraciÃ³n de Codex: encontrada; el bloque debe pegarse manualmente" }
else { Write-Warning "No se encontrÃ³ configuraciÃ³n existente de Codex; crÃ©ala al pegar el bloque" }

if ($healthy) {
    exit 0
}
exit 1


