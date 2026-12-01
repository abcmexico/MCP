# MCP local para FreeCAD

MCP local para Codex Desktop que permite trabajar con FreeCAD en Windows 10 y
Windows 11. La primera versión está diseñada para crecer progresivamente:

- crear geometría básica desde lenguaje natural;
- consultar documentos, objetos, propiedades y medidas;
- operar en modo visible o sin interfaz gráfica;
- conservar el archivo original y trabajar con copias;
- generar BOM jerárquico y plano en Excel, CSV y Markdown;
- calcular cantidades físicas cuando existen volumen y densidad;
- incorporar costo unitario, moneda y costo total por proyecto;
- validar dependencias y versiones sin requerir una reinstalación completa.

## Estado de esta versión

La arquitectura inicial y el motor de BOM están incluidos. La integración con
FreeCAD requiere tener instalado FreeCAD y se verifica con el diagnóstico. El
instalador usa la versión estable oficial detectada en el momento de ejecución
y pregunta antes de actualizar FreeCAD.

La primera prueba funcional prevista es:

> Crea un soporte en L con una placa base, una placa vertical y dos
> perforaciones; muéstralo en FreeCAD y genera su BOM.

## Instalación para principiantes

1. Descarga o clona este repositorio dentro de:

   ```text
   ChatGPT\MCP\FreeCAD
   ```

   En esta computadora la ruta completa es:

   ```text
   C:\Users\HP SPECTRE\OneDrive\Documentos\ChatGPT\MCP\FreeCAD
   ```

2. Abre PowerShell en esa carpeta.

3. Ejecuta:

   ```powershell
   Set-ExecutionPolicy -Scope Process Bypass
   .\setup.ps1
   ```

   El instalador:

   - comprueba Windows, Python, FreeCAD y las carpetas necesarias;
   - crea un entorno virtual local;
   - instala las dependencias del MCP;
   - instala el complemento local de integración de FreeCAD;
   - guarda un diagnóstico y una copia de seguridad de la configuración de
     Codex si existe;
   - muestra el bloque de configuración que debe pegarse en Codex Desktop;
   - pregunta antes de descargar o actualizar FreeCAD.

4. Para validar sin instalar de nuevo:

   ```powershell
   .\setup.ps1 -CheckOnly
   ```

5. Reinicia FreeCAD después de instalar el complemento. El puente local solo
   escucha en `127.0.0.1`.

## Carpetas por cliente y proyecto

El MCP no mueve ni sobrescribe el original. Para cada proyecto usa una
estructura como esta:

```text
FreeCAD\projects\Cliente\Proyecto\
├── source\       # referencias originales; solo lectura por defecto
├── work\         # copias de trabajo
├── outputs\      # BOM, exportaciones y resultados
├── backups\      # respaldos previos a operaciones autorizadas
├── logs\         # diagnósticos del proyecto
└── catalogs\
    └── materials.csv
```

El catálogo por proyecto puede contener material, densidad, costo unitario,
moneda, unidad y notas. Las monedas soportadas inicialmente son MXN, COP y USD.

## Seguridad y confirmaciones

- Las consultas son de solo lectura por defecto.
- Las modificaciones requieren confirmación explícita.
- El destino predeterminado es una copia de trabajo.
- Trabajar sobre el original exige una confirmación adicional.
- No se ejecuta Python arbitrario enviado por el modelo.
- El puente usa loopback y un token local.
- Los resultados de un BOM con datos faltantes se marcan como
  `No especificado`; el MCP no inventa materiales, densidades ni costos.

## Herramientas iniciales

Las herramientas se nombran para que Codex pueda elegirlas por descripción:

- `freecad_health_check`: revisa instalación, versiones y puente.
- `freecad_inspect_document`: lista documentos, objetos y propiedades.
- `freecad_create_box`: crea una caja validada.
- `freecad_create_cylinder`: crea un cilindro validado.
- `freecad_boolean_operation`: aplica unión, corte o intersección validada.
- `freecad_measure_document`: calcula medidas básicas de objetos.
- `freecad_generate_bom`: crea BOM jerárquico y plano en los tres formatos.
- `freecad_prepare_working_copy`: crea una copia segura por cliente y proyecto.
- `freecad_export_document`: exporta a formatos permitidos después de confirmar.

La lista se ampliará por familias de operaciones y bancadas de FreeCAD. El
protocolo interno separa el servidor MCP, el puente GUI y el ejecutor sin
interfaz para que sea posible agregar herramientas sin cambiar la instalación.

## Validación actual

En el equipo de referencia se verificaron Python 3.12, Node.js 24, FreeCAD
1.1.4 y `FreeCADCmd`. TambiÃ©n se ejecutÃ³ la ruta sin interfaz grÃ¡fica para
crear geometrÃ­a y generar un BOM en Excel, CSV y Markdown. La prueba visible
se realiza despuÃ©s de reiniciar FreeCAD para cargar el complemento aislado
`ABCMexicoFreeCADMCP`.
<!--
Este bloque historico ya no aplica. Estado actualizado arriba.
tenía FreeCAD instalado. Por ello, las pruebas que no dependen de FreeCAD pueden
<!-- texto historico no operativo -->
-->

## Licencia y responsabilidad

El código se publica bajo MIT. Lee también [DISCLAIMER.md](DISCLAIMER.md).


