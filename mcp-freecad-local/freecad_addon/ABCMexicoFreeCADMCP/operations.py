from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from bom import generate_bom
from modeling import build_model


ALLOWED_EXPORTS = {"stp", "step", "iges", "igs", "stl", "obj", "brep"}


def _safe_name(value: str) -> str:
    return "".join(char if char.isalnum() or char in "_-" else "_" for char in value) or "MCPObject"


def _open_document(source_path: str | None):
    import FreeCAD as App

    if source_path:
        source = Path(source_path).expanduser().resolve()
        if not source.exists():
            raise FileNotFoundError(f"No existe el archivo FreeCAD: {source}")
        for document in App.listDocuments().values():
            if Path(getattr(document, "FileName", "")).resolve() == source:
                return document
        return App.openDocument(str(source))
    return App.ActiveDocument or App.newDocument("FreeCADMCP")


def _save_if_requested(doc: Any, save_path: str | None) -> None:
    if save_path:
        Path(save_path).parent.mkdir(parents=True, exist_ok=True)
        doc.recompute()
        doc.saveAs(str(Path(save_path).resolve()))


def _shape_info(obj: Any) -> dict[str, Any]:
    shape = getattr(obj, "Shape", None)
    result = {"name": getattr(obj, "Name", ""), "label": getattr(obj, "Label", "")}
    if shape is None:
        return result
    for key in ("Volume", "Area"):
        try:
            result[key.lower()] = float(getattr(shape, key))
        except Exception:
            result[key.lower()] = None
    try:
        bound = shape.BoundBox
        result["dimensions_mm"] = {
            "length": float(bound.XLength),
            "width": float(bound.YLength),
            "height": float(bound.ZLength),
        }
    except Exception:
        result["dimensions_mm"] = None
    return result


def inspect_document(parameters: dict[str, Any]) -> dict[str, Any]:
    doc = _open_document(parameters.get("source_path"))
    objects = []
    for obj in getattr(doc, "Objects", []) or []:
        properties = {}
        for property_name in getattr(obj, "PropertiesList", []) or []:
            try:
                value = getattr(obj, property_name)
                if hasattr(value, "Value"):
                    value = value.Value
                json.dumps(value)
                properties[property_name] = value
            except Exception:
                properties[property_name] = str(getattr(obj, property_name, ""))
        data = _shape_info(obj)
        data["type_id"] = getattr(obj, "TypeId", "")
        data["properties"] = properties
        objects.append(data)
    return {
        "document": getattr(doc, "Label", getattr(doc, "Name", "")),
        "file_name": getattr(doc, "FileName", ""),
        "objects": objects,
        "count": len(objects),
    }


def open_document(parameters: dict[str, Any]) -> dict[str, Any]:
    """Open a validated FCStd file in the active FreeCAD GUI and fit the view."""
    import FreeCADGui as Gui

    source_path = parameters.get("source_path")
    if not source_path:
        raise ValueError("source_path es obligatorio para mostrar un documento")
    doc = _open_document(source_path)
    try:
        Gui.activeDocument().activeView().viewAxonometric()
        Gui.activeDocument().activeView().fitAll()
    except Exception:
        # Opening remains successful even if a particular view command is unavailable.
        pass
    return {
        "document": getattr(doc, "Label", getattr(doc, "Name", "")),
        "file_name": getattr(doc, "FileName", ""),
        "visible": True,
    }


def create_box(parameters: dict[str, Any]) -> dict[str, Any]:
    doc = _open_document(parameters.get("source_path"))
    name = _safe_name(parameters.get("name", "Caja"))
    obj = doc.addObject("Part::Box", name)
    obj.Label = parameters.get("label") or name
    obj.Length = float(parameters["length_mm"])
    obj.Width = float(parameters["width_mm"])
    obj.Height = float(parameters["height_mm"])
    doc.recompute()
    _save_if_requested(doc, parameters.get("save_path"))
    return {"created": _shape_info(obj), "document": getattr(doc, "FileName", "")}


