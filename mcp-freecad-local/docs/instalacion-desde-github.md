# Instalacion y aceptacion desde GitHub

Esta es la prueba que cuenta para aceptar el MCP. Debes obtener los archivos del repositorio publico, no de una carpeta de desarrollo.

Repositorio: <https://github.com/abcmexico/MCP>

## Camino recomendado: ZIP, sin Git

1. Abre el repositorio en GitHub.
2. Pulsa **Code** y despues **Download ZIP**.
3. Descomprime el ZIP.
4. Busca la carpeta `mcp-freecad-local`.
5. Copiala completa a:

   ```text
   C:\Users\TU_USUARIO\OneDrive\Documentos\ChatGPT\MCP\mcp-freecad-local
   ```

6. Abre esa carpeta en el Explorador de archivos.
7. Haz clic en la barra de direcciones, escribe `powershell` y presiona **Enter**.
8. Ejecuta:

   ```powershell
   Set-ExecutionPolicy -Scope Process Bypass
   .\setup.ps1
   ```

9. Responde las preguntas del instalador. Si ofrece instalar o actualizar FreeCAD, decide conscientemente; nunca se actualiza sin preguntar.
10. Copia el bloque `[mcp_servers.freecad]` que aparece al final.
11. Abre la configuracion de Codex:

    ```powershell
    notepad (Join-Path $env:USERPROFILE '.codex\config.toml')
    ```

12. Pega el bloque al final, sin borrar otros MCP. Si ya existe el mismo bloque, reemplazalo.
13. Guarda, cierra el Bloc de notas y reinicia Codex Desktop.
14. Ejecuta el diagnostico:

    ```powershell
    .\setup.ps1 -CheckOnly
    ```

## Camino alternativo: clon con Git

Abre PowerShell y ejecuta este bloque. El clon se guarda en Descargas para no mezclarlo con otros MCP:

```powershell
$fuente = Join-Path $env:USERPROFILE 'Downloads\MCP-FreeCAD-source'
git clone https://github.com/abcmexico/MCP.git $fuente
Set-Location (Join-Path $fuente 'mcp-freecad-local')
Set-ExecutionPolicy -Scope Process Bypass
.\setup.ps1
```

Despues conecta Codex siguiendo los pasos 10 a 14 del camino ZIP.

## Como saber si paso la instalacion

`setup.ps1 -CheckOnly` debe mostrar:

- FreeCAD y FreeCADCmd encontrados.
- Entorno virtual encontrado.
- `Dependencias Python: dependencias OK`.
- Complemento FreeCAD instalado.
- Configuracion del puente encontrada.

Si falta una de esas lineas, la instalacion no esta aceptada todavia.

## Lista de aceptacion funcional

- [ ] El repositorio utilizado es `abcmexico/MCP`.
- [ ] La carpeta local es `mcp-freecad-local`.
- [ ] Python fue detectado o instalado con ayuda del instalador.
- [ ] FreeCAD fue detectado o instalado con ayuda del instalador.
- [ ] El instalador pregunto antes de actualizar FreeCAD.
- [ ] `setup.ps1 -CheckOnly` no reporto dependencias incompletas.
- [ ] El bloque `[mcp_servers.freecad]` fue pegado una sola vez en Codex.
- [ ] Codex fue reiniciado y muestra el MCP.
- [ ] `freecad_health_check` confirma que FreeCAD esta disponible.
- [ ] Crear geometria pide confirmacion.
- [ ] El archivo original se conserva y se usa una copia de trabajo.
- [ ] El BOM se genera en Excel, CSV y Markdown.
- [ ] Los datos que no existen aparecen como `No especificado`.

## Primera solicitud para la aceptacion

En una conversacion nueva de Codex escribe:

> Comprueba primero la instalacion de FreeCAD. Crea un soporte en L con una placa base, una placa vertical y dos perforaciones. Trabaja en una copia para el cliente Demo y el proyecto Soporte-L, muestralo en FreeCAD y genera su BOM en Excel, CSV y Markdown.

Si falla, conserva el mensaje completo y vuelve a ejecutar `setup.ps1 -CheckOnly` antes de intentar otra cosa.

## Solucion rapida de problemas

- **No se reconoce `setup.ps1`:** PowerShell no esta en `mcp-freecad-local`.
- **Falta Python:** acepta la instalacion propuesta, abre una nueva PowerShell y repite.
- **Falta FreeCAD:** instala FreeCAD y repite `setup.ps1`.
- **Faltan dependencias:** ejecuta `setup.ps1` con Internet disponible; no continues hasta que `-CheckOnly` diga `dependencias OK`.
- **Codex no muestra el servidor:** revisa `%USERPROFILE%\.codex\config.toml`, evita duplicar el bloque y reinicia Codex.
- **El original fue modificado:** detente, no sobrescribas resultados y conserva el respaldo creado por el flujo.

