"""Validated declarative model-plan execution inside FreeCAD.

This module is intentionally data-driven.  It accepts geometry operations, not
Python source code, so an agent can compose mechanical, architectural or
sculptural models without the MCP having a one-off tool for every object.
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any

import FreeCAD as App
import Part


def _number(value: Any, name: str, minimum: float | None = None) -> float:
    try:
        result = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{name} debe ser numérico") from exc
    if not math.isfinite(result):
        raise ValueError(f"{name} debe ser finito")
    if minimum is not None and result <= minimum:
        raise ValueError(f"{name} debe ser mayor que {minimum}")
    return result


def _vector(value: Any, name: str = "vector") -> App.Vector:
    if not isinstance(value, (list, tuple)) or len(value) != 3:
        raise ValueError(f"{name} debe ser [x, y, z]")
    return App.Vector(*(_number(item, f"{name}[{index}]") for index, item in enumerate(value)))


def _points(value: Any, name: str = "points") -> list[App.Vector]:
    if not isinstance(value, list) or len(value) < 2:
        raise ValueError(f"{name} debe contener al menos dos puntos")
    return [_vector(point, f"{name}[{index}]") for index, point in enumerate(value)]


def _same_point(first: App.Vector, second: App.Vector) -> bool:
    return all(abs(a - b) < 1e-7 for a, b in zip((first.x, first.y, first.z), (second.x, second.y, second.z)))


def _copy(shape: Any) -> Any:
    return shape.copy() if hasattr(shape, "copy") else shape


def _apply_placement(shape: Any, placement: dict[str, Any] | None) -> Any:
    if not placement:
        return shape
    result = _copy(shape)
    translation = placement.get("translation")
    if translation is not None:
        result.translate(_vector(translation, "placement.translation"))
    rotation = placement.get("rotation")
    if rotation:
        axis = _vector(rotation.get("axis", [0, 0, 1]), "placement.rotation.axis")
        origin = _vector(rotation.get("origin", [0, 0, 0]), "placement.rotation.origin")
        angle = _number(rotation.get("angle_deg", 0), "placement.rotation.angle_deg")
        result.rotate(origin, axis, angle)
    return result


def _closed_wire(points: list[App.Vector]) -> Part.Wire:
    path = list(points)
    if not _same_point(path[0], path[-1]):
        path.append(path[0])
    return Part.makePolygon(path)


def _profile(kind: str, params: dict[str, Any]) -> Any:
    filled = bool(params.get("filled", True))
    if kind == "polygon":
        points = _points(params.get("points"), "points")
        wire = _closed_wire(points) if params.get("closed", True) else Part.makePolygon(points)
        return Part.Face(wire) if filled and params.get("closed", True) else wire
    if kind == "rectangle":
        origin = _vector(params.get("origin", [0, 0, 0]), "origin")
        length = _number(params.get("length_mm"), "length_mm", 0)
        width = _number(params.get("width_mm"), "width_mm", 0)
        points = [
            origin,
            origin + App.Vector(length, 0, 0),
            origin + App.Vector(length, width, 0),
            origin + App.Vector(0, width, 0),
        ]
        wire = _closed_wire(points)
        return Part.Face(wire) if filled else wire
    if kind == "circle":
        center = _vector(params.get("center", [0, 0, 0]), "center")
        normal = _vector(params.get("normal", [0, 0, 1]), "normal")
        edge = Part.makeCircle(_number(params.get("radius_mm"), "radius_mm", 0), center, normal)
        wire = Part.Wire([edge])
        return Part.Face(wire) if filled else wire
    if kind == "ellipse":
        center = _vector(params.get("center", [0, 0, 0]), "center")
        major = _number(params.get("major_radius_mm"), "major_radius_mm", 0)
        minor = _number(params.get("minor_radius_mm"), "minor_radius_mm", 0)
        edge = Part.Ellipse(center, major, minor).toShape()
        wire = Part.Wire([edge])
        return Part.Face(wire) if filled else wire
    if kind == "bezier":
        curve = Part.BezierCurve()
        curve.setPoles(_points(params.get("points"), "points"))
        edge = curve.toShape()
        return edge
    if kind == "bspline":
        curve = Part.BSplineCurve()
        points = _points(params.get("points"), "points")
        if params.get("closed", False):
            curve.interpolate(Points=points, PeriodicFlag=True)
        else:
            curve.interpolate(Points=points)
        edge = curve.toShape()
        if filled and params.get("closed", False):
            return Part.Face(Part.Wire([edge]))
        return edge
    if kind == "panel":
        panel = _profile("polygon", {**params, "filled": True, "closed": True})
        thickness = params.get("thickness_mm")
        if thickness is not None:
            panel = panel.extrude(_vector(params.get("vector", [0, 0, thickness]), "vector"))
        return panel
    raise ValueError(f"Perfil no soportado: {kind}")


def _primitive(kind: str, params: dict[str, Any]) -> Any:
    if kind == "box":
        return Part.makeBox(
            _number(params.get("length_mm"), "length_mm", 0),
            _number(params.get("width_mm"), "width_mm", 0),
            _number(params.get("height_mm"), "height_mm", 0),
            _vector(params.get("origin", [0, 0, 0]), "origin"),
            _vector(params.get("direction", [0, 0, 1]), "direction"),
        )
    if kind == "cylinder":
        return Part.makeCylinder(
            _number(params.get("radius_mm"), "radius_mm", 0),
            _number(params.get("height_mm"), "height_mm", 0),
            _vector(params.get("origin", [0, 0, 0]), "origin"),
            _vector(params.get("direction", [0, 0, 1]), "direction"),
        )
    if kind == "sphere":
        return Part.makeSphere(
            _number(params.get("radius_mm"), "radius_mm", 0),
            _vector(params.get("center", [0, 0, 0]), "center"),
        )
    if kind == "cone":
        return Part.makeCone(
            _number(params.get("radius1_mm"), "radius1_mm", 0),
            _number(params.get("radius2_mm", 0), "radius2_mm"),
            _number(params.get("height_mm"), "height_mm", 0),
            _vector(params.get("origin", [0, 0, 0]), "origin"),
            _vector(params.get("direction", [0, 0, 1]), "direction"),
        )
    if kind == "torus":
        return Part.makeTorus(
            _number(params.get("major_radius_mm"), "major_radius_mm", 0),
            _number(params.get("minor_radius_mm"), "minor_radius_mm", 0),
            _vector(params.get("origin", [0, 0, 0]), "origin"),
            _vector(params.get("direction", [0, 0, 1]), "direction"),
        )
    if kind == "capsule":
        radius = _number(params.get("radius_mm"), "radius_mm", 0)
        length = _number(params.get("length_mm"), "length_mm", 0)
        origin = _vector(params.get("origin", [0, 0, 0]), "origin")
        direction = _vector(params.get("direction", [1, 0, 0]), "direction")
        end = origin + direction * length
        return Part.makeCylinder(radius, length, origin, direction).fuse(
            Part.makeSphere(radius, origin), Part.makeSphere(radius, end)
        )
    raise ValueError(f"Primitiva no soportada: {kind}")


def _bim_primitive(kind: str, params: dict[str, Any]) -> Any:
    """Create lightweight architectural solids with BIM metadata attached later."""
    origin = _vector(params.get("origin", [0, 0, 0]), "origin")
    if kind in {"wall", "beam", "door"}:
        length = _number(params.get("length_mm", params.get("width_mm")), "length_mm", 0)
        thickness = _number(params.get("thickness_mm", params.get("depth_mm", 100)), "thickness_mm", 0)
        height = _number(params.get("height_mm"), "height_mm", 0)
        return Part.makeBox(length, thickness, height, origin)
    if kind in {"slab", "foundation"}:
        length = _number(params.get("length_mm"), "length_mm", 0)
        width = _number(params.get("width_mm"), "width_mm", 0)
        thickness = _number(params.get("thickness_mm", params.get("height_mm")), "thickness_mm", 0)
        return Part.makeBox(length, width, thickness, origin)
    if kind == "column":
        height = _number(params.get("height_mm"), "height_mm", 0)
        if str(params.get("section", "rectangular")).lower() == "circular":
            return Part.makeCylinder(_number(params.get("radius_mm"), "radius_mm", 0), height, origin)
        return Part.makeBox(
            _number(params.get("length_mm", params.get("width_mm")), "length_mm", 0),
            _number(params.get("width_mm", params.get("depth_mm")), "width_mm", 0),
            height,
            origin,
        )
    if kind == "window":
        width = _number(params.get("width_mm"), "width_mm", 0)
        height = _number(params.get("height_mm"), "height_mm", 0)
        thickness = _number(params.get("thickness_mm", 80), "thickness_mm", 0)
        outer = Part.makeBox(width, thickness, height, origin)
        if not params.get("frame", True):
            return outer
        frame = _number(params.get("frame_mm", 50), "frame_mm", 0)
        if frame * 2 >= min(width, height):
            raise ValueError("frame_mm deja una ventana sin abertura")
        opening = Part.makeBox(width - frame * 2, thickness + 2, height - frame * 2, origin + App.Vector(frame, -1, frame))
        return outer.cut(opening)
    if kind == "roof":
        length = _number(params.get("length_mm"), "length_mm", 0)
        width = _number(params.get("width_mm"), "width_mm", 0)
        height = _number(params.get("ridge_height_mm", params.get("height_mm", 0)), "ridge_height_mm", 0)
        thickness = _number(params.get("thickness_mm", 20), "thickness_mm", 0)
        points = [
            origin,
            origin + App.Vector(0, width / 2, height),
            origin + App.Vector(0, width, 0),
            origin,
        ]
        face = Part.Face(Part.makePolygon(points))
        return face.extrude(App.Vector(length, 0, 0)).fuse(Part.makeBox(length, width, thickness, origin))
    if kind == "stairs":
        count = int(_number(params.get("count"), "count", 0))
        run = _number(params.get("run_mm"), "run_mm", 0)
        rise = _number(params.get("rise_mm"), "rise_mm", 0)
        width = _number(params.get("width_mm"), "width_mm", 0)
        if count > 500:
            raise ValueError("stairs.count no puede superar 500")
        steps = [Part.makeBox(run, width, rise * (index + 1), origin + App.Vector(run * index, 0, 0)) for index in range(count)]
        return Part.makeCompound(steps)
    raise ValueError(f"Elemento BIM no soportado: {kind}")


def _as_wire(shape: Any) -> Any:
    wires = getattr(shape, "Wires", None) or []
    if wires:
        return wires[0]
    if getattr(shape, "ShapeType", "") == "Wire":
        return shape
    if getattr(shape, "ShapeType", "") == "Edge":
        return Part.Wire([shape])
    raise ValueError("El componente de loft debe producir un perfil cerrado")


def _component_params(component: dict[str, Any]) -> dict[str, Any]:
    params = dict(component.get("params") or {})
    for key, value in component.items():
        if key not in {"id", "kind", "type", "params", "source", "sources", "first", "second", "members", "placement", "appearance", "metadata", "group", "label"}:
            params.setdefault(key, value)
    return params


def _build_shape(component: dict[str, Any], shapes: dict[str, Any]) -> Any | None:
    kind = component.get("kind", component.get("type"))
    params = _component_params(component)
    if kind in {"box", "cylinder", "sphere", "cone", "torus", "capsule"}:
        shape = _primitive(kind, params)
    elif kind in {"wall", "slab", "beam", "column", "door", "window", "roof", "stairs", "foundation"}:
        shape = _bim_primitive(kind, params)
    elif kind in {"polygon", "rectangle", "circle", "ellipse", "bezier", "bspline", "panel"}:
        shape = _profile(kind, params)
    elif kind in {"transform", "mirror", "linear_pattern", "circular_pattern", "fillet", "chamfer", "appearance", "metadata"}:
        source = component.get("source")
        if source not in shapes:
            raise ValueError(f"No existe el componente fuente: {source}")
        base = shapes[source]
        if kind == "transform" or kind in {"appearance", "metadata"}:
            shape = _apply_placement(base, component.get("placement") or params.get("placement"))
        elif kind == "mirror":
            shape = _copy(base)
            shape.mirror(
                _vector(params.get("origin", [0, 0, 0]), "origin"),
                _vector(params.get("normal", [1, 0, 0]), "normal"),
            )
        elif kind == "linear_pattern":
            count = int(_number(params.get("count"), "count", 0))
            if count > 500:
                raise ValueError("linear_pattern.count no puede superar 500")
            vector = _vector(params.get("vector", [0, 0, 1]), "vector")
            copies = []
            for index in range(count):
                copy = _copy(base)
                copy.translate(vector * index)
                copies.append(copy)
            shape = Part.makeCompound(copies)
        elif kind == "circular_pattern":
            count = int(_number(params.get("count"), "count", 0))
            if count > 500:
                raise ValueError("circular_pattern.count no puede superar 500")
            axis = _vector(params.get("axis", [0, 0, 1]), "axis")
            origin = _vector(params.get("origin", [0, 0, 0]), "origin")
            total = _number(params.get("angle_deg", 360), "angle_deg")
            copies = []
            for index in range(count):
                copy = _copy(base)
                copy.rotate(origin, axis, total * index / count)
                copies.append(copy)
            shape = Part.makeCompound(copies)
        else:
            radius = _number(params.get("radius_mm"), "radius_mm", 0)
            edges = getattr(base, "Edges", [])
            indexes = params.get("edge_indexes")
            selected = [edges[int(index) - 1] for index in indexes] if indexes else list(edges)
            if not selected:
                raise ValueError(f"{kind} no encontró aristas")
            method = "makeFillet" if kind == "fillet" else "makeChamfer"
            shape = getattr(base, method)(radius, selected)
    elif kind in {"extrude", "revolve", "sweep", "offset", "thicken"}:
        source = component.get("source")
        if source not in shapes:
            raise ValueError(f"No existe el componente fuente: {source}")
        base = shapes[source]
        if kind == "extrude":
            shape = base.extrude(_vector(params.get("vector"), "vector"))
        elif kind == "revolve":
            shape = base.revolve(
                _vector(params.get("origin", [0, 0, 0]), "origin"),
                _vector(params.get("axis", [0, 0, 1]), "axis"),
                _number(params.get("angle_deg", 360), "angle_deg"),
            )
        elif kind == "sweep":
            path_id = params.get("path")
            if path_id not in shapes:
                raise ValueError(f"No existe el componente path: {path_id}")
            profile_wire = _as_wire(base)
            path_wire = _as_wire(shapes[path_id])
            shape = path_wire.makePipeShell([profile_wire], bool(params.get("solid", True)), bool(params.get("frenet", False)))
        elif kind == "offset":
            if not hasattr(base, "makeOffset2D"):
                raise ValueError("FreeCAD no expone makeOffset2D para este perfil")
            shape = base.makeOffset2D(_number(params.get("distance_mm"), "distance_mm"))
        else:
            vector = params.get("vector")
            if vector is None:
                distance = _number(params.get("distance_mm"), "distance_mm")
                direction = _vector(params.get("direction", [0, 0, 1]), "direction")
                vector = [direction.x * distance, direction.y * distance, direction.z * distance]
            shape = base.extrude(_vector(vector, "vector"))
    elif kind in {"fuse", "cut", "common", "compound"}:
        sources = component.get("sources") or []
        if not sources and component.get("first") and component.get("second"):
            sources = [component["first"], component["second"]]
        if len(sources) < 2:
            raise ValueError(f"{kind} necesita al menos dos fuentes")
        source_shapes = [shapes[source] for source in sources]
        if kind == "compound":
            shape = Part.makeCompound(source_shapes)
        else:
            shape = source_shapes[0]
            for other in source_shapes[1:]:
                shape = getattr(shape, kind)(other)
    elif kind == "loft":
        sources = component.get("sources") or []
        if len(sources) < 2:
            raise ValueError("loft necesita al menos dos perfiles")
        shape = Part.makeLoft([_as_wire(shapes[source]) for source in sources], bool(params.get("solid", True)), bool(params.get("ruled", False)))
    elif kind in {"group", "assembly", "room", "joint"}:
        return None
    else:
        raise ValueError(f"Operación no implementada: {kind}")
    return _apply_placement(shape, component.get("placement"))


def _color(value: Any) -> tuple[float, float, float] | None:
    if isinstance(value, str) and value.startswith("#") and len(value) == 7:
        return tuple(int(value[index : index + 2], 16) / 255 for index in (1, 3, 5))
    if isinstance(value, (list, tuple)) and len(value) == 3:
        values = [float(item) for item in value]
        if max(values) > 1:
            values = [item / 255 for item in values]
        if all(0 <= item <= 1 for item in values):
            return tuple(values)
    return None


def _set_appearance(obj: Any, appearance: dict[str, Any] | None) -> None:
    if not appearance:
        return
    view = getattr(obj, "ViewObject", None)
    if view is None:
        return
    color = _color(appearance.get("color"))
    if color:
        view.ShapeColor = color
    line_color = _color(appearance.get("line_color"))
    if line_color:
        view.LineColor = line_color
    if "transparency" in appearance:
        view.Transparency = max(0, min(100, int(appearance["transparency"])))
    if appearance.get("display_mode"):
        view.DisplayMode = str(appearance["display_mode"])


def _set_metadata(obj: Any, metadata: dict[str, Any] | None) -> None:
    if not metadata:
        return
    type_map = {"quantity": "App::PropertyFloat", "unit_cost": "App::PropertyFloat"}
    for key, value in metadata.items():
        property_name = "".join(part.capitalize() for part in str(key).split("_"))
        property_type = type_map.get(key, "App::PropertyString")
        try:
            obj.addProperty(property_type, property_name, "MCP")
        except Exception:
            pass
        try:
            setattr(obj, property_name, float(value) if property_type.endswith("Float") else str(value))
        except Exception:
            pass


def _shape_info(obj: Any) -> dict[str, Any]:
    shape = getattr(obj, "Shape", None)
    result = {"id": getattr(obj, "Name", ""), "label": getattr(obj, "Label", "")}
    if shape is None:
        return result
    result["volume"] = float(getattr(shape, "Volume", 0.0))
    result["area"] = float(getattr(shape, "Area", 0.0))
    bound = getattr(shape, "BoundBox", None)
    if bound:
        result["dimensions_mm"] = {"length": float(bound.XLength), "width": float(bound.YLength), "height": float(bound.ZLength)}
    return result


def build_model(parameters: dict[str, Any]) -> dict[str, Any]:
    plan = parameters["model_plan"]
    doc = parameters.get("source_path")
    if doc:
        source = Path(doc).expanduser().resolve()
        if not source.exists():
            raise FileNotFoundError(f"No existe el archivo FreeCAD: {source}")
        document = App.openDocument(str(source))
    else:
        document = App.ActiveDocument or App.newDocument("FreeCADMCP")
    if plan.get("name"):
        document.Label = str(plan["name"])

    shapes: dict[str, Any] = {}
    objects: dict[str, Any] = {}
    groups: dict[str, Any] = {}
    components_info: list[dict[str, Any]] = []

    def group_for(name: str) -> Any:
        if name not in groups:
            groups[name] = document.addObject("App::DocumentObjectGroup", name.replace(" ", "_"))
            groups[name].Label = name
        return groups[name]

    for component in plan["components"]:
        component_id = component["id"]
        shape = _build_shape(component, shapes)
        kind = component.get("kind", component.get("type"))
        if shape is not None:
            obj = document.addObject("Part::Feature", component_id.replace(" ", "_"))
            obj.Label = component.get("label") or component_id
            obj.Shape = shape
            _set_appearance(obj, component.get("appearance"))
            _set_metadata(obj, component.get("metadata"))
            objects[component_id] = obj
            shapes[component_id] = shape
            components_info.append(_shape_info(obj))
        elif kind in {"group", "assembly", "room"}:
            obj = group_for(component.get("label") or component_id)
            objects[component_id] = obj
            _set_metadata(obj, component.get("metadata"))
            components_info.append({"id": component_id, "label": obj.Label, "kind": kind})
        elif kind == "joint":
            obj = document.addObject("App::FeaturePython", component_id.replace(" ", "_"))
            obj.Label = component.get("label") or component_id
            params = _component_params(component)
            joint_metadata = dict(component.get("metadata") or {})
            for key in ("joint_type", "parent", "child", "axis", "limits"):
                if key in params:
                    joint_metadata[key] = params[key]
            _set_metadata(obj, joint_metadata)
            objects[component_id] = obj
            components_info.append({"id": component_id, "label": obj.Label, "kind": kind, "joint": joint_metadata})
        else:
            raise ValueError(f"El componente {component_id} no produjo geometría")

        requested_groups = component.get("group")
        if isinstance(requested_groups, str):
            requested_groups = [requested_groups]
        for group_name in requested_groups or []:
            group_for(str(group_name)).addObject(obj)

    for component in plan["components"]:
        kind = component.get("kind", component.get("type"))
        if kind in {"group", "assembly", "room"}:
            group_object = objects[component["id"]]
            for member in component.get("members", []):
                if member not in objects:
                    raise ValueError(f"El grupo referencia un componente inexistente: {member}")
                group_object.addObject(objects[member])

    for group in plan.get("groups", []):
        if not isinstance(group, dict):
            raise ValueError("Cada grupo debe ser un objeto")
        group_object = group_for(str(group.get("name") or group.get("id") or "Grupo"))
        for member in group.get("members", []):
            if member not in objects:
                raise ValueError(f"El grupo referencia un componente inexistente: {member}")
            group_object.addObject(objects[member])

    document.recompute()
    save_path = parameters.get("save_path")
    if save_path:
        Path(save_path).parent.mkdir(parents=True, exist_ok=True)
        document.saveAs(str(Path(save_path).resolve()))
    return {
        "document": getattr(document, "FileName", ""),
        "label": getattr(document, "Label", getattr(document, "Name", "")),
        "components": components_info,
        "groups": sorted(groups),
        "count": len(components_info),
        "model_name": plan.get("name", "FreeCADModel"),
    }

