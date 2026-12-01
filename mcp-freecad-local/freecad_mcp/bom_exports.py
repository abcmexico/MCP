from __future__ import annotations

import csv
from pathlib import Path
from typing import Any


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


def _cell(value: Any) -> str:
    if value is None:
        return "No especificado"
    if isinstance(value, float):
        return f"{value:.6g}"
    if isinstance(value, dict):
        return ", ".join(f"{key}={_cell(item)}" for key, item in value.items())
    return str(value).replace("|", "\\|").replace("\n", " ")


def export_bom(payload: dict[str, Any], output_dir: str | Path, basename: str, formats: list[str]) -> dict[str, str]:
    output = Path(output_dir)
    output.mkdir(parents=True, exist_ok=True)
    normalized = {fmt.lower().lstrip(".") for fmt in formats}
    paths: dict[str, str] = {}
    rows = payload["flat"]
    headers = [title for title, _ in FIELDS]
    if "csv" in normalized:
        path = output / f"{basename}.csv"
        with path.open("w", encoding="utf-8-sig", newline="") as handle:
            writer = csv.writer(handle)
            writer.writerow(headers)
            for row in rows:
                writer.writerow([_cell(row.get(key)) for _, key in FIELDS])
        paths["csv"] = str(path)
    if "md" in normalized or "markdown" in normalized:
        path = output / f"{basename}.md"
        with path.open("w", encoding="utf-8") as handle:
            handle.write("# BOM\n\n")
            handle.write(f"Objetos: {payload['summary']['objects']}  \nPartidas: {payload['summary']['items']}\n\n")
            handle.write("| " + " | ".join(headers) + " |\n")
            handle.write("| " + " | ".join("---" for _ in headers) + " |\n")
            for row in rows:
                handle.write("| " + " | ".join(_cell(row.get(key)) for _, key in FIELDS) + " |\n")
        paths["markdown"] = str(path)
    if "xlsx" in normalized:
        from openpyxl import Workbook

        path = output / f"{basename}.xlsx"
        book = Workbook()
        sheet = book.active
        sheet.title = "BOM plano"
        sheet.append(headers)
        for row in rows:
            sheet.append([row.get(key) if not isinstance(row.get(key), dict) else _cell(row.get(key)) for _, key in FIELDS])
        hierarchical = book.create_sheet("BOM jerárquico")
        hierarchical.append(headers)
        for row in payload["hierarchical"]:
            hierarchical.append([row.get(key) if not isinstance(row.get(key), dict) else _cell(row.get(key)) for _, key in FIELDS])
        for sheet_item in book.worksheets:
            sheet_item.freeze_panes = "A2"
            sheet_item.auto_filter.ref = sheet_item.dimensions
        book.save(path)
        paths["xlsx"] = str(path)
    return paths

