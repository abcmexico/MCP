from __future__ import annotations

import sys
import uuid
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1] / "freecad_addon" / "ABCMexicoFreeCADMCP"))

from bom import export_bom, generate_bom  # noqa: E402


def workspace_temp() -> Path:
    path = Path(__file__).parents[1] / "runtime" / "test-artifacts" / uuid.uuid4().hex
    path.mkdir(parents=True, exist_ok=True)
    return path


class FakeBoundBox:
    XLength = 20.0
    YLength = 30.0
    ZLength = 40.0


class FakeShape:
    Volume = 24000.0
    Area = 5200.0
    BoundBox = FakeBoundBox()

    def isNull(self):
        return False


class FakeObject:
    PropertiesList = ["PartNumber", "Description", "Material", "Quantity"]
    Shape = FakeShape()

    def __init__(self, name, part_number, material, quantity=1):
        self.Name = name
        self.Label = name
        self.PartNumber = part_number
        self.Description = "Soporte"
        self.Material = material
        self.Quantity = quantity


class FakeDocument:
    def __init__(self, objects):
        self.Objects = objects


def test_bom_groups_parts_and_uses_catalog():
    tmp_path = workspace_temp()
    catalog = tmp_path / "materials.csv"
    catalog.write_text(
        "material,density_kg_m3,unit_cost,currency,unit,notes\nAcero,7850,25,MXN,kg,\n",
        encoding="utf-8",
    )
    doc = FakeDocument([FakeObject("A", "SUP-001", "Acero"), FakeObject("B", "SUP-001", "Acero")])

    result = generate_bom(doc, catalog)

    assert result["summary"]["objects"] == 2
    assert result["summary"]["items"] == 1
    row = result["flat"][0]
    assert row["quantity"] == 2
    assert row["mass_kg"] == 0.3768
    assert row["total_cost"] == 50
    assert row["currency"] == "MXN"


def test_bom_exports_csv_markdown_and_xlsx():
    tmp_path = workspace_temp()
    doc = FakeDocument([FakeObject("A", "SUP-001", "Acero")])
    result = generate_bom(doc)

    files = export_bom(result, tmp_path, "BOM", ["xlsx", "csv", "md"])

    assert set(files) == {"xlsx", "csv", "markdown"}
    assert all(Path(path).exists() for path in files.values())
    assert "Número de parte" in (tmp_path / "BOM.csv").read_text(encoding="utf-8-sig")
    assert "BOM" in (tmp_path / "BOM.md").read_text(encoding="utf-8")


