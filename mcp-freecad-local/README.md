# MCP local para FreeCAD

MCP local para Codex Desktop que permite trabajar con FreeCAD en Windows 10 y Windows 11. Esta primera version crece progresivamente:

- crear geometria basica desde lenguaje natural;
- consultar documentos, objetos, propiedades y medidas;
- operar en modo visible o sin interfaz grafica;
- conservar el archivo original y trabajar con copias;
- generar BOM jerarquico y plano en Excel, CSV y Markdown;
- calcular cantidades fisicas cuando existen volumen y densidad;
- incorporar costo unitario, moneda y costo total por proyecto;
- validar dependencias y versiones sin reinstalacion completa.

## Estado de esta version

La arquitectura inicial y el motor de BOM estan incluidos. El instalador usa la version estable oficial detectada en el momento de ejecucion y pregunta antes de actualizar FreeCAD.

La primera prueba funcional prevista es:

> Crea un soporte en L con una placa base, una placa vertical y dos perforaciones; muestralo en FreeCAD y genera su BOM.

## Instalacion para principiantes

1. Descarga o clona este repositorio dentro de:

   ```text
   ChatGPT\\MCP\\mcp-freecad-local
   ```

   En la computadora de referencia:

   ```text
   C:\\Users\\HP SPECTRE\\OneDrive\\Documentos\\ChatGPT\\MCP\\mcp-freecad-local
   ```

2. Abre PowerShell en esa carpeta.

3. Ejecuta:

   ```powershell
   Set-ExecutionPolicy -Scope Process Bypass
   .\\setup.ps1
   ```

   El instalador comprueba Windows, Python, FreeCAD y las carpetas necesarias; crea un entorno virtual; instala las dependencias; instala el complemento local; respalda la configuracion de Codex si existe; muestra el bloque para Codex Desktop; y pregunta antes de descargar o actualizar FreeCAD.

4. Para validar sin instalar de nuevo:

   ```powershell
   .\\setup.ps1 -CheckOnly
   ```

5. Pega el bloque mostrado en la configuracion MCP de Codex Desktop y reinicia Codex Desktop y FreeCAD.

La guia completa de aceptacion partiendo de GitHub esta en
[docs/instalacion-desde-github.md](docs/instalacion-desde-github.md).

## Carpetas por cliente y proyecto

El MCP no mueve ni sobrescribe el original. Para cada proyecto usa:

```text
mcp-freecad-local\\projects\\Cliente\\Proyecto\\
|-- source\\       # referencias originales; solo lectura por defecto
|-- work\\         # copias de trabajo
|-- outputs\\      # BOM, exportaciones y resultados
|-- backups\\      # respaldos previos a operaciones autorizadas
|-- logs\\         # diagnosticos del proyecto
`-- catalogs\\materials.csv
```

El catalogo por proyecto puede contener material, densidad, costo unitario, moneda, unidad y notas. Las monedas soportadas inicialmente son MXN, COP y USD.

## Seguridad y confirmaciones

- Las consultas son de solo lectura por defecto.
- Las modificaciones requieren confirmacion explicita.
- El destino predeterminado es una copia de trabajo.
- Trabajar sobre el original exige confirmacion adicional y respaldo.
- No se ejecuta Python arbitrario enviado por el modelo.
- El puente usa loopback y un token local.
- Un BOM con datos faltantes muestra `No especificado`.

## Herramientas iniciales

- `freecad_health_check`: revisa instalacion, versiones y puente.
- `freecad_inspect_document`: lista documentos, objetos y propiedades.
- `freecad_create_box`: crea una caja validada.
- `freecad_create_cylinder`: crea un cilindro validado.
- `freecad_boolean_operation`: aplica union, corte o interseccion validada.
- `freecad_measure_document`: calcula medidas basicas.
- `freecad_generate_bom`: crea BOM jerarquico y plano en tres formatos.
- `freecad_prepare_working_copy`: crea una copia segura por cliente y proyecto.
- `freecad_export_document`: exporta a formatos permitidos despues de confirmar.

La lista se ampliara por familias de operaciones. El protocolo separa el servidor MCP, el puente GUI y el ejecutor sin interfaz para poder agregar herramientas sin cambiar la instalacion.

## Validacion actual

En el equipo de referencia se verificaron Python 3.12, Node.js 24, FreeCAD 1.1.4 y `FreeCADCmd`. Tambien se ejecuto la ruta sin interfaz grafica para crear geometria y generar un BOM en Excel, CSV y Markdown. La prueba visible se realiza despues de reiniciar FreeCAD para cargar el complemento aislado `ABCMexicoFreeCADMCP`.

## Licencia y responsabilidad

El codigo se publica bajo MIT. Lee tambien [DISCLAIMER.md](DISCLAIMER.md).

