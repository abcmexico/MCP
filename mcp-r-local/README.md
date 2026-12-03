# MCP R Local — rama de prueba endurecida v2

Esta rama conecta Codex Desktop con RStudio visible en Windows 10 u 11. Está tropicalizada a partir del flujo de mcp-freecad-local y usa como referencia https://github.com/lerlerchan/rstudio-mcp-server.

Rama de prueba:

    codex/mcp-r-local-hardening-v2

## Instalación desde cero

No uses una carpeta de clon anterior. Si existe, renómbrala para conservarla:

~~~powershell
$vieja = 'C:\Downloads\mcp-r-source'
if (Test-Path $vieja) {
  Rename-Item -LiteralPath $vieja -NewName ('mcp-r-source-incomplete-' + (Get-Date -Format yyyyMMdd-HHmmss))
}
~~~

Abre una PowerShell nueva y ejecuta todo este bloque:

~~~powershell
$ErrorActionPreference = 'Stop'
$work = 'C:\Downloads\mcp-r-source'
$branch = 'codex/mcp-r-local-hardening-v2'
$repo = Join-Path $work 'MCP'

if (Test-Path $work) { throw "La carpeta ya existe: $work. Usa otra carpeta o renómbrala." }
New-Item -ItemType Directory -Path $work -Force | Out-Null
git clone --branch $branch --depth 1 https://github.com/abcmexico/MCP.git $repo

$source = Join-Path $repo 'mcp-r-local'
$required = @('manifest.json','package.json','package-lock.json','server.js','Instalar.ps1','doctor.ps1','rstudio_bridge.R')
foreach ($name in $required) {
  if (-not (Test-Path -LiteralPath (Join-Path $source $name) -PathType Leaf)) {
    throw "El clon está incompleto: falta $name. No continúes."
  }
}

Set-Location -LiteralPath $source
Write-Host "Fuente verificada: $source" -ForegroundColor Green
& .\Instalar.ps1
if ($LASTEXITCODE -ne 0) { throw 'Instalar.ps1 no terminó correctamente.' }
& .\doctor.ps1
if ($LASTEXITCODE -ne 0) { throw 'El diagnóstico no aprobó la instalación.' }
~~~

Si una línea muestra un error, detén el proceso. No ejecutes las líneas siguientes manualmente.


## Qué se endureció en esta rama

- El instalador prepara todo en una carpeta temporal aislada.
- El destino final solo se reemplaza después de que npm, Node y R hayan sido verificados.
- Una instalación existente se conserva como respaldo y se restaura si la promoción falla.
- El puente exige un token y una identidad de sesión entre Node y RStudio; las solicitudes sin ambos valores se rechazan.
- Se limitan a 20 los archivos de entrada, con máximo de 100 MiB por archivo y 64 KiB de código R.
- El diagnóstico valida las versiones del SDK, las rutas generadas, el estado de instalación y los paquetes R privados.

## Conectar Codex automáticamente

El instalador actualiza automáticamente:

    %USERPROFILE%\.codex\config.toml

Antes de modificarlo crea una copia de respaldo con fecha. Conserva todos los demás MCP y reemplaza únicamente el bloque [mcp_servers.r]. Si detecta más de un bloque [mcp_servers.r], se detiene sin modificar la configuración.

Al terminar la instalación, reinicia Codex Desktop para cargar el MCP. No necesitas abrir Notepad ni copiar el bloque manualmente.

El diagnóstico confirma que la configuración automática contiene exactamente un bloque [mcp_servers.r].

## Prueba visible

En una conversación nueva pide:

~~~text
Usa exclusivamente el servidor MCP llamado r.
Ejecuta mcp_r_local_health_check.
Después ejecuta rstudio_health_check.
Si RStudio está cerrado, usa rstudio_start_visible_session.
~~~

Copia un CSV a la carpeta entrada de la instalación final. Después pide:

~~~text
Usa exclusivamente el servidor MCP llamado r.
Ejecuta analizar_rstudio sobre entrada\data.csv.
Calcula las filas y la suma de la primera columna.
Guarda el resultado usando mcp_output_file("aceptacion.csv"), por ejemplo:
write.csv(resultado, mcp_output_file("aceptacion.csv"))
Devuelve el resultado completo.
~~~

La aceptación exige:

- mode: rstudio_visible
- history_verified: true
- original_integrity: verified

El comando debe aparecer en la consola visible de RStudio mediante rstudioapi::sendToConsole(code, execute=TRUE, echo=TRUE).

## Si el clon no contiene mcp-r-local

No crees manualmente una carpeta vacía. Verifica que usaste la rama:

    codex/mcp-r-local-hardening-v2

Y que el clon se hizo con:

    git clone --branch codex/mcp-r-local-hardening-v2 --depth 1 https://github.com/abcmexico/MCP.git

## Seguridad y licencia

El instalador actualiza .codex\config.toml automáticamente y conserva un respaldo junto al archivo. Las instalaciones existentes requieren RESPALDAR y se conservan como copia recuperable. Las dependencias Node están fijadas en package-lock.json; npm se ejecuta con --ignore-scripts. Si una etapa falla, no continúes pegando comandos posteriores. El proyecto upstream declara MIT; consulta UPSTREAM.md.
