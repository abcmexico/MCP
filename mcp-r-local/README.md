# MCP R Local

Este paquete conecta Codex Desktop con RStudio visible en Windows 10 u 11. Está tropicalizado al flujo de mcp-freecad-local y toma como referencia https://github.com/lerlerchan/rstudio-mcp-server.

## Dónde pegar cada bloque

- Los bloques marcados como PowerShell se pegan completos en una ventana nueva de PowerShell.
- Las instrucciones para analizar datos se escriben en una conversación nueva de Codex.
- No pegues las instrucciones de Codex en PowerShell ni en Notepad.
- El código R enviado por Codex se ejecuta en la consola visible de RStudio mediante rstudioapi::sendToConsole.

## Carpeta final

El instalador busca Documentos o Documents y crea:

    C:\Users\TU_USUARIO\OneDrive\Documentos\ChatGPT\MCP\mcp-r-local

Si OneDrive utiliza Documents, se usa esa variante. El clon de trabajo queda fuera de ChatGPT\MCP.

## Requisitos

- Windows 10 u 11.
- Codex Desktop.
- Git.
- Node.js LTS 22.19.0 o posterior en la rama 22, o 24.6.0 o posterior en una rama LTS, y npm.
- R y Rscript.
- RStudio.
- Quarto.
- Julia.
- Conexión a Internet durante la instalación de dependencias.

Quarto y Julia pueden estar instalados aunque sus comandos no aparezcan en `PATH`. El instalador y el diagnóstico buscan sus ejecutables en las carpetas habituales y en el Registro de Windows; cuando hay varias copias, comprueban las versiones y seleccionan la más reciente.

## Instalación desde cero

Abre una ventana nueva de PowerShell y pega el siguiente bloque completo:

~~~powershell
$ErrorActionPreference = 'Stop'

$old = 'C:\Downloads\mcp-r-source'
if (Test-Path $old) {
  Rename-Item -LiteralPath $old -NewName ('mcp-r-source-incomplete-' + (Get-Date -Format yyyyMMdd-HHmmss))
}

$work = 'C:\Downloads\mcp-r-source'
$repo = Join-Path $work 'MCP'

New-Item -ItemType Directory -Path $work -Force | Out-Null
git clone --depth 1 https://github.com/abcmexico/MCP.git $repo

$source = Join-Path $repo 'mcp-r-local'
$required = @(
  'manifest.json',
  'package.json',
  'package-lock.json',
  'server.js',
  'environment-version-utils.js',
  'cleanup-older-versions.ps1',
  'tests\static-check.mjs',
  'tests\environment-version-utils.test.mjs',
  'Instalar.ps1',
  'doctor.ps1',
  'rstudio_bridge.R',
  'validar-inspector.ps1',
  'validar-lock.mjs',
  'fixtures\datos_validacion.csv'
)

foreach ($name in $required) {
  if (-not (Test-Path -LiteralPath (Join-Path $source $name) -PathType Leaf)) {
    throw "El clon está incompleto: falta $name"
  }
}

Set-Location -LiteralPath $source
Write-Host "Fuente verificada: $source" -ForegroundColor Green

$chatgptOptions = @(
  (Join-Path $env:USERPROFILE 'OneDrive\Documentos\ChatGPT'),
  (Join-Path $env:USERPROFILE 'OneDrive\Documents\ChatGPT'),
  (Join-Path $env:USERPROFILE 'Documents\ChatGPT')
)
$chatgptRoot = $chatgptOptions | Where-Object { Test-Path -LiteralPath $_ -PathType Container } | Select-Object -First 1
if (-not $chatgptRoot) {
  $chatgptRoot = $chatgptOptions[0]
}
$finalTarget = Join-Path $chatgptRoot 'MCP\mcp-r-local'

$installOk = $false
try {
  & .\Instalar.ps1
  if (-not $finalTarget -or -not (Test-Path -LiteralPath (Join-Path $finalTarget 'runtime\install-state.json') -PathType Leaf)) {
    throw 'El instalador no confirmo una instalacion final correcta.'
  }
  $installOk = $true
} catch {
  Write-Host "INSTALACION DETENIDA: $($_.Exception.Message)" -ForegroundColor Red
}

if ($installOk) {
  $chatgptOptions = @(
    (Join-Path $env:USERPROFILE 'OneDrive\Documentos\ChatGPT'),
    (Join-Path $env:USERPROFILE 'OneDrive\Documents\ChatGPT'),
    (Join-Path $env:USERPROFILE 'Documents\ChatGPT')
  )
  $chatgptRoot = $chatgptOptions | Where-Object { Test-Path -LiteralPath $_ -PathType Container } | Select-Object -First 1
  if (-not $chatgptRoot) {
    Write-Host 'INSTALACION DETENIDA: no se encontro la carpeta ChatGPT.' -ForegroundColor Red
  } else {
    $final = Join-Path $chatgptRoot 'MCP\mcp-r-local'
    if (Test-Path -LiteralPath $final -PathType Container) {
      Set-Location -LiteralPath $final
      Write-Host "Instalacion final: $((Get-Location).Path)" -ForegroundColor Green
      & .\doctor.ps1
      if ($LASTEXITCODE -ne 0) {
        Write-Host 'DIAGNOSTICO FALLIDO: conserva este mensaje y detente.' -ForegroundColor Red
      }
    } else {
      Write-Host "INSTALACION DETENIDA: no se encontro el destino final $final" -ForegroundColor Red
    }
  }
} else {
  Write-Host 'No ejecutes los pasos de destino ni doctor.ps1. Corrige el error anterior y vuelve a empezar.' -ForegroundColor Yellow
}
~~~

Si una línea muestra un error, detén el proceso y no ejecutes las líneas siguientes manualmente. El diagnóstico se ejecuta desde la carpeta final, no desde la carpeta de clon.

Si ya existe la instalación final, el instalador ofrece dos rutas:

- RESPALDAR: conserva la instalación anterior y la reemplaza después de validar la nueva.
- NO: solicita escribir CONTINUAR-SIN-RESPALDO y continúa bajo responsabilidad del usuario. En este modo no existe recuperación automática de la instalación anterior.

La nueva versión se prepara en una carpeta aislada y solo se promueve después de completar las validaciones. El respaldo de config.toml de Codex se conserva de todos modos.

## Configuración automática de Codex

Instalar.ps1 actualiza automáticamente:

    %USERPROFILE%\.codex\config.toml

El instalador:

1. Crea un respaldo de config.toml.
2. Conserva todos los demás MCP.
3. Inserta o reemplaza únicamente [mcp_servers.r].
4. Se detiene sin modificar el archivo si encuentra bloques duplicados.
5. Informa la ruta del respaldo y muestra el bloque que compara la versión activa con la instalada y solicita confirmación antes de reiniciar solo r desde Codex.

