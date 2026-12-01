# Instalacion de MCP local para FreeCAD

Este paquete conecta Codex Desktop con una instalacion local de FreeCAD en Windows 10 u 11. Esta pensado para personas que no necesitan conocer Python, Git o la programacion de FreeCAD.

## Que instala

- Un servidor MCP local que Codex inicia automaticamente.
- Un complemento seguro para FreeCAD, para trabajar con interfaz grafica cuando sea necesario.
- Un ejecutor con `FreeCADCmd` para procesos sin interfaz grafica.
- Herramientas iniciales para crear geometria basica, consultar documentos, medir objetos, exportar y generar BOM.
- BOM en Excel, CSV y Markdown con cantidad, medidas, peso, material, costo y moneda cuando esos datos existen.
- Copias de trabajo por cliente y proyecto para conservar el archivo original.

## Donde debe quedar

La carpeta completa de este MCP debe quedar exactamente aqui:

```text
C:\Users\TU_USUARIO\OneDrive\Documentos\ChatGPT\MCP\mcp-freecad-local
```

Si tu OneDrive usa `Documents` en lugar de `Documentos`, usa esa variante. No mezcles este contenido con otro MCP. La carpeta `mcp-freecad-local` contiene todo lo necesario para instalarlo y actualizarlo.

## Requisitos

- Windows 10 u 11 de 64 bits.
- Codex Desktop.
- Conexion a Internet durante la instalacion.
- Python 3.11, 3.12 o 3.13. Si no esta instalado, el instalador te guiara.
- FreeCAD. Si no esta instalado, el instalador te preguntara si deseas descargarlo.
- Git es opcional. Para principiantes recomendamos descargar el ZIP.
- Node.js no es necesario para esta version; el diagnostico lo muestra si ya esta instalado.

## Instalacion recomendada para principiantes: descargar ZIP

### 1. Descarga el paquete

1. Abre el repositorio: <https://github.com/abcmexico/MCP>
2. Pulsa el boton **Code**.
3. Pulsa **Download ZIP**.
4. Guarda el ZIP en Descargas y descomprimelo.

Dentro de la carpeta descomprimida encontraras una carpeta llamada `mcp-freecad-local`.

### 2. Copia la carpeta al destino final

1. Abre la carpeta `mcp-freecad-local` que acabas de descomprimir.
2. Copiala completa dentro de:

   ```text
   C:\Users\TU_USUARIO\OneDrive\Documentos\ChatGPT\MCP
   ```

3. Comprueba que el resultado sea:

   ```text
   ChatGPT\MCP\mcp-freecad-local\setup.ps1
   ```

Si ya existe `mcp-freecad-local`, no mezcles carpetas. Renombra la anterior como `mcp-freecad-local-backup` y conserva esa copia hasta terminar la validacion.

### 3. Abre PowerShell en la carpeta correcta

1. Abre `mcp-freecad-local` en el Explorador de archivos.
2. Haz clic en la barra de direcciones.
3. Escribe `powershell` y presiona **Enter**.

La ventana debe abrirse en la carpeta que contiene `setup.ps1`.

### 4. Ejecuta el instalador

