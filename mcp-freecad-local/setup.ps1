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
        $match = [regex]::Match($page.Content, '(?:Version estable actual|Current stable version)\s*:\s*([0-9]+\.[0-9]+\.[0-9]+)', 'IgnoreCase')
        if ($match.Success) { return $match.Groups[1].Value }
    } catch {
        Write-Warning "No se pudo consultar la version oficial de FreeCAD: $($_.Exception.Message)"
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
    $answer = Read-Host "Deseas instalar Python 3.12 con winget? (S/N)"
    if ($answer -notmatch '^(s|si|y|yes)$') {
        Start-Process "https://www.python.org/downloads/windows/"
        throw "Instala Python compatible y vuelve a ejecutar setup.ps1."
    }
    $winget = Get-Command winget -ErrorAction SilentlyContinue
    if (-not $winget) { throw "winget no esta disponible. Usa la pagina de Python que se abrio." }
    & $winget.Source install --id Python.Python.3.12 --exact --scope user --accept-source-agreements --accept-package-agreements
    if ($LASTEXITCODE -ne 0) { throw "winget no pudo instalar Python." }
    $python = Get-Command python -ErrorAction SilentlyContinue
    if (-not $python) { throw "Reinicia PowerShell para que Python aparezca en PATH." }
    return $python.Source
}

function Invoke-Pip([string[]]$Arguments, [string]$Description) {
    for ($attempt = 1; $attempt -le 2; $attempt++) {
        Write-Host ("{0} (intento {1}/2)..." -f $Description, $attempt)
        & $VenvPython @Arguments
        if ($LASTEXITCODE -eq 0) { return }
        if ($attempt -lt 2) {
            Write-Warning "La operacion de Python no termino correctamente; se reintentara."
            Start-Sleep -Seconds 3
        }
    }
    throw ("No se pudo completar: {0}. Revisa la conexion a Internet y vuelve a ejecutar setup.ps1." -f $Description)
}

function Install-FreeCAD([string]$version) {
    New-Item -ItemType Directory -Force -Path $Downloads | Out-Null
    $file = "FreeCAD_{0}-Windows-x86_64-py311-installer.exe" -f $version
    $url = "https://sourceforge.net/projects/free-cad/files/$version/$file/download"
    $destination = Join-Path $Downloads $file
    Write-Host "Descargando FreeCAD $version desde SourceForge (distribucion enlazada por el proyecto oficial)..."
    Invoke-WebRequest -Uri $url -OutFile $destination -UseBasicParsing
    Write-Host "Se abrira el instalador oficial de FreeCAD. Completa los pasos y vuelve aqui."
    Start-Process -FilePath $destination -Verb RunAs -Wait
}

function Get-AddonTargets([object[]]$installations) {
    $targets = @(
        (Join-Path $env:APPDATA "FreeCAD\Mod\ABCMexicoFreeCADMCP")
    )
    foreach ($installation in $installations) {
        $match = [regex]::Match([string]$installation.Version, '^(\d+)\.(\d+)')
        if ($match.Success) {
            $versionedRoot = Join-Path $env:APPDATA ("FreeCAD\v{0}-{1}" -f $match.Groups[1].Value, $match.Groups[2].Value)
            $targets += Join-Path $versionedRoot "Mod\ABCMexicoFreeCADMCP"
        }
    }
    return @($targets | Where-Object { $_ } | Select-Object -Unique)
}

if ($CheckOnly) {
    & (Join-Path $Root "doctor.ps1")
    exit $LASTEXITCODE
}

Write-Host "Instalacion de FreeCAD MCP" -ForegroundColor Cyan
$pythonPath = Ensure-Python
$installations = @(Find-FreeCAD)
$latest = Get-LatestStableFreeCAD
if ($installations.Count -eq 0) {
    if (-not $latest) { $latest = "1.1.4" }
    $answer = Read-Host "FreeCAD no fue encontrado. Deseas descargar e instalar FreeCAD $latest? (S/N)"
    if ($answer -match '^(s|si|y|yes)$') { Install-FreeCAD $latest }
    else { Start-Process "https://www.freecad.org/downloads.php?lang=es"; Write-Warning "FreeCAD quedo pendiente; el MCP no podra ejecutar operaciones CAD todavia." }
} elseif ($latest -and $installations[0].Version -and (Compare-Version $installations[0].Version $latest) -lt 0) {
    $answer = Read-Host "Hay una version estable mas reciente ($latest). Deseas actualizar FreeCAD automaticamente? (S/N)"
    if ($answer -match '^(s|si|y|yes)$') { Install-FreeCAD $latest }
    else { Write-Host "No se actualizo FreeCAD. Se conservara la version instalada." }
}

if (-not (Test-Path $VenvPython)) {
    Write-Host "Creando entorno virtual Python..."
    & $pythonPath -m venv $Venv
}
Invoke-Pip @("-m", "pip", "install", "--upgrade", "pip", "--default-timeout", "300", "--retries", "8") "Actualizando pip"
Invoke-Pip @("-m", "pip", "install", "--upgrade", "setuptools", "wheel", "--default-timeout", "300", "--retries", "8") "Instalando herramientas de Python"
Invoke-Pip @("-m", "pip", "install", "-r", (Join-Path $Root "requirements.txt"), "--default-timeout", "300", "--retries", "8") "Instalando dependencias del MCP"
Invoke-Pip @("-m", "pip", "install", "--no-deps", "--no-build-isolation", "-e", $Root) "Instalando el MCP"

$addonTargets = Get-AddonTargets $installations
New-Item -ItemType Directory -Force -Path $BridgeConfigDir,$Runtime | Out-Null
foreach ($addonTarget in $addonTargets) {
    New-Item -ItemType Directory -Force -Path $addonTarget | Out-Null
    if (Test-Path (Join-Path $addonTarget "InitGui.py")) {
        $safeName = ($addonTarget -replace '[^a-zA-Z0-9]+', '_').Trim('_')
        $old = Join-Path $BridgeConfigDir ("FreeCADMCP-addon-backup-{0}-{1}" -f $safeName, (Get-Date -Format "yyyyMMdd-HHmmss"))
        Copy-Item $addonTarget $old -Recurse -Force
    }
    Copy-Item (Join-Path $AddonSource "*") $addonTarget -Recurse -Force
    Write-Host "Complemento instalado en: $addonTarget" -ForegroundColor Green
}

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
    Write-Host "No existia config.toml de Codex; se generara cuando pegues el bloque."
}

$escapedPython = $VenvPython.Replace('\','\\')
$codexSnippetPath = Join-Path $Root "codex-mcp-freecad.toml"
$codexSnippet = @"
[mcp_servers.freecad]
command = "$escapedPython"
args = ["-m", "freecad_mcp.server"]
"@
Set-Content -LiteralPath $codexSnippetPath -Value $codexSnippet -Encoding UTF8
Write-Host "Archivo de configuracion para Codex creado en: $codexSnippetPath"
Write-Host "`nInstalacion local completada. Pega este bloque en la configuracion MCP de Codex Desktop:`n" -ForegroundColor Green
Write-Host "[mcp_servers.freecad]"
Write-Host "command = `"$escapedPython`""
Write-Host 'args = ["-m", "freecad_mcp.server"]'
Write-Host "`nDespues reinicia Codex Desktop y FreeCAD. Para validar: .\setup.ps1 -CheckOnly`n"


