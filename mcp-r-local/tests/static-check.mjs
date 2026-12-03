import fs from "node:fs";
const root = new URL("..", import.meta.url);
const server = fs.readFileSync(new URL("server.js", root), "utf8");
const required = [
  "mcp_r_local_health_check",
  "rstudio_health_check",
  "rstudio_start_visible_session",
  "analizar_rstudio",
  "rstudioapi::sendToConsole",
  "MCP_R_LOCAL_BRIDGE_TOKEN",
  "MAX_CODE_BYTES",
  "MAX_INPUT_FILE_BYTES"
];
const missing = required.filter(item => !server.includes(item));
if (missing.length) {
  console.error("Faltan elementos del contrato:", missing.join(", "));
  process.exit(1);
}
console.log("Contrato estático correcto.");
