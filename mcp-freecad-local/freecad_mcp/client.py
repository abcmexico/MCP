from __future__ import annotations

import json
import os
import socket
import subprocess
import time
import uuid
from pathlib import Path
from typing import Any

from .config import ADDON_SOURCE_DIR, RUNTIME_DIR, find_freecad


class FreeCADClient:
    def __init__(self, execution_mode: str = "auto") -> None:
        self.execution_mode = execution_mode

    def execute(self, operation: str, parameters: dict[str, Any]) -> dict[str, Any]:
        mode = self.execution_mode
        if mode not in {"auto", "visible", "headless"}:
            raise ValueError("execution_mode debe ser auto, visible o headless")
        if mode in {"auto", "visible"}:
            try:
                return self._execute_bridge(operation, parameters, start_if_missing=(mode == "visible"))
            except RuntimeError:
                if mode == "visible":
                    raise
        return self._execute_headless(operation, parameters)

    def _bridge_metadata(self) -> dict[str, Any] | None:
        path = RUNTIME_DIR / "bridge.json"
        if not path.exists():
            return None
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None

    def _execute_bridge(self, operation: str, parameters: dict[str, Any], start_if_missing: bool) -> dict[str, Any]:
        metadata = self._bridge_metadata()
        if metadata is None and start_if_missing:
            self._start_gui()
            metadata = self._wait_for_bridge()
        if metadata is None:
            raise RuntimeError("No hay un puente visible de FreeCAD activo")
        payload = {"operation": operation, "parameters": parameters}
        try:
            with socket.create_connection(("127.0.0.1", int(metadata["port"])), timeout=5) as connection:
                connection.settimeout(120)
                payload["token"] = metadata["token"]
                connection.sendall((json.dumps(payload, ensure_ascii=False) + "\n").encode("utf-8"))
                data = connection.makefile("rb").readline()
        except OSError as exc:
            raise RuntimeError(f"No se pudo contactar el puente de FreeCAD: {exc}") from exc
        if not data:
            raise RuntimeError("El puente de FreeCAD cerró la conexión sin respuesta")
        response = json.loads(data.decode("utf-8"))
        if not response.get("ok"):
            raise RuntimeError(response.get("error", "FreeCAD rechazó la operación"))
        return response.get("result", {})

    def _start_gui(self) -> None:
        installation = find_freecad()
        if installation is None:
            raise RuntimeError("FreeCAD no está instalado o no se encontró su ejecutable")
        ADDON_SOURCE_DIR.parent.mkdir(parents=True, exist_ok=True)
        env = os.environ.copy()
        env["FREECAD_MCP_ROOT"] = str(RUNTIME_DIR.parent)
        subprocess.Popen(
            [installation.gui, "--module-path", str(ADDON_SOURCE_DIR.parent)],
            cwd=str(Path(installation.gui).parent),
            env=env,
            creationflags=getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0),
        )

    def _wait_for_bridge(self, timeout: float = 30) -> dict[str, Any]:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            metadata = self._bridge_metadata()
            if metadata:
                try:
                    with socket.create_connection(("127.0.0.1", int(metadata["port"])), timeout=0.5):
                        return metadata
                except OSError:
                    pass
            time.sleep(0.25)
        raise RuntimeError("FreeCAD abrió, pero el puente no estuvo disponible a tiempo")

    def _execute_headless(self, operation: str, parameters: dict[str, Any]) -> dict[str, Any]:
        installation = find_freecad()
        if installation is None:
            raise RuntimeError("FreeCAD no está instalado o no se encontró FreeCADCmd.exe")
        RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
        folder = RUNTIME_DIR / "requests"
        folder.mkdir(parents=True, exist_ok=True)
        request = folder / f"request-{uuid.uuid4().hex}.json"
        response = folder / f"response-{uuid.uuid4().hex}.json"
        try:
            request.write_text(
                json.dumps({"operation": operation, "parameters": parameters}, ensure_ascii=False),
                encoding="utf-8",
            )
            env = os.environ.copy()
            env["FREECAD_MCP_REQUEST"] = str(request)
            env["FREECAD_MCP_RESPONSE"] = str(response)
            env["FREECAD_MCP_ROOT"] = str(RUNTIME_DIR.parent)
            worker = ADDON_SOURCE_DIR / "worker.py"
            result = subprocess.run(
                [installation.cmd, str(worker)],
                capture_output=True,
                text=True,
                timeout=180,
                env=env,
                cwd=str(folder),
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            if not response.exists():
                details = (result.stderr or result.stdout or "sin salida").strip()[-2000:]
                raise RuntimeError(f"FreeCADCmd no devolvió una respuesta: {details}")
            payload = json.loads(response.read_text(encoding="utf-8"))
            if not payload.get("ok"):
                raise RuntimeError(payload.get("error", "FreeCADCmd rechazó la operación"))
            return payload.get("result", {})
        finally:
            for path in (request, response):
                try:
                    path.unlink(missing_ok=True)
                except OSError:
                    pass

