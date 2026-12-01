from __future__ import annotations

import json
import os
from pathlib import Path

from operations import execute


request_path = Path(os.environ["FREECAD_MCP_REQUEST"])
response_path = Path(os.environ["FREECAD_MCP_RESPONSE"])
try:
    request = json.loads(request_path.read_text(encoding="utf-8"))
    result = execute(request["operation"], request.get("parameters", {}))
    response = {"ok": True, "result": result}
except Exception as exc:
    response = {"ok": False, "error": str(exc)}
response_path.write_text(json.dumps(response, ensure_ascii=False, default=str), encoding="utf-8")

