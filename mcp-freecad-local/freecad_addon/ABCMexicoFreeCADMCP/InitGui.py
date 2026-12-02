"""Load the local MCP bridge when FreeCAD starts in GUI mode."""

import os
import sys
import traceback


def _diagnostic(message: str) -> None:
    """Persist startup diagnostics because FreeCAD may hide console errors."""
    root = os.environ.get("FREECAD_MCP_ROOT")
    if not root:
        root = os.path.join(os.environ.get("APPDATA", "."), "FreeCAD", "ABCMexicoFreeCADMCP")
    path = os.path.join(root, "runtime", "addon-startup.log")
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "a", encoding="utf-8") as handle:
            handle.write(message.rstrip() + "\n")
    except Exception:
        pass


_diagnostic("InitGui: cargado; module_dir=" + os.path.dirname(__file__))

# FreeCAD adds the parent module path when it discovers a workbench. Add the
# workbench folder itself so its private bridge module is importable too.
_addon_dir = os.path.dirname(__file__)
if _addon_dir not in sys.path:
    sys.path.insert(0, _addon_dir)

try:
    import bridge

    bridge.start_bridge()
    _diagnostic("InitGui: puente iniciado correctamente")
except Exception as exc:  # FreeCAD must remain usable if the bridge fails.
    _diagnostic("InitGui: fallo al iniciar puente: " + repr(exc) + "\n" + traceback.format_exc())
    try:
        import FreeCAD as App

        App.Console.PrintError(f"FreeCAD MCP bridge could not start: {exc}\n")
    except Exception:
        pass


try:
    import FreeCADGui as Gui

    class FreeCADMCPWorkbench(Gui.Workbench):
        MenuText = "FreeCAD MCP"
        ToolTip = "Puente local controlado por MCP"
        Icon = ""

        def Initialize(self):
            return None

        def GetClassName(self):
            return "Gui::PythonWorkbench"

    Gui.addWorkbench(FreeCADMCPWorkbench())
except Exception:
    pass

