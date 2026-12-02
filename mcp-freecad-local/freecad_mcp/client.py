from __future__ import annotations

import csv
import ctypes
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
_HEADLESS_TIMEOUT_SECONDS = 180
_HEADLESS_POLL_SECONDS = 0.25
_VISIBLE_START_TIMEOUT_SECONDS = 90
_VISIBLE_START_POLL_SECONDS = 0.25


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
        if mode == "headless":
            return self._execute_headless(operation, parameters)
        if mode == "visible":
            return self._execute_bridge(operation, parameters, start_if_missing=True)

        # "auto" must never silently spend the headless timeout after a
        # visible request loses its bridge. The caller must choose a mode.
        bridge = self.bridge_status()
        if not bridge.get("active"):
            raise RuntimeError(
                "La operación requiere decidir entre FreeCAD visible y FreeCADCmd headless, "
                "pero el puente visual no está activo. No se creó ni modificó ningún archivo. "
                "Cierra y vuelve a abrir FreeCAD y ejecuta freecad_health_check; "
                "si no necesitas la interfaz, solicita explícitamente execution_mode=headless."
            )
        return self._execute_bridge(operation, parameters, start_if_missing=False)

    def _bridge_metadata(self) -> dict[str, Any] | None:
        path = RUNTIME_DIR / "bridge.json"
        if not path.exists():
            return None
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None

    @staticmethod
    def _remove_bridge_metadata() -> None:
        """Remove metadata only after the bridge has been proven inactive."""
        path = RUNTIME_DIR / "bridge.json"
        try:
            path.unlink(missing_ok=True)
        except OSError:
            pass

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

    def freecad_process_state(self) -> dict[str, Any]:
        """Describe FreeCAD processes without starting or stopping anything."""
        pids = self._running_freecad_pids()
        visible_pids = self._visible_freecad_pids(pids)
        return {
            "running": bool(pids),
            "pids": pids,
            "visible": bool(visible_pids),
            "visible_pids": visible_pids,
            "hidden_pids": [pid for pid in pids if pid not in visible_pids],
        }

    @staticmethod
    def _visible_freecad_pids(pids: list[int]) -> list[int]:
        if os.name != "nt" or not pids:
            return []
        try:
            user32 = ctypes.windll.user32
            from ctypes import wintypes
            visible: set[int] = set()
            callback_type = ctypes.WINFUNCTYPE(
                ctypes.c_bool,
                wintypes.HWND,
                wintypes.LPARAM,
            )

            def callback(hwnd: int, _lparam: int) -> bool:
                process_id = wintypes.DWORD()
                user32.GetWindowThreadProcessId(hwnd, ctypes.byref(process_id))
                if process_id.value in pids and user32.IsWindowVisible(hwnd):
                    visible.add(int(process_id.value))
                return True

            callback_ref = callback_type(callback)
            user32.EnumWindows(callback_ref, 0)
            return sorted(visible)
        except (AttributeError, OSError, TypeError):
            # If Windows cannot expose window state, keep the conservative
            # process-only result and never launch a duplicate GUI.
            return []

    def ensure_visible_session(self) -> dict[str, Any]:
        """Return an active bridge, starting FreeCAD only when it is closed."""
        bridge = self.bridge_status()
        if bridge.get("active"):
            return {**bridge, "started_by_mcp": False}
        # A previous GUI process may have exited without running its atexit
        # handler.  Do not let stale metadata block a new managed session.
        if bridge.get("configured"):
            self._remove_bridge_metadata()
        process_state = self.freecad_process_state()
        if process_state["running"]:
            raise RuntimeError(
                "FreeCAD sigue ejecutándose, aunque no haya una ventana visible, "
                f"con PID(s) {process_state['pids']}; el puente MCP no responde. "
                "El MCP no cerrará ese proceso automáticamente porque podría contener "
                "trabajo no guardado. Cierra ese proceso desde FreeCAD o el Administrador "
                "de tareas y vuelve a solicitar la operación."
            )
        launched = self._start_gui()
        try:
            metadata = self._wait_for_bridge(expected_pid=launched.pid)
        except Exception as exc:
            # Only terminate a process that this call started.  This prevents
            # a failed startup from leaving an untracked hidden FreeCAD
            # process that blocks the next request.
            return_code = launched.poll()
            self._stop_process(launched)
            self._remove_bridge_metadata()
            if return_code is not None:
                raise RuntimeError(
                    "FreeCAD terminó antes de activar el puente visual "
                    f"(código de salida {return_code}). Detalle: {exc}"
                ) from exc
            raise RuntimeError(
                "FreeCAD no activó el puente visual dentro del tiempo esperado. "
                f"El proceso iniciado por el MCP fue detenido de forma segura. Detalle: {exc}"
            ) from exc
        return {
            "configured": True,
            "active": True,
            "pid": metadata.get("pid"),
            "port": metadata.get("port"),
            "started_by_mcp": True,
            "message": "FreeCAD se inició mediante el MCP y el puente visual está activo.",
        }

    def reset_stale_session(self) -> dict[str, Any]:
        """Stop only hidden FreeCAD processes after explicit user confirmation."""
        bridge = self.bridge_status()
        if bridge.get("active"):
            raise RuntimeError(
                "El puente visual está activo; no se cerrará la sesión de FreeCAD."
            )
        state = self.freecad_process_state()
        if state["visible"]:
            raise RuntimeError(
                "Hay una ventana visible de FreeCAD. Ciérrala desde FreeCAD para "
                "evitar perder trabajo no guardado."
            )
        if not state["pids"]:
            return {
                "terminated": [],
                "remaining": [],
                "message": "No se encontró un proceso oculto de FreeCAD.",
            }
        if os.name != "nt":
            raise RuntimeError("La recuperación automática de procesos solo está disponible en Windows.")
        terminated: list[int] = []
        failures: dict[int, str] = {}
        for pid in state["pids"]:
            try:
                result = subprocess.run(
                    ["taskkill", "/PID", str(pid), "/T", "/F"],
                    capture_output=True,
                    text=True,
                    timeout=15,
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                )
                if result.returncode == 0:
                    terminated.append(pid)
                else:
                    failures[pid] = (result.stderr or result.stdout or "taskkill falló").strip()
            except (OSError, subprocess.SubprocessError) as exc:
                failures[pid] = str(exc)
        remaining = self.freecad_process_state()["pids"]
        if failures or remaining:
            raise RuntimeError(
                f"No se pudieron limpiar todos los procesos ocultos. "
                f"terminados={terminated}, fallos={failures}, restantes={remaining}"
            )
        return {
            "terminated": terminated,
            "remaining": [],
            "message": "Se limpiaron los procesos ocultos de FreeCAD. Ya se puede iniciar una sesión visible.",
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
        process_state = self.freecad_process_state()
        if process_state["running"]:
            raise RuntimeError(
                "FreeCAD ya está ejecutándose, pero el puente MCP no está activo. "
                f"PID(s): {process_state['pids']}. Cierra y vuelve a abrir FreeCAD "
                "para cargar el complemento; Codex Desktop puede permanecer abierto."
            )
        installation = find_freecad()
        if installation is None:
            raise RuntimeError("FreeCAD no está instalado o no se encontró su ejecutable")
        ADDON_SOURCE_DIR.parent.mkdir(parents=True, exist_ok=True)
        env = os.environ.copy()
        env["FREECAD_MCP_ROOT"] = str(RUNTIME_DIR.parent)
        env["FREECAD_MCP_RUNTIME"] = str(RUNTIME_DIR)
        env["FREECAD_MCP_CONFIG_DIR"] = str(
            Path(os.environ.get("APPDATA", str(Path.home()))) / "FreeCAD" / "ABCMexicoFreeCADMCP"
        )
        env["FREECAD_MCP_GUI_BOOTSTRAP"] = "1"
        # Keep the GUI independent from the MCP stdio pipes.  Otherwise a
        # FreeCAD child process can inherit the protocol handles and interfere
        # with the MCP response or disappear when the server closes.
        creation_flags = (
            getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
            | getattr(subprocess, "DETACHED_PROCESS", 0)
            | getattr(subprocess, "CREATE_BREAKAWAY_FROM_JOB", 0)
        )
        return subprocess.Popen(
            # FreeCAD's -M option expects the actual module directory (the
            # folder containing Init.py/InitGui.py), not only its parent Mod
            # directory. -P also makes the bridge's sibling Python modules
            # importable when FreeCAD is started outside its normal profile.
            [
                installation.gui,
                "-M",
                str(ADDON_SOURCE_DIR.parent),
                "-M",
                str(ADDON_SOURCE_DIR),
                "-P",
                str(ADDON_SOURCE_DIR),
                str(ADDON_SOURCE_DIR / "freecad_mcp_bootstrap.FCMacro"),
            ],
            cwd=str(Path(installation.gui).parent.parent),
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            close_fds=True,
            creationflags=creation_flags,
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

    def _wait_for_bridge(
        self,
        timeout: float = _VISIBLE_START_TIMEOUT_SECONDS,
        expected_pid: int | None = None,
    ) -> dict[str, Any]:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            metadata = self._bridge_metadata()
            if metadata:
                try:
                    bridge_pid = int(metadata.get("pid", -1))
                    running_pids = self.freecad_process_state()["pids"]
                    # FreeCAD may hand off from a launcher PID to a GUI PID.
                    # Accept the bridge when it belongs to a live FreeCAD
                    # process, while still rejecting stale metadata.
                    if expected_pid is not None and bridge_pid != expected_pid and bridge_pid not in running_pids:
                        time.sleep(_VISIBLE_START_POLL_SECONDS)
                        continue
                    status = self.bridge_status()
                    if status.get("active"):
                        return metadata
                except (OSError, TypeError, ValueError, KeyError):
                    pass
            time.sleep(_VISIBLE_START_POLL_SECONDS)
        state = self.freecad_process_state()
        raise RuntimeError(
            "FreeCAD abrió, pero el puente no estuvo disponible a tiempo; "
            f"procesos detectados={state.get('pids', [])}, estado_visible={state.get('visible_pids', [])}"
        )

    @staticmethod
    def _read_response(path: Path) -> dict[str, Any] | None:
        if not path.exists():
            return None
        try:
            value = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None
        return value if isinstance(value, dict) else None

    @staticmethod
    def _log_tail(path: Path, limit: int = 4000) -> str:
        try:
            return path.read_text(encoding="utf-8", errors="replace").strip()[-limit:]
        except OSError:
            return ""

    def _execute_headless(self, operation: str, parameters: dict[str, Any]) -> dict[str, Any]:
        installation = find_freecad()
        if installation is None:
            raise RuntimeError("FreeCAD no está instalado o no se encontró FreeCADCmd.exe")
        RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
        folder = RUNTIME_DIR / "requests"
        folder.mkdir(parents=True, exist_ok=True)
        request_id = uuid.uuid4().hex
        request = folder / f"request-{request_id}.json"
        response = folder / f"response-{request_id}.json"
        config_folder = RUNTIME_DIR / "freecadcmd-config"
        config_folder.mkdir(parents=True, exist_ok=True)
        user_config = config_folder / f"user-{request_id}.cfg"
        system_config = config_folder / f"system-{request_id}.cfg"
        log_folder = RUNTIME_DIR / "logs"
        log_folder.mkdir(parents=True, exist_ok=True)
        log_path = log_folder / f"freecadcmd-{request_id}.log"
        try:
            request.write_text(
                json.dumps(
                    {"operation": operation, "parameters": self._normalise_path_parameters(parameters)},
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            minimal_config = (
                '<?xml version="1.0" encoding="UTF-8" standalone="no" ?>\n'
                '<FCParameters><FCParamGroup Name="Root"/></FCParameters>\n'
            )
            user_config.write_text(minimal_config, encoding="utf-8")
            system_config.write_text(minimal_config, encoding="utf-8")
            env = os.environ.copy()
            env["FREECAD_MCP_REQUEST"] = str(request)
            env["FREECAD_MCP_RESPONSE"] = str(response)
            env["FREECAD_MCP_ROOT"] = str(RUNTIME_DIR.parent)
            worker = ADDON_SOURCE_DIR / "worker.py"
            with _HEADLESS_LOCK:
                with log_path.open("w", encoding="utf-8", errors="replace") as log_handle:
                    process = subprocess.Popen(
                        [installation.cmd, "-u", str(user_config), "-s", str(system_config), str(worker)],
                        stdout=log_handle,
                        stderr=subprocess.STDOUT,
                        text=True,
                        env=env,
                        cwd=str(folder),
                        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                    )
                    payload = None
                    deadline = time.monotonic() + _HEADLESS_TIMEOUT_SECONDS
                    while time.monotonic() < deadline:
                        payload = self._read_response(response)
                        if payload is not None:
                            break
                        if process.poll() is not None:
                            break
                        time.sleep(_HEADLESS_POLL_SECONDS)
                    if payload is None:
                        if process.poll() is None:
                            self._stop_process(process)
                        else:
                            process.wait(timeout=5)
                        details = self._log_tail(log_path)
                        suffix = f" Log: {log_path}" if log_path.exists() else ""
                        return_code = process.returncode
                        raise RuntimeError(
                            f"FreeCADCmd no devolvió una respuesta para la operación '{operation}' "
                            f"en {_HEADLESS_TIMEOUT_SECONDS} segundos. El proceso fue detenido "
                            f"(returncode={return_code}). No se debe asumir que el archivo es válido. "
                            f"Revisa el log y no repitas automáticamente una escritura.{suffix}\n{details}"
                        )
                    if process.poll() is None:
                        self._stop_process(process)
                    else:
                        process.wait(timeout=5)
            if not payload.get("ok"):
                details = self._log_tail(log_path)
                raise RuntimeError(
                    f"FreeCAD rechazó la operación '{operation}': "
                    f"{payload.get('error', 'error no especificado')}. "
                    f"Log: {log_path}\n{details}"
                )
            return payload.get("result", {})
        finally:
            for path in (request, response, user_config, system_config):
                try:
                    path.unlink(missing_ok=True)
                except OSError:
                    pass