No necesitas abrir Notepad ni copiar manualmente el bloque.

### Activar la instalación o reinstalación

Al terminar, PowerShell muestra la versión instalada y un bloque para pegar en Codex. El instalador también señala si encontró procesos anteriores de mcp-r-local. No los termina.

Pega ese bloque en Codex. El agente comprobará la versión que tiene cargada y la versión instalada. Si difieren, te dirá ambas y preguntará si autorizas cerrar la instancia anterior e iniciar la nueva. Solo después de tu sí debe reiniciar **r** desde **Configuración > Servidores MCP > Restart**. Esa acción de Codex termina el proceso viejo e inicia la revisión instalada. No uses Stop-Process ni cierres toda la aplicación.

Después, vuelve a ejecutar `mcp_r_local_capabilities` y confirma que `package_version` coincide con la versión que mostró PowerShell y que `activation_required` sea `false`. Si el servidor todavía informa una versión anterior, no ejecutes el diagnóstico de versiones ni análisis. Pide autorización para reiniciar **solo el servidor MCP r** desde **Codex > Configuración > Servidores MCP > Restart**; no cierres Codex ni RStudio. Si el servidor anterior no informa la versión instalada, compárala con la versión exacta que imprimió PowerShell. Continúa solo después de comprobar que la versión cargada coincide con la instalada.

### Si hay varias versiones instaladas

El chequeo mostrará todas las versiones y sus rutas para R, RStudio, Quarto y Julia. Para cada programa distinguirá la versión más reciente instalada de la que el sistema o una sesión abierta usa actualmente.

La sesión administrada de RStudio se abre con la versión más reciente de R. Quarto recibe explícitamente la ruta del R más reciente y de la Julia más reciente. El MCP comprueba la versión que respondió desde la consola de RStudio; si una ventana abierta usa otra versión, no ejecuta el análisis. Primero pregunta si autorizas solicitar el cierre normal de esa sesión y abrir una nueva. Guarda tu trabajo antes de confirmar. Codex permanece abierto.

Si existen versiones anteriores, el agente debe mostrar **una sola lista** para R, RStudio, Quarto y Julia, y preguntarte cuáles retirar. La recomendación es dejar solo la más reciente. La lista señala qué desinstaladores oficiales pudo verificar.

Cuando una actualización de componentes termina y se comprueba, `r_environment_update_status` vuelve a inventariar las versiones y presenta una sola lista de versiones antiguas de R, RStudio, Quarto y Julia. Revisa la versión nueva que se conservará y confirma qué versiones quieres retirar. El MCP abre una ventana visible de PowerShell y ejecuta primero los desinstaladores oficiales verificados, uno por uno. No cierra aplicaciones: si una versión está activa, detiene el retiro y te pide guardar el trabajo y cerrar la aplicación normalmente.

Si no hay un desinstalador verificable, el MCP solo ofrece borrar una carpeta cuando confirma que contiene exclusivamente una versión antigua, que la versión nueva está en otra carpeta y que ambas responden con las versiones esperadas. Esa opción pide una segunda confirmación escrita dentro de PowerShell, mostrando la ruta exacta. Si las instalaciones comparten carpeta o la ruta no se puede demostrar, se detiene. El estado final puede ser `complete`, `failed` o `cancelled`; no informes que terminó hasta consultar `r_environment_cleanup_status`.

### Prueba de activación y versiones múltiples

Después de una instalación o actualización, pega en Codex el bloque de activación que imprimió PowerShell. El agente debe ejecutar primero `mcp_r_local_capabilities`. Si la versión cargada no coincide con la instalada, debe detener los demás chequeos, decirte ambas versiones y preguntar si autorizas reiniciar solo el servidor `r`. Tras tu sí, reiniciará `r` desde la configuración de servidores MCP y comprobará que `package_version` coincida y `activation_required` sea `false`. No es necesario cerrar la aplicación Codex ni RStudio para recargar el servidor MCP.

Después, `r_environment_health_check` debe listar todas las versiones detectadas de los cuatro componentes. Por ejemplo, si R 4.6.1 sigue en PATH y R 4.6.2 está instalada en `C:\Program Files\R\R-4.6.2`, debe mostrar ambas, seleccionar 4.6.2 para la sesión administrada y decirte que PATH sigue resolviendo 4.6.1. Si también encuentra versiones anteriores de RStudio, Quarto o Julia, las incluye en la misma pregunta antes de retirar cualquiera.

Para probar el retiro, pide en Codex:

~~~text
Usa exclusivamente el servidor MCP llamado r.
Ejecuta r_environment_health_check y muéstrame todas las versiones de R, RStudio, Quarto y Julia.
Marca la versión más reciente de cada programa como la que se usará.
Si hay versiones anteriores, muéstralas juntas, indica cuáles tienen desinstalador oficial verificado y pregúntame cuáles quiero retirar. No retires nada todavía.
~~~

Después de revisar la lista, confirma explícitamente los programas y versiones que quieres retirar. El MCP ejecutará `r_environment_cleanup` con los identificadores elegidos y comprobará `r_environment_cleanup_status` hasta que indique `complete=true` o `failed=true`.

### Retirar una versión antigua que aún queda en el equipo (PowerShell)

Usa estas instrucciones solo cuando **Aplicaciones de Windows ya no muestre la versión antigua**, pero el diagnóstico del MCP todavía encuentre sus archivos. Si Windows sí la muestra, usa primero **Configuración > Aplicaciones > Aplicaciones instaladas** o la herramienta de limpieza del MCP cuando informe que el desinstalador oficial está verificado.

Antes de empezar:

1. Anota las rutas y versiones antiguas y nuevas que mostró `r_environment_health_check`.
2. Comprueba que la versión nueva responde con su número correcto.
3. Guarda tu trabajo y cierra RStudio, R y Julia. El script se detiene si encuentra esos programas abiertos; no los cierra.
4. Cambia los números de ejemplo por los de tu equipo. Los ejemplos usan las ubicaciones normales de Windows; si las rutas no coinciden, cambia `$raizR` o `$raizJulia` para que señalen la carpeta común de esas versiones. Si no puedes identificarla, detente y pide ayuda.
5. Ejecuta solo el bloque del programa que vas a limpiar.

#### Retirar una versión antigua de R

