from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from bom import generate_bom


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
    "create_box": create_box,
    "create_cylinder": create_cylinder,
    "boolean_operation": boolean_operation,
    "measure_document": measure_document,
    "generate_bom": generate_document_bom,
    "export_document": export_document,
}


def execute(operation: str, parameters: dict[str, Any]) -> dict[str, Any]:
    if operation not in DISPATCH:
        raise ValueError(f"Operación no validada: {operation}")
    return DISPATCH[operation](parameters)

