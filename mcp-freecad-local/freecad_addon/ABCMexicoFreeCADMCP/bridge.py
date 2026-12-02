from __future__ import annotations

import atexit
import json
import os
import secrets
import socketserver
import threading
from pathlib import Path
from typing import Any

from operations import execute


def _config_dir() -> Path:
    override = os.environ.get("FREECAD_MCP_CONFIG_DIR")
    if override:
        return Path(override)
    legacy = Path(os.environ.get("APPDATA", ".")) / "FreeCAD" / "ABCMexicoFreeCADMCP"
    try:
        import FreeCAD as App

        versioned = Path(App.getUserAppDataDir()) / "ABCMexicoFreeCADMCP"
        # FreeCAD 1.x may return a versioned user directory (for example
        # ...\\FreeCAD\\v1-1), while setup.ps1 keeps the shared bridge
        # configuration in ...\\FreeCAD\\ABCMexicoFreeCADMCP. Prefer the
        # existing configured directory so both launch modes share one bridge.
        if (legacy / "config.json").exists() and not (versioned / "config.json").exists():
            return legacy
        return versioned
    except Exception:
        return legacy


class _Dispatcher:
    def __init__(self) -> None:
        self._qt = None
        try:
            from PySide import QtCore
        except ImportError:
            try:
                from PySide6 import QtCore
            except ImportError:
                QtCore = None
        if QtCore is not None:
            class Dispatcher(QtCore.QObject):
                request = QtCore.Signal(object)

                def __init__(self):
                    super().__init__()
                    self.request.connect(self.process)

                @QtCore.Slot(object)
                def process(self, item):
                    payload, holder, event = item
                    try:
                        holder["result"] = {"ok": True, "result": execute(payload["operation"], payload.get("parameters", {}))}
                    except Exception as exc:
                        holder["result"] = {"ok": False, "error": str(exc)}
                    event.set()

            self._qt = Dispatcher()

    def call(self, payload: dict[str, Any]) -> dict[str, Any]:
        if payload.get("operation") == "__ping__":
            return {"ok": True, "result": {"pid": os.getpid(), "message": "bridge-ready"}}
        if self._qt is None:
            try:
                return {"ok": True, "result": execute(payload["operation"], payload.get("parameters", {}))}
            except Exception as exc:
                return {"ok": False, "error": str(exc)}
        holder: dict[str, Any] = {}
        event = threading.Event()
        self._qt.request.emit((payload, holder, event))
        if not event.wait(120):
            return {"ok": False, "error": "FreeCAD no terminó la operación en el tiempo esperado"}
        return holder.get("result", {"ok": False, "error": "El puente no devolvió resultado"})


class _RequestHandler(socketserver.StreamRequestHandler):
    def handle(self):
        try:
            payload = json.loads(self.rfile.readline().decode("utf-8"))
            if payload.get("token") != self.server.token:
                self.wfile.write(b'{"ok":false,"error":"Token local invalido"}\n')
                return
            response = self.server.dispatcher.call(payload)
            self.wfile.write((json.dumps(response, ensure_ascii=False, default=str) + "\n").encode("utf-8"))
        except Exception as exc:
            self.wfile.write((json.dumps({"ok": False, "error": str(exc)}) + "\n").encode("utf-8"))


class _Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(self, address, handler, token, dispatcher):
        super().__init__(address, handler)
        self.token = token
        self.dispatcher = dispatcher


_server = None
_metadata_path: Path | None = None


def _cleanup_metadata() -> None:
    path = _metadata_path
    if path is None or not path.exists():
        return
    try:
        metadata = json.loads(path.read_text(encoding="utf-8"))
        if int(metadata.get("pid", -1)) == os.getpid():
            path.unlink(missing_ok=True)
    except (OSError, ValueError, json.JSONDecodeError):
        pass


atexit.register(_cleanup_metadata)


def start_bridge() -> None:
    global _server, _metadata_path
    if _server is not None:
        return
    config_dir = _config_dir()
    config_dir.mkdir(parents=True, exist_ok=True)
    config_path = config_dir / "config.json"
    config: dict[str, Any] = {}
    if config_path.exists():
        try:
            config = json.loads(config_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            config = {}
    runtime_value = os.environ.get("FREECAD_MCP_RUNTIME") or config.get("runtime_dir")
    runtime_dir = Path(runtime_value) if runtime_value else Path()
    if not runtime_value:
        runtime_dir = Path(os.environ.get("FREECAD_MCP_ROOT", ".")) / "runtime"
    runtime_dir.mkdir(parents=True, exist_ok=True)
    token = str(config.get("token") or secrets.token_urlsafe(32))
    server = _Server(("127.0.0.1", 0), _RequestHandler, token, _Dispatcher())
    _server = server
    metadata = {
        "host": "127.0.0.1",
        "port": server.server_address[1],
        "token": token,
        "pid": os.getpid(),
    }
    _metadata_path = runtime_dir / "bridge.json"
    temporary = _metadata_path.with_suffix(".tmp")
    temporary.write_text(json.dumps(metadata), encoding="utf-8")
    temporary.replace(_metadata_path)
    thread = threading.Thread(target=server.serve_forever, name="FreeCADMCPBridge", daemon=True)
    thread.start()