Este bloque abre primero el desinstalador que viene con la versión antigua de R. Si falta, permite borrar **solo** la carpeta de esa versión después de pedir una confirmación escrita. La [FAQ oficial de R para Windows](https://cran.r-project.org/bin/windows/base/rw-FAQ.html) indica usar `unins000.exe` si R no aparece en la lista de aplicaciones y contempla borrar la carpeta de instalación como último recurso.

~~~powershell
$ErrorActionPreference = 'Stop'
$versionAntigua = '4.6.1'
$versionNueva = '4.6.2'
$raizR = Join-Path $env:ProgramFiles 'R'

if ($versionAntigua -notmatch '^\d+\.\d+\.\d+$' -or $versionNueva -notmatch '^\d+\.\d+\.\d+$') {
  throw 'Escribe las versiones con el formato 4.6.1.'
}
if ([version]$versionAntigua -ge [version]$versionNueva) {
  throw 'La versión que se conservará debe ser más reciente.'
}

$rAntiguo = Join-Path $raizR "R-$versionAntigua"
$rNuevo = Join-Path $raizR "R-$versionNueva"
if (-not (Test-Path -LiteralPath $rNuevo -PathType Container)) {
  throw "No encontré la carpeta de R nuevo: $rNuevo"
}
if (-not (Test-Path -LiteralPath $rAntiguo -PathType Container)) {
  throw "No encontré la carpeta de R antiguo: $rAntiguo"
}

$rscriptNuevo = @((Join-Path $rNuevo 'bin\x64\Rscript.exe'), (Join-Path $rNuevo 'bin\Rscript.exe')) |
  Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
$rscriptAntiguo = @((Join-Path $rAntiguo 'bin\x64\Rscript.exe'), (Join-Path $rAntiguo 'bin\Rscript.exe')) |
  Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
if (-not $rscriptNuevo -or -not $rscriptAntiguo) {
  throw 'No encontré Rscript en una de las carpetas. Revisa las rutas; no se hizo ningún cambio.'
}

$salidaNueva = (& $rscriptNuevo --version 2>&1 | Out-String)
if ($LASTEXITCODE -ne 0 -or $salidaNueva -notmatch [regex]::Escape($versionNueva)) {
  throw "R nuevo no pasó la comprobación. No se hizo ningún cambio. Salida: $salidaNueva"
}
$salidaAntigua = (& $rscriptAntiguo --version 2>&1 | Out-String)
if ($LASTEXITCODE -ne 0 -or $salidaAntigua -notmatch [regex]::Escape($versionAntigua)) {
  throw "La carpeta antigua no coincide con R $versionAntigua. No se hizo ningún cambio. Salida: $salidaAntigua"
}

$procesosR = @(Get-Process -Name 'Rgui','Rterm','R','Rscript','rsession','rstudio' -ErrorAction SilentlyContinue)
if ($procesosR.Count -gt 0) {
  throw 'Cierra R y RStudio normalmente y vuelve a intentarlo. El script no cierra procesos.'
}

$desinstalador = Join-Path $rAntiguo 'unins000.exe'
if (Test-Path -LiteralPath $desinstalador -PathType Leaf) {
  Write-Host "Se abrirá el desinstalador de R $versionAntigua. Sigue sus indicaciones."
  Start-Process -FilePath $desinstalador -Wait
} else {
  Write-Warning 'No existe unins000.exe. El siguiente paso borrará solo la carpeta antigua de R.'
  $confirmacion = Read-Host "Para borrar únicamente R $versionAntigua, escribe BORRAR R-$versionAntigua"
  if ($confirmacion -cne "BORRAR R-$versionAntigua") {
    throw 'Confirmación no coincidente. No se borró nada.'
  }

  $rutaEsperada = [IO.Path]::GetFullPath((Join-Path $raizR "R-$versionAntigua")).TrimEnd('\')
  $rutaReal = (Resolve-Path -LiteralPath $rAntiguo).Path.TrimEnd('\')
  $raizReal = [IO.Path]::GetFullPath($raizR).TrimEnd('\')
  if ($rutaReal -ine $rutaEsperada -or [IO.Path]::GetDirectoryName($rutaReal) -ine $raizReal -or
      (Split-Path -Leaf $rutaReal) -ine "R-$versionAntigua") {
    throw 'La ruta no coincide exactamente con la carpeta de R antigua. No se borró nada.'
  }
  Remove-Item -LiteralPath $rutaReal -Recurse -Force
}

if (Test-Path -LiteralPath $rscriptAntiguo) {
  throw "R antiguo todavía existe. Detente y revisa el resultado: $rAntiguo"
}
& $rscriptNuevo --version
Write-Host "Retiro verificado. R $versionNueva permanece instalado." -ForegroundColor Green
~~~

El desinstalador de R conserva la biblioteca personal de paquetes. El bloque de último recurso elimina solo `R-<versión antigua>` dentro de la carpeta `R`; no borres la biblioteca `C:\Users\<usuario>\AppData\Local\R\win-library`.

#### Retirar una versión antigua de Julia

Usa este bloque solo si Julia ya no aparece en **Configuración > Aplicaciones**. Verifica la versión nueva, comprueba que la antigua no está abierta y borra solo la carpeta `Julia-<versión>` seleccionada. La [guía oficial de Julia para Windows](https://julialang.org/downloads/platform/) recomienda el desinstalador de Windows; sus binarios oficiales están organizados en una carpeta propia.

~~~powershell
$ErrorActionPreference = 'Stop'
$versionAntigua = '1.13.1'
$versionNueva = '1.13.4'
$raizJulia = Join-Path $env:LOCALAPPDATA 'Programs'

if ($versionAntigua -notmatch '^\d+\.\d+\.\d+$' -or $versionNueva -notmatch '^\d+\.\d+\.\d+$') {
  throw 'Escribe las versiones con el formato 1.13.1.'
}
if ([version]$versionAntigua -ge [version]$versionNueva) {
  throw 'La versión que se conservará debe ser más reciente.'
}

$juliaAntigua = Join-Path $raizJulia "Julia-$versionAntigua"
$juliaNueva = Join-Path $raizJulia "Julia-$versionNueva"
$exeAntiguo = Join-Path $juliaAntigua 'bin\julia.exe'
$exeNuevo = Join-Path $juliaNueva 'bin\julia.exe'
if (-not (Test-Path -LiteralPath $exeNuevo -PathType Leaf)) {
  throw "No encontré la versión nueva en $exeNuevo. No se hizo ningún cambio."
}
if (-not (Test-Path -LiteralPath $exeAntiguo -PathType Leaf)) {
  throw "No encontré la versión antigua en $exeAntiguo. No se hizo ningún cambio."
}

$salidaNueva = (& $exeNuevo --version 2>&1 | Out-String)
if ($LASTEXITCODE -ne 0 -or $salidaNueva -notmatch [regex]::Escape($versionNueva)) {
  throw "Julia nueva no pasó la comprobación. No se hizo ningún cambio. Salida: $salidaNueva"
}
$salidaAntigua = (& $exeAntiguo --version 2>&1 | Out-String)
if ($LASTEXITCODE -ne 0 -or $salidaAntigua -notmatch [regex]::Escape($versionAntigua)) {
  throw "La carpeta antigua no coincide con Julia $versionAntigua. No se hizo ningún cambio. Salida: $salidaAntigua"
}
if (@(Get-Process -Name 'julia' -ErrorAction SilentlyContinue).Count -gt 0) {
  throw 'Cierra las ventanas de Julia normalmente y vuelve a intentarlo. El script no cierra procesos.'
}

$confirmacion = Read-Host "Para borrar únicamente Julia $versionAntigua, escribe BORRAR Julia-$versionAntigua"
if ($confirmacion -cne "BORRAR Julia-$versionAntigua") {
  throw 'Confirmación no coincidente. No se borró nada.'
}

$rutaEsperada = [IO.Path]::GetFullPath((Join-Path $raizJulia "Julia-$versionAntigua")).TrimEnd('\')
$rutaReal = (Resolve-Path -LiteralPath $juliaAntigua).Path.TrimEnd('\')
$raizReal = [IO.Path]::GetFullPath($raizJulia).TrimEnd('\')
if ($rutaReal -ine $rutaEsperada -or [IO.Path]::GetDirectoryName($rutaReal) -ine $raizReal -or
    (Split-Path -Leaf $rutaReal) -ine "Julia-$versionAntigua") {
  throw 'La ruta no coincide exactamente con la carpeta de Julia antigua. No se borró nada.'
}

Remove-Item -LiteralPath $rutaReal -Recurse -Force
if (Test-Path -LiteralPath $exeAntiguo) {
  throw "Julia antigua todavía existe. Detente y revisa el resultado: $juliaAntigua"
}
& $exeNuevo --version
Write-Host "Retiro verificado. Julia $versionNueva permanece instalado." -ForegroundColor Green
~~~

No borres `$env:USERPROFILE\.julia`: allí pueden estar tus paquetes, preferencias e historial. Después de borrar una carpeta antigua, si `julia` aún apunta a esa ruta, abre **Editar las variables de entorno de tu cuenta > Path** y quita solo la entrada `...\Julia-<versión antigua>\bin`; conserva la entrada de la versión nueva. Abre una nueva PowerShell y comprueba con `where.exe julia` y `julia --version`.

### Retirar una versión antigua de RStudio

Primero intenta retirarla desde **Configuración > Aplicaciones > Aplicaciones instaladas**. Usa el bloque siguiente solo si Windows ya no muestra la versión antigua y el diagnóstico del MCP muestra dos carpetas separadas que incluyen la versión en su nombre. Sustituye las cuatro rutas y versiones por las que informó el diagnóstico. Si las carpetas se llaman solo `RStudio`, comparte la ruta con la versión nueva o no coinciden con el formato versionado, detente y usa el desinstalador oficial; borrar esa carpeta podría retirar ambas versiones.

~~~powershell
$ErrorActionPreference = 'Stop'
$versionAntigua = '2026.09.0+174'
$versionNueva = '2026.11.1+204'
$carpetaAntigua = 'C:\Program Files\RStudio-2026.09.0+174'
$carpetaNueva = 'C:\Program Files\RStudio-2026.11.1+204'

function Get-RStudioExecutable([string]$root) {
  $candidates = @(
    (Join-Path $root 'RStudio.exe'),
    (Join-Path $root 'bin\rstudio.exe'),
    (Join-Path $root 'resources\app\bin\rstudio.exe')
  )
  return $candidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
}
function Get-RStudioVersion([string]$exe) {
  $raw = [string](Get-Item -LiteralPath $exe).VersionInfo.ProductVersion
  $match = [regex]::Match($raw, '\d+(?:\.\d+){1,3}\+\d+')
  if (-not $match.Success) { throw "No pude verificar ProductVersion en $exe" }
  return $match.Value
}
if ($versionAntigua -notmatch '^\d{4}\.\d{2}\.\d+\+\d+$' -or $versionNueva -notmatch '^\d{4}\.\d{2}\.\d+\+\d+$') {
  throw 'Escribe ambas versiones de RStudio tal como las mostró el diagnóstico.'
}
$vieja = [IO.Path]::GetFullPath($carpetaAntigua).TrimEnd('\')
$nueva = [IO.Path]::GetFullPath($carpetaNueva).TrimEnd('\')
if ($vieja -ieq $nueva -or $vieja.StartsWith($nueva + '\', [StringComparison]::OrdinalIgnoreCase) -or $nueva.StartsWith($vieja + '\', [StringComparison]::OrdinalIgnoreCase)) {
  throw 'Las carpetas antigua y nueva se comparten o se contienen. No se borró nada.'
}
$patronAntiguo = '^(?:RStudio|Posit Desktop)[-_ ]' + [regex]::Escape($versionAntigua) + '$'
$patronNuevo = '^(?:RStudio|Posit Desktop)[-_ ]' + [regex]::Escape($versionNueva) + '$'
if ((Split-Path -Leaf $vieja) -notmatch $patronAntiguo -or (Split-Path -Leaf $nueva) -notmatch $patronNuevo) {
  throw 'Las rutas no son carpetas aisladas con el número de versión en el nombre. Usa el desinstalador oficial.'
}
$exeViejo = Get-RStudioExecutable $vieja
$exeNuevo = Get-RStudioExecutable $nueva
if (-not $exeViejo -or -not $exeNuevo) { throw 'No encontré RStudio.exe en ambas carpetas.' }
if ((Get-RStudioVersion $exeViejo) -ne $versionAntigua) { throw 'La carpeta antigua no coincide con la versión indicada.' }
if ((Get-RStudioVersion $exeNuevo) -ne $versionNueva) { throw 'La versión nueva no pasó la comprobación.' }
if (@(Get-Process -Name 'rstudio' -ErrorAction SilentlyContinue).Count -gt 0) {
  throw 'Cierra RStudio normalmente y vuelve a intentarlo. Este bloque no cierra procesos.'
}
foreach ($root in @($vieja, $nueva)) {
  $item = Get-Item -LiteralPath $root -Force
  if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw "La ruta es un enlace: $root" }
}
$confirmacion = Read-Host "Se borrará solo $vieja. Para confirmar, escribe BORRAR RSTUDIO $versionAntigua"
if ($confirmacion -cne "BORRAR RSTUDIO $versionAntigua") { throw 'No coincidió la confirmación. No se borró nada.' }
if (@(Get-Process -Name 'rstudio' -ErrorAction SilentlyContinue).Count -gt 0) { throw 'RStudio se abrió durante la confirmación. No se borró nada.' }
if ((Get-RStudioVersion $exeNuevo) -ne $versionNueva) { throw 'La versión nueva cambió durante la confirmación.' }
Remove-Item -LiteralPath $vieja -Recurse -Force
if (Test-Path -LiteralPath $vieja) { throw "La carpeta antigua sigue presente: $vieja" }
if ((Get-RStudioVersion $exeNuevo) -ne $versionNueva) { throw 'La versión nueva dejó de responder. Detente y revisa.' }
Write-Host "Retiro verificado. RStudio $versionNueva permanece instalado." -ForegroundColor Green
~~~

El número de versión debe aparecer en el nombre de **ambas** carpetas. Si el instalador oficial puso las dos versiones en una carpeta común `RStudio`, no la borres: usa **Aplicaciones de Windows** o el desinstalador que verificó el MCP. Consulta la [guía oficial de instalación de Posit](https://docs.posit.co/ide/desktop-pro/getting_started/installation.html).

### Retirar una versión antigua de Quarto

Primero usa **Configuración > Aplicaciones > Aplicaciones instaladas**. Usa el bloque solo cuando la versión antigua ya no aparezca ahí y tengas carpetas versionadas separadas, por ejemplo `Quarto-1.10.19` y `Quarto-1.11.9`. Sustituye rutas y versiones con las que informó el diagnóstico. Una carpeta compartida llamada solo `Quarto` no se puede borrar como versión antigua.

~~~powershell
$ErrorActionPreference = 'Stop'
$versionAntigua = '1.10.19'
$versionNueva = '1.11.9'
$carpetaAntigua = 'C:\Program Files\Quarto-1.10.19'
$carpetaNueva = 'C:\Program Files\Quarto-1.11.9'

function Get-QuartoExecutable([string]$root) {
  $candidates = @((Join-Path $root 'bin\quarto.exe'), (Join-Path $root 'quarto.exe'))
  return $candidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
}
function Get-QuartoVersion([string]$exe) {
  $raw = (& $exe --version 2>&1 | Out-String)
  if ($LASTEXITCODE -ne 0) { throw "Quarto no respondió: $exe" }
  $match = [regex]::Match($raw, '\d+(?:\.\d+){1,3}')
  if (-not $match.Success) { throw "No pude leer la versión de $exe" }
  return $match.Value
}
if ($versionAntigua -notmatch '^\d+(?:\.\d+){1,3}$' -or $versionNueva -notmatch '^\d+(?:\.\d+){1,3}$') {
  throw 'Escribe las versiones de Quarto con el formato 1.11.9.'
}
$vieja = [IO.Path]::GetFullPath($carpetaAntigua).TrimEnd('\')
$nueva = [IO.Path]::GetFullPath($carpetaNueva).TrimEnd('\')
if ((Split-Path -Leaf $vieja) -ine "Quarto-$versionAntigua" -or (Split-Path -Leaf $nueva) -ine "Quarto-$versionNueva") {
  throw 'Las carpetas no se llaman exactamente Quarto-<versión>. Usa el desinstalador oficial.'
}
if ($vieja -ieq $nueva -or $vieja.StartsWith($nueva + '\', [StringComparison]::OrdinalIgnoreCase) -or $nueva.StartsWith($vieja + '\', [StringComparison]::OrdinalIgnoreCase)) {
  throw 'Las carpetas antigua y nueva se comparten o se contienen. No se borró nada.'
}
$exeViejo = Get-QuartoExecutable $vieja
$exeNuevo = Get-QuartoExecutable $nueva
if (-not $exeViejo -or -not $exeNuevo) { throw 'No encontré quarto.exe en ambas carpetas.' }
if ((Get-QuartoVersion $exeViejo) -ne $versionAntigua) { throw 'La carpeta antigua no coincide con la versión indicada.' }
if ((Get-QuartoVersion $exeNuevo) -ne $versionNueva) { throw 'La versión nueva no pasó la comprobación.' }
if (@(Get-Process -Name 'quarto' -ErrorAction SilentlyContinue).Count -gt 0) {
  throw 'Quarto está abierto. Cierra el proceso normalmente y vuelve a intentarlo.'
}
foreach ($root in @($vieja, $nueva)) {
  $item = Get-Item -LiteralPath $root -Force
  if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw "La ruta es un enlace: $root" }
}
$confirmacion = Read-Host "Se borrará solo $vieja. Para confirmar, escribe BORRAR QUARTO $versionAntigua"
if ($confirmacion -cne "BORRAR QUARTO $versionAntigua") { throw 'No coincidió la confirmación. No se borró nada.' }
if (@(Get-Process -Name 'quarto' -ErrorAction SilentlyContinue).Count -gt 0) { throw 'Quarto se abrió durante la confirmación. No se borró nada.' }
if ((Get-QuartoVersion $exeNuevo) -ne $versionNueva) { throw 'La versión nueva cambió durante la confirmación.' }
Remove-Item -LiteralPath $vieja -Recurse -Force
if (Test-Path -LiteralPath $vieja) { throw "La carpeta antigua sigue presente: $vieja" }
if ((Get-QuartoVersion $exeNuevo) -ne $versionNueva) { throw 'La versión nueva dejó de responder. Detente y revisa.' }
Write-Host "Retiro verificado. Quarto $versionNueva permanece instalado." -ForegroundColor Green
~~~

La [página oficial de descargas de Quarto](https://quarto.org/docs/download/) ofrece el instalador de Windows. El MCP usa el desinstalador de Windows Installer cuando su registro se puede verificar. No borres una carpeta compartida con la versión nueva.

Si el MCP o estos bloques retiran una carpeta pero Windows todavía muestra una entrada de desinstalación, el estado indicará que quedó un registro. No lo borres desde el Registro de Windows. Abre **Configuración > Aplicaciones > Aplicaciones instaladas** y revisa la entrada; comparte el mensaje de estado si no se puede quitar desde esa pantalla.

## 7. Verificacion

En PowerShell, pega este bloque completo. Busca la instalación en las ubicaciones que usa el instalador y ejecuta el diagnóstico desde la carpeta encontrada:

~~~powershell
$posibles = @(
  (Join-Path $env:USERPROFILE 'OneDrive\Documentos\ChatGPT\MCP\mcp-r-local'),
  (Join-Path $env:USERPROFILE 'OneDrive\Documents\ChatGPT\MCP\mcp-r-local'),
  (Join-Path $env:USERPROFILE 'Documents\ChatGPT\MCP\mcp-r-local')
)

$instalacion = $posibles | Where-Object {
  Test-Path -LiteralPath (Join-Path $_ 'doctor.ps1') -PathType Leaf
} | Select-Object -First 1

if ($instalacion) {
  Set-Location -LiteralPath $instalacion
  Write-Host "Instalación encontrada: $((Get-Location).Path)" -ForegroundColor Green
  .\doctor.ps1
} else {
  Write-Host 'No encontré la instalación de mcp-r-local en las ubicaciones habituales.' -ForegroundColor Yellow
  Write-Host 'Si aún no ejecutaste Instalar.ps1 desde la sección Instalación desde cero, vuelve a ese paso.'
}
~~~

Después, lee la salida de \`doctor.ps1\`. **No copies ni ejecutes los mensajes de ejemplo que aparecen abajo.**

> Diagnostico MCP R Local: C:\Users\TU_USUARIO\OneDrive\Documentos\ChatGPT\MCP\mcp-r-local  
> package.json y package-lock.json coinciden: SDK 1.20.2  
> Paquetes R requeridos: jsonlite, later, rstudioapi, devtools, roxygen2  
> Estado: correcto  
> La conexion de Codex fue actualizada automaticamente con [mcp_servers.r].  
> MCP Inspector: disponible. ¿Quieres que Codex lo ejecute? Si quieres hacerlo tú, usa .\validar-inspector.ps1.

La ruta y la versión del SDK pueden variar. El diagnóstico también comprueba Node.js LTS, npm, Git, Quarto, Julia, R/Rscript, RStudio, los paquetes R requeridos, las dependencias Node, la configuración de Codex y el estado de instalación. Si falta un requisito obligatorio, aparecerá `Estado: incompleto` con el elemento que falta; detente y conserva ese mensaje.

La pregunta de MCP Inspector no ejecuta nada por sí sola. Si quieres que Codex lo ejecute, confírmalo en la conversación; el agente debe esperar tu respuesta antes de iniciar la comprobación. Si prefieres ejecutarlo tú, desde la carpeta de instalación final pega:

~~~powershell
.\validar-inspector.ps1
~~~

La validación solo hace `initialize/tools/list`: no ejecuta herramientas R ni abre RStudio. Si no quieres usar Inspector, continúa con el resto del diagnóstico sin ejecutarlo.

`jsonlite`, `later`, `rstudioapi`, `devtools` y `roxygen2` son requisitos del paquete y se instalan en su biblioteca R privada. La verificación debe incluirlos; si falta alguno, aparecerá `Estado: incompleto`.

Este diagnóstico confirma archivos y configuración local. Para confirmar que RStudio responde al MCP, pide confirmación y reinicia solo el servidor r desde Codex: Configuración > Servidores MCP > Restart. Después, abre una conversación nueva y solicita:

~~~text
Usa exclusivamente el servidor MCP llamado r.
Ejecuta mcp_r_local_health_check.
Después ejecuta rstudio_health_check.
Si RStudio está cerrado, permite que el MCP inicie su proyecto visible.
~~~

Un resultado funcional debe mostrar `bridge_active: true` y RStudio visible. Si ya había una ventana visible sin el puente, abre `MCP-R-Local.Rproj` desde esa ventana o reinicia RStudio.


## Verificar versiones y actualizar

En una conversación nueva de Codex, comprueba primero qué servidor está conectado y qué herramientas publicó:

~~~text
Usa exclusivamente el servidor MCP llamado r.
Ejecuta mcp_r_local_capabilities.
Confirma que la respuesta indique server_name="r", package_name="mcp-r-local"
y que tools incluya r_environment_health_check. Muestra también package_version.
Solo si aparece esa herramienta, ejecútala y presenta una tabla con:
Componente, versión instalada, última versión estable oficial, actualización
disponible y enlace oficial de descarga/actualización.
En cada fila, usa como enlace Markdown exactamente la página oficial indicada:
R: https://cran.r-project.org/bin/windows/base/
RStudio: https://docs.posit.co/ide/user/download.html
Quarto: https://quarto.org/
Julia: https://julialang.org/downloads/
No uses official_download_url cuando apunte directamente a un archivo .exe,
.msi o .zip. Conserva estas páginas oficiales aunque la consulta de versiones
falle. Si no se detecta una versión instalada, escribe “No detectable”. Si no
se pudo consultar la versión estable oficial, escribe “No disponible”. Si
update_available es null, escribe “Desconocido”, no “No”. Para Julia, muestra además active_version, active_executable, active_source y available_installations; explica qué ruta usa Quarto. No descargues, abras
ni instales nada; solo muestra el diagnóstico y las páginas oficiales.
~~~

La respuesta de capacidades debe incluir también `mcp_r_local_update_from_github` y `mcp_r_local_update_status`. Si falta una herramienta, Codex debe decir cuál no está publicada por el servidor activo y no afirmar que comprobó versiones ni que no hay sesiones R. La ausencia de una herramienta no demuestra que RStudio esté cerrado o que no existan sesiones. Si una consulta oficial falla, el MCP mostrará `official_version_check_status: incomplete`, el detalle técnico del error y `update_available: null`; eso significa desconocido, no que el componente esté actualizado. No declares que no hay actualizaciones cuando `latest_stable` sea `null`.

Si falta alguna herramienta, valida la copia instalada desde PowerShell ejecutando de nuevo `Set-Location` a la carpeta final y `.\doctor.ps1` como en el paso 7. El diagnóstico debe confirmar que `config.toml` apunta al `server.js` dentro de esa misma carpeta y que el contrato estático incluye las herramientas. Si indica otra ruta, hay varias copias configuradas: conserva la ruta que muestre el diagnóstico y corrige la configuración antes de volver a consultar el MCP. Si el diagnóstico pasa pero Codex sigue sin listar la herramienta, el código local y la definición de herramientas cargada por Codex no coinciden; comparte el nombre de la herramienta ausente y la ruta comprobada para diagnosticar la conexión MCP. No uses otro servidor R para sustituirla.


El actualizador del MCP sigue disponible por separado: úsalo solo si la persona pide expresamente que Codex realice la actualización.

### Actualizar un componente desde Codex (opcional)

Primero pide al agente que compruebe las versiones. No abrirá ningún instalador hasta que confirmes.

#### R

En Codex, escribe:

~~~text
Usa exclusivamente el servidor MCP llamado r.
Comprueba la versión instalada y la última versión estable oficial de R.
Dime si hay una actualización. Si la hay, explícame si el MCP puede verificar
el instalador oficial y pregúntame antes de abrirlo. No abras nada todavía.
~~~

#### RStudio

~~~text
Usa exclusivamente el servidor MCP llamado r.
Comprueba la versión instalada y la última versión estable oficial de RStudio.
Dime si hay una actualización. Si la hay, explícame si el MCP puede verificar
el instalador oficial y pregúntame antes de abrirlo. No abras nada todavía.
~~~

#### Quarto

~~~text
Usa exclusivamente el servidor MCP llamado r.
Comprueba la versión instalada y la última versión estable oficial de Quarto.
Dime si hay una actualización y pregúntame antes de abrir el instalador oficial.
No abras nada todavía.
~~~

#### Julia

~~~text
Usa exclusivamente el servidor MCP llamado r.
Comprueba la versión instalada y la última versión estable oficial de Julia.
Dime si hay una actualización. Si la hay, explícame si el MCP puede verificar
el instalador oficial y pregúntame antes de abrirlo. No abras nada todavía.
~~~

Si el agente confirma que puede verificar el instalador y te pide autorización, responde **“Confirmo la actualización de [componente]”**. El MCP descargará el instalador oficial, comprobará su SHA-256 y abrirá el asistente. Sigue sus instrucciones. Después, el agente comprobará que quedó instalada la versión esperada.

**Nota sobre R y RStudio:** la fuente oficial que consulta actualmente el MCP no proporciona una huella SHA-256 que este pueda verificar. Por seguridad, el MCP no abrirá esos instaladores automáticamente. Si los seleccionas, explicará esta limitación y te indicará que los actualices desde [CRAN](https://cran.r-project.org/bin/windows/base/) o [Posit](https://docs.posit.co/ide/user/download.html). Quarto y Julia sí pueden instalarse cuando sus fuentes oficiales entregan una huella válida.

### Consultar enlaces para varios componentes

Para comparar las opciones y actualizar por tu cuenta desde los sitios oficiales, pega este texto en Codex:

~~~text
Usa exclusivamente el servidor MCP llamado r.
Ejecuta r_environment_health_check para R, RStudio, Quarto y Julia.
Presenta una tabla con estas columnas:
Componente, versión instalada, última versión estable oficial,
actualización disponible y enlace oficial de descarga/actualización.
En la columna de enlaces, usa siempre estas páginas oficiales como enlaces
Markdown; no uses official_download_url si apunta directamente a un instalador:
R: https://cran.r-project.org/bin/windows/base/
RStudio: https://docs.posit.co/ide/user/download.html
Quarto: https://quarto.org/
Julia: https://julialang.org/downloads/
Incluye la página oficial aunque falle la consulta de versiones.
Si no se detecta una versión instalada, escribe “No detectable”.
Si no se pudo consultar la última versión estable, escribe “No disponible”.
Si update_available es null, escribe “Desconocido”, no “No”.
No llames r_environment_update ni a ninguna herramienta de instalación.
No descargues, abras ni instales nada y no me pidas confirmación para instalar.
Limítate a mostrar la tabla y explicar cualquier comprobación incompleta.
~~~

Cada enlace abre una página oficial estable con las opciones vigentes; la tabla no enlaza directamente a instaladores. En la página de Quarto, elige Get Started para llegar a las instrucciones de instalación. La comprobación no inicia instalaciones. El agente puede seguir ofreciendo la herramienta de actualización del MCP en un pedido aparte, si se lo solicitas expresamente en lugar de pedir solo la tabla.


## Licencia y responsabilidad

Consulta la [licencia vigente](LICENCIA-VIGENTE.md): CC BY-NC 4.0 es el estándar para los aportes originales de Ernesto MC Flores. Los permisos [MIT](LICENSE) previamente otorgados y los [avisos del proyecto original](UPSTREAM.md) se conservan. El [aviso sin garantías](DISCLAIMER.md) explica qué revisar antes de usar datos o resultados.

## Actualizar mcp-r-local desde GitHub

Esta sección actualiza el paquete MCP desde el repositorio; no actualiza R, RStudio, Quarto ni Julia. Las actualizaciones de esos componentes se solicitan por separado mediante r_environment_update.

 En una conversación de Codex escribe el bloque siguiente. No lo pegues en PowerShell:

~~~text
Usa exclusivamente el servidor MCP llamado r, correspondiente a mcp-r-local instalado en ChatGPT/MCP/mcp-r-local. No uses otro servidor R.

Primero confirma que mcp_r_local_health_check identifica la instalación local en esa carpeta. Antes de cambiar archivos, explícame que la actualización descargará main de https://github.com/abcmexico/MCP, conservará entrada y salidas, creará un respaldo si lo elijo y abrirá una ventana PowerShell visible. Pregúntame si autorizo iniciar.

Solo después de mi respuesta afirmativa, ejecuta mcp_r_local_update_from_github con repository_url="https://github.com/abcmexico/MCP" y confirm=true. Si la herramienta indica que RStudio está abierto, detente y pídeme cerrarlo; no cierres procesos.

Anota el job_id que devuelva la herramienta. Consulta mcp_r_local_update_status con ese job_id hasta que stage sea completed, failed o cancelled. No afirmes que terminó si no recibes completed. Si se abre PowerShell, indícame que elija RESPALDAR o, si decido asumir el riesgo, NO y luego CONTINUAR-SIN-RESPALDO.

Cuando el estado sea completed, informa la versión instalada, el respaldo, loaded_package_version e installed_package_version. Si activation_required es true, pregúntame: «¿Confirmas que Codex termine el proceso actual del MCP r e inicie el actualizado?». No cierres ni reinicies el proceso antes de mi respuesta. Si confirmo, reinicia únicamente r desde Configuración > Servidores MCP > Restart. Si no puedes controlar esa interfaz, indícame que haga ese clic; no uses PowerShell/Stop-Process ni cierres toda la aplicación. Luego, en una conversación nueva, ejecuta mcp_r_local_capabilities y confirma package_version; después ejecuta mcp_r_local_health_check y rstudio_health_check.

Si el estado termina en `failed` o `cancelled`, informa también `source_version`, `installed_package_version`, `backup_created`, `backup_path` e `install_promoted`. No declares el cambio completado ni repitas la actualización automáticamente. Si `install_promoted` es `false`, la instalación final no fue reemplazada. Si es `true`, conserva el respaldo y usa el mensaje del diagnóstico para decidir el siguiente paso.
~~~

La ventana PowerShell permanece visible para mostrar el progreso y permitir la decisión del respaldo. Codex puede permanecer abierto durante la descarga e instalación. Cierra RStudio antes de iniciar. Al concluir, el estado informa la versión cargada y la instalada, además de la ruta del respaldo; el proceso MCP anterior sigue activo hasta que confirmes que Codex lo termine y cargue la revisión nueva mediante Configuración > Servidores MCP > Restart en r. El actualizador conserva la misma carpeta final y los archivos de entrada y salida; instala de nuevo el CSV estándar desde GitHub.

Para obtener esta herramienta en una instalación que todavía no la incluye, usa primero el procedimiento manual de [actualización desde GitHub](docs/actualizacion-desde-github.md). Después de instalar esta revisión, Codex podrá actualizar las siguientes revisiones con la herramienta.

## Usar el CSV estandar de validacion

El instalador incluye el mismo archivo `datos_validacion.csv` para todos los usuarios y lo deja en:

    C:\Users\TU_USUARIO\OneDrive\Documentos\ChatGPT\MCP\mcp-r-local\entrada\datos_validacion.csv

No busques ni copies otro CSV. Este archivo contiene cinco registros y la columna `ventas` suma 1000. El instalador vuelve a colocar esta copia estandar en la carpeta `entrada` cada vez que prepara la instalacion.

### 1. Comprueba el archivo en PowerShell

Ejecuta solo estos comandos:

~~~powershell
$csv = Join-Path "$env:USERPROFILE\OneDrive\Documentos\ChatGPT\MCP\mcp-r-local" 'entrada\datos_validacion.csv'
Test-Path -LiteralPath $csv
Import-Csv -LiteralPath $csv | Measure-Object
~~~

El primer comando debe devolver `True`; el segundo debe informar `Count : 5`. Si OneDrive usa `Documents`, sustituye esa carpeta en la ruta.

### 2. Ejecuta el analisis en Codex

En una conversacion nueva de Codex, pega estas instrucciones. Este texto va en Codex, no en PowerShell:

~~~text
Usa exclusivamente el servidor MCP llamado r.
Ejecuta analizar_rstudio con input_files=["datos_validacion.csv"] y este codigo R:

datos <- read.csv(file.path(input_dir, input_files[[1]]))
stopifnot(nrow(datos) == 5)
stopifnot(sum(datos$ventas) == 1000)
resultado <- data.frame(filas=nrow(datos), suma_ventas=sum(datos$ventas))
print(resultado)
write.csv(resultado, mcp_output_file("resultado_validacion.csv"), row.names=FALSE)

Devuelve el resultado y la ruta del archivo creado.
No informes exito si alguna comprobacion stopifnot falla.
~~~

El resultado esperado es `filas = 5` y `suma_ventas = 1000`. El archivo generado debe quedar dentro de la carpeta de salidas de la instalacion. La respuesta de Codex debe incluir `mode: rstudio_visible`, `history_verified: true` y `original_integrity: verified`.


## Capacidades R

Las instrucciones para estas operaciones se escriben en Codex:

- r_execute
- r_environment_health_check
- r_environment_update
- r_environment_update_status
- r_list_packages
- r_workspace_ls
- r_test_package
- r_document_package
- r_check_package
- r_build_package
- inspeccionar_csv

El MCP no ejecuta código R en segundo plano: el puente lo envía a la consola visible de RStudio con execute=TRUE y echo=TRUE.

## Solución de problemas

- Si falta mcp-r-local, confirma que clonaste https://github.com/abcmexico/MCP.git y que la ruta termina en mcp-r-local.
- Si falta Node.js, npm, R o RStudio, instala el requisito y vuelve a ejecutar Instalar.ps1.
- Si el diagnóstico indica bloques duplicados, corrige config.toml manualmente o restaura el respaldo creado por el instalador.
- Si RStudio está visible sin puente, abre MCP-R-Local.Rproj o reinicia RStudio; el MCP no cierra esa sesión automáticamente.
- Si falta Quarto o Julia, la instalación busca en PATH, las ubicaciones estándar y el Registro de Windows. Si el programa existe pero no aparece en esos lugares, el diagnóstico detalla el error; no copies carpetas ni edites PATH para saltarte la comprobación.
- Git debe estar en PATH porque el actualizador lo necesita para descargar el repositorio.
- Si una actualización termina en `failed`, consulta el mismo `job_id` hasta el estado terminal y conserva el `backup_path` si se creó. No vuelvas a iniciar la actualización hasta saber si `install_promoted` es `true` o `false`.
- El inventario considera instalada una versión solo si encuentra y verifica su ejecutable. Las entradas sobrantes del Registro de Windows aparecen como `unverified_registry_entries`, no como versiones instaladas. R y Julia también muestran `probe_results` con cada ruta examinada. Si una ruta antigua sigue en `available_installations`, el ejecutable aún existe y responde; comprueba esa ruta y el resultado del desinstalador antes de intentar retirarla otra vez.
- Si Quarto no aparece, la detección también consulta las ubicaciones estándar y el registro del instalador de Windows; el enlace de la tabla lleva a la página oficial de Quarto.
- Si acabas de actualizar Quarto o Julia, vuelve a ejecutar `r_environment_health_check`: el MCP comprueba también las carpetas estándar de instalación aunque la sesión de Codex conserve un `PATH` anterior.
- Para R, el diagnóstico busca todas las instalaciones en `Program Files\R`, `R_HOME`, `RSCRIPT` y `PATH`; `installed_version` y `available_installations` muestran la versión más nueva encontrada, mientras `active_version` y `active_executable` identifican la que usa el MCP. El diagnóstico no cambia esa selección activa. Si reinstalas el MCP después de instalar una versión nueva, `Instalar.ps1` elige la R más reciente que encuentre.
- Para Julia, `available_installations` lista las copias detectadas; `active_version` y `active_executable` indican la versión que Quarto resuelve mediante `QUARTO_JULIA` o `PATH`. Si no coinciden, configura `QUARTO_JULIA` con la ruta completa de la versión deseada o corrige el orden de `PATH`, y vuelve a abrir RStudio para que herede el entorno actualizado. El diagnóstico observa el entorno del proceso MCP; una sesión de RStudio ya abierta puede tener otro entorno.
- Si faltan paquetes R, ejecuta Instalar.ps1 para reconstruir la biblioteca privada del MCP.
- MCP Inspector solo se ejecuta después de que Codex pregunte y tú confirmes. También puedes ejecutarlo manualmente desde la carpeta final con `.\validar-inspector.ps1`. Si la validación falla, revisa Node.js y npx; la prueba de conexión no ejecuta herramientas R ni invalida por sí sola la instalación del MCP.
- Conserva la ventana de PowerShell y el mensaje completo de cualquier error.

## Seguridad y licencia

La instalación utiliza staging, respaldo, rollback, dependencias fijadas, límites de entrada y un token de sesión entre Node y RStudio. El proyecto upstream declara licencia MIT; consulta UPSTREAM.md.
