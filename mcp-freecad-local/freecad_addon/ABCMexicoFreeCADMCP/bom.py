from __future__ import annotations

import csv
import math
from collections import defaultdict
from pathlib import Path
from typing import Any


def _text(value: Any) -> str:
    if value is None:
        return ""
    if hasattr(value, "Value"):
        try:
            value = value.Value
        except Exception:
            pass
    return str(value).strip()


def _number(value: Any) -> float | None:
    if value is None:
        return None
    if hasattr(value, "Value"):
        try:
            value = value.Value
        except Exception:
            pass
    try:
        result = float(value)
        return result if math.isfinite(result) else None
    except (TypeError, ValueError):
        return None


def _property(obj: Any, names: tuple[str, ...]) -> Any:
    properties = set(getattr(obj, "PropertiesList", []) or [])
    for name in names:
        if name in properties or hasattr(obj, name):
            try:
                return getattr(obj, name)
            except Exception:
                continue
    return None


def load_catalog(path: str | Path | None) -> dict[str, dict[str, Any]]:
    if not path or not Path(path).exists():
        return {}
    result: dict[str, dict[str, Any]] = {}
    with Path(path).open("r", encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            name = (row.get("material") or "").strip().lower()
            if not name:
                continue
            result[name] = {
                "density_kg_m3": _number(row.get("density_kg_m3")),
                "unit_cost": _number(row.get("unit_cost")),
                "currency": (row.get("currency") or "").strip().upper(),
                "unit": (row.get("unit") or "kg").strip(),
                "notes": (row.get("notes") or "").strip(),
            }
    return result


def _shape_metrics(obj: Any) -> dict[str, Any]:
    shape = getattr(obj, "Shape", None)
    result: dict[str, Any] = {
        "volume_mm3": None,
        "area_mm2": None,
        "dimensions_mm": None,
    }
    if shape is None:
        return result
    try:
        if getattr(shape, "isNull", lambda: False)():
            return result
    except Exception:
        pass
    result["volume_mm3"] = _number(getattr(shape, "Volume", None))
    result["area_mm2"] = _number(getattr(shape, "Area", None))
    bound = getattr(shape, "BoundBox", None)
    if bound is not None:
        dimensions = {
            "length_mm": _number(getattr(bound, "XLength", None)),
            "width_mm": _number(getattr(bound, "YLength", None)),
            "height_mm": _number(getattr(bound, "ZLength", None)),
        }
        if any(value is not None for value in dimensions.values()):
            result["dimensions_mm"] = dimensions
    return result


def object_record(obj: Any, catalog: dict[str, dict[str, Any]], level: int = 0) -> dict[str, Any] | None:
    metrics = _shape_metrics(obj)
    if metrics["volume_mm3"] is None and metrics["area_mm2"] is None:
        return None
    material = _text(_property(obj, ("Material", "material")))
    catalog_row = catalog.get(material.lower(), {})
    part_number = _text(_property(obj, ("PartNumber", "Part_Number", "part_number")))
    label = _text(getattr(obj, "Label", None)) or _text(getattr(obj, "Name", None)) or "Sin etiqueta"
    description = _text(_property(obj, ("Description", "description"))) or label
    quantity = _number(_property(obj, ("Quantity", "quantity"))) or 1.0
    density = _number(_property(obj, ("Density", "density")))
    density = density if density is not None else catalog_row.get("density_kg_m3")
    unit_cost = _number(_property(obj, ("UnitCost", "Cost", "unit_cost")))
    unit_cost = unit_cost if unit_cost is not None else catalog_row.get("unit_cost")
    currency = _text(_property(obj, ("Currency", "currency"))).upper() or catalog_row.get("currency") or ""
    volume = metrics["volume_mm3"]
    mass = volume * 1e-9 * density * quantity if volume is not None and density is not None else None
    total_cost = unit_cost * quantity if unit_cost is not None else None
    return {
        "level": level,
        "object_name": _text(getattr(obj, "Name", None)),
        "part_number": part_number or label,
        "description": description,
        "material": material or "No especificado",
        "quantity": quantity,
        "unit": catalog_row.get("unit") or "pieza",
        "volume_mm3": volume,
        "area_mm2": metrics["area_mm2"],
        "mass_kg": mass,
        "dimensions_mm": metrics["dimensions_mm"],
        "density_kg_m3": density,
        "unit_cost": unit_cost,
        "currency": currency,
        "total_cost": total_cost,
    }


def collect_records(doc: Any, catalog: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    for obj in getattr(doc, "Objects", []) or []:
        record = object_record(obj, catalog)
        if record:
            records.append(record)
    return records


def flatten_records(records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    grouped: dict[str, dict[str, Any]] = {}
    for record in records:
        key = f"{record['part_number']}|{record['material']}"
        if key not in grouped:
            grouped[key] = dict(record)
            grouped[key]["level"] = 0
            continue
        current = grouped[key]
        for field in ("quantity", "volume_mm3", "area_mm2", "mass_kg", "total_cost"):
            left = current.get(field)
            right = record.get(field)
            if left is not None and right is not None:
                current[field] = left + right
        if not current.get("currency"):
            current["currency"] = record.get("currency", "")
    return list(grouped.values())


def generate_bom(doc: Any, catalog_path: str | Path | None = None) -> dict[str, Any]:
    catalog = load_catalog(catalog_path)
    hierarchical = collect_records(doc, catalog)
    flat = flatten_records(hierarchical)
    return {
        "hierarchical": hierarchical,
        "flat": flat,
        "summary": {
            "objects": len(hierarchical),
            "items": len(flat),
            "materials": sorted({row["material"] for row in flat}),
            "currencies": sorted({row["currency"] for row in flat if row.get("currency")}),
        },
    }


def _cell(value: Any) -> str:
    if value is None:
        return "No especificado"
    if isinstance(value, float):
        return f"{value:.6g}"
    if isinstance(value, dict):
        return ", ".join(f"{key}={_cell(item)}" for key, item in value.items())
    return str(value).replace("|", "\\|").replace("\n", " ")


FIELDS = [
    ("Nivel", "level"),
    ("Número de parte", "part_number"),
    ("Descripción", "description"),
    ("Material", "material"),
    ("Cantidad", "quantity"),
    ("Unidad", "unit"),
    ("Volumen mm³", "volume_mm3"),
    ("Área mm²", "area_mm2"),
    ("Peso kg", "mass_kg"),
    ("Densidad kg/m³", "density_kg_m3"),
    ("Costo unitario", "unit_cost"),
    ("Moneda", "currency"),
    ("Costo total", "total_cost"),
    ("Dimensiones", "dimensions_mm"),
    ("Objeto FreeCAD", "object_name"),
]


def export_bom(payload: dict[str, Any], output_dir: str | Path, basename: str, formats: list[str]) -> dict[str, str]:
    output = Path(output_dir)
    output.mkdir(parents=True, exist_ok=True)
    normalized = {fmt.lower().lstrip(".") for fmt in formats}
    paths: dict[str, str] = {}
    rows = payload["flat"]
    if "csv" in normalized:
        path = output / f"{basename}.csv"
        with path.open("w", encoding="utf-8-sig", newline="") as handle:
            writer = csv.writer(handle)
            writer.writerow([title for title, _ in FIELDS])
            for row in rows:
                writer.writerow([_cell(row.get(key)) for _, key in FIELDS])
        paths["csv"] = str(path)
    if "md" in normalized or "markdown" in normalized:
        path = output / f"{basename}.md"
        with path.open("w", encoding="utf-8") as handle:
            handle.write("# BOM\n\n")
            handle.write(f"Objetos: {payload['summary']['objects']}  \nPartidas: {payload['summary']['items']}\n\n")
            handle.write("| " + " | ".join(title for title, _ in FIELDS) + " |\n")
            handle.write("| " + " | ".join("---" for _ in FIELDS) + " |\n")
            for row in rows:
                handle.write("| " + " | ".join(_cell(row.get(key)) for _, key in FIELDS) + " |\n")
        paths["markdown"] = str(path)
    if "xlsx" in normalized:
        from openpyxl import Workbook

        path = output / f"{basename}.xlsx"
        book = Workbook()
        sheet = book.active
        sheet.title = "BOM plano"
        sheet.append([title for title, _ in FIELDS])
        for row in rows:
            sheet.append([row.get(key) if not isinstance(row.get(key), dict) else _cell(row.get(key)) for _, key in FIELDS])
        hierarchical = book.create_sheet("BOM jerárquico")
        hierarchical.append([title for title, _ in FIELDS])
        for row in payload["hierarchical"]:
            hierarchical.append([row.get(key) if not isinstance(row.get(key), dict) else _cell(row.get(key)) for _, key in FIELDS])
        for sheet_item in book.worksheets:
            sheet_item.freeze_panes = "A2"
            sheet_item.auto_filter.ref = sheet_item.dimensions
        book.save(path)
        paths["xlsx"] = str(path)
    return paths

