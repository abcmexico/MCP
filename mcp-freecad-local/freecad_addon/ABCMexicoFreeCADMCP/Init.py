"""FreeCAD MCP module initialization for GUI and headless modes."""

import os
import sys


if os.environ.get("FREECAD_MCP_GUI_BOOTSTRAP") == "1":
    _addon_dir = os.path.dirname(__file__)
    if _addon_dir not in sys.path:
        sys.path.insert(0, _addon_dir)
    try:
        import bridge

        bridge.start_bridge()
    except Exception:
        # InitGui.py and the MCP health check provide the actionable error
        # path; never prevent FreeCAD from loading the workbench.
        pass