Copia y pega estas dos lineas en PowerShell:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\setup.ps1
```

El instalador:

1. comprueba Python;
2. detecta FreeCAD;
3. pregunta antes de instalar FreeCAD si falta;
4. pregunta antes de actualizar FreeCAD si existe una version nueva;
5. crea un entorno privado de Python dentro de `mcp-freecad-local`;
6. instala las dependencias;
7. instala el complemento de FreeCAD;
8. respalda la configuracion de Codex si ya existe;
9. muestra el bloque que debes pegar en Codex Desktop.

Responde `S` solo cuando estes de acuerdo con la pregunta mostrada. Si instala FreeCAD, completa el instalador oficial y despues vuelve a ejecutar `setup.ps1`.

### 5. Conecta el MCP con Codex Desktop

El instalador no modifica silenciosamente la configuracion de Codex. Al final mostrara un bloque parecido a este:

```toml
[mcp_servers.freecad]
command = "C:\\Users\\TU_USUARIO\\OneDrive\\Documentos\\ChatGPT\\MCP\\mcp-freecad-local\\.venv\\Scripts\\python.exe"
args = ["-m", "freecad_mcp.server"]
```

Para pegarlo:

1. Copia las tres lineas completas que imprimio el instalador.
2. Abre la configuracion de Codex con:

   ```powershell
   notepad (Join-Path $env:USERPROFILE '.codex\config.toml')
   ```

3. Pega el bloque al final del archivo.
4. No borres las configuraciones de otros MCP.
5. Si ya existe `[mcp_servers.freecad]`, reemplaza ese bloque en vez de duplicarlo.
6. Guarda con **Ctrl + S**, cierra el Bloc de notas y reinicia Codex Desktop.

Si perdiste el bloque, vuelve a ejecutar `.\setup.ps1`. El instalador lo mostrara nuevamente.

### 6. Comprueba la instalacion

En la misma ventana de PowerShell ejecuta:

```powershell
.\setup.ps1 -CheckOnly
```

La comprobacion correcta debe mostrar, como minimo:

- FreeCAD y FreeCADCmd encontrados.
- Entorno virtual encontrado.
- `Dependencias Python: dependencias OK`.
- Complemento FreeCAD instalado.
- Configuracion del puente encontrada.

Si aparece una advertencia, no continues con la prueba funcional: sigue la solucion de problemas y vuelve a ejecutar `-CheckOnly`.

## Instalacion alternativa con Git

Usa esta opcion solo si ya tienes Git instalado. El clon de trabajo debe estar fuera de `ChatGPT\MCP`; la carpeta final sera la que contiene el MCP.

```powershell
$fuente = Join-Path $env:USERPROFILE 'Downloads\MCP-FreeCAD-source'
git clone https://github.com/abcmexico/MCP.git $fuente
Set-Location (Join-Path $fuente 'mcp-freecad-local')
Set-ExecutionPolicy -Scope Process Bypass
.\setup.ps1
```

Para una aceptacion reproducible, sigue la [guia de instalacion desde GitHub](docs/instalacion-desde-github.md).

## Primera prueba funcional

En una conversacion nueva de Codex Desktop copia este texto:

> Comprueba primero la instalacion de FreeCAD. Crea un soporte en L con una placa base, una placa vertical y dos perforaciones. Trabaja en una copia para el cliente Demo y el proyecto Soporte-L, muestralo en FreeCAD y genera su BOM en Excel, CSV y Markdown.

La primera operacion de escritura debe pedir confirmacion. Si no confirmas, el archivo original no debe modificarse.

## Uso seguro de archivos

- Las consultas son de solo lectura por defecto.
- Las escrituras requieren confirmacion explicita.
- El destino predeterminado es una copia de trabajo.
- Trabajar sobre el original exige confirmacion adicional y un respaldo previo.
- El MCP no ejecuta Python arbitrario enviado por el modelo.
- Los datos faltantes del BOM aparecen como `No especificado`; no se inventan materiales, pesos ni costos.
- Los proyectos se separan por cliente y proyecto:

  ```text
  mcp-freecad-local\projects\Cliente\Proyecto\
  |-- source\
  |-- work\
  |-- outputs\
  |-- backups\
  |-- logs\
  `-- catalogs\materials.csv
  ```

Las monedas iniciales son MXN, COP y USD.

## Problemas frecuentes

### `setup.ps1` no se reconoce

La ventana de PowerShell no esta en la carpeta correcta. Abre la carpeta `mcp-freecad-local`, escribe `powershell` en la barra de direcciones y vuelve a ejecutar el paso 4.

### Falta Python

El instalador ofrece instalar Python 3.12 con `winget`. Acepta la instalacion, cierra PowerShell, abre una nueva ventana y ejecuta `setup.ps1` otra vez.

### Falta FreeCAD

Acepta la opcion de descarga o instala FreeCAD desde <https://www.freecad.org/downloads.php>. Despues vuelve a ejecutar `setup.ps1`.

### `-CheckOnly` dice que faltan dependencias

Abre una nueva PowerShell con Internet disponible y ejecuta `.\setup.ps1`. El instalador no debe mostrar instalacion completada si `mcp` u `openpyxl` no quedaron instalados.

### Codex no muestra el MCP

Comprueba que pegaste el bloque en `%USERPROFILE%\.codex\config.toml`, que no esta duplicado y que reiniciaste Codex Desktop por completo.

### El modelo quiere cambiar el original

Responde que debe preparar una copia de trabajo. Si necesitas trabajar sobre el original, exige confirmacion y respaldo antes de autorizar la operacion.

## Licencia y responsabilidad

El codigo se publica bajo MIT. Lee tambien [DISCLAIMER.md](DISCLAIMER.md).

