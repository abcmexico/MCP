from __future__ import annotations

import json
import os
import subprocess
import sys
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Literal

from mcp.server.fastmcp import FastMCP
from pydantic import Field

from .client import FreeCADClient
from .bom_exports import export_bom
from .capabilities import capability_manifest, validate_model_plan
from .cutting import converter_status, optimize_sheet_layout, write_csv, write_dxf, write_json, write_svg
from .config import MCP_RELEASE, FREECAD_DOWNLOAD_PAGE, PACKAGE_ROOT, REFERENCE_FREECAD_VERSION, find_freecad, find_freecad_installations, project_directories
from .projects import backup_file, ensure_project, prepare_working_copy


mcp = FastMCP(
    "freecad-local",
    instructions=(
        "MCP local para FreeCAD en Windows. Usa primero freecad_health_check cuando "
        "haya dudas sobre la instalación. Las operaciones de escritura requieren "
        "confirm=true y trabajan sobre una copia por defecto. Las operaciones que crean, muestran "
        "o exportan un modelo usan FreeCAD visible por defecto y se detienen si el puente no está activo; "
        "headless solo se usa cuando el usuario lo solicita explícitamente. No ejecutes código Python "
        "arbitrario ni uses control externo de la computadora. Para modelos generales consulta "
        "freecad_capabilities y compón el resultado con freecad_create_model; los flujos especializados "
        "son atajos y no limitan las capacidades generales. Si FreeCAD está cerrado, "
        "esa herramienta puede iniciarlo mediante freecad_start_visible_session; si hay un proceso "
        "oculto o abierto sin puente, informa el PID y no lo cierres sin autorización."
    ),
)


def _json(value: object) -> str:
    return json.dumps(value, ensure_ascii=False, indent=2, default=str)


def _client(mode: str) -> FreeCADClient:
    if mode not in {"auto", "visible", "headless"}:
        raise ValueError("execution_mode debe ser auto, visible o headless")
    return FreeCADClient(mode)


def _confirmation(action: str, target_mode: str, details: dict[str, object]) -> str | None:
    if target_mode not in {"working_copy", "new_document", "original"}:
        raise ValueError("target_mode debe ser working_copy, new_document u original")
    return _json(
        {
            "requires_confirmation": True,
            "message": f"La operación '{action}' modificará un modelo o generará un archivo.",
            "target_mode": target_mode,
            "details": details,
            "next_step": "Confirma explícitamente y vuelve a llamar con confirm=true.",
        }
    )


def _target_parameters(
    *,
    source_path: str | None,
    client: str | None,
    project: str | None,
    target_mode: str,
    confirm: bool,
    default_name: str,
) -> tuple[dict[str, object], dict[str, object]]:
    details = {"source_path": source_path, "client": client, "project": project}
    if target_mode == "original":
        if not source_path:
            raise ValueError("target_mode=original requiere source_path")
        if not confirm:
            raise PermissionError(_confirmation("escritura sobre el original", target_mode, details))
        if not client or not project:
            raise ValueError("Es necesario indicar client y project para crear el respaldo")
        details["backup"] = backup_file(source_path, client, project)
        return {"source_path": source_path}, details
    if target_mode == "working_copy" and source_path:
        if not client or not project:
            raise ValueError("Es necesario indicar client y project para crear una copia de trabajo")
        copy_info = prepare_working_copy(source_path, client, project)
        details.update(copy_info)
        return {"source_path": copy_info["working_copy"], "save_path": copy_info["working_copy"]}, details
    if target_mode == "new_document":
        if client and project:
            directories = ensure_project(client, project)
            save_path = directories["work"] / f"{default_name}.FCStd"
            if save_path.exists():
                stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
                save_path = directories["work"] / f"{default_name}-{stamp}-{uuid.uuid4().hex[:6]}.FCStd"
                details["collision_avoided"] = True
            details["save_path"] = str(save_path)
            return {"save_path": str(save_path)}, details
        return {}, details
    if not confirm:
        raise PermissionError(_confirmation("modificación de una copia", target_mode, details))
    return {"source_path": source_path} if source_path else {}, details


