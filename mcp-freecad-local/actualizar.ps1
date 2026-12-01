param(
    [string]$RepositoryUrl = "https://github.com/abcmexico/MCP.git",
    [string]$TargetRoot = ""
)

$ErrorActionPreference = "Stop"

function Get-DownloadsDirectory {
    try {
        $path = (New-Object -ComObject Shell.Application).Namespace('shell:Downloads').Self.Path
        if (-not [string]::IsNullOrWhiteSpace($path)) { return $path }
    } catch {
        # Use the conventional path below.
    }
    return (Join-Path $env:USERPROFILE 'Downloads')
}

$normalisedUrl = $RepositoryUrl.TrimEnd('/')
if ($normalisedUrl.EndsWith('.git')) { $normalisedUrl = $normalisedUrl.Substring(0, $normalisedUrl.Length - 4) }
if ($normalisedUrl -ne 'https://github.com/abcmexico/MCP') {
    throw "Por seguridad solo se acepta https://github.com/abcmexico/MCP como repositorio de actualizacion."
}

$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
if ([string]::IsNullOrWhiteSpace($TargetRoot)) { $TargetRoot = $scriptRoot }
$TargetRoot = (Resolve-Path -LiteralPath $TargetRoot).Path
if (-not (Test-Path -LiteralPath (Join-Path $TargetRoot 'setup.ps1'))) {
    throw "No se encontro setup.ps1 en la instalacion: $TargetRoot"
}

$downloads = Get-DownloadsDirectory
$mark = Get-Date -Format 'yyyyMMdd-HHmmss'
$stagingRoot = Join-Path $downloads ("mcp-freecad-local-update-{0}" -f $mark)
$cloneRoot = Join-Path $stagingRoot 'MCP'
$sourceRoot = Join-Path $cloneRoot 'mcp-freecad-local'
New-Item -ItemType Directory -Path $stagingRoot -Force | Out-Null
Set-Location -LiteralPath $stagingRoot

Write-Host "Descargando la ultima revision desde GitHub..." -ForegroundColor Cyan
& git clone --depth 1 $RepositoryUrl $cloneRoot
if ($LASTEXITCODE -ne 0) { throw "git clone no pudo descargar la revision de GitHub." }
if (-not (Test-Path -LiteralPath (Join-Path $sourceRoot 'setup.ps1'))) {
    throw "La descarga no contiene mcp-freecad-local\setup.ps1."
}

$backupRoot = "{0}-backup-{1}" -f $TargetRoot, $mark
Write-Host "Creando respaldo en: $backupRoot" -ForegroundColor Yellow
Copy-Item -LiteralPath $TargetRoot -Destination $backupRoot -Recurse -Force
if (-not (Test-Path -LiteralPath $backupRoot)) { throw "No se pudo crear el respaldo." }

Write-Host "Actualizando archivos en: $TargetRoot" -ForegroundColor Cyan
Copy-Item -Path (Join-Path $sourceRoot '*') -Destination $TargetRoot -Recurse -Force

$setup = Join-Path $TargetRoot 'setup.ps1'
Write-Host "Ejecutando setup.ps1..." -ForegroundColor Cyan
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $setup
if ($LASTEXITCODE -ne 0) { throw "setup.ps1 no termino correctamente." }

Write-Host "Verificando la instalacion..." -ForegroundColor Cyan
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $setup -CheckOnly
if ($LASTEXITCODE -ne 0) { throw "La verificacion no paso. Conserva el respaldo: $backupRoot" }

Write-Host "Actualizacion completada." -ForegroundColor Green
Write-Host "Respaldo conservado en: $backupRoot" -ForegroundColor Yellow
