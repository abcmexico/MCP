"""2D sheet-cutting nesting and interchange outputs.

The optimizer is deliberately deterministic and conservative.  It places
rectangular or polygonal part envelopes with a bottom-left heuristic; it does
not claim a global optimum and it never hides kerf, margins or rotation rules.
"""

from __future__ import annotations

import csv
import json
import math
import os
from pathlib import Path
from typing import Any


MAX_PARTS = 5000


def _positive(value: Any, name: str, allow_zero: bool = False) -> float:
    try:
        result = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{name} debe ser numérico") from exc
    if not math.isfinite(result) or (result < 0 if allow_zero else result <= 0):
        relation = "mayor o igual que 0" if allow_zero else "mayor que 0"
        raise ValueError(f"{name} debe ser {relation}")
    return result


def _normalise_part(part: dict[str, Any], index: int) -> dict[str, Any]:
    part_id = str(part.get("id") or f"pieza_{index + 1}")
    outline = part.get("outline")
    if outline:
        if not isinstance(outline, list) or len(outline) < 3:
            raise ValueError(f"{part_id}.outline debe tener al menos tres puntos")
        points = [(float(point[0]), float(point[1])) for point in outline]
        min_x = min(point[0] for point in points)
        min_y = min(point[1] for point in points)
        points = [(x - min_x, y - min_y) for x, y in points]
        width = max(point[0] for point in points)
        height = max(point[1] for point in points)
    else:
        width = _positive(part.get("width_mm"), f"{part_id}.width_mm")
        height = _positive(part.get("height_mm"), f"{part_id}.height_mm")
        points = [(0.0, 0.0), (width, 0.0), (width, height), (0.0, height)]
    quantity = int(_positive(part.get("quantity", 1), f"{part_id}.quantity"))
    if quantity > MAX_PARTS:
        raise ValueError(f"{part_id}.quantity supera el límite permitido")
    return {
        "id": part_id,
        "width_mm": width,
        "height_mm": height,
        "outline": points,
        "quantity": quantity,
        "rotatable": bool(part.get("rotatable", True)),
        "grain": str(part.get("grain", "none")).lower(),
        "material": part.get("material"),
        "metadata": part.get("metadata") or {},
    }


def _rotated_outline(points: list[tuple[float, float]], angle: int) -> list[tuple[float, float]]:
    if angle == 0:
        return points
    rotated = [(-y, x) for x, y in points]
    min_x = min(point[0] for point in rotated)
    min_y = min(point[1] for point in rotated)
    return [(x - min_x, y - min_y) for x, y in rotated]


def _overlap(first: dict[str, Any], second: dict[str, Any], gap: float) -> bool:
    return not (
        first["x"] + first["width_mm"] + gap <= second["x"]
        or second["x"] + second["width_mm"] + gap <= first["x"]
        or first["y"] + first["height_mm"] + gap <= second["y"]
        or second["y"] + second["height_mm"] + gap <= first["y"]
    )


def _place_on_sheet(
    part: dict[str, Any],
    sheet: dict[str, Any],
    placed: list[dict[str, Any]],
    gap: float,
) -> dict[str, Any] | None:
    usable_width = sheet["width_mm"] - 2 * sheet["margin_mm"]
    usable_height = sheet["height_mm"] - 2 * sheet["margin_mm"]
    orientations = [0]
    if part["rotatable"] and part["grain"] == "none" and abs(part["width_mm"] - part["height_mm"]) > 1e-9:
        orientations.append(90)
    candidates = {(sheet["margin_mm"], sheet["margin_mm"])}
    for existing in placed:
        candidates.add((existing["x"] + existing["width_mm"] + gap, existing["y"]))
        candidates.add((existing["x"], existing["y"] + existing["height_mm"] + gap))
    options = []
    for angle in orientations:
        outline = _rotated_outline(part["outline"], angle)
        width = max(point[0] for point in outline)
        height = max(point[1] for point in outline)
        if width > usable_width or height > usable_height:
            continue
        for x, y in candidates:
            candidate = {
                "x": x,
                "y": y,
                "width_mm": width,
                "height_mm": height,
                "rotation_deg": angle,
            }
            if x + width > sheet["width_mm"] - sheet["margin_mm"] + 1e-9:
                continue
            if y + height > sheet["height_mm"] - sheet["margin_mm"] + 1e-9:
                continue
            if any(_overlap(candidate, existing, gap) for existing in placed):
                continue
            options.append((y, x, angle, candidate, outline))
    if not options:
        return None
    _, _, angle, result, outline = min(options, key=lambda item: (item[0], item[1], item[2]))
    result["rotation_deg"] = angle
    result["outline"] = outline
    return result