@mcp.tool(
    name="freecad_health_check",
    description=(
        "Comprueba FreeCAD, FreeCADCmd, versiones, carpetas del MCP y el puente local. "
        "Úsala antes de diagnosticar una instalación o decidir entre modo visible y headless."
    ),
)
def freecad_health_check() -> str:
    installations = find_freecad_installations()
    selected = find_freecad()
    client = FreeCADClient("auto")
    bridge_status = client.bridge_status()
    process_state = client.freecad_process_state()
    if selected and bridge_status.get("active"):
        message = "FreeCAD encontrado y el puente visual está activo."
    elif selected and process_state.get("running"):
        message = (
            "FreeCAD está ejecutándose, pero el puente visual no responde. "
            "Si la ventana no está visible, existe un proceso oculto; revisa el PID antes de reintentar."
        )
    elif selected:
        message = (
            "FreeCAD está instalado y cerrado. Usa freecad_start_visible_session o el flujo "
            "de creación visible para iniciarlo mediante el MCP."
        )
    else:
        message = "FreeCAD no fue encontrado; ejecuta setup.ps1 o revisa la ruta."
    return _json(
        {
            "ok": bool(selected),
            "installation_ok": bool(selected),
            "ready_for_headless": bool(selected),
            "ready_for_visible": bool(selected and bridge_status.get("active")),
            "mcp_release": MCP_RELEASE,
            "package_root": str(PACKAGE_ROOT),
            "server_module": str(Path(__file__).resolve()),
            "python_executable": sys.executable,
            "reference_freecad_version": REFERENCE_FREECAD_VERSION,
            "download_page": FREECAD_DOWNLOAD_PAGE,
            "installations": [item.as_dict() for item in installations],
            "selected": selected.as_dict() if selected else None,
            "bridge": bridge_status,
            "bridge_active": bridge_status.get("active", False),
            "process_state": process_state,
            "runtime_dir": str(Path(__file__).resolve().parents[1] / "runtime"),
            "message": message,
        }
    )


@mcp.tool(
    name="freecad_start_visible_session",
    description=(
        "Inicia FreeCAD mediante el MCP si está cerrado y espera a que el puente visual responda. "
        "No abre una segunda ventana si ya existe un proceso. Si detecta FreeCAD abierto u oculto "
        "sin puente, devuelve el PID y explica cómo corregirlo sin cerrarlo automáticamente."
    ),
)
def freecad_start_visible_session() -> str:
    client = FreeCADClient("visible")
    try:
        return _json({"ok": True, "session": client.ensure_visible_session()})
    except Exception as exc:
        return _json(
            {
                "ok": False,
                "stage": "start_visible_session",
                "message": "No se pudo preparar una sesión visible de FreeCAD.",
                "error": str(exc),
                "process_state": client.freecad_process_state(),
                "next_action": (
                    "Si existe un PID de FreeCAD sin puente, conserva el trabajo y usa "
                    "freecad_reset_stale_session con confirmación explícita antes de volver a intentarlo."
                ),
            }
        )


@mcp.tool(
    name="freecad_open_document",
    description=(
        "Abre y muestra un archivo FCStd en FreeCAD mediante el puente MCP. "
        "Usala para mostrar un documento validado mediante el puente MCP; no uses Chrome ni control manual de la computadora. "
        "Si FreeCAD esta abierto sin el puente, solicita reiniciarlo en lugar de abrir otra ventana."
    ),
)
def freecad_open_document(
    source_path: str = Field(description="Ruta completa al archivo .FCStd que se desea mostrar"),
) -> str:
    result = _client("visible").execute("open_document", {"source_path": source_path})
    return _json(result)


@mcp.tool(
    name="freecad_reset_stale_session",
    description=(
        "Cierra únicamente procesos ocultos de FreeCAD que no tienen puente activo. "
        "Nunca cierra una ventana visible ni una sesión con puente. Requiere confirm=true "
        "porque un proceso oculto podría contener trabajo no guardado."
    ),
)
def freecad_reset_stale_session(
    confirm: bool = Field(default=False, description="Confirma terminar procesos ocultos de FreeCAD"),
) -> str:
    client = FreeCADClient("visible")
    state = client.freecad_process_state()
    if not confirm:
        return _json(
            {
                "requires_confirmation": True,
                "message": (
                    "Se terminarán únicamente procesos ocultos de FreeCAD sin puente activo. "
                    "Podrían contener trabajo no guardado."
                ),
                "process_state": state,
                "next_step": "Confirma explícitamente y vuelve a llamar con confirm=true.",
            }
        )
    try:
        return _json({"ok": True, "result": client.reset_stale_session()})
    except Exception as exc:
        return _json(
            {
                "ok": False,
                "stage": "reset_stale_session",
                "message": "No se pudo limpiar la sesión oculta de FreeCAD.",
                "error": str(exc),
                "process_state": client.freecad_process_state(),
                "next_action": "No repitas automáticamente. Conserva el PID y decide si debes cerrarlo manualmente.",
            }
        )


