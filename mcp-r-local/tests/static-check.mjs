import fs from "node:fs";

const root = new URL("..", import.meta.url);
const server = fs.readFileSync(new URL("server.js", root), "utf8");
const installer = fs.readFileSync(new URL("Instalar.ps1", root), "utf8");
const bridge = fs.readFileSync(new URL("rstudio_bridge.R", root), "utf8");
const inspector = fs.readFileSync(new URL("validar-inspector.ps1", root), "utf8");
const versionUtilsSource = fs.readFileSync(new URL("environment-version-utils.js", root), "utf8");
const packageJson = JSON.parse(fs.readFileSync(new URL("package.json", root), "utf8"));
const manifest = JSON.parse(fs.readFileSync(new URL("manifest.json", root), "utf8"));

const serverRequired = [
  "mcp_r_local_capabilities",
  "activation_required !== false",
  "activation_confirmation_required",
  "buildRscriptCandidates",
  "rankRDetections",
  "detectRStudioInstallations",
  "multiple_versions_detected",
  "cleanup_requires_confirmation",
  "official_version_check_status",
  "official_version_check_ok",
  "version_check_incomplete",
  "mcp_r_local_update_from_github",
  "mcp_r_local_update_status",
  "mcp_r_local_health_check",
  "rstudio_health_check",
  "rstudio_start_visible_session",
  "analizar_rstudio",
  "rstudioapi::sendToConsole",
  "MCP_R_LOCAL_BRIDGE_TOKEN",
  "MCP_R_LOCAL_BRIDGE_ID",
  "MAX_CODE_BYTES",
  "MAX_INPUT_FILE_BYTES",
  "mcp_output_file <- function",
  "mcp_output_file\\s*\\(",
  "mcp_env <- new.env",
  "envir=mcp_env",
  "r_environment_health_check",
  "r_environment_update",
  "testedCompatibility",
  "loadPersistentValue"
];
const bridgeRequired = [
  "MCP_R_LOCAL_BRIDGE_TOKEN",
  "MCP_R_LOCAL_BRIDGE_ID",
  "authorized <-",
  "invalid_bridge_token",
  "rstudioapi::sendToConsole(request$code, execute = TRUE, echo = TRUE"
];

const missing = [
  ...["packageActivationState", "activation_status", "buildVersionInventory"].filter(item => !versionUtilsSource.includes(item)),
  ...serverRequired.filter(item => !server.includes(item)),
  ...['NODE_USE_SYSTEM_CA = "1"', "22.19.0+", "24.6.0+"].filter(item => !installer.includes(item)),
  ...bridgeRequired.filter(item => !bridge.includes(item)),
  ...["@modelcontextprotocol/inspector", "--cli", "tools/list", "No ejecuta herramientas R"].filter(item => !inspector.includes(item))
];
if (packageJson.version !== manifest.version) missing.push("La versión de package.json no coincide con manifest.json");
if (packageJson.version !== "0.8.10") missing.push("La versión objetivo esperada es 0.8.10");
if (missing.length) {
  console.error("Faltan elementos del contrato:", missing.join(", "));
  process.exit(1);
}
console.log("Contrato estático correcto.");