def create_cylinder(parameters: dict[str, Any]) -> dict[str, Any]:
    doc = _open_document(parameters.get("source_path"))
    name = _safe_name(parameters.get("name", "Cilindro"))
    obj = doc.addObject("Part::Cylinder", name)
    obj.Label = parameters.get("label") or name
    obj.Radius = float(parameters["radius_mm"])
    obj.Height = float(parameters["height_mm"])
    doc.recompute()
    _save_if_requested(doc, parameters.get("save_path"))
    return {"created": _shape_info(obj), "document": getattr(doc, "FileName", "")}


def create_model(parameters: dict[str, Any]) -> dict[str, Any]:
    """Build a validated declarative model plan without executing source code."""

    return build_model(parameters)


def boolean_operation(parameters: dict[str, Any]) -> dict[str, Any]:
    doc = _open_document(parameters.get("source_path"))
    first = doc.getObject(parameters["first_object"])
    second = doc.getObject(parameters["second_object"])
    if first is None or second is None:
        raise ValueError("No se encontraron los dos objetos de la operación booleana")
    operation = parameters["operation"]
    type_id = {"cut": "Part::Cut", "fuse": "Part::Fuse", "common": "Part::Common"}[operation]
    result = doc.addObject(type_id, _safe_name(parameters.get("name", f"{operation}_result")))
    result.Base = first
    result.Tool = second
    doc.recompute()
    _save_if_requested(doc, parameters.get("save_path"))
    return {"result": _shape_info(result), "document": getattr(doc, "FileName", "")}


def create_l_bracket(parameters: dict[str, Any]) -> dict[str, Any]:
    """Create a validated L-bracket with two through-holes as one final feature."""
    import FreeCAD as App
    import Part

    length = float(parameters["base_length_mm"])
    depth = float(parameters["base_depth_mm"])
    thickness = float(parameters["plate_thickness_mm"])
    height = float(parameters["vertical_height_mm"])
    hole_diameter = float(parameters["hole_diameter_mm"])
    hole_spacing = float(parameters["hole_spacing_mm"])
    hole_y = float(parameters.get("hole_y_mm", depth * 0.65))
    if length <= hole_spacing + hole_diameter:
        raise ValueError("base_length_mm debe dejar espacio para las dos perforaciones")
    if not (hole_diameter / 2 < hole_y < depth - hole_diameter / 2):
        raise ValueError("hole_y_mm debe quedar dentro de la placa base")

    doc = _open_document(parameters.get("source_path"))
    base = Part.makeBox(length, depth, thickness)
    vertical = Part.makeBox(length, thickness, height, App.Vector(0, 0, thickness))
    shape = base.fuse(vertical)
    x_positions = ((length - hole_spacing) / 2, (length + hole_spacing) / 2)
    for x_position in x_positions:
        cutter = Part.makeCylinder(
            hole_diameter / 2,
            thickness + 2,
            App.Vector(x_position, hole_y, -1),
        )
        shape = shape.cut(cutter)

    name = _safe_name(parameters.get("name", "SoporteL"))
    obj = doc.addObject("Part::Feature", name)
    obj.Label = parameters.get("label") or "Soporte en L"
    obj.Shape = shape
    obj.addProperty("App::PropertyString", "PartNumber", "BOM")
    obj.PartNumber = parameters.get("part_number") or "Soporte-L"
    obj.addProperty("App::PropertyString", "Description", "BOM")
    obj.Description = "Soporte en L con dos perforaciones"
    obj.addProperty("App::PropertyString", "Material", "BOM")
    obj.Material = parameters.get("material") or ""
    obj.addProperty("App::PropertyString", "Currency", "BOM")
    obj.Currency = parameters.get("currency") or ""
    obj.addProperty("App::PropertyFloat", "Quantity", "BOM")
    obj.Quantity = 1
    provided_unit_cost = parameters.get("unit_cost")
    if provided_unit_cost is not None and str(provided_unit_cost).strip() != "":
        obj.addProperty("App::PropertyFloat", "UnitCost", "BOM")
        obj.UnitCost = float(provided_unit_cost)
    obj.addProperty("App::PropertyString", "Geometry", "BOM")
    obj.Geometry = (
        f"base={length}x{depth}x{thickness} mm; vertical={length}x{thickness}x{height} mm; "
        f"holes=2 diametro={hole_diameter} mm spacing={hole_spacing} mm"
    )
    try:
        obj.ViewObject.ShapeColor = (0.72, 0.72, 0.78)
    except Exception:
        pass
    doc.recompute()
    _save_if_requested(doc, parameters.get("save_path"))
    return {
        "created": _shape_info(obj),
        "document": getattr(doc, "FileName", ""),
        "holes": 2,
        "base_length_mm": length,
        "base_depth_mm": depth,
        "plate_thickness_mm": thickness,
        "vertical_height_mm": height,
    }