@mcp.tool(
    name="freecad_update_from_github",
    description=(
        "Prepara una actualizacion segura del MCP desde https://github.com/abcmexico/MCP. "
        "Requiere confirm=true. Descarga la nueva revision en un proceso independiente, "
        "crea un respaldo, actualiza los archivos en sitio y ejecuta setup.ps1 y -CheckOnly. Codex Desktop puede permanecer abierto; "
        "debe reiniciarse al finalizar."
    ),
)
def freecad_update_from_github(
    repository_url: str = Field(default="https://github.com/abcmexico/MCP", description="URL oficial del repositorio MCP"),
    confirm: bool = Field(default=False, description="Debe ser true despues de confirmar la actualizacion"),
) -> str:
    normalized = repository_url.rstrip("/")
    if normalized.endswith(".git"):
        normalized = normalized[:-4]
    if normalized != "https://github.com/abcmexico/MCP":
        raise ValueError("Por seguridad solo se acepta https://github.com/abcmexico/MCP")
    if not confirm:
        return _json(
            {
                "requires_confirmation": True,
                "message": "Se descargara la ultima revision del MCP, se conservara un respaldo y se ejecutara setup.ps1. Codex Desktop puede permanecer abierto, pero debera reiniciarse al finalizar para cargar la nueva revision.",
                "repository_url": repository_url,
                "next_step": "Confirma explicitamente y vuelve a llamar con confirm=true.",
            }
        )
    updater = PACKAGE_ROOT / "actualizar.ps1"
    if not updater.exists():
        raise FileNotFoundError(f"No se encontro el actualizador: {updater}")
    command = [
        "powershell.exe",
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        str(updater),
        "-RepositoryUrl",
        repository_url,
        "-TargetRoot",
        str(PACKAGE_ROOT),
    ]
    creation_flags = getattr(subprocess, "CREATE_NEW_CONSOLE", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    subprocess.Popen(command, cwd=str(PACKAGE_ROOT), creationflags=creation_flags)
    return _json(
        {
            "started": True,
            "repository_url": repository_url,
            "message": "Actualizador independiente iniciado. No es necesario cerrar Codex Desktop; creara el respaldo, actualizara los archivos en sitio, ejecutara setup.ps1 y verificara la instalacion. Reinicia Codex Desktop cuando el actualizador termine.",
            "target_root": str(PACKAGE_ROOT),
        }
    )


@mcp.tool(
    name="freecad_prepare_working_copy",
    description=(
        "Crea una copia de un archivo FCStd dentro del cliente y proyecto indicados. "
        "No modifica el archivo original y devuelve las rutas para operaciones posteriores."
    ),
)
def freecad_prepare_working_copy(
    source_path: str = Field(description="Ruta completa al archivo .FCStd original"),
    client: str = Field(description="Nombre del cliente para la carpeta del proyecto"),
    project: str = Field(description="Nombre del proyecto"),
) -> str:
    return _json(prepare_working_copy(source_path, client, project))


@mcp.tool(
    name="freecad_inspect_document",
    description=(
        "Lee un documento FCStd y devuelve su árbol básico, tipos, propiedades y medidas. "
        "Es de solo lectura y puede usar visible o headless."
    ),
)
def freecad_inspect_document(
    source_path: str | None = Field(default=None, description="Ruta al archivo .FCStd; omitir para el documento activo en modo visible"),
    execution_mode: Literal["auto", "visible", "headless"] = Field(default="auto", description="Modo de ejecucion"),
) -> str:
    return _json(_client(execution_mode).execute("inspect_document", {"source_path": source_path}))


@mcp.tool(
    name="freecad_capabilities",
    description=(
        "Devuelve el registro vigente de capacidades de modelado declarativo del MCP. "
        "Usala antes de planear un modelo nuevo; no limita la solicitud a ejemplos "
        "como soportes, cajas o cilindros."
    ),
)
def freecad_capabilities() -> str:
    return _json(capability_manifest())


@mcp.tool(
    name="freecad_cutting_capabilities",
    description=(
        "Devuelve las capacidades de optimizacion 2D para corte en hojas de MDF, "
        "madera o lamina, incluyendo formatos disponibles y estado del conversor DWG."
    ),
)
def freecad_cutting_capabilities() -> str:
    manifest = capability_manifest()
    return _json(
        {
            "service": manifest["services"]["sheet_cutting"],
            "dwg_converter": converter_status(),
            "note": "El nesting es heurístico y requiere validación de máquina, material y herramienta.",
        }
    )


@mcp.tool(
    name="freecad_bim_capabilities",
    description="Devuelve los elementos BIM/arquitectónicos parametrizados que el MCP puede crear y sus límites actuales.",
)
def freecad_bim_capabilities() -> str:
    return _json(
        {
            "elements": ["wall", "slab", "beam", "column", "door", "window", "roof", "stairs", "foundation", "room"],
            "metadata": ["level", "ifc_class", "material", "fire_rating", "room", "part_number"],
            "limitations": ["No IFC completo", "No detección automática de interferencias", "No cálculo estructural"],
        }
    )


@mcp.tool(
    name="freecad_assembly_capabilities",
    description="Devuelve las capacidades de agrupación y juntas declarativas del MCP para ensamblajes.",
)
def freecad_assembly_capabilities() -> str:
    return _json(
        {
            "elements": ["assembly", "joint"],
            "joint_types": ["fixed", "revolute", "prismatic", "cylindrical", "spherical", "planar"],
            "features": ["component_groups", "placements", "joint_metadata", "BOM_hierarchy"],
            "limitations": ["Las juntas no se resuelven cinemáticamente todavía", "No análisis de colisiones automático"],
        }
    )


@mcp.tool(
    name="freecad_optimize_sheet_layout",
    description=(
        "Optimiza la distribución 2D de piezas rectangulares o poligonales en hojas de "
        "MDF, madera o lamina. Considera kerf, márgenes, separación, rotación y veta; "
        "genera DXF, SVG, CSV y JSON. DWG solo se genera si existe un conversor compatible. "
        "Requiere confirm=true y cliente/proyecto para conservar los resultados."
    ),
)
def freecad_optimize_sheet_layout(
    sheet: dict[str, Any] = Field(description="Hoja: width_mm, height_mm, margin_mm, spacing_mm, kerf_mm, material y grain_axis"),
    parts: list[dict[str, Any]] = Field(description="Piezas: id, width_mm/height_mm u outline, quantity, rotatable y grain"),
    client: str = Field(description="Cliente para separar los resultados"),
    project: str = Field(description="Proyecto para separar los resultados"),
    name: str = Field(default="CutPlan", description="Nombre base de los archivos"),
    formats: list[Literal["dxf", "svg", "csv", "json", "dwg"]] = Field(default=["dxf", "svg", "csv", "json"], description="Formatos de salida"),
    confirm: bool = Field(default=False, description="Debe ser true después de confirmar la generación de archivos"),
) -> str:
    summary = {
        "service": "sheet_cutting",
        "client": client,
        "project": project,
        "name": name,
        "formats": formats,
        "parts": len(parts),
        "dwg_converter": converter_status(),
    }
    if not confirm:
        return _confirmation("optimizar distribución de corte y generar archivos", "new_document", summary) or ""
    layout = optimize_sheet_layout({"name": name, "sheet": sheet, "parts": parts})
    directories = ensure_project(client, project)
    safe_name = "".join(char if char.isalnum() or char in "_-" else "_" for char in name) or "CutPlan"
    outputs: dict[str, str] = {}
    for output_format in formats:
        target = directories["outputs"] / f"{safe_name}.{output_format}"
        if output_format == "dxf":
            outputs["dxf"] = write_dxf(layout, target)
        elif output_format == "svg":
            outputs["svg"] = write_svg(layout, target)
        elif output_format == "csv":
            outputs["csv"] = write_csv(layout, target)
        elif output_format == "json":
            outputs["json"] = write_json(layout, target)
        elif output_format == "dwg":
            outputs["dwg"] = {
                "created": False,
                "reason": "DWG requiere un conversor compatible; no se creó un archivo con extensión DWG.",
                "converter": converter_status(),
            }
    return _json({"ok": True, "layout": layout, "files": outputs})


@mcp.tool(
    name="freecad_create_model",
    description=(
        "Crea un modelo FreeCAD a partir de un plan declarativo de componentes. "
        "Permite combinar primitivas, perfiles, extrusiones, revoluciones, lofts, "
        "booleanas, transformaciones, patrones, acabados, grupos, colores y metadatos. "
        "Es la herramienta general para robots, vehiculos, arquitectura, insectos, "
        "esculturas y otros modelos; no ejecuta Python arbitrario. Requiere confirm=true "
        "y usa FreeCAD visible por defecto."
    ),
)
def freecad_create_model(
    model_plan: dict[str, Any] = Field(description="Plan JSON de componentes y operaciones; consulta freecad_capabilities"),
    name: str | None = Field(default=None, description="Nombre del documento; si se omite usa el del plan"),
    source_path: str | None = Field(default=None, description="Archivo FCStd de origen, si se trabaja sobre una copia"),
    client: str | None = Field(default=None, description="Cliente para la copia o documento de trabajo"),
    project: str | None = Field(default=None, description="Proyecto para la copia o documento de trabajo"),
    target_mode: Literal["working_copy", "new_document", "original"] = Field(default="new_document", description="Destino del modelo"),
    execution_mode: Literal["auto", "visible", "headless"] = Field(default="visible", description="Modo; visible conserva la politica de puente activo"),
    show: bool = Field(default=True, description="Abre y ajusta la vista cuando se usa modo visible"),
    confirm: bool = Field(default=False, description="Debe ser true despues de confirmar la escritura"),
) -> str:
    normalized = validate_model_plan(model_plan)
    if name:
        normalized["name"] = name
    model_name = str(normalized.get("name", "FreeCADModel"))
    summary = {
        "model_name": model_name,
        "component_count": len(normalized["components"]),
        "operations": sorted({str(component.get("kind", component.get("type"))) for component in normalized["components"]}),
        "target_mode": target_mode,
    }
    if not confirm:
        return _confirmation("crear modelo declarativo", target_mode, summary) or ""
    target, details = _target_parameters(
        source_path=source_path,
        client=client,
        project=project,
        target_mode=target_mode,
        confirm=confirm,
        default_name=model_name,
    )
    target["model_plan"] = normalized
    client_runtime = _client(execution_mode)
    if execution_mode == "visible":
        client_runtime.ensure_visible_session()
    result = client_runtime.execute("create_model", target)
    shown = None
    document_path = result.get("document") if isinstance(result, dict) else None
    if show and execution_mode == "visible" and document_path:
        shown = client_runtime.execute("open_document", {"source_path": document_path})
    return _json(
        {
            "operation": "create_model",
            "target": details,
            "capability_version": capability_manifest()["capability_version"],
            "result": result,
            "shown": shown,
        }
    )


@mcp.tool(
    name="freecad_create_box",
    description=(
        "Crea una caja paramétrica en FreeCAD. Usa milímetros. Requiere confirm=true "
        "para ejecutar y, si se proporciona source_path, trabaja sobre una copia por defecto."
    ),
)
def freecad_create_box(
    length_mm: float = Field(gt=0, description="Largo en milímetros"),
    width_mm: float = Field(gt=0, description="Ancho en milímetros"),
    height_mm: float = Field(gt=0, description="Alto en milímetros"),
    name: str = Field(default="Caja", description="Nombre técnico del objeto"),
    source_path: str | None = Field(default=None, description="Archivo FCStd de origen"),
    client: str | None = Field(default=None, description="Cliente para la copia de trabajo"),
    project: str | None = Field(default=None, description="Proyecto para la copia de trabajo"),
    target_mode: Literal["working_copy", "new_document", "original"] = Field(default="working_copy", description="Destino"),
    execution_mode: Literal["auto", "visible", "headless"] = Field(default="visible", description="Modo de ejecucion; visible usa FreeCAD abierto. Usa headless solo si el usuario lo solicita"),
    confirm: bool = Field(default=False, description="Debe ser true después de confirmar la operación"),
) -> str:
    if not confirm:
        return _confirmation("crear caja", target_mode, {"length_mm": length_mm, "width_mm": width_mm, "height_mm": height_mm}) or ""
    target, details = _target_parameters(source_path=source_path, client=client, project=project, target_mode=target_mode, confirm=confirm, default_name=name)
    target.update({"length_mm": length_mm, "width_mm": width_mm, "height_mm": height_mm, "name": name})
    result = _client(execution_mode).execute("create_box", target)
    return _json({"operation": "create_box", "target": details, "result": result})


@mcp.tool(
    name="freecad_create_cylinder",
    description=(
        "Crea un cilindro paramétrico en FreeCAD. Usa milímetros. Requiere confirm=true "
        "para ejecutar y conserva el original mediante una copia por defecto."
    ),
)
def freecad_create_cylinder(
    radius_mm: float = Field(gt=0, description="Radio en milímetros"),
    height_mm: float = Field(gt=0, description="Alto en milímetros"),
    name: str = Field(default="Cilindro", description="Nombre técnico del objeto"),
    source_path: str | None = Field(default=None, description="Archivo FCStd de origen"),
    client: str | None = Field(default=None, description="Cliente"),
    project: str | None = Field(default=None, description="Proyecto"),
    target_mode: Literal["working_copy", "new_document", "original"] = Field(default="working_copy", description="Destino"),
    execution_mode: Literal["auto", "visible", "headless"] = Field(default="visible", description="Modo de ejecucion; visible usa FreeCAD abierto. Usa headless solo si el usuario lo solicita"),
    confirm: bool = Field(default=False, description="Debe ser true después de confirmar"),
) -> str:
    if not confirm:
        return _confirmation("crear cilindro", target_mode, {"radius_mm": radius_mm, "height_mm": height_mm}) or ""
    target, details = _target_parameters(source_path=source_path, client=client, project=project, target_mode=target_mode, confirm=confirm, default_name=name)
    target.update({"radius_mm": radius_mm, "height_mm": height_mm, "name": name})
    result = _client(execution_mode).execute("create_cylinder", target)
    return _json({"operation": "create_cylinder", "target": details, "result": result})


@mcp.tool(
    name="freecad_create_l_bracket",
    description=(
        "Crea un soporte en L validado con placa base, placa vertical y dos perforaciones. "
        "Usa milimetros, requiere confirm=true y ejecuta dentro de FreeCAD visible por defecto. "
        "Si el puente no esta activo, se detiene antes de crear archivos y explica como corregirlo."
    ),
)
def freecad_create_l_bracket(
    base_length_mm: float = Field(default=80, gt=0, description="Largo de la placa base y vertical en milimetros"),
    base_depth_mm: float = Field(default=50, gt=0, description="Fondo de la placa base en milimetros"),
    plate_thickness_mm: float = Field(default=5, gt=0, description="Espesor de ambas placas en milimetros"),
    vertical_height_mm: float = Field(default=50, gt=0, description="Altura de la placa vertical en milimetros"),
    hole_diameter_mm: float = Field(default=6, gt=0, description="Diametro de las dos perforaciones en milimetros"),
    hole_spacing_mm: float = Field(default=40, gt=0, description="Distancia entre centros de las perforaciones en milimetros"),
    hole_y_mm: float | None = Field(default=None, description="Posicion de las perforaciones desde el frente de la base"),
    name: str = Field(default="SoporteL", description="Nombre tecnico del modelo"),
    source_path: str | None = Field(default=None, description="Archivo FCStd de origen, si se trabaja sobre una copia"),
    client: str | None = Field(default=None, description="Cliente para separar el proyecto"),
    project: str | None = Field(default=None, description="Proyecto para separar el trabajo"),
    material: str | None = Field(default=None, description="Material para la BOM"),
    currency: str | None = Field(default=None, description="Moneda del costo: MXN, COP o USD"),
    unit_cost: float | None = Field(default=None, ge=0, description="Costo unitario opcional"),
    target_mode: Literal["working_copy", "new_document", "original"] = Field(default="new_document", description="Destino del modelo"),
    execution_mode: Literal["auto", "visible", "headless"] = Field(default="visible", description="Modo de ejecucion; visible usa FreeCAD y no hace fallback silencioso a headless"),
    confirm: bool = Field(default=False, description="Debe ser true despues de confirmar la operacion"),
) -> str:
    if not confirm:
        return _confirmation(
            "crear soporte en L",
            target_mode,
            {"base_length_mm": base_length_mm, "base_depth_mm": base_depth_mm, "vertical_height_mm": vertical_height_mm, "holes": 2},
        ) or ""
    target, details = _target_parameters(
        source_path=source_path,
        client=client,
        project=project,
        target_mode=target_mode,
        confirm=confirm,
        default_name=name,
    )
    target.update(
        {
            "base_length_mm": base_length_mm,
            "base_depth_mm": base_depth_mm,
            "plate_thickness_mm": plate_thickness_mm,
            "vertical_height_mm": vertical_height_mm,
            "hole_diameter_mm": hole_diameter_mm,
            "hole_spacing_mm": hole_spacing_mm,
            "name": name,
        }
    )
    if hole_y_mm is not None:
        target["hole_y_mm"] = hole_y_mm
    if material is not None:
        target["material"] = material
    if currency is not None:
        target["currency"] = currency
    if unit_cost is not None:
        target["unit_cost"] = unit_cost
    result = _client(execution_mode).execute("create_l_bracket", target)
    return _json({"operation": "create_l_bracket", "target": details, "result": result})


@mcp.tool(
    name="freecad_create_l_bracket_workflow",
    description=(
        "Flujo completo para la aceptación de un soporte en L: comprueba el puente visible, "
        "crea el modelo dentro de FreeCAD, lo guarda en una copia de cliente/proyecto, "
        "lo valida, lo muestra y genera la BOM en Excel, CSV y Markdown. "
        "Usa esta herramienta cuando el usuario pida crear y mostrar un soporte en L con BOM. "
        "No inicia una creación headless ni reintenta automáticamente después de un timeout. "
        "Requiere confirm=true."
    ),
)
def freecad_create_l_bracket_workflow(
    client: str = Field(description="Cliente para separar el trabajo"),
    project: str = Field(description="Proyecto para separar el trabajo"),
    base_length_mm: float = Field(default=80, gt=0, description="Largo de la base y la placa vertical"),
    base_depth_mm: float = Field(default=50, gt=0, description="Fondo de la placa base"),
    plate_thickness_mm: float = Field(default=5, gt=0, description="Espesor de las placas"),
    vertical_height_mm: float = Field(default=50, gt=0, description="Altura de la placa vertical"),
    hole_diameter_mm: float = Field(default=6, gt=0, description="Diámetro de las perforaciones"),
    hole_spacing_mm: float = Field(default=40, gt=0, description="Distancia entre centros"),
    hole_y_mm: float | None = Field(default=None, description="Posición de los centros desde el frente"),
    name: str = Field(default="SoporteL", description="Nombre técnico del modelo"),
    material: str | None = Field(default=None, description="Material de la pieza"),
    currency: str | None = Field(default=None, description="Moneda del costo: MXN, COP o USD"),
    unit_cost: float | None = Field(default=None, ge=0, description="Costo unitario opcional"),
    confirm: bool = Field(default=False, description="Debe ser true después de confirmar"),
) -> str:
    details = {
        "client": client,
        "project": project,
        "operation": "crear, validar, mostrar y generar BOM de un soporte en L",
        "execution_mode": "visible",
        "outputs": ["FCStd", "xlsx", "csv", "md"],
    }
    if not confirm:
        return _confirmation("crear soporte en L y generar BOM", "new_document", details) or ""

    visible = FreeCADClient("visible")
    try:
        session = visible.ensure_visible_session()
    except Exception as exc:
        return _json(
            {
                "ok": False,
                "stage": "visible_session",
                "no_files_created": True,
                "message": (
                    "No se inició la creación porque el MCP no pudo preparar una sesión visible de FreeCAD. "
                    "No se creó modelo ni BOM."
                ),
                "error": str(exc),
                "process_state": visible.freecad_process_state(),
                "next_action": (
                    "Revisa el PID indicado. Si es un proceso oculto, usa "
                    "freecad_reset_stale_session con confirmación explícita y vuelve a solicitar el flujo. "
                    "No se hizo un fallback headless."
                ),
            }
        )

    target, target_details = _target_parameters(
        source_path=None,
        client=client,
        project=project,
        target_mode="new_document",
        confirm=True,
        default_name=name,
    )
    target.update(
        {
            "base_length_mm": base_length_mm,
            "base_depth_mm": base_depth_mm,
            "plate_thickness_mm": plate_thickness_mm,
            "vertical_height_mm": vertical_height_mm,
            "hole_diameter_mm": hole_diameter_mm,
            "hole_spacing_mm": hole_spacing_mm,
            "name": name,
        }
    )
    if hole_y_mm is not None:
        target["hole_y_mm"] = hole_y_mm
    if material is not None:
        target["material"] = material
    if currency is not None:
        target["currency"] = currency
    if unit_cost is not None:
        target["unit_cost"] = unit_cost

    try:
        created = visible.execute("create_l_bracket", target)
        source_path = created.get("document")
        if not source_path:
            raise RuntimeError("FreeCAD creó una respuesta sin ruta verificable del documento")
        shown = visible.execute("open_document", {"source_path": source_path})
        inspected = visible.execute("inspect_document", {"source_path": source_path})
        directories = ensure_project(client, project)
        catalog_path = str(directories["catalogs"] / "materials.csv")
        bom = visible.execute(
            "generate_bom",
            {"source_path": source_path, "catalog_path": catalog_path},
        )
        files = export_bom(bom, directories["outputs"], "BOM", ["xlsx", "csv", "md"])
        return _json(
            {
                "ok": True,
                "workflow": "freecad_create_l_bracket_workflow",
                "execution_mode": "visible",
                "session": session,
                "target": target_details,
                "document": source_path,
                "created": created,
                "shown": shown,
                "inspection": inspected,
                "bom": bom,
                "files": files,
            }
        )
    except Exception as exc:
        return _json(
            {
                "ok": False,
                "stage": "visible_workflow",
                "message": "El flujo visible de FreeCAD falló antes de completar todos los resultados.",
                "error": str(exc),
                "target": target_details,
                "next_action": (
                    "No repitas automáticamente una escritura. Conserva el mensaje, revisa el estado "
                    "del documento en FreeCAD y solicita un diagnóstico antes de reintentar."
                ),
            }
        )


@mcp.tool(
    name="freecad_boolean_operation",
    description=(
        "Aplica una operación booleana validada entre dos objetos existentes: cut, fuse o common. "
        "Requiere confirm=true y usa una copia de trabajo por defecto."
    ),
)
def freecad_boolean_operation(
    operation: Literal["cut", "fuse", "common"] = Field(description="Operación booleana"),
    first_object: str = Field(description="Nombre técnico del primer objeto"),
    second_object: str = Field(description="Nombre técnico del segundo objeto"),
    name: str = Field(default="ResultadoBooleano", description="Nombre del resultado"),
    source_path: str | None = Field(default=None, description="Archivo FCStd de origen"),
    client: str | None = Field(default=None, description="Cliente"),
    project: str | None = Field(default=None, description="Proyecto"),
    target_mode: Literal["working_copy", "new_document", "original"] = Field(default="working_copy", description="Destino"),
    execution_mode: Literal["auto", "visible", "headless"] = Field(default="headless", description="Modo de ejecucion; headless evita abrir ventanas durante la operacion"),
    confirm: bool = Field(default=False, description="Debe ser true después de confirmar"),
) -> str:
    if not confirm:
        return _confirmation("operación booleana", target_mode, {"operation": operation, "first_object": first_object, "second_object": second_object}) or ""
    target, details = _target_parameters(source_path=source_path, client=client, project=project, target_mode=target_mode, confirm=confirm, default_name=name)
    target.update({"operation": operation, "first_object": first_object, "second_object": second_object, "name": name})
    result = _client(execution_mode).execute("boolean_operation", target)
    return _json({"operation": "boolean_operation", "target": details, "result": result})


@mcp.tool(
    name="freecad_measure_document",
    description="Calcula volumen, área y dimensiones de objetos de un documento FreeCAD. Es de solo lectura.",
)
def freecad_measure_document(
    source_path: str | None = Field(default=None, description="Ruta al FCStd o documento activo"),
    object_names: list[str] | None = Field(default=None, description="Nombres técnicos; omitir para medir todos"),
    execution_mode: Literal["auto", "visible", "headless"] = Field(default="auto", description="Modo"),
) -> str:
    return _json(_client(execution_mode).execute("measure_document", {"source_path": source_path, "object_names": object_names}))


@mcp.tool(
    name="freecad_generate_bom",
    description=(
        "Genera BOM jerárquico y plano desde un FCStd, con materiales, cantidades, peso, "
        "volumen, densidad, costo unitario, moneda y costo total. Produce Excel, CSV y Markdown. "
        "Es de solo lectura sobre el CAD original y usa FreeCAD visible por defecto."
    ),
)
def freecad_generate_bom(
    source_path: str = Field(description="Ruta completa al archivo .FCStd"),
    client: str = Field(description="Cliente para separar el proyecto"),
    project: str = Field(description="Proyecto"),
    formats: list[Literal["xlsx", "csv", "md"]] = Field(default=["xlsx", "csv", "md"], description="Formatos de salida"),
    execution_mode: Literal["auto", "visible", "headless"] = Field(default="visible", description="Modo; visible usa el puente de FreeCAD"),
    catalog_path: str | None = Field(default=None, description="Catálogo CSV; si se omite usa el del proyecto"),
) -> str:
    directories = ensure_project(client, project)
    if not catalog_path:
        catalog_path = str(directories["catalogs"] / "materials.csv")
    result = _client(execution_mode).execute(
        "generate_bom",
        {
            "source_path": source_path,
            "catalog_path": catalog_path,
        },
    )
    result["files"] = export_bom(result, directories["outputs"], "BOM", formats)
    return _json({"client": client, "project": project, "result": result})


@mcp.tool(
    name="freecad_render_view",
    description=(
        "Guarda una imagen PNG o JPG de un documento FreeCAD desde la vista visible, "
        "con cámara ortográfica, ajuste automático y vista axonométrica, superior, "
        "frontal, posterior, izquierda o derecha. Requiere confirm=true."
    ),
)
def freecad_render_view(
    source_path: str = Field(description="Ruta completa al archivo FCStd"),
    output_path: str = Field(description="Ruta completa de la imagen PNG o JPG"),
    view: Literal["axonometric", "top", "front", "rear", "left", "right"] = Field(default="axonometric", description="Vista de cámara"),
    width_px: int = Field(default=1600, gt=0, le=10000, description="Ancho de la imagen"),
    height_px: int = Field(default=1200, gt=0, le=10000, description="Alto de la imagen"),
    confirm: bool = Field(default=False, description="Debe ser true después de confirmar la generación de la imagen"),
) -> str:
    if not confirm:
        return _confirmation(
            "renderizar vista FreeCAD",
            "working_copy",
            {"source_path": source_path, "output_path": output_path, "view": view, "width_px": width_px, "height_px": height_px},
        ) or ""
    result = _client("visible").execute(
        "render_view",
        {"source_path": source_path, "output_path": output_path, "view": view, "width_px": width_px, "height_px": height_px},
    )
    return _json(result)


@mcp.tool(
    name="freecad_export_document",
    description=(
        "Exporta un documento o copia a STEP, IGES, STL, OBJ o BREP. Requiere confirm=true "
        "porque crea un archivo de salida. No modifica el FCStd original."
    ),
)
def freecad_export_document(
    source_path: str = Field(description="Ruta del FCStd"),
    output_path: str = Field(description="Ruta de salida"),
    format: Literal["stp", "step", "iges", "igs", "stl", "obj", "brep"] = Field(description="Formato"),
    execution_mode: Literal["auto", "visible", "headless"] = Field(default="visible", description="Modo; visible usa el puente de FreeCAD"),
    confirm: bool = Field(default=False, description="Debe ser true después de confirmar"),
) -> str:
    if not confirm:
        return _confirmation("exportar documento", "working_copy", {"source_path": source_path, "output_path": output_path, "format": format}) or ""
    result = _client(execution_mode).execute("export_document", {"source_path": source_path, "output_path": output_path, "format": format})
    return _json(result)


def main() -> None:
    mcp.run()


if __name__ == "__main__":
    main()



