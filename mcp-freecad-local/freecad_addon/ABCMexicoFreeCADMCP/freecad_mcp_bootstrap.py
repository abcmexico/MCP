"""Start the local MCP bridge explicitly when FreeCAD is launched by the MCP."""

from __future__ import annotations

import os
import sys
import time
import traceback
from pathlib import Path


ADDON_DIR = Path(__file__).resolve().parent
if str(ADDON_DIR) not in sys.path:
    sys.path.insert(0, str(ADDON_DIR))


def _diagnostic(message: str) -> None:
    root = os.environ.get("FREECAD_MCP_ROOT")
    if not root:
        root = os.path.join(os.environ.get("APPDATA", "."), "FreeCAD", "ABCMexicoFreeCADMCP")
    path = Path(root) / "runtime" / "addon-startup.log"
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as handle:
            handle.write(message.rstrip() + "\n")
    except Exception:
        pass


_diagnostic("bootstrap: FreeCAD ejecuto el script; addon_dir=" + str(ADDON_DIR))
try:
    import bridge

    bridge.start_bridge()
    _diagnostic("bootstrap: puente iniciado correctamente")
except Exception as exc:
    _diagnostic("bootstrap: fallo al iniciar puente: " + repr(exc) + "\n" + traceback.format_exc())

try:
    # A Python file passed on the FreeCAD command line can otherwise run in
    # script mode and let the GUI process exit immediately. Keep the visible
    # session alive until the user closes FreeCAD.
    import FreeCADGui as Gui

    main_window = Gui.getMainWindow()
    if main_window is not None:
        main_window.show()
        main_window.raise_()
    try:
        from PySide import QtWidgets
    except ImportError:
        from PySide6 import QtWidgets
    application = QtWidgets.QApplication.instance()
    _diagnostic("bootstrap: entrando al ciclo Qt")
    if application is not None and main_window is not None:
        # FreeCAD 1.1 can return immediately from QApplication.exec() when a
        # command-line macro is still being evaluated. Pump events manually
        # until the user closes the main window instead.
        while not main_window.isHidden():
            application.processEvents()
            time.sleep(0.05)
    _diagnostic("bootstrap: ciclo Qt finalizado")
except Exception as exc:
    _diagnostic("bootstrap: fallo al mantener GUI activa: " + repr(exc) + "\n" + traceback.format_exc())

