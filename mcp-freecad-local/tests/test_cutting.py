from __future__ import annotations

from freecad_mcp.cutting import optimize_sheet_layout, write_csv, write_dxf, write_json, write_svg


def test_sheet_layout_respects_sheet_and_produces_outputs(tmp_path) -> None:
    layout = optimize_sheet_layout(
        {
            "name": "MDF",
            "sheet": {
                "width_mm": 1000,
                "height_mm": 600,
                "margin_mm": 10,
                "spacing_mm": 2,
                "kerf_mm": 3,
                "material": "MDF",
            },
            "parts": [
                {"id": "panel", "width_mm": 300, "height_mm": 200, "quantity": 2},
                {"id": "grain_panel", "width_mm": 200, "height_mm": 100, "quantity": 1, "grain": "x"},
            ],
        }
    )

    assert layout["sheets_used"] == 1
    assert layout["utilization_percent"] > 0
    assert all(item["x"] >= 10 and item["y"] >= 10 for item in layout["placements"])
    assert all(item["sheet_index"] == 1 for item in layout["placements"])
    assert write_dxf(layout, tmp_path / "cut.dxf").endswith("cut.dxf")
    assert write_svg(layout, tmp_path / "cut.svg").endswith("cut.svg")
    assert write_csv(layout, tmp_path / "cut.csv").endswith("cut.csv")
    assert write_json(layout, tmp_path / "cut.json").endswith("cut.json")

