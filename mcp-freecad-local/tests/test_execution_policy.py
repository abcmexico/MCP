from __future__ import annotations

import pytest

from freecad_mcp.client import FreeCADClient


def test_auto_does_not_fallback_to_headless_when_bridge_is_inactive(monkeypatch):
    client = FreeCADClient("auto")
    monkeypatch.setattr(client, "bridge_status", lambda: {"active": False})

    with pytest.raises(RuntimeError, match="No se creó ni modificó ningún archivo"):
        client.execute("create_l_bracket", {})


def test_explicit_headless_remains_available():
    client = FreeCADClient("headless")
    assert client.execution_mode == "headless"