def measure_document(parameters: dict[str, Any]) -> dict[str, Any]:
    doc = _open_document(parameters.get("source_path"))
    requested = parameters.get("object_names") or [obj.Name for obj in doc.Objects]
    measured = []
    for name in requested:
        obj = doc.getObject(name)
        if obj is not None:
            measured.append(_shape_info(obj))
    return {"measurements": measured, "count": len(measured)}


def generate_document_bom(parameters: dict[str, Any]) -> dict[str, Any]:
    doc = _open_document(parameters.get("source_path"))
    payload = generate_bom(doc, parameters.get("catalog_path"))
    return payload


def render_view(parameters: dict[str, Any]) -> dict[str, Any]:
    """Save a reproducible presentation image from the active FreeCAD GUI."""
    import FreeCADGui as Gui

    doc = _open_document(parameters.get("source_path"))
    view = Gui.activeDocument().activeView()
    requested_view = str(parameters.get("view", "axonometric")).lower()
    if requested_view == "top":
        view.viewTop()
    elif requested_view == "front":
        view.viewFront()
    elif requested_view == "rear":
        view.viewRear()
    elif requested_view == "left":
        view.viewLeft()
    elif requested_view == "right":
        view.viewRight()
    else:
        view.viewAxonometric()
    view.fitAll()
    target = Path(parameters["output_path"]).expanduser().resolve()
    target.parent.mkdir(parents=True, exist_ok=True)
    width = int(parameters.get("width_px", 1600))
    height = int(parameters.get("height_px", 1200))
    if width <= 0 or height <= 0 or width > 10000 or height > 10000:
        raise ValueError("width_px y height_px deben estar entre 1 y 10000")
    view.saveImage(str(target), width, height, "Current")
    return {
        "output_path": str(target),
        "document": getattr(doc, "FileName", ""),
        "view": requested_view,
        "width_px": width,
        "height_px": height,
    }


def export_document(parameters: dict[str, Any]) -> dict[str, Any]:
    import FreeCAD as App
    import Part

    doc = _open_document(parameters.get("source_path"))
    extension = str(parameters["format"]).lower().lstrip(".")
    if extension not in ALLOWED_EXPORTS:
        raise ValueError(f"Formato no permitido. Usa: {', '.join(sorted(ALLOWED_EXPORTS))}")
    target = Path(parameters["output_path"]).expanduser().resolve()
    target.parent.mkdir(parents=True, exist_ok=True)
    objects = list(getattr(doc, "Objects", []) or [])
    if extension in {"stp", "step", "iges", "igs", "brep"}:
        Part.export(objects, str(target))
    else:
        import Mesh

        Mesh.export(objects, str(target))
    return {"output_path": str(target), "document": getattr(doc, "FileName", "")}


DISPATCH = {
    "inspect_document": inspect_document,
    "open_document": open_document,
    "create_box": create_box,
    "create_cylinder": create_cylinder,
    "create_model": create_model,
    "create_l_bracket": create_l_bracket,
    "boolean_operation": boolean_operation,
    "measure_document": measure_document,
    "generate_bom": generate_document_bom,
    "render_view": render_view,
    "export_document": export_document,
}


def execute(operation: str, parameters: dict[str, Any]) -> dict[str, Any]:
    if operation not in DISPATCH:
        raise ValueError(f"Operación no validada: {operation}")
    return DISPATCH[operation](parameters)

