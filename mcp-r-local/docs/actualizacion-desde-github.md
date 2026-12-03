# Actualizar mcp-r-local desde GitHub

Usa este procedimiento para instalar la revisión publicada en `main` y probarla en la carpeta existente. La carpeta final conserva su ubicación:

```text
%USERPROFILE%\OneDrive\Documentos\ChatGPT\MCP\mcp-r-local
```

El instalador también reconoce las variantes `OneDrive\Documents` y `Documents`. No ejecutes el instalador desde la carpeta final; utiliza una copia nueva del repositorio en Descargas.

## Antes de actualizar

1. Guarda tus proyectos y resultados de RStudio.
2. Cierra RStudio y Codex Desktop para evitar que procesos abiertos mantengan archivos en uso.
3. No borres ni renombres manualmente la instalación actual.

## 1. Clona la revisión de GitHub

Abre PowerShell y pega el bloque completo:

```powershell
$ErrorActionPreference = 'Stop'

$descargas = (New-Object -ComObject Shell.Application).Namespace('shell:Downloads').Self.Path
if ([string]::IsNullOrWhiteSpace($descargas)) {
  $descargas = Join-Path $env:USERPROFILE 'Downloads'
}

$marca = Get-Date -Format 'yyyyMMdd-HHmmss'
$fuente = Join-Path $descargas ("mcp-r-source-update-{0}" -f $marca)
New-Item -ItemType Directory -Path $fuente -Force | Out-Null
Set-Location -LiteralPath $fuente

git clone --depth 1 --single-branch --branch main https://github.com/abcmexico/MCP.git .\MCP
if ($LASTEXITCODE -ne 0) {
  throw 'No se pudo clonar abcmexico/MCP. Conserva este mensaje y detente.'
}

$origen = Join-Path $fuente 'MCP\mcp-r-local'
$obligatorios = @(
  'manifest.json',
  'package.json',
  'package-lock.json',
  'server.js',
  'Instalar.ps1',
  'doctor.ps1',
  'rstudio_bridge.R',
  'DISCLAIMER.md',
  'LICENSE',
  'fixtures\datos_validacion.csv'
)

foreach ($nombre in $obligatorios) {
  $archivo = Join-Path $origen $nombre
  if (-not (Test-Path -LiteralPath $archivo -PathType Leaf)) {
    throw "La copia de GitHub está incompleta: falta $nombre. No ejecutes el instalador."
  }
}

Set-Location -LiteralPath $origen
Write-Host "Fuente de GitHub verificada: $((Get-Location).Path)" -ForegroundColor Green
```

La carpeta de trabajo tendrá un nombre único con fecha. Así no se mezcla con un clon anterior.

## 2. Ejecuta el instalador de actualización

En la misma ventana de PowerShell, pega:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\Instalar.ps1
```

El instalador prepara y valida la nueva versión antes de reemplazar la carpeta final. Si ya existe una instalación, elige una opción:

- Escribe `RESPALDAR` para conservar la versión anterior en una carpeta de respaldo y continuar.
- Para continuar sin respaldo, escribe `NO` y después `CONTINUAR-SIN-RESPALDO`. Esa opción asume el riesgo y no permite recuperar automáticamente la instalación anterior.
- Cualquier otra respuesta cancela el reemplazo.

El instalador conserva la ruta final, actualiza el bloque `[mcp_servers.r]` en la configuración de Codex sin duplicarlo, mantiene los demás MCP y ejecuta el diagnóstico. No pegues manualmente la salida del diagnóstico como si fueran comandos.

## 3. Confirma que la actualización terminó

Espera a que aparezca:

```text
Instalacion promovida, conectada y verificada.
```

Si aparece un error, conserva la ventana y el mensaje completo. No vuelvas a ejecutar bloques posteriores ni copies archivos encima de la instalación.

Al terminar, abre Codex Desktop y en una conversación nueva solicita:

```text
Usa exclusivamente el servidor MCP llamado r.
Ejecuta mcp_r_local_health_check.
Después ejecuta rstudio_health_check.
Confirma que el paquete corresponde a la instalación local mcp-r-local
y reporta el estado del puente de RStudio.
```

Para una prueba reproducible del análisis, solicita después la prueba del CSV estándar descrita en el [README de mcp-r-local](../README.md).

## Si algo falla

- **No se reconoce `git`:** instala Git, abre PowerShell de nuevo y empieza desde el paso 1.
- **Falta un archivo obligatorio:** detente. El clon puede estar incompleto o no corresponder a la rama `main`.
- **Un archivo está en uso o el instalador no puede reemplazar la carpeta:** confirma que Codex Desktop y RStudio estén cerrados. No borres ni muevas la instalación; conserva el error.
- **El instalador se detiene al actualizar `config.toml`:** no pegues otro bloque `[mcp_servers.r]`. Conserva el mensaje para revisar el archivo y sus respaldos.
- **Codex no muestra el servidor después de instalar:** verifica que el diagnóstico terminó correctamente y vuelve a abrir Codex Desktop.
- **El puente no está activo:** inicia RStudio con `MCP-R-Local.Rproj` o solicita a Codex `rstudio_health_check`. No declares funcional la instalación hasta comprobar la sesión visible.