def optimize_sheet_layout(payload: dict[str, Any]) -> dict[str, Any]:
    sheet_input = payload.get("sheet") or {}
    sheet = {
        "width_mm": _positive(sheet_input.get("width_mm"), "sheet.width_mm"),
        "height_mm": _positive(sheet_input.get("height_mm"), "sheet.height_mm"),
        "margin_mm": _positive(sheet_input.get("margin_mm", 0), "sheet.margin_mm", allow_zero=True),
        "material": sheet_input.get("material"),
        "thickness_mm": sheet_input.get("thickness_mm"),
        "grain_axis": sheet_input.get("grain_axis", "none"),
    }
    if sheet["margin_mm"] * 2 >= min(sheet["width_mm"], sheet["height_mm"]):
        raise ValueError("El margen deja una hoja sin área útil")
    gap = _positive(sheet_input.get("spacing_mm", 0), "sheet.spacing_mm", allow_zero=True)
    kerf = _positive(sheet_input.get("kerf_mm", 0), "sheet.kerf_mm", allow_zero=True)
    parts_input = payload.get("parts")
    if not isinstance(parts_input, list) or not parts_input:
        raise ValueError("parts debe contener al menos una pieza")
    parts = [_normalise_part(part, index) for index, part in enumerate(parts_input)]
    expanded = []
    for part in parts:
        for occurrence in range(part["quantity"]):
            item = dict(part)
            item["occurrence"] = occurrence + 1
            expanded.append(item)
    if len(expanded) > MAX_PARTS:
        raise ValueError(f"El plan supera el límite de {MAX_PARTS} piezas")
    expanded.sort(key=lambda item: (max(item["width_mm"], item["height_mm"]), item["width_mm"] * item["height_mm"]), reverse=True)

    sheets: list[list[dict[str, Any]]] = []
    for part in expanded:
        placed = None
        for sheet_parts in sheets:
            placed = _place_on_sheet(part, sheet, sheet_parts, gap + kerf)
            if placed is not None:
                placed["sheet_index"] = sheets.index(sheet_parts) + 1
                break
        if placed is None:
            sheets.append([])
            placed = _place_on_sheet(part, sheet, sheets[-1], gap + kerf)
            if placed is None:
                raise ValueError(f"La pieza {part['id']} no cabe en la hoja configurada")
            placed["sheet_index"] = len(sheets)
        placed.update(
            {
                "id": part["id"],
                "occurrence": part["occurrence"],
                "grain": part["grain"],
                "material": part["material"] or sheet["material"],
                "metadata": part["metadata"],
            }
        )
        sheets[placed["sheet_index"] - 1].append(placed)

    area_parts = sum(item["width_mm"] * item["height_mm"] for sheet_parts in sheets for item in sheet_parts)
    sheet_area = sheet["width_mm"] * sheet["height_mm"] * len(sheets)
    placements = [item for sheet_parts in sheets for item in sheet_parts]
    return {
        "name": payload.get("name", "CutPlan"),
        "heuristic": "bottom_left_envelopes",
        "not_global_optimum": True,
        "sheet": {**sheet, "spacing_mm": gap, "kerf_mm": kerf},
        "sheets_used": len(sheets),
        "placements": placements,
        "part_area_mm2": area_parts,
        "sheet_area_mm2": sheet_area,
        "utilization_percent": round(100 * area_parts / sheet_area, 3),
        "waste_percent": round(100 - 100 * area_parts / sheet_area, 3),
    }


def _layout_polygon(placement: dict[str, Any]) -> list[tuple[float, float]]:
    return [(placement["x"] + x, placement["y"] + y) for x, y in placement["outline"]]


