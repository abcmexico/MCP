# MCP local para Next AI Draw.io

MCP para Codex que expone las herramientas del servidor oficial de Next AI Draw.io y añade diagnóstico de instalación, estado de la aplicación Desktop y protección para procesos ocultos. Codex recibe tus instrucciones en lenguaje natural; el diagrama aparece y se actualiza en un preview local del navegador.

## Flujo de trabajo en Codex

1. Pide un diagrama como lo describirías a una persona: «Crea un diagrama de flujo del proceso de compras, desde la requisición hasta la recepción, con rutas para rechazo y devolución».
2. Codex usa las herramientas `start_session`, `create_new_diagram` y `edit_diagram`. El preview local se abre en el navegador y muestra el canvas mientras el MCP trabaja.
3. Continúa en lenguaje natural: «Agrega una etapa de aprobación de Finanzas», «usa carriles por área» o «cambia la ruta de rechazo para que regrese a Compras».
4. Pide a Codex que revise la captura, consulte la selección o exporte el resultado. El MCP devuelve el enlace del preview y la ruta de cada archivo exportado.

El navegador solo muestra el canvas. Las instrucciones, cambios y decisiones siguen ocurriendo en Codex. La app Next AI Draw.io Desktop es opcional para este flujo. Puedes abrir allí un `.drawio` exportado para una revisión o edición manual; después vuelve a cargar la versión guardada con `load_diagram` si quieres continuar desde Codex.

## Herramientas disponibles

El paquete reenvía las herramientas de Next AI Draw.io, fijadas a la versión upstream `0.4.15`:

- Sesión y diagramas: `start_session`, `create_new_diagram`, `edit_diagram`, `get_diagram`, `get_selection`.
- Revisión: `screenshot_diagram`, `restore_version`, `list_saved_diagrams`.
- Archivos: `load_diagram`, `export_diagram`.
- Guías y formas: `get_drawing_guide`, `get_shape_library`.
- Páginas: `list_pages`, `add_page`, `rename_page`, `delete_page`.
- Complementarias propias: `next_ai_drawio_health_check`, `next_ai_drawio_open_desktop`, `next_ai_drawio_close_hidden_sessions`.

El diagnóstico informa si Next AI Draw.io Desktop está instalado, si hay ventanas visibles o procesos ocultos, y si el MCP upstream respondió. Un proceso oculto nunca se cierra automáticamente. `next_ai_drawio_close_hidden_sessions` devuelve primero los PID y una advertencia; solo cierra tras la autorización del usuario y nunca cierra una ventana visible.

## Requisitos

- Windows 10 u 11.
- Node.js LTS 22.19.0+ o 24.6.0+ y npm.
- Codex Desktop o Codex CLI.
- Next AI Draw.io Desktop es opcional. El preview funciona en el navegador sin ella.
- Conexión a Internet durante la instalación para descargar dependencias npm.

## Probar la rama del PR antes de fusionar

La siguiente prueba instala esta versión preliminar desde la rama del PR. Abre PowerShell y ejecuta:

```powershell
$downloads = Join-Path $env:USERPROFILE 'Downloads'
$source = Join-Path $downloads 'MCP-next-ai-drawio-prueba'
New-Item -ItemType Directory -Path $source -Force | Out-Null
Set-Location -LiteralPath $source
git clone --depth 1 --single-branch --branch codex/mcp-next-ai-drawio-local https://github.com/abcmexico/MCP.git
Set-Location -LiteralPath (Join-Path $source 'MCP\mcp-next-ai-drawio-local')
Set-ExecutionPolicy -Scope Process Bypass
.\Instalar.ps1
```

Si ya existe la carpeta de instalación, `Instalar.ps1` pedirá `RESPALDAR` antes de reemplazarla. Si encuentra el registro oficial `drawio`, pedirá `REEMPLAZAR` y guardará una copia de `config.toml`. Revisa el mensaje y responde solo si quieres continuar.

Cuando termine, ejecuta `doctor.ps1` desde la carpeta instalada y reinicia solo el servidor `next-ai-drawio` desde Codex > Configuración > Servidores MCP. En una conversación nueva:

1. Pide `Ejecuta next_ai_drawio_health_check`. Confirma que `installed`, `configured`, `runtime_ready` e `integration_active` sean verdaderos.
2. Pide un diagrama en lenguaje natural. El preview debe abrirse en el navegador y mostrar el canvas.
3. En el mismo chat, pide un cambio específico. Confirma que el preview se actualice y que Codex pueda llamar `get_diagram` o `screenshot_diagram`.
4. Pide exportar a un archivo `.drawio` con nombre nuevo; confirma que el archivo exista y ábrelo en Next AI Draw.io Desktop si quieres revisar la edición manual.
5. Si el health check reporta PID ocultos, confirma que el MCP no los cierre por sí solo. No pruebes el cierre forzado con trabajo sin guardar.

`npm run check` solo revisa la sintaxis de `server.js`; no valida la conexión real entre Codex, el preview y el navegador.

## Instalación desde GitHub

