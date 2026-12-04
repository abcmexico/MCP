# Actualizar mcp-r-local desde GitHub

Esta actualización reemplaza los archivos del paquete MCP en la misma carpeta final. No actualiza R, RStudio, Quarto ni Julia.

## Actualización solicitada a Codex

En una conversación nueva o existente de Codex, pega el bloque indicado en la sección “Actualizar mcp-r-local desde GitHub” del [README principal](../README.md). Codex pedirá autorización antes de iniciar. La herramienta solo acepta el repositorio oficial abcmexico/MCP y la rama main.

La actualización se realiza en una ventana PowerShell visible e independiente. Codex puede permanecer abierto; cierra RStudio y guarda tus proyectos antes de iniciar. En la ventana visible, el instalador te pedirá elegir RESPALDAR o NO y CONTINUAR-SIN-RESPALDO. El proceso conserva los archivos de entrada y salida y reinstala el CSV estándar desde el repositorio.

Codex consulta el estado usando el job_id y solo informa éxito cuando la herramienta devuelve stage completed. Al terminar, presenta la ruta del respaldo y compara loaded_package_version con installed_package_version. Si activation_required es true, pide una segunda confirmación para que Codex termine el proceso MCP r actual e inicie el actualizado. En Codex Desktop, abre Configuración > Servidores MCP y selecciona Restart en r; Codex termina el proceso anterior e inicia la revisión nueva. No se requiere cerrar toda la aplicación. Después verifica package_version en una conversación nueva.

## Primera actualización o alternativa manual

Si la instalación actual no incluye mcp_r_local_update_from_github, utiliza PowerShell. El proceso valida el clon, mantiene la misma ruta final y usa el instalador oficial, que ejecuta las comprobaciones antes de promover los archivos.

### 1. Clona main en una carpeta nueva

Abre PowerShell y pega el bloque completo:

~~~powershell
$ErrorActionPreference = 'Stop'
$descargas = (New-Object -ComObject Shell.Application).Namespace('shell:Downloads').Self.Path
if ([string]::IsNullOrWhiteSpace($descargas)) { $descargas = Join-Path $env:USERPROFILE 'Downloads' }
$marca = Get-Date -Format 'yyyyMMdd-HHmmss'
$fuente = Join-Path $descargas ("mcp-r-source-update-{0}" -f $marca)
New-Item -ItemType Directory -Path $fuente -Force | Out-Null
Set-Location -LiteralPath $fuente
git clone --depth 1 --single-branch --branch main https://github.com/abcmexico/MCP.git .\MCP
if ($LASTEXITCODE -ne 0) { throw 'No se pudo clonar abcmexico/MCP.' }
$origen = Join-Path $fuente 'MCP\mcp-r-local'
$obligatorios = @('manifest.json','package.json','package-lock.json','server.js','Instalar.ps1','doctor.ps1','rstudio_bridge.R','actualizar-desde-github.ps1','DISCLAIMER.md','LICENSE','fixtures\datos_validacion.csv')
foreach ($nombre in $obligatorios) {
  if (-not (Test-Path -LiteralPath (Join-Path $origen $nombre) -PathType Leaf)) {
    throw "El clon está incompleto: falta $nombre. Detente."
  }
}
Set-Location -LiteralPath $origen
Write-Host "Fuente verificada: $((Get-Location).Path)" -ForegroundColor Green
~~~

No uses una carpeta de clon anterior. Si aparece un error, detente y conserva el mensaje.

### 2. Ejecuta el instalador

En la misma PowerShell, ejecuta:

~~~powershell
Set-ExecutionPolicy -Scope Process Bypass
.\Instalar.ps1
~~~

Si la instalación ya existe, escribe RESPALDAR para conservarla. Si eliges no crear respaldo, escribe NO y después CONTINUAR-SIN-RESPALDO. El instalador cancela si no recibe una de esas respuestas. No muevas ni elimines manualmente la carpeta final.

El instalador prepara dependencias y archivos en una carpeta aislada, preserva entrada y salidas, actualiza solo el bloque [mcp_servers.r] conservando los demás MCP y ejecuta doctor.ps1. El CSV estándar se repone desde GitHub para que la prueba sea reproducible. Espera el mensaje “Instalacion promovida, conectada y verificada.” Si el proceso falla, conserva la ventana y no copies archivos encima.

### 3. Recarga el servidor MCP y confirma

Cuando la instalación termine, copia en una conversación de Codex el bloque de activación que mostró PowerShell. El agente compara la versión activa con la recién instalada y, si la activa es anterior, te pregunta antes de cerrar el proceso viejo. Solo después de tu sí debe reiniciar r desde Configuración > Servidores MCP > Restart. Después, en una conversación nueva solicita:

~~~text
Usa exclusivamente el servidor MCP llamado r.
Ejecuta mcp_r_local_capabilities y confirma package_version.
Después ejecuta mcp_r_local_health_check y rstudio_health_check.
Confirma la ruta local e informa si bridge_active es true.
~~~

No declares exitosa la prueba funcional hasta que RStudio esté visible y el puente esté activo. Para validar el análisis, usa la prueba del CSV estándar del README.

