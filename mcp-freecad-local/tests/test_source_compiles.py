from __future__ import annotations

import py_compile
from pathlib import Path


def test_python_sources_compile():
    root = Path(__file__).parents[1]
    files = list((root / "freecad_mcp").glob("*.py")) + list((root / "freecad_addon" / "ABCMexicoFreeCADMCP").glob("*.py"))
    for path in files:
        py_compile.compile(str(path), doraise=True)


