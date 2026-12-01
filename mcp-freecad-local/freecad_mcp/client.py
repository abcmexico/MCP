from __future__ import annotations

import csv
import json
import os
import socket
import subprocess
import threading
import time
import uuid
from pathlib import Path
from typing import Any

from .config import ADDON_SOURCE_DIR, RUNTIME_DIR, find_freecad


_HEADLESS_LOCK = threading.Lock()


class FreeCADClient:
    def __init__(self, execution_mode: str = "auto") -> None:
        self.execution_mode = execution_mode

    @staticmethod
    def _normalise_path_parameters(parameters: dict[str, Any]) -> dict[str, Any]:
        result = dict(parameters)
        for key in ("source_path", "save_path", "catalog_path", "output_path"):
            value = result.get(key)
            if value:
                result[key] = str(Path(value).expanduser().resolve())
        return result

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

    def bridge_status(self) -> dict[str, Any]:
        """Return live bridge status without starting FreeCAD or changing files."""
        metadata = self._bridge_metadata()
        if metadata is None:
            return {
                "configured": False,
                "active": False,
                "message": "No existe bridge.json; el puente visual no esta iniciado.",
            }
        try:
            port = int(metadata["port"])
            token = str(metadata["token"])
            with socket.create_connection(("127.0.0.1", port), timeout=1) as connection:
                connection.settimeout(2)
                payload = {"operation": "__ping__", "parameters": {}, "token": token}
                connection.sendall((json.dumps(payload) + "\n").encode("utf-8"))
                response = json.loads(connection.makefile("rb").readline().decode("utf-8"))
            if not response.get("ok"):
                raise RuntimeError(response.get("error", "El puente rechazo la comprobacion"))
            return {
                "configured": True,
                "active": True,
                "pid": metadata.get("pid"),
                "port": port,
                "message": "Puente visual activo.",
            }
        except (OSError, ValueError, KeyError, json.JSONDecodeError, RuntimeError) as exc:
            return {
                "configured": True,
                "active": False,
                "pid": metadata.get("pid"),
                "port": metadata.get("port"),
                "message": f"El puente no responde: {exc}",
                "stale_metadata": True,
            }

    def _execute_bridge(self, operation: str, parameters: dict[str, Any], start_if_missing: bool) -> dict[str, Any]:
        metadata = self._bridge_metadata()
        launched = None
        if metadata is None and start_if_missing:
            launched = self._start_gui()
            try:
                metadata = self._wait_for_bridge(expected_pid=launched.pid)
            except RuntimeError:
                self._stop_process(launched)
                raise
        if metadata is None:
            raise RuntimeError("No hay un puente visible de FreeCAD activo")
        payload = {"operation": operation, "parameters": self._normalise_path_parameters(parameters)}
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

    def _running_freecad_pids(self) -> list[int]:
        if os.name != "nt":
            return []
        try:
            result = subprocess.run(
                ["tasklist", "/FI", "IMAGENAME eq FreeCAD.exe", "/FO", "CSV", "/NH"],
                capture_output=True,
                text=True,
                timeout=5,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        except (OSError, subprocess.SubprocessError):
            return []
        pids: list[int] = []
        for row in csv.reader((result.stdout or "").splitlines()):
            if len(row) >= 2 and row[0].lower() == "freecad.exe":
                try:
                    pids.append(int(row[1]))
                except ValueError:
                    pass
        return pids

    def _start_gui(self) -> subprocess.Popen[str]:
        if self._running_freecad_pids():
            raise RuntimeError(
                "FreeCAD ya esta abierto, pero el puente MCP no esta activo. "
                "Cierra y vuelve a abrir FreeCAD para cargar el complemento; Codex Desktop puede permanecer abierto."
            )
        installation = find_freecad()
        if installation is None:
            raise RuntimeError("FreeCAD no está instalado o no se encontró su ejecutable")
        ADDON_SOURCE_DIR.parent.mkdir(parents=True, exist_ok=True)
        env = os.environ.copy()
        env["FREECAD_MCP_ROOT"] = str(RUNTIME_DIR.parent)
        return subprocess.Popen(
            [installation.gui, "--module-path", str(ADDON_SOURCE_DIR.parent)],
            cwd=str(Path(installation.gui).parent),
            env=env,
            creationflags=getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0),
        )

    @staticmethod
    def _stop_process(process: subprocess.Popen[Any]) -> None:
        if process.poll() is not None:
            return
        try:
            process.terminate()
            process.wait(timeout=5)
        except (OSError, subprocess.TimeoutExpired):
            try:
                process.kill()
                process.wait(timeout=5)
            except (OSError, subprocess.TimeoutExpired):
                pass

    def _wait_for_bridge(self, timeout: float = 30, expected_pid: int | None = None) -> dict[str, Any]:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            metadata = self._bridge_metadata()
            if metadata:
                if expected_pid is not None and int(metadata.get("pid", -1)) != expected_pid:
                    time.sleep(0.25)
                    continue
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
                json.dumps(
                    {"operation": operation, "parameters": self._normalise_path_parameters(parameters)},
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            env = os.environ.copy()
            env["FREECAD_MCP_REQUEST"] = str(request)
            env["FREECAD_MCP_RESPONSE"] = str(response)
            env["FREECAD_MCP_ROOT"] = str(RUNTIME_DIR.parent)
            worker = ADDON_SOURCE_DIR / "worker.py"
            with _HEADLESS_LOCK:
                process = subprocess.Popen(
                    [installation.cmd, str(worker)],
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    text=True,
                    env=env,
                    cwd=str(folder),
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                )
                try:
                    stdout, stderr = process.communicate(timeout=180)
                except subprocess.TimeoutExpired as exc:
                    self._stop_process(process)
                    raise RuntimeError(
                        f"FreeCADCmd excedio el limite de 180 segundos (PID {process.pid}) y fue detenido."
                    ) from exc
            if not response.exists():
                details = (stderr or stdout or "sin salida").strip()[-2000:]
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

