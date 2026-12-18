# MCP locales para Codex Desktop

Este repositorio organiza MCP locales por aplicacion.

## Principio de diseño

Un MCP debe exponer las capacidades de la aplicación integrada y no limitar a Codex a una lista cerrada de ejemplos. La frontera es la seguridad: trabajar sobre una copia o documento nuevo, pedir confirmación antes de escribir, conservar resultados verificables y bloquear acciones irreversibles.

- [Estándar de robustez para MCP locales](ESTANDAR-ROBUSTEZ-MCP.md)
- [Plantilla de MCP local para principiantes](PLANTILLA-MCP-PRINCIPIANTES.md)

## MCP disponible

- [mcp-freecad-local](mcp-freecad-local/README.md): integra Codex Desktop con FreeCAD en Windows 10/11. Incluye instalador, complemento, servidor MCP, BOM y guia para principiantes.
- [mcp-r-local](mcp-r-local/README.md): conecta Codex Desktop con una sesión visible de RStudio en Windows 10/11. Incluye instalación, diagnóstico, actualización desde GitHub y prueba con CSV estándar.
- [mcp-next-ai-drawio-local](mcp-next-ai-drawio-local/README.md): permite crear y editar diagramas en lenguaje natural desde Codex y verlos en un preview local del navegador; incluye instalación, diagnóstico y actualización.

Para instalar FreeCAD MCP, abre directamente la [guia de instalacion desde GitHub](mcp-freecad-local/docs/instalacion-desde-github.md).

## Licencias vigentes de los MCP

Cada paquete declara por separado la licencia del código original, la documentación y los componentes de terceros. Consulta la declaración que acompaña a cada paquete:

- [Licencia vigente de MCP FreeCAD Local](mcp-freecad-local/LICENCIA-VIGENTE.md) · [aviso sin garantías](mcp-freecad-local/DISCLAIMER.md).
- [Licencia vigente de MCP R Local (RStudio)](mcp-r-local/LICENCIA-VIGENTE.md) · [aviso sin garantías](mcp-r-local/DISCLAIMER.md) · [avisos del proyecto original](mcp-r-local/UPSTREAM.md).
- [Licencia vigente de MCP Next AI Draw.io Local](mcp-next-ai-drawio-local/LICENCIA-VIGENTE.md) · [aviso sin garantías](mcp-next-ai-drawio-local/DISCLAIMER.md) · [avisos upstream](mcp-next-ai-drawio-local/THIRD-PARTY-NOTICES.md).

MIT sigue disponible para el material que ya se ofrece con esa licencia; el estándar nuevo no retira esos permisos ni cambia las licencias de terceros.

## Permiso adicional para participantes

Si recibiste un MCP de Ernesto MC Flores como parte de uno de sus cursos, consulta el [permiso de uso interno en tu empresa](PERMISO-USO-INTERNO-ALUMNOS.md). No cambia las licencias MIT de las versiones ya publicadas.
