from __future__ import annotations

import os
import re
import subprocess
import sys
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any


PACKAGE_ROOT = Path(__file__).resolve().parents[1]
MCP_RELEASE = "1.35.0"
RUNTIME_DIR = PACKAGE_ROOT / "runtime"
PROJECTS_DIR = PACKAGE_ROOT / "projects"
ADDON_SOURCE_DIR = PACKAGE_ROOT / "freecad_addon" / "ABCMexicoFreeCADMCP"
REFERENCE_FREECAD_VERSION = "1.1.4"
FREECAD_DOWNLOAD_PAGE = "https://www.freecad.org/downloads.php?lang=es"


@dataclass(frozen=True)
class FreeCADInstallation:
    gui: str
    cmd: str
    version: str | None = None
    source: str = "unknown"

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


def _normalise(path: str | Path) -> Path:
    return Path(path).expanduser().resolve()


def _version_from_text(text: str) -> str | None:
    match = re.search(r"(?<!\d)(\d+(?:\.\d+){1,3})(?!\d)", text or "")
    return match.group(1) if match else None


def _version_from_command(executable: Path) -> str | None:
    try:
        result = subprocess.run(
            [str(executable), "--version"],
            capture_output=True,
            text=True,
            timeout=8,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except (OSError, subprocess.SubprocessError):
        return None
    return _version_from_text((result.stdout or "") + " " + (result.stderr or ""))


def _registry_candidates() -> list[tuple[Path, str | None]]:
    if sys.platform != "win32":
        return []
    try:
        import winreg
    except ImportError:
        return []

    candidates: list[tuple[Path, str | None]] = []
    registry_roots = [
        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
        (winreg.HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
    ]
    for root, key_path in registry_roots:
        try:
            with winreg.OpenKey(root, key_path) as uninstall:
                for index in range(winreg.QueryInfoKey(uninstall)[0]):
                    try:
                        name = winreg.EnumKey(uninstall, index)
                        with winreg.OpenKey(uninstall, name) as entry:
                            display_name = winreg.QueryValueEx(entry, "DisplayName")[0]
                            if "freecad" not in str(display_name).lower():
                                continue
                            version = None
                            try:
                                version = str(winreg.QueryValueEx(entry, "DisplayVersion")[0])
                            except OSError:
                                pass
                            install_location = ""
                            try:
                                install_location = str(winreg.QueryValueEx(entry, "InstallLocation")[0])
                            except OSError:
                                pass
                            uninstall_string = ""
                            try:
                                uninstall_string = str(winreg.QueryValueEx(entry, "UninstallString")[0])
                            except OSError:
                                pass
                            paths = []
                            if install_location:
                                paths.append(Path(install_location))
                            quoted = re.search(r'"([^\"]*FreeCAD[^\"]*)"', uninstall_string, re.I)
                            if quoted:
                                paths.append(Path(quoted.group(1)).parent)
                            for candidate in paths:
                                candidates.append((candidate, version))
                    except OSError:
                        continue
        except OSError:
            continue
    return candidates


def find_freecad_installations() -> list[FreeCADInstallation]:
    """Find GUI and headless FreeCAD executables without changing the machine."""
    candidates: list[tuple[Path, str | None, str]] = []
    env_paths = [os.environ.get("FREECAD_PATH"), os.environ.get("FREECAD_HOME")]
    common_roots = [
        Path(r"C:\Program Files"),
        Path(r"C:\Program Files (x86)"),
        Path(os.environ.get("LOCALAPPDATA", "")) / "Programs",
        Path(os.environ.get("USERPROFILE", "")) / "Downloads",
        PACKAGE_ROOT,
    ]
    for value in env_paths:
        if value:
            common_roots.insert(0, Path(value))

    for root, version in _registry_candidates():
        candidates.append((root, version, "registry"))
    for root in common_roots:
        if not root or not root.exists():
            continue
        if root.is_file():
            candidates.append((root.parent, None, "environment"))
            continue
        try:
            for path in root.glob("FreeCAD*/bin/FreeCAD.exe"):
                candidates.append((path.parent.parent, None, "common-path"))
            for path in root.glob("FreeCAD*/FreeCAD.exe"):
                candidates.append((path.parent, None, "common-path"))
        except OSError:
            continue

    if os.environ.get("PATH"):
        for item in os.environ["PATH"].split(os.pathsep):
            if item:
                candidates.append((Path(item), None, "PATH"))

    result: list[FreeCADInstallation] = []
    seen: set[str] = set()
    for root, registry_version, source in candidates:
        root = _normalise(root)
        gui = root / "bin" / "FreeCAD.exe"
        cmd = root / "bin" / "FreeCADCmd.exe"
        if not gui.exists():
            gui = root / "FreeCAD.exe"
        if not cmd.exists():
            cmd = root / "FreeCADCmd.exe"
        if not gui.exists() or not cmd.exists():
            continue
        key = str(gui).lower()
        if key in seen:
            continue
        seen.add(key)
        version = registry_version or _version_from_command(cmd)
        result.append(FreeCADInstallation(str(gui), str(cmd), version, source))
    return result


def find_freecad() -> FreeCADInstallation | None:
    installations = find_freecad_installations()
    if not installations:
        return None
    installations.sort(key=lambda item: (item.version or "", item.source == "registry"), reverse=True)
    return installations[0]


def project_directories(client: str, project: str) -> dict[str, Path]:
    from .projects import safe_name

    root = PROJECTS_DIR / safe_name(client) / safe_name(project)
    result = {
        "root": root,
        "source": root / "source",
        "work": root / "work",
        "outputs": root / "outputs",
        "backups": root / "backups",
        "logs": root / "logs",
        "catalogs": root / "catalogs",
    }
    return result