Abre PowerShell. Cada bloque es independiente; si aparece un error, detente y conserva el mensaje.

### 1. Descarga el repositorio

```powershell
$downloads = Join-Path $env:USERPROFILE 'Downloads'
$source = Join-Path $downloads 'MCP-next-ai-drawio-source'
New-Item -ItemType Directory -Path $source -Force | Out-Null
Set-Location -LiteralPath $source
git clone --depth 1 --single-branch --branch main https://github.com/abcmexico/MCP.git
Set-Location -LiteralPath (Join-Path $source 'MCP\mcp-next-ai-drawio-local')
```

Si la mejora todavía no está fusionada en `main`, descarga la rama o PR que la contiene y conserva la carpeta `mcp-next-ai-drawio-local`.

### 2. Ejecuta el instalador

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\Instalar.ps1
```

El instalador comprueba Node LTS, detecta Next AI Draw.io Desktop y distingue procesos visibles de ocultos. Si detecta un proceso oculto, pregunta antes de cerrarlo. La carpeta final es `ChatGPT\MCP\mcp-next-ai-drawio-local`. Si ya existe, solicita escribir `RESPALDAR` y crea una copia fechada antes de reemplazarla. Instala las versiones fijadas en `package-lock.json` y actualiza solo el bloque `[mcp_servers.next-ai-drawio]` de Codex, conservando los demás servidores.

El instalador no instala ni actualiza Next AI Draw.io Desktop. Configura el MCP con datos separados en `%USERPROFILE%\.next-ai-drawio-local` para no mezclar diagramas con otra instalación. Si ya existe el servidor `drawio`, pide confirmación antes de reemplazarlo y respalda `config.toml`; los ajustes `env` del registro anterior no se migran automáticamente.

### 3. Comprueba y activa

```powershell
Set-Location -LiteralPath (Join-Path $env:USERPROFILE 'OneDrive\Documentos\ChatGPT\MCP\mcp-next-ai-drawio-local')
.\doctor.ps1
```

Si la carpeta de ChatGPT está en otra ubicación, sustituye la ruta por la carpeta final que mostró el instalador. Después reinicia únicamente `next-ai-drawio` desde Codex > Configuración > Servidores MCP. En una conversación nueva pide `Ejecuta next_ai_drawio_health_check`.

## Actualización

1. Detén o reinicia solo el servidor `next-ai-drawio` desde Codex > Configuración > Servidores MCP. No cierres Codex ni la app Desktop.
2. En PowerShell, clona la nueva revisión desde el repositorio oficial y entra en el paquete:

```powershell
$downloads = Join-Path $env:USERPROFILE 'Downloads'
$source = Join-Path $downloads ("MCP-next-ai-drawio-update-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $source -Force | Out-Null
Set-Location -LiteralPath $source
git clone --depth 1 --single-branch --branch main https://github.com/abcmexico/MCP.git
Set-Location -LiteralPath (Join-Path $source 'MCP\mcp-next-ai-drawio-local')
```

3. Ejecuta el actualizador:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\actualizar.ps1
```

El actualizador confirma que el servidor MCP no esté activo, solicita confirmación, crea un respaldo de la instalación existente y de `config.toml`, instala dependencias bloqueadas y corre el diagnóstico. Los diagramas guardados en `%USERPROFILE%\.next-ai-drawio-local` se conservan.

## Seguridad y sesiones

- El servidor de preview upstream escucha en `localhost`; no lo expongas a Internet ni a la red local.
- El instalador no cierra ventanas visibles de Next AI Draw.io Desktop.
- Si aparece un proceso oculto, el instalador pregunta antes de cerrarlo. Rechazar conserva el proceso y permite seguir con la instalación del MCP.
- En ejecución, Codex debe pedir autorización antes de llamar `next_ai_drawio_close_hidden_sessions` con `confirm=true`. Cerrar a la fuerza puede perder cambios no guardados.
- Las escrituras y exportaciones del canvas requieren las confirmaciones de Codex y las herramientas upstream.
- El preview utiliza el navegador predeterminado y puede abrir una ventana independiente. Los cambios del diagrama siguen dirigiéndose desde el chat de Codex.

## Diagnóstico rápido

- `Node.js no es LTS`: instala Node.js LTS y vuelve a ejecutar `Instalar.ps1`.
- `No se detecta el servidor`: reinicia solamente `next-ai-drawio` y corre `doctor.ps1`.
- `El preview no se abre`: llama `start_session`, revisa la URL devuelta y ábrela en un navegador normal.
- `Hay un proceso oculto`: ejecuta el health check y decide si autorizas cerrar los PID mostrados.
- `Ya existe la carpeta`: usa el respaldo del instalador; no combines directorios manualmente.

## Licencias

El código original está bajo PolyForm Noncommercial 1.0.0 y la documentación original bajo CC BY-NC 4.0. La dependencia oficial `@next-ai-drawio/mcp-server` conserva su licencia Apache-2.0; consulta [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md), [LICENCIA-VIGENTE.md](LICENCIA-VIGENTE.md) y [DISCLAIMER.md](DISCLAIMER.md).

