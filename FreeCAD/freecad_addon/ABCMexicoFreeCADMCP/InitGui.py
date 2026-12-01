"""Load the local MCP bridge when FreeCAD starts in GUI mode."""

import os
import sys

# FreeCAD adds the parent module path when it discovers a workbench. Add the
# workbench folder itself so its private bridge module is importable too.
_addon_dir = os.path.dirname(__file__)
if _addon_dir not in sys.path:
    sys.path.insert(0, _addon_dir)

try:
    import bridge

    bridge.start_bridge()
except Exception as exc:  # FreeCAD must remain usable if the bridge fails.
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

