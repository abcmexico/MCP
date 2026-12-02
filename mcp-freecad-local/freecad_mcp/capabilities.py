"""Capability registry and validation for declarative FreeCAD model plans.

The MCP keeps a stable tool surface and grows through validated operations in a
model plan.  This avoids creating one hard-coded tool per object while keeping
arbitrary Python execution outside the contract.
"""

from __future__ import annotations

import json
import math
from typing import Any


CAPABILITY_VERSION = "0.1"
MAX_PLAN_BYTES = 1_000_000
MAX_COMPONENTS = 2_000

SERVICE_CAPABILITIES: dict[str, dict[str, Any]] = {
    "sheet_cutting": {
        "tools": ["freecad_optimize_sheet_layout"],
        "formats": ["dxf", "svg", "csv", "json"],
        "optional_formats": ["dwg"],
        "features": ["kerf", "margin", "spacing", "rotation", "grain_lock", "utilization"],
        "algorithm": "deterministic bottom-left envelope heuristic; not a global optimum",
    },
    "rendering": {
        "tools": ["freecad_render_view"],
        "formats": ["png", "jpg"],
        "features": ["camera_view", "fit_all", "orthographic_presentation"],
    },
    "bim": {
        "tools": ["freecad_bim_capabilities"],
        "features": ["walls", "slabs", "beams", "columns", "doors", "windows", "roofs", "stairs", "levels", "rooms", "metadata"],
        "limitation": "No sustituye todavía un modelo IFC completo ni un motor de detección de interferencias.",
    },
    "assembly": {
        "tools": ["freecad_assembly_capabilities"],
        "features": ["components", "groups", "joints_metadata", "placements"],
        "limitation": "Las juntas se registran y validan; el solucionador cinemático aún no está implementado.",
    },
}


CAPABILITIES: dict[str, dict[str, Any]] = {
    "primitives": {
        "operations": ["box", "cylinder", "sphere", "cone", "torus", "capsule"],
        "description": "Volúmenes base para piezas mecánicas, arquitectura y composición escultórica.",
    },
    "profiles": {
        "operations": ["polygon", "rectangle", "circle", "ellipse", "bezier", "bspline", "panel"],
        "description": "Perfiles 2D y curvas para alas, carrocerías, paneles, techos y siluetas orgánicas.",
    },
    "solid_operations": {
        "operations": ["extrude", "revolve", "loft", "sweep", "offset", "thicken", "fuse", "cut", "common", "compound"],
        "description": "Construcción de sólidos y composición de componentes.",
    },
    "shape_operations": {
        "operations": ["transform", "mirror", "linear_pattern", "circular_pattern", "fillet", "chamfer"],
        "description": "Transformaciones, simetrías, patrones y acabados geométricos.",
    },
    "presentation": {
        "operations": ["appearance", "group", "metadata"],
        "description": "Color, transparencia, grupos, nombres y datos para BOM.",
    },
    "bim": {
        "operations": ["wall", "slab", "beam", "column", "door", "window", "roof", "stairs", "foundation", "room"],
        "description": "Elementos arquitectónicos parametrizados con metadatos BIM básicos.",
    },
    "assembly": {
        "operations": ["assembly", "joint"],
        "description": "Agrupación de componentes y juntas declarativas verificables.",
    },
    "future_extensions": {
        "operations": ["sketch_constraints", "assemblies", "joints", "sheet_metal", "weld_beads", "architecture_presets"],
        "description": "Puntos de extensión versionados; no se ejecutan hasta estar implementados y validados.",
    },
}

SUPPORTED_KINDS = {
    operation
    for group in CAPABILITIES.values()
    if group is not CAPABILITIES["future_extensions"]
    for operation in group["operations"]
}

_FORBIDDEN_KEYS = {
    "code",
    "python",
    "script",
    "eval",
    "exec",
    "system",
    "shell",
    "subprocess",
    "command",
}


def capability_manifest() -> dict[str, Any]:
    """Return a machine-readable manifest for agent planning."""

    return {
        "capability_version": CAPABILITY_VERSION,
        "tool": "freecad_create_model",
        "planning_rule": (
            "Compose a model from validated components. Do not invent a result "
            "when a requested operation is not in supported_operations."
        ),
        "supported_operations": sorted(SUPPORTED_KINDS),
        "groups": CAPABILITIES,
        "services": SERVICE_CAPABILITIES,
        "limits": {
            "max_plan_bytes": MAX_PLAN_BYTES,
            "max_components": MAX_COMPONENTS,
        },
        "safety": {
            "arbitrary_python": False,
            "external_computer_control": False,
            "writes_require_confirmation": True,
        },
    }


def _walk_forbidden(value: Any, path: str = "plan") -> None:
    if isinstance(value, dict):
        for key, child in value.items():
            key_text = str(key).lower()
            if key_text in _FORBIDDEN_KEYS:
                raise ValueError(f"La clave '{key}' no está permitida en {path}")
            _walk_forbidden(child, f"{path}.{key}")
    elif isinstance(value, list):
        for index, child in enumerate(value):
            _walk_forbidden(child, f"{path}[{index}]")
    elif isinstance(value, float) and not math.isfinite(value):
        raise ValueError(f"El valor numérico de {path} no es finito")


def validate_model_plan(plan: dict[str, Any]) -> dict[str, Any]:
    """Validate and normalize the public model-plan contract.

    The validator is deliberately independent from FreeCAD so it can be tested
    without starting the CAD application and can fail before any file is made.
    """

    if not isinstance(plan, dict):
        raise ValueError("model_plan debe ser un objeto JSON")
    serialized = json.dumps(plan, ensure_ascii=False, separators=(",", ":"), default=str)
    if len(serialized.encode("utf-8")) > MAX_PLAN_BYTES:
        raise ValueError(f"model_plan excede el límite de {MAX_PLAN_BYTES} bytes")
    _walk_forbidden(plan)

    components = plan.get("components", plan.get("items"))
    if not isinstance(components, list) or not components:
        raise ValueError("model_plan.components debe contener al menos un componente")
    if len(components) > MAX_COMPONENTS:
        raise ValueError(f"model_plan supera el máximo de {MAX_COMPONENTS} componentes")

    ids: set[str] = set()
    for index, component in enumerate(components):
        if not isinstance(component, dict):
            raise ValueError(f"components[{index}] debe ser un objeto")
        component_id = component.get("id")
        kind = component.get("kind", component.get("type"))
        if not isinstance(component_id, str) or not component_id.strip():
            raise ValueError(f"components[{index}].id es obligatorio")
        if component_id in ids:
            raise ValueError(f"El id de componente está repetido: {component_id}")
        ids.add(component_id)
        if not isinstance(kind, str) or kind not in SUPPORTED_KINDS:
            supported = ", ".join(sorted(SUPPORTED_KINDS))
            raise ValueError(
                f"La operación '{kind}' no está disponible para components[{index}]. "
                f"Capacidades soportadas: {supported}"
            )

    for index, component in enumerate(components):
        references = []
        for key in ("source", "first", "second"):
            if key in component:
                references.append(component[key])
        references.extend(component.get("sources", []))
        references.extend(component.get("members", []))
        for reference in references:
            if not isinstance(reference, str) or reference not in ids:
                raise ValueError(f"Referencia inválida en components[{index}]: {reference}")

    normalized = dict(plan)
    normalized["components"] = components
    normalized.pop("items", None)
    normalized.setdefault("name", "FreeCADModel")
    return normalized

