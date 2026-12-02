# Modelado declarativo y capacidades extensibles

El MCP no debe tener una herramienta distinta para cada objeto. Un robot, un
vehículo, una casa, un castillo, un insecto o una nave se construyen como un
plan de componentes. El agente consulta primero `freecad_capabilities` y luego
usa `freecad_create_model` con un plan JSON validado.

## Capacidades actuales

- Primitivas: `box`, `cylinder`, `sphere`, `cone`, `torus`, `capsule`.
- Perfiles: `polygon`, `rectangle`, `circle`, `ellipse`, `bezier`.
- Sólidos: `extrude`, `revolve`, `loft`, `fuse`, `cut`, `common`, `compound`.
- Composición: `transform`, `mirror`, `linear_pattern`, `circular_pattern`.
- Acabados y presentación: `fillet`, `chamfer`, `appearance`, `group`, `metadata`.

Estas capacidades cubren una base común para piezas mecánicas, brazos y
articulaciones, carrocerías, alas, techos, muros, torres, chimeneas, troncos y
esculturas. Los flujos específicos son atajos; no sustituyen al modelador
general.

## Forma del plan

```json
{
  "name": "Ala orgánica",
  "components": [
    {
      "id": "perfil",
      "kind": "bezier",
      "params": {
        "points": [[0,0,0], [30,10,0], [45,35,0], [0,50,0]]
      }
    },
    {
      "id": "ala",
      "kind": "extrude",
      "source": "perfil",
      "params": {"vector": [0,0,2]},
      "appearance": {"color": "#D63A8C", "transparency": 0}
    }
  ]
}
```

Los componentes se referencian por `id`. El plan no puede contener Python,
`shell`, `eval`, comandos externos ni instrucciones equivalentes. Las
operaciones de escritura siguen requiriendo confirmación y copia de trabajo.

## Regla de expansión

Cuando una solicitud necesita una operación que no aparece en
`freecad_capabilities`, el MCP debe devolver una capacidad faltante y detenerse
sin declarar un resultado falso. La ampliación correcta es añadir una operación
validada al registro y a su implementación, acompañada por una prueba; no
ejecutar código arbitrario enviado dentro del plan ni crear silenciosamente una
herramienta específica para el último ejemplo.

Las extensiones previstas incluyen restricciones de sketch, ensamblajes y
uniones, chapa, cordones de soldadura, patrones arquitectónicos y bibliotecas
de componentes. Hasta que se implementen, deben aparecer como futuras y no como
capacidades disponibles.

## Optimización de corte en hojas

Para MDF, madera o lámina, consultar freecad_cutting_capabilities y usar
freecad_optimize_sheet_layout. La entrada define las dimensiones de la hoja,
material, espesor, margen, separación, kerf y piezas. Cada pieza puede ser un
rectángulo o un outline poligonal; también puede indicar cantidad, rotación y
veta.

La salida genera DXF, SVG, CSV y JSON. El algoritmo actual es una heurística
determinista de colocación bottom-left basada en envolventes; no es una prueba
de óptimo global. El resultado debe validarse con la máquina, la herramienta,
la dirección de la veta, puentes/tabs y el proveedor.

DWG es opcional: solamente se crea si la instalación tiene un conversor
compatible configurado. Si no existe, el MCP conserva DXF como salida
interoperable y lo informa explícitamente.

## BIM, arquitectura y ensamblaje

El plan también puede crear `wall`, `slab`, `beam`, `column`, `door`, `window`,
`roof`, `stairs`, `foundation` y `room`. Cada elemento puede llevar metadatos
como `ifc_class`, `level`, `material`, `fire_rating`, `room` y `part_number`.
Estos elementos son una base BIM ligera: todavía no sustituyen un archivo IFC
completo, cálculo estructural ni detección automática de interferencias.

Para ensamblajes se usan `assembly` y `joint`. Los componentes quedan agrupados
y las juntas guardan tipo, padre, hijo, eje y límites para inspección y BOM. La
versión actual no resuelve todavía la cinemática ni las colisiones; no debe
presentar una junta declarada como una simulación validada.

