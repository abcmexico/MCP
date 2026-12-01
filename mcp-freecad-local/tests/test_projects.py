from __future__ import annotations

from pathlib import Path
import uuid

import freecad_mcp.config as config
from freecad_mcp.projects import prepare_working_copy


def test_prepare_working_copy_does_not_modify_source(monkeypatch):
    tmp_path = Path(__file__).parents[1] / "runtime" / "test-artifacts" / uuid.uuid4().hex
    tmp_path.mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr(config, "PROJECTS_DIR", tmp_path / "projects")
    source = tmp_path / "original.FCStd"
    source.write_bytes(b"original")

    result = prepare_working_copy(str(source), "Cliente Demo", "Proyecto 1")

    assert source.read_bytes() == b"original"
    assert Path(result["working_copy"]).read_bytes() == b"original"
    assert "Cliente_Demo" in result["working_copy"]

