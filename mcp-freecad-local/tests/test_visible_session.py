from __future__ import annotations

import pytest

from freecad_mcp.client import FreeCADClient


class DummyProcess:
    pid = 1234


def test_visible_session_starts_freecad_only_when_no_process(monkeypatch):
    client = FreeCADClient("visible")
    monkeypatch.setattr(client, "bridge_status", lambda: {"active": False})
    monkeypatch.setattr(
        client,
        "freecad_process_state",
        lambda: {"running": False, "pids": [], "visible": False, "visible_pids": [], "hidden_pids": []},
    )
    monkeypatch.setattr(client, "_start_gui", lambda: DummyProcess())
    monkeypatch.setattr(
        client,
        "_wait_for_bridge",
        lambda expected_pid=None: {"port": 123, "pid": expected_pid, "token": "test"},
    )

    result = client.ensure_visible_session()

    assert result["active"] is True
    assert result["started_by_mcp"] is True
    assert result["pid"] == 1234


def test_visible_session_reports_existing_process_without_killing_it(monkeypatch):
    client = FreeCADClient("visible")
    monkeypatch.setattr(client, "bridge_status", lambda: {"active": False})
    monkeypatch.setattr(
        client,
        "freecad_process_state",
        lambda: {"running": True, "pids": [4321], "visible": False, "visible_pids": [], "hidden_pids": [4321]},
    )

    with pytest.raises(RuntimeError, match="4321"):
        client.ensure_visible_session()

