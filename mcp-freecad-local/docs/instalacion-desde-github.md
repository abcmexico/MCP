# Instalacion y aceptacion desde GitHub

Esta es la ruta de validacion del producto. Los archivos deben obtenerse del repositorio publico, no de una copia de desarrollo.

Repositorio: <https://github.com/abcmexico/MCP>

## Opcion recomendada: descargar ZIP

1. Abre el repositorio en GitHub.
2. Pulsa **Code** y despues **Download ZIP**.
3. Descomprime el archivo. Dentro de la carpeta extraida encontraras `mcp-freecad-local`.
4. Copia esa carpeta a:

   ```text
   C:\Users\TU_USUARIO\OneDrive\Documentos\ChatGPT\MCP\mcp-freecad-local
   ```

5. Abre PowerShell en la carpeta `mcp-freecad-local` copiada y ejecuta:

   ```powershell
   Set-ExecutionPolicy -Scope Process Bypass
   .\setup.ps1
   ```

6. Cuando el instalador muestre el bloque `[mcp_servers.freecad]`, copialo en la configuracion MCP de Codex Desktop. El instalador no modifica esa configuracion sin mostrarte el bloque.
7. Reinicia Codex Desktop y FreeCAD.
8. Ejecuta el diagnostico:

   ```powershell
   .\setup.ps1 -CheckOnly
   ```

## Opcion con Git

Si tienes Git instalado y la carpeta `ChatGPT\MCP` esta vacia o se puede usar como destino del repositorio:

```powershell
$chatgpt = Join-Path $env:USERPROFILE 'OneDrive\Documentos\ChatGPT'
Set-Location $chatgpt
git clone https://github.com/abcmexico/MCP.git MCP
Set-Location (Join-Path $chatgpt 'MCP\mcp-freecad-local')
Set-ExecutionPolicy -Scope Process Bypass
.\setup.ps1
```

Si `ChatGPT\MCP` ya contiene otros MCP, usa la opcion ZIP o clona primero a una carpeta temporal. No borres otros MCP para instalar este.

## Lista de aceptacion

- [ ] El repositorio visible es `abcmexico/MCP` y el paquete esta en `mcp-freecad-local`.
- [ ] `setup.ps1` detecta o guia la instalacion de Python.
- [ ] `setup.ps1` detecta FreeCAD o guia su instalacion.
- [ ] El instalador pregunta antes de actualizar FreeCAD.
- [ ] `setup.ps1 -CheckOnly` informa FreeCAD, FreeCADCmd, Python, dependencias, complemento y configuracion.
- [ ] El bloque de Codex se puede pegar en Codex Desktop.
- [ ] Codex puede ejecutar `freecad_health_check`.
- [ ] Una operacion de escritura pide confirmacion.
- [ ] El destino predeterminado conserva el original y usa copia de trabajo.
- [ ] `freecad_generate_bom` produce Excel, CSV y Markdown.
- [ ] Los datos que faltan aparecen como `No especificado`.

## Primera prueba funcional

En Codex Desktop solicita:

> Crea un soporte en L con una placa base, una placa vertical y dos perforaciones; muestralo en FreeCAD y genera su BOM en Excel, CSV y Markdown para el cliente Demo y el proyecto Soporte-L.

Si la respuesta indica que falta una dependencia, copia el mensaje completo y ejecuta `setup.ps1 -CheckOnly` antes de continuar.