def write_dxf(layout: dict[str, Any], output_path: str | Path) -> str:
    target = Path(output_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    lines = ["0", "SECTION", "2", "ENTITIES"]
    for sheet_index in range(1, layout["sheets_used"] + 1):
        sheet = layout["sheet"]
        points = [(0, 0), (sheet["width_mm"], 0), (sheet["width_mm"], sheet["height_mm"]), (0, sheet["height_mm"])]
        for x, y in points:
            lines.extend(["0", "POINT", "8", f"SHEET_{sheet_index}", "10", str(x), "20", str(y)])
        for placement in [item for item in layout["placements"] if item["sheet_index"] == sheet_index]:
            points = _layout_polygon(placement)
            lines.extend(["0", "LWPOLYLINE", "8", f"SHEET_{sheet_index}", "90", str(len(points)), "70", "1"])
            for x, y in points:
                lines.extend(["10", f"{x:.4f}", "20", f"{y:.4f}"])
            lines.extend(["0", "TEXT", "8", f"SHEET_{sheet_index}", "10", f"{placement['x']:.4f}", "20", f"{placement['y']:.4f}", "40", "5", "1", f"{placement['id']}-{placement['occurrence']}"])
    lines.extend(["0", "ENDSEC", "0", "EOF", ""])
    target.write_text("\n".join(lines), encoding="utf-8", newline="\n")
    return str(target.resolve())


def write_svg(layout: dict[str, Any], output_path: str | Path) -> str:
    target = Path(output_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    sheet = layout["sheet"]
    gap = 40
    width = layout["sheets_used"] * (sheet["width_mm"] + gap) + gap
    height = sheet["height_mm"] + 2 * gap
    chunks = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}mm" height="{height}mm" viewBox="0 0 {width} {height}">']
    chunks.append('<style>text{font:12px sans-serif}.part{fill:#d63a8c;fill-opacity:.35;stroke:#7a174b;stroke-width:1}</style>')
    for sheet_index in range(1, layout["sheets_used"] + 1):
        offset_x = gap + (sheet_index - 1) * (sheet["width_mm"] + gap)
        offset_y = gap
        chunks.append(f'<rect x="{offset_x}" y="{offset_y}" width="{sheet["width_mm"]}" height="{sheet["height_mm"]}" fill="#f2f2f2" stroke="#333"/>')
        for placement in [item for item in layout["placements"] if item["sheet_index"] == sheet_index]:
            points = _layout_polygon(placement)
            points_text = " ".join(f"{offset_x+x},{offset_y+sheet['height_mm']-y}" for x, y in points)
            label = f"{placement['id']}-{placement['occurrence']}"
            chunks.append(f'<polygon class="part" points="{points_text}"/><text x="{offset_x+placement["x"]}" y="{offset_y+sheet["height_mm"]-placement["y"]-4}">{label}</text>')
    chunks.append("</svg>")
    target.write_text("\n".join(chunks), encoding="utf-8", newline="\n")
    return str(target.resolve())


def write_csv(layout: dict[str, Any], output_path: str | Path) -> str:
    target = Path(output_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    fields = ["sheet_index", "id", "occurrence", "x", "y", "width_mm", "height_mm", "rotation_deg", "grain", "material"]
    with target.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        for placement in layout["placements"]:
            writer.writerow({field: placement.get(field, "") for field in fields})
    return str(target.resolve())


def write_json(layout: dict[str, Any], output_path: str | Path) -> str:
    target = Path(output_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(layout, ensure_ascii=False, indent=2), encoding="utf-8", newline="\n")
    return str(target.resolve())


def converter_status() -> dict[str, Any]:
    configured = os.environ.get("ODA_FILE_CONVERTER") or os.environ.get("DWG_CONVERTER")
    candidates = [configured] if configured else []
    candidates.extend(
        [
            r"C:\Program Files\ODA\ODAFileConverter\ODAFileConverter.exe",
            r"C:\Program Files\ODA\ODAFileConverter\ODAFileConverter.exe",
        ]
    )
    for candidate in candidates:
        if candidate and Path(candidate).exists():
            return {"available": True, "executable": str(Path(candidate).resolve()), "method": "ODAFileConverter"}
    return {
        "available": False,
        "executable": None,
        "method": None,
        "message": "No se encontró un conversor DWG. DXF sigue disponible como salida interoperable.",
    }

