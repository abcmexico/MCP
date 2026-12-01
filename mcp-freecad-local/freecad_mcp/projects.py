from __future__ import annotations

import shutil
from datetime import datetime
from pathlib import Path

from .config import project_directories


def safe_name(value: str) -> str:
    cleaned = "".join(char if char.isalnum() or char in " ._-" else "_" for char in value.strip())
    return "_".join(cleaned.split()) or "sin_nombre"


def ensure_project(client: str, project: str) -> dict[str, Path]:
    directories = project_directories(client, project)
    for path in directories.values():
        path.mkdir(parents=True, exist_ok=True)
    catalog = directories["catalogs"] / "materials.csv"
    if not catalog.exists():
        catalog.write_text(
            "material,density_kg_m3,unit_cost,currency,unit,notes\n",
            encoding="utf-8",
        )
    return directories


def prepare_working_copy(source_path: str, client: str, project: str) -> dict[str, str]:
    source = Path(source_path).expanduser().resolve()
    if not source.exists() or not source.is_file():
        raise FileNotFoundError(f"No existe el archivo fuente: {source}")
    directories = ensure_project(client, project)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    target = directories["work"] / f"{source.stem}-{stamp}{source.suffix}"
    shutil.copy2(source, target)
    return {
        "source": str(source),
        "working_copy": str(target),
        "project_root": str(directories["root"]),
    }


def backup_file(source_path: str, client: str, project: str) -> str:
    source = Path(source_path).expanduser().resolve()
    if not source.exists():
        raise FileNotFoundError(f"No existe el archivo que se desea respaldar: {source}")
    directories = ensure_project(client, project)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    target = directories["backups"] / f"{source.stem}-{stamp}{source.suffix}"
    shutil.copy2(source, target)
    return str(target)

