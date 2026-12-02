from __future__ import annotations

import pytest

from freecad_mcp.capabilities import capability_manifest, validate_model_plan


def test_manifest_exposes_general_modeling_entrypoint() -> None:
    manifest = capability_manifest()

    assert manifest["tool"] == "freecad_create_model"
    assert "bezier" in manifest["supported_operations"]
    assert "bspline" in manifest["supported_operations"]
    assert "sweep" in manifest["supported_operations"]
    assert "loft" in manifest["supported_operations"]
    assert "freecad_render_view" in manifest["services"]["rendering"]["tools"]
    assert manifest["safety"]["arbitrary_python"] is False


def test_validate_model_plan_accepts_referenced_components() -> None:
    plan = validate_model_plan(
        {
            "name": "Perfil elevado",
            "components": [
                {"id": "profile", "kind": "rectangle", "params": {"length_mm": 20, "width_mm": 10}},
                {"id": "solid", "kind": "extrude", "source": "profile", "params": {"vector": [0, 0, 5]}},
            ],
        }
    )

    assert plan["components"][1]["source"] == "profile"


def test_validate_model_plan_rejects_arbitrary_code_and_unknown_operations() -> None:
    with pytest.raises(ValueError, match="no está permitida"):
        validate_model_plan({"components": [{"id": "x", "kind": "box", "code": "import os"}]})

    with pytest.raises(ValueError, match="no está disponible"):
        validate_model_plan({"components": [{"id": "x", "kind": "freeform_python"}]})

