import fs from "node:fs";

const root = new URL("..", import.meta.url);
const server = fs.readFileSync(new URL("server.js", root), "utf8");
const installer = fs.readFileSync(new URL("Instalar.ps1", root), "utf8");
const bridge = fs.readFileSync(new URL("rstudio_bridge.R", root), "utf8");
const inspector = fs.readFileSync(new URL("validar-inspector.ps1", root), "utf8");
const cleanupScript = fs.readFileSync(new URL("cleanup-older-versions.ps1", root), "utf8");
const runtimeTools = fs.readFileSync(new URL("runtime-tool-utils.ps1", root), "utf8");
const updater = fs.readFileSync(new URL("actualizar-desde-github.ps1", root), "utf8");
const doctor = fs.readFileSync(new URL("doctor.ps1", root), "utf8");
const versionUtilsSource = fs.readFileSync(new URL("environment-version-utils.js", root), "utf8");
const packageJson = JSON.parse(fs.readFileSync(new URL("package.json", root), "utf8"));
const manifest = JSON.parse(fs.readFileSync(new URL("manifest.json", root), "utf8"));

const serverRequired = [
  "mcp_r_local_capabilities",
  "activation_required !== false",
  "activation_confirmation_required",
  "buildRscriptCandidates",
  "rankRDetections",
  "managedRuntimeEnvironment",
  "selected?.executable || activeExecutable",
  "session_uses_latest_r",
  "session_uses_latest_tools",
  "r_environment_cleanup",
  "r_environment_cleanup_status",
  "cleanup_candidates",
  "QUARTO_JULIA",
  "detectRStudioInstallations",
  "probe_results",
  "unverified_registry_entries",
  "executable_missing",
  "executable_not_verified",
  "detected.installed && detected.version",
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
  "rstudioapi::sendToConsole(request$code, execute = TRUE, echo = TRUE",
  "r_version = as.character(getRversion())",
  "quarto_julia = mcp_path_value(Sys.getenv(\"QUARTO_JULIA\"))"
];
const cleanupRequired = [
  "Get-AuthenticodeSignature",
  "Assert-NoActiveTarget",
  "Test-TrustedPublisher",
  "Test-ContainedPath ([string]$_.executable) $targetRoot",
  "Windows no permitió comprobar la ruta de un proceso",
  "Start-Process",
  "-Confirmed",
  "verified = $true",
  "failed = $true",
  "Assert-VerifiedFolderTarget",
  "Remove-VerifiedVersionFolder",
  "BORRAR $componentUpper",
  "reparsePoints",
  "Remove-Item -LiteralPath $paths.old_root -Recurse -Force",
  "latest_install_root"
];
const runtimeToolsRequired = [
  "Get-McpRuntimeToolCandidates",
  "Add-McpRegisteredExecutableCandidates",
  "CurrentVersion\\Uninstall",
  "bin\\quarto.exe",
  "Julia*",
  "Resolve-McpRuntimeTool",
  "Sort-Object"
];
const updateStatusRequired = ["loaded_package_version", "backup_created", "backup_path", "install_promoted"];
const updaterRequestRequired = ["loaded_package_version: packageVersion"];

const missing = [
  ...["packageActivationState", "activation_status", "buildVersionInventory"].filter(item => !versionUtilsSource.includes(item)),
  ...serverRequired.filter(item => !server.includes(item)),
  ...cleanupRequired.filter(item => !(cleanupScript + server).includes(item)),
  ...runtimeToolsRequired.filter(item => !runtimeTools.includes(item)),
  ...updateStatusRequired.filter(item => !updater.includes(item)),
  ...updaterRequestRequired.filter(item => !server.includes(item)),
  ...["runtime-tool-utils.ps1", "Resolve-McpRuntimeTool"].filter(item => !installer.includes(item)),
  ...["runtime-tool-utils.ps1", "Resolve-McpRuntimeTool"].filter(item => !doctor.includes(item)),
  ...['NODE_USE_SYSTEM_CA = "1"', "22.19.0+", "24.6.0+"].filter(item => !installer.includes(item)),
  ...bridgeRequired.filter(item => !bridge.includes(item)),
  ...["@modelcontextprotocol/inspector", "--cli", "tools/list", "No ejecuta herramientas R"].filter(item => !inspector.includes(item))
];
if (packageJson.version !== manifest.version) missing.push("La versión de package.json no coincide con manifest.json");
if (packageJson.version !== "0.8.15") missing.push("La versión objetivo esperada es 0.8.15");
if (!manifest.required_files.includes("cleanup-older-versions.ps1")) missing.push("El manifiesto debe incluir el script de retiro verificado");
if (!manifest.required_files.includes("runtime-tool-utils.ps1")) missing.push("El manifiesto debe incluir el detector de rutas runtime");
if (missing.length) {
  console.error("Faltan elementos del contrato:", missing.join(", "));
  process.exit(1);
}
console.log("Contrato estático correcto.");
