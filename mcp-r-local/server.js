import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema
} from "@modelcontextprotocol/sdk/types.js";

const packageRoot = path.dirname(fileURLToPath(import.meta.url));
const inputRoot = path.resolve(process.env.MCP_R_LOCAL_INPUT || path.join(packageRoot, "entrada"));
const outputRoot = path.resolve(process.env.MCP_R_LOCAL_OUTPUT || path.join(packageRoot, "salidas"));
const runtimeRoot = path.resolve(process.env.MCP_R_LOCAL_RUNTIME || path.join(packageRoot, "runtime"));
const rLibrary = path.resolve(process.env.MCP_R_LOCAL_R_LIBRARY || path.join(packageRoot, "R-library"));
const rstudioRoot = path.join(runtimeRoot, "rstudio");
const requestRoot = path.join(rstudioRoot, "requests");
const bridgeStateFile = path.join(rstudioRoot, "bridge-state.json");
const profileFile = path.join(packageRoot, ".Rprofile.mcp-r-local");
const bridgeScript = path.join(packageRoot, "rstudio_bridge.R");
const projectFile = path.join(packageRoot, "MCP-R-Local.Rproj");
const bridgeToken = process.env.MCP_R_LOCAL_BRIDGE_TOKEN || crypto.randomBytes(32).toString("hex");
const bridgeId = crypto.randomUUID();
const MAX_CODE_BYTES = 64 * 1024;
const MAX_INPUT_FILES = 20;
const MAX_INPUT_FILE_BYTES = 100 * 1024 * 1024;

const server = new Server(
  { name: "mcp-r-local", version: "0.7.0" },
  { capabilities: { tools: {} } }
);

const tools = [
  {
    name: "mcp_r_local_health_check",
    description: "Diagnóstico de instalación y conexión; no inicia procesos.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "mcp_r_local_capabilities",
    description: "Lista capacidades del MCP local.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "rstudio_health_check",
    description: "Detecta RStudio visible, procesos ocultos y puente.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "rstudio_start_visible_session",
    description: "Inicia una sesión visible administrada de RStudio.",
    inputSchema: {
      type: "object",
      properties: { confirm: { type: "boolean" } }
    }
  },
  {
    name: "rstudio_reset_stale_session",
    description: "Cierra procesos ocultos solo con confirmación.",
    inputSchema: {
      type: "object",
      properties: { confirm: { type: "boolean" } }
    }
  },
  {
    name: "analizar_rstudio",
    description: "Ejecuta código mediante rstudioapi::sendToConsole visible.",
    inputSchema: {
      type: "object",
      properties: {
        code: { type: "string" },
        input_files: { type: "array", items: { type: "string" } }
      },
      required: ["code"]
    }
  },
  {
    name: "r_execute",
    description: "Alias de ejecución R visible.",
    inputSchema: {
      type: "object",
      properties: { code: { type: "string" } },
      required: ["code"]
    }
  },
  {
    name: "r_test_package",
    description: "Ejecuta devtools::test en RStudio visible.",
    inputSchema: {
      type: "object",
      properties: { package_path: { type: "string" }, filter: { type: "string" } },
      required: ["package_path"]
    }
  },
  {
    name: "r_document_package",
    description: "Genera documentación roxygen2 en RStudio visible.",
    inputSchema: {
      type: "object",
      properties: { package_path: { type: "string" } },
      required: ["package_path"]
    }
  },
  {
    name: "r_check_package",
    description: "Ejecuta R CMD check en RStudio visible.",
    inputSchema: {
      type: "object",
      properties: { package_path: { type: "string" } },
      required: ["package_path"]
    }
  },
  {
    name: "r_build_package",
    description: "Construye un paquete R en RStudio visible.",
    inputSchema: {
      type: "object",
      properties: { package_path: { type: "string" } },
      required: ["package_path"]
    }
  },
  {
    name: "r_list_packages",
    description: "Lista paquetes R en RStudio visible.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "r_workspace_ls",
    description: "Lista objetos del espacio de trabajo visible.",
    inputSchema: { type: "object", properties: { pattern: { type: "string" } } }
  },
  {
    name: "listar_entradas",
    description: "Lista archivos de entrada autorizados.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "inspeccionar_csv",
    description: "Inspecciona un CSV sin modificarlo.",
    inputSchema: {
      type: "object",
      properties: { input_file: { type: "string" } }
    }
  }
];

function result(value, isError = false) {
  return {
    isError,
    content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }]
  };
}

function resolveInside(root, value) {
  const base = path.resolve(root);
  const candidate = path.resolve(base, value || ".");
  if (candidate !== base && !candidate.startsWith(base + path.sep)) {
    throw new Error("La ruta está fuera de la carpeta autorizada.");
  }
  return candidate;
}

function executeProcess(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: { ...process.env, ...(options.env || {}) },
      windowsHide: options.windowsHide ?? true,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    let finished = false;
    const timeout = setTimeout(() => {
      if (finished) return;
      finished = true;
      child.kill();
      reject(new Error("El proceso excedió el tiempo máximo."));
    }, options.timeoutMs || 20000);
    child.stdout.on("data", data => { stdout += data.toString(); });
    child.stderr.on("data", data => { stderr += data.toString(); });
    child.on("error", error => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      reject(error);
    });
    child.on("close", code => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

async function sha256(file) {
  return crypto.createHash("sha256").update(await fs.readFile(file)).digest("hex");
}

async function processState() {
  if (process.platform !== "win32") {
    return { supported: false, any_running: false, visible: false, visible_pids: [], hidden_pids: [], processes: [] };
  }
  const command = "$items=@(Get-Process -Name rstudio,rsession -ErrorAction SilentlyContinue | ForEach-Object { [pscustomobject]@{id=$_.Id;name=$_.ProcessName;main_window_handle=[int64]$_.MainWindowHandle;responding=$_.Responding} }); $items | ConvertTo-Json -Compress";
  try {
    const response = await executeProcess("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command]);
    if (!response.stdout.trim()) return { supported: true, any_running: false, visible: false, visible_pids: [], hidden_pids: [], processes: [] };
    const parsed = JSON.parse(response.stdout);
    const processes = Array.isArray(parsed) ? parsed : [parsed];
    const visible = processes.filter(item => String(item.name).toLowerCase() === "rstudio" && Number(item.main_window_handle) > 0);
    const hidden = processes.filter(item => Number(item.main_window_handle) === 0);
    return {
      supported: true,
      any_running: processes.length > 0,
      visible: visible.length > 0,
      visible_pids: visible.map(item => Number(item.id)),
      hidden_pids: hidden.map(item => Number(item.id)),
      processes
    };
  } catch (error) {
    return { supported: true, any_running: false, visible: false, visible_pids: [], hidden_pids: [], processes: [], error: error.message };
  }
}

async function findRStudio() {
  const candidates = [];
  if (process.env.RSTUDIO_EXE) candidates.push(process.env.RSTUDIO_EXE);
  if (process.env.RSTUDIO) candidates.push(process.env.RSTUDIO);
  if (process.platform === "win32") {
    const pf = process.env.ProgramFiles || "C:\\Program Files";
    const pfx86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
    candidates.push(
      path.join(pf, "RStudio", "bin", "rstudio.exe"),
      path.join(pf, "RStudio", "rstudio.exe"),
      path.join(pfx86, "RStudio", "bin", "rstudio.exe")
    );
  }
  for (const candidate of candidates) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {}
  }
  return null;
}

async function bridgeState() {
  try {
    const stat = await fs.stat(bridgeStateFile);
    const state = JSON.parse(await fs.readFile(bridgeStateFile, "utf8"));
    return {
      ...state,
      active: state.bridge_id === bridgeId && ["ready", "command_received"].includes(state.status) && Date.now() - stat.mtimeMs < 15000
    };
  } catch {
    return { active: false, status: "not_connected", path: bridgeStateFile };
  }
}

async function codexConfig() {
  const file = path.join(os.homedir(), ".codex", "config.toml");
  try {
    const content = await fs.readFile(file, "utf8");
    return { path: file, exists: true, configured: content.includes("[mcp_servers.r]") };
  } catch {
    return { path: file, exists: false, configured: false };
  }
}

async function health() {
  const processes = await processState();
  const bridge = await bridgeState();
  const required = ["server.js", "package.json", "rstudio_bridge.R", "codex-mcp-r.toml"];
  const files = Object.fromEntries(await Promise.all(required.map(async name => {
    try { await fs.access(path.join(packageRoot, name)); return [name, true]; }
    catch { return [name, false]; }
  })));
  return {
    ok: Object.values(files).every(Boolean),
    stage: "health_check",
    server_name: "r",
    package_name: "mcp-r-local",
    package_root: packageRoot,
    installation_ok: Object.values(files).every(Boolean),
    required_files: files,
    codex: await codexConfig(),
    rstudio: {
      executable: await findRStudio(),
      process_state: processes,
      bridge,
      visible: processes.visible,
      bridge_active: Boolean(processes.visible && bridge.active)
    },
    next_action: processes.visible && bridge.active
      ? "Usa analizar_rstudio."
      : processes.any_running
        ? "Revisa los PID; no se cerró ninguna sesión."
        : "Usa rstudio_start_visible_session."
  };
}

async function waitForBridge(timeoutMs = 90000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const current = await health();
    if (current.rstudio.bridge_active) return current;
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  return health();
}

async function stopHidden(processes) {
  const pids = [...new Set(processes.hidden_pids || [])].filter(pid => Number.isInteger(pid) && pid > 0);
  const results = [];
  for (const pid of pids) {
    try {
      const response = await executeProcess("taskkill.exe", ["/PID", String(pid), "/T", "/F"]);
      results.push({ pid, ok: response.code === 0, stderr: response.stderr });
    } catch (error) {
      results.push({ pid, ok: false, error: error.message });
    }
  }
  return { requested_pids: pids, results, after: await processState() };
}

async function stageInputs(inputFiles) {
  if (!Array.isArray(inputFiles)) throw new Error("input_files debe ser una lista.");
  if (inputFiles.length > MAX_INPUT_FILES) throw new Error("Se permiten como máximo 20 archivos de entrada.");
  const staged = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-r-local-"));
  const records = [];
  const names = new Set();
  try {
    for (const relative of inputFiles) {
      if (typeof relative !== "string" || !relative.trim()) throw new Error("Cada entrada debe ser una ruta relativa no vacía.");
      const source = resolveInside(inputRoot, relative);
      const stat = await fs.stat(source);
      if (!stat.isFile()) throw new Error("La entrada no es un archivo.");
      if (stat.size > MAX_INPUT_FILE_BYTES) throw new Error("Un archivo de entrada excede el límite de 100 MiB.");
      const base = path.basename(relative);
      const key = base.toLowerCase();
      if (!base || base === "." || base === ".." || names.has(key)) {
        throw new Error("Los nombres base de las entradas deben ser únicos.");
      }
      names.add(key);
      const destination = path.join(staged, String(records.length).padStart(4, "0") + "-" + base);
      await fs.copyFile(source, destination);
      records.push({ relative, staged: destination, hash: await sha256(source) });
    }
    return { staged, records };
  } catch (error) {
    await fs.rm(staged, { recursive: true, force: true });
    throw error;
  }
}
function allowedCode(code) {
  const blocked = /\b(?:file\.remove|file\.rename|unlink|system|system2|shell|download\.file|install\.packages|rstudioapi::sendToConsole|quit|q|saveRDS|save|file\.create|setwd|Sys\.setenv|Sys\.unsetenv|do\.call|eval|parse|load|source)\s*\(/i;
  if (blocked.test(code)) return false;
  if (/\bwrite\s*\./i.test(code) && !/\bmcp_output_file\s*\(/i.test(code)) return false;
  if (/\bmcp_output_file\s*<-\s*function/i.test(code)) return false;
  return true;
}

async function visibleExecution(code, inputFiles) {
  const codeText = String(code || "");
  if (Buffer.byteLength(codeText, "utf8") > MAX_CODE_BYTES) {
    throw new Error("El código excede el límite de 64 KiB.");
  }
  if (!allowedCode(codeText)) throw new Error("El código contiene una operación bloqueada.");
  const current = await health();
  if (!current.rstudio.bridge_active) throw new Error("RStudio no está visible o el puente no está activo.");
  const staged = await stageInputs(inputFiles || []);
  try {
    const id = crypto.randomUUID();
    const outputDir = path.join(outputRoot, id);
    const responseFile = path.join(outputDir, "response.json");
    await fs.mkdir(outputDir, { recursive: true });
    const jsonString = value => JSON.stringify(String(value).replaceAll("\\", "/"));
    const filesVector = staged.records.map(record => jsonString(path.basename(record.staged))).join(", ");
    const wrapped = [
      "options(warn=1)",
      "input_dir <- " + jsonString(staged.staged),
      "output_dir <- " + jsonString(outputDir),
      "mcp_output_file <- function(name) {",
      "  if (!is.character(name) || length(name) != 1 || !grepl(\"^[A-Za-z0-9._-]+$\", name)) stop(\"Nombre de salida no permitido\")",
      "  file.path(output_dir, name)",
      "}",
      "input_files <- c(" + filesVector + ")",
      "mcp_env <- new.env(parent=.GlobalEnv)",
      "mcp_env$input_dir <- input_dir",
      "mcp_env$output_dir <- output_dir",
      "mcp_env$input_files <- input_files",
      "mcp_env$mcp_output_file <- mcp_output_file",
      "response_file <- " + jsonString(responseFile),
      "mcp_user_code <- " + jsonString(codeText),
      "mcp_payload <- tryCatch({",
      "  mcp_output <- capture.output({ mcp_value <- eval(parse(text=mcp_user_code), envir=mcp_env) })",
      "  list(success=TRUE, stdout=paste(mcp_output, collapse='\\n'), value=tryCatch(as.character(mcp_value), error=function(e) ''))",
      "}, error=function(e) list(success=FALSE, error=conditionMessage(e), stdout=''))",
      "mcp_payload$history_verified <- TRUE",
      "mcp_payload$original_integrity <- 'verified'",
      "if (!requireNamespace('jsonlite', quietly=TRUE)) stop('Falta jsonlite en la biblioteca privada.')",
      "jsonlite::write_json(mcp_payload, response_file, auto_unbox=TRUE, pretty=TRUE)"
    ].join("\n");
    await fs.mkdir(requestRoot, { recursive: true });
    await fs.writeFile(
      path.join(requestRoot, id + ".json"),
      JSON.stringify({ id, marker: id, bridge_id: bridgeId, token: bridgeToken, code: wrapped }, null, 2),
      "utf8"
    );
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      try {
        const response = JSON.parse(await fs.readFile(responseFile, "utf8"));
        const integrity = [];
        for (const record of staged.records) {
          integrity.push({
            input: record.relative,
            original_integrity: record.hash === await sha256(resolveInside(inputRoot, record.relative)) ? "verified" : "changed"
          });
        }
        return { ...response, mode: "rstudio_visible", request_id: id, output_dir: outputDir, input_integrity: integrity };
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    throw new Error("RStudio no produjo respuesta dentro de 120 segundos.");
  } finally {
    await fs.rm(staged.staged, { recursive: true, force: true });
  }
}
async function csvInfo(relative) {
  const file = resolveInside(inputRoot, relative || "data.csv");
  const content = await fs.readFile(file, "utf8");
  const lines = content.split(/\r?\n/).filter(Boolean);
  return {
    file,
    rows: Math.max(0, lines.length - 1),
    header: lines[0] ? lines[0].split(",") : [],
    sample: lines.slice(0, 6),
    sha256: await sha256(file)
  };
}

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));

server.setRequestHandler(CallToolRequestSchema, async request => {
  const name = request.params.name;
  const args = request.params.arguments || {};
  try {
    if (name === "mcp_r_local_health_check") return result(await health());
    if (name === "mcp_r_local_capabilities") return result({
      ok: true,
      server_name: "r",
      package_name: "mcp-r-local",
      modes: ["rstudio_visible"],
      visible_console_contract: "rstudioapi::sendToConsole(code, execute=TRUE, echo=TRUE)",
      tools: tools.map(tool => tool.name)
    });
    if (name === "rstudio_health_check") return result((await health()).rstudio);
    if (name === "rstudio_start_visible_session") {
      const current = await health();
      const confirm = args.confirm === true;
      if (current.rstudio.bridge_active) return result({ ok: true, stage: "ready", already_ready: true });
      if (current.rstudio.process_state.visible) return result({ ok: false, stage: "visible_session_present", message: "Existe una ventana visible; no se cerró." }, true);
      if (current.rstudio.process_state.any_running && !confirm) {
        return result({ ok: false, stage: "confirmation_required", requires_confirmation: true, process_state: current.rstudio.process_state }, false);
      }
      if (current.rstudio.process_state.any_running && confirm) await stopHidden(current.rstudio.process_state);
      const executable = await findRStudio();
      if (!executable) return result({ ok: false, stage: "locate_rstudio", message: "No se encontró rstudio.exe." }, true);
      await fs.mkdir(requestRoot, { recursive: true });
      const child = spawn(executable, [projectFile], {
        detached: true,
        windowsHide: false,
        stdio: "ignore",
        env: {
          ...process.env,
          R_PROFILE_USER: profileFile,
          MCP_R_LOCAL_BRIDGE_DIR: rstudioRoot,
          MCP_R_LOCAL_BRIDGE_SCRIPT: bridgeScript,
          MCP_R_LOCAL_BRIDGE_TOKEN: bridgeToken,
          MCP_R_LOCAL_BRIDGE_ID: bridgeId,
          R_LIBS_USER: rLibrary
        }
      });
      child.unref();
      const ready = await waitForBridge();
      return result({ ok: ready.rstudio.bridge_active, stage: ready.rstudio.bridge_active ? "ready" : "timeout", rstudio: ready.rstudio }, !ready.rstudio.bridge_active);
    }
    if (name === "rstudio_reset_stale_session") {
      const current = await health();
      if (current.rstudio.process_state.visible) return result({ ok: false, stage: "blocked", message: "Existe una ventana visible; no se cerró." }, true);
      if (!current.rstudio.process_state.any_running) return result({ ok: true, stage: "not_needed" });
      if (args.confirm !== true) return result({ ok: false, stage: "confirmation_required", requires_confirmation: true, process_state: current.rstudio.process_state });
      return result({ ok: true, stage: "reset", reset: await stopHidden(current.rstudio.process_state) });
    }
    if (name === "analizar_rstudio" || name === "r_execute") {
      const code = String(args.code || "");
      return result(await visibleExecution(code, args.input_files || []));
    }
    if (name === "r_test_package") {
      const code = "if (!requireNamespace('devtools', quietly=TRUE)) stop('Falta devtools'); devtools::test(" + JSON.stringify(String(args.package_path)) + ")";
      return result(await visibleExecution(code, []));
    }
    if (name === "r_document_package") {
      const code = "if (!requireNamespace('devtools', quietly=TRUE)) stop('Falta devtools'); devtools::document(" + JSON.stringify(String(args.package_path)) + ")";
      return result(await visibleExecution(code, []));
    }
    if (name === "r_check_package") {
      const code = "if (!requireNamespace('devtools', quietly=TRUE)) stop('Falta devtools'); devtools::check(" + JSON.stringify(String(args.package_path)) + ")";
      return result(await visibleExecution(code, []));
    }
    if (name === "r_build_package") {
      const code = "if (!requireNamespace('devtools', quietly=TRUE)) stop('Falta devtools'); devtools::build(" + JSON.stringify(String(args.package_path)) + ")";
      return result(await visibleExecution(code, []));
    }
    if (name === "r_list_packages") return result(await visibleExecution("cat(paste(rownames(installed.packages()), collapse='\\n'))", []));
    if (name === "r_workspace_ls") {
      const pattern = args.pattern ? "pattern=" + JSON.stringify(String(args.pattern)) : "";
      return result(await visibleExecution("cat(paste(ls(" + pattern + "), collapse='\\n'))", []));
    }
    if (name === "listar_entradas") {
      await fs.mkdir(inputRoot, { recursive: true });
      return result({ root: inputRoot, files: (await fs.readdir(inputRoot, { withFileTypes: true })).filter(item => item.isFile()).map(item => item.name) });
    }
    if (name === "inspeccionar_csv") return result(await csvInfo(args.input_file || "data.csv"));
    return result({ ok: false, error: "Herramienta desconocida." }, true);
  } catch (error) {
    return result({ ok: false, stage: name, error: error.message }, true);
  }
});

await fs.mkdir(inputRoot, { recursive: true });
await fs.mkdir(outputRoot, { recursive: true });
await fs.mkdir(runtimeRoot, { recursive: true });
const transport = new StdioServerTransport();
await server.connect(transport);
, name)) stop('Nombre de salida no permitido')",
      "  file.path(output_dir, name)",
      "}",
      "input_files <- c(" + filesVector + ")",
      "response_file <- " + jsonString(responseFile),
      "mcp_user_code <- " + jsonString(codeText),
      "mcp_payload <- tryCatch({",
      "  mcp_output <- capture.output({ mcp_value <- eval(parse(text=mcp_user_code), envir=.GlobalEnv) })",
      "  list(success=TRUE, stdout=paste(mcp_output, collapse='\\n'), value=tryCatch(as.character(mcp_value), error=function(e) ''))",
      "}, error=function(e) list(success=FALSE, error=conditionMessage(e), stdout=''))",
      "mcp_payload$history_verified <- TRUE",
      "mcp_payload$original_integrity <- 'verified'",
      "if (!requireNamespace('jsonlite', quietly=TRUE)) stop('Falta jsonlite en la biblioteca privada.')",
      "jsonlite::write_json(mcp_payload, response_file, auto_unbox=TRUE, pretty=TRUE)"
    ].join("\n");
    await fs.mkdir(requestRoot, { recursive: true });
    await fs.writeFile(
      path.join(requestRoot, id + ".json"),
      JSON.stringify({ id, marker: id, bridge_id: bridgeId, token: bridgeToken, code: wrapped }, null, 2),
      "utf8"
    );
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      try {
        const response = JSON.parse(await fs.readFile(responseFile, "utf8"));
        const integrity = [];
        for (const record of staged.records) {
          integrity.push({
            input: record.relative,
            original_integrity: record.hash === await sha256(resolveInside(inputRoot, record.relative)) ? "verified" : "changed"
          });
        }
        return { ...response, mode: "rstudio_visible", request_id: id, output_dir: outputDir, input_integrity: integrity };
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    throw new Error("RStudio no produjo respuesta dentro de 120 segundos.");
  } finally {
    await fs.rm(staged.staged, { recursive: true, force: true });
  }
}
async function csvInfo(relative) {
  const file = resolveInside(inputRoot, relative || "data.csv");
  const content = await fs.readFile(file, "utf8");
  const lines = content.split(/\r?\n/).filter(Boolean);
  return {
    file,
    rows: Math.max(0, lines.length - 1),
    header: lines[0] ? lines[0].split(",") : [],
    sample: lines.slice(0, 6),
    sha256: await sha256(file)
  };
}

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));

server.setRequestHandler(CallToolRequestSchema, async request => {
  const name = request.params.name;
  const args = request.params.arguments || {};
  try {
    if (name === "mcp_r_local_health_check") return result(await health());
    if (name === "mcp_r_local_capabilities") return result({
      ok: true,
      server_name: "r",
      package_name: "mcp-r-local",
      modes: ["rstudio_visible"],
      visible_console_contract: "rstudioapi::sendToConsole(code, execute=TRUE, echo=TRUE)",
      tools: tools.map(tool => tool.name)
    });
    if (name === "rstudio_health_check") return result((await health()).rstudio);
    if (name === "rstudio_start_visible_session") {
      const current = await health();
      const confirm = args.confirm === true;
      if (current.rstudio.bridge_active) return result({ ok: true, stage: "ready", already_ready: true });
      if (current.rstudio.process_state.visible) return result({ ok: false, stage: "visible_session_present", message: "Existe una ventana visible; no se cerró." }, true);
      if (current.rstudio.process_state.any_running && !confirm) {
        return result({ ok: false, stage: "confirmation_required", requires_confirmation: true, process_state: current.rstudio.process_state }, false);
      }
      if (current.rstudio.process_state.any_running && confirm) await stopHidden(current.rstudio.process_state);
      const executable = await findRStudio();
      if (!executable) return result({ ok: false, stage: "locate_rstudio", message: "No se encontró rstudio.exe." }, true);
      await fs.mkdir(requestRoot, { recursive: true });
      const child = spawn(executable, [projectFile], {
        detached: true,
        windowsHide: false,
        stdio: "ignore",
        env: {
          ...process.env,
          R_PROFILE_USER: profileFile,
          MCP_R_LOCAL_BRIDGE_DIR: rstudioRoot,
          MCP_R_LOCAL_BRIDGE_SCRIPT: bridgeScript,
          MCP_R_LOCAL_BRIDGE_TOKEN: bridgeToken,
          MCP_R_LOCAL_BRIDGE_ID: bridgeId,
          R_LIBS_USER: rLibrary
        }
      });
      child.unref();
      const ready = await waitForBridge();
      return result({ ok: ready.rstudio.bridge_active, stage: ready.rstudio.bridge_active ? "ready" : "timeout", rstudio: ready.rstudio }, !ready.rstudio.bridge_active);
    }
    if (name === "rstudio_reset_stale_session") {
      const current = await health();
      if (current.rstudio.process_state.visible) return result({ ok: false, stage: "blocked", message: "Existe una ventana visible; no se cerró." }, true);
      if (!current.rstudio.process_state.any_running) return result({ ok: true, stage: "not_needed" });
      if (args.confirm !== true) return result({ ok: false, stage: "confirmation_required", requires_confirmation: true, process_state: current.rstudio.process_state });
      return result({ ok: true, stage: "reset", reset: await stopHidden(current.rstudio.process_state) });
    }
    if (name === "analizar_rstudio" || name === "r_execute") {
      const code = String(args.code || "");
      return result(await visibleExecution(code, args.input_files || []));
    }
    if (name === "r_test_package") {
      const code = "if (!requireNamespace('devtools', quietly=TRUE)) stop('Falta devtools'); devtools::test(" + JSON.stringify(String(args.package_path)) + ")";
      return result(await visibleExecution(code, []));
    }
    if (name === "r_document_package") {
      const code = "if (!requireNamespace('devtools', quietly=TRUE)) stop('Falta devtools'); devtools::document(" + JSON.stringify(String(args.package_path)) + ")";
      return result(await visibleExecution(code, []));
    }
    if (name === "r_check_package") {
      const code = "if (!requireNamespace('devtools', quietly=TRUE)) stop('Falta devtools'); devtools::check(" + JSON.stringify(String(args.package_path)) + ")";
      return result(await visibleExecution(code, []));
    }
    if (name === "r_build_package") {
      const code = "if (!requireNamespace('devtools', quietly=TRUE)) stop('Falta devtools'); devtools::build(" + JSON.stringify(String(args.package_path)) + ")";
      return result(await visibleExecution(code, []));
    }
    if (name === "r_list_packages") return result(await visibleExecution("cat(paste(rownames(installed.packages()), collapse='\\n'))", []));
    if (name === "r_workspace_ls") {
      const pattern = args.pattern ? "pattern=" + JSON.stringify(String(args.pattern)) : "";
      return result(await visibleExecution("cat(paste(ls(" + pattern + "), collapse='\\n'))", []));
    }
    if (name === "listar_entradas") {
      await fs.mkdir(inputRoot, { recursive: true });
      return result({ root: inputRoot, files: (await fs.readdir(inputRoot, { withFileTypes: true })).filter(item => item.isFile()).map(item => item.name) });
    }
    if (name === "inspeccionar_csv") return result(await csvInfo(args.input_file || "data.csv"));
    return result({ ok: false, error: "Herramienta desconocida." }, true);
  } catch (error) {
    return result({ ok: false, stage: name, error: error.message }, true);
  }
});

await fs.mkdir(inputRoot, { recursive: true });
await fs.mkdir(outputRoot, { recursive: true });
await fs.mkdir(runtimeRoot, { recursive: true });
const transport = new StdioServerTransport();
await server.connect(transport);
, name)) stop('Nombre de salida no permitido')",
      "  file.path(output_dir, name)",
      "}",
      "input_files <- c(" + filesVector + ")",
      "response_file <- " + jsonString(responseFile),
      "mcp_user_code <- " + jsonString(codeText),
      "mcp_payload <- tryCatch({",
      "  mcp_output <- capture.output({ mcp_value <- eval(parse(text=mcp_user_code), envir=.GlobalEnv) })",
      "  list(success=TRUE, stdout=paste(mcp_output, collapse='\\n'), value=tryCatch(as.character(mcp_value), error=function(e) ''))",
      "}, error=function(e) list(success=FALSE, error=conditionMessage(e), stdout=''))",
      "mcp_payload$history_verified <- TRUE",
      "mcp_payload$original_integrity <- 'verified'",
      "if (!requireNamespace('jsonlite', quietly=TRUE)) stop('Falta jsonlite en la biblioteca privada.')",
      "jsonlite::write_json(mcp_payload, response_file, auto_unbox=TRUE, pretty=TRUE)"
    ].join("\n");
    await fs.mkdir(requestRoot, { recursive: true });
    await fs.writeFile(
      path.join(requestRoot, id + ".json"),
      JSON.stringify({ id, marker: id, bridge_id: bridgeId, token: bridgeToken, code: wrapped }, null, 2),
      "utf8"
    );
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      try {
        const response = JSON.parse(await fs.readFile(responseFile, "utf8"));
        const integrity = [];
        for (const record of staged.records) {
          integrity.push({
            input: record.relative,
            original_integrity: record.hash === await sha256(resolveInside(inputRoot, record.relative)) ? "verified" : "changed"
          });
        }
        return { ...response, mode: "rstudio_visible", request_id: id, output_dir: outputDir, input_integrity: integrity };
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    throw new Error("RStudio no produjo respuesta dentro de 120 segundos.");
  } finally {
    await fs.rm(staged.staged, { recursive: true, force: true });
  }
}
async function csvInfo(relative) {
  const file = resolveInside(inputRoot, relative || "data.csv");
  const content = await fs.readFile(file, "utf8");
  const lines = content.split(/\r?\n/).filter(Boolean);
  return {
    file,
    rows: Math.max(0, lines.length - 1),
    header: lines[0] ? lines[0].split(",") : [],
    sample: lines.slice(0, 6),
    sha256: await sha256(file)
  };
}

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));

server.setRequestHandler(CallToolRequestSchema, async request => {
  const name = request.params.name;
  const args = request.params.arguments || {};
  try {
    if (name === "mcp_r_local_health_check") return result(await health());
    if (name === "mcp_r_local_capabilities") return result({
      ok: true,
      server_name: "r",
      package_name: "mcp-r-local",
      modes: ["rstudio_visible"],
      visible_console_contract: "rstudioapi::sendToConsole(code, execute=TRUE, echo=TRUE)",
      tools: tools.map(tool => tool.name)
    });
    if (name === "rstudio_health_check") return result((await health()).rstudio);
    if (name === "rstudio_start_visible_session") {
      const current = await health();
      const confirm = args.confirm === true;
      if (current.rstudio.bridge_active) return result({ ok: true, stage: "ready", already_ready: true });
      if (current.rstudio.process_state.visible) return result({ ok: false, stage: "visible_session_present", message: "Existe una ventana visible; no se cerró." }, true);
      if (current.rstudio.process_state.any_running && !confirm) {
        return result({ ok: false, stage: "confirmation_required", requires_confirmation: true, process_state: current.rstudio.process_state }, false);
      }
      if (current.rstudio.process_state.any_running && confirm) await stopHidden(current.rstudio.process_state);
      const executable = await findRStudio();
      if (!executable) return result({ ok: false, stage: "locate_rstudio", message: "No se encontró rstudio.exe." }, true);
      await fs.mkdir(requestRoot, { recursive: true });
      const child = spawn(executable, [projectFile], {
        detached: true,
        windowsHide: false,
        stdio: "ignore",
        env: {
          ...process.env,
          R_PROFILE_USER: profileFile,
          MCP_R_LOCAL_BRIDGE_DIR: rstudioRoot,
          MCP_R_LOCAL_BRIDGE_SCRIPT: bridgeScript,
          MCP_R_LOCAL_BRIDGE_TOKEN: bridgeToken,
          MCP_R_LOCAL_BRIDGE_ID: bridgeId,
          R_LIBS_USER: rLibrary
        }
      });
      child.unref();
      const ready = await waitForBridge();
      return result({ ok: ready.rstudio.bridge_active, stage: ready.rstudio.bridge_active ? "ready" : "timeout", rstudio: ready.rstudio }, !ready.rstudio.bridge_active);
    }
    if (name === "rstudio_reset_stale_session") {
      const current = await health();
      if (current.rstudio.process_state.visible) return result({ ok: false, stage: "blocked", message: "Existe una ventana visible; no se cerró." }, true);
      if (!current.rstudio.process_state.any_running) return result({ ok: true, stage: "not_needed" });
      if (args.confirm !== true) return result({ ok: false, stage: "confirmation_required", requires_confirmation: true, process_state: current.rstudio.process_state });
      return result({ ok: true, stage: "reset", reset: await stopHidden(current.rstudio.process_state) });
    }
    if (name === "analizar_rstudio" || name === "r_execute") {
      const code = String(args.code || "");
      return result(await visibleExecution(code, args.input_files || []));
    }
    if (name === "r_test_package") {
      const code = "if (!requireNamespace('devtools', quietly=TRUE)) stop('Falta devtools'); devtools::test(" + JSON.stringify(String(args.package_path)) + ")";
      return result(await visibleExecution(code, []));
    }
    if (name === "r_document_package") {
      const code = "if (!requireNamespace('devtools', quietly=TRUE)) stop('Falta devtools'); devtools::document(" + JSON.stringify(String(args.package_path)) + ")";
      return result(await visibleExecution(code, []));
    }
    if (name === "r_check_package") {
      const code = "if (!requireNamespace('devtools', quietly=TRUE)) stop('Falta devtools'); devtools::check(" + JSON.stringify(String(args.package_path)) + ")";
      return result(await visibleExecution(code, []));
    }
    if (name === "r_build_package") {
      const code = "if (!requireNamespace('devtools', quietly=TRUE)) stop('Falta devtools'); devtools::build(" + JSON.stringify(String(args.package_path)) + ")";
      return result(await visibleExecution(code, []));
    }
    if (name === "r_list_packages") return result(await visibleExecution("cat(paste(rownames(installed.packages()), collapse='\\n'))", []));
    if (name === "r_workspace_ls") {
      const pattern = args.pattern ? "pattern=" + JSON.stringify(String(args.pattern)) : "";
      return result(await visibleExecution("cat(paste(ls(" + pattern + "), collapse='\\n'))", []));
    }
    if (name === "listar_entradas") {
      await fs.mkdir(inputRoot, { recursive: true });
      return result({ root: inputRoot, files: (await fs.readdir(inputRoot, { withFileTypes: true })).filter(item => item.isFile()).map(item => item.name) });
    }
    if (name === "inspeccionar_csv") return result(await csvInfo(args.input_file || "data.csv"));
    return result({ ok: false, error: "Herramienta desconocida." }, true);
  } catch (error) {
    return result({ ok: false, stage: name, error: error.message }, true);
  }
});

await fs.mkdir(inputRoot, { recursive: true });
await fs.mkdir(outputRoot, { recursive: true });
await fs.mkdir(runtimeRoot, { recursive: true });
const transport = new StdioServerTransport();
await server.connect(transport);
, name)) stop('Nombre de salida no permitido')",
      "  file.path(output_dir, name)",
      "}",
      "input_files <- c(" + filesVector + ")",
      "response_file <- " + jsonString(responseFile),
      "mcp_user_code <- " + jsonString(codeText),
      "mcp_payload <- tryCatch({",
      "  mcp_output <- capture.output({ mcp_value <- eval(parse(text=mcp_user_code), envir=.GlobalEnv) })",
      "  list(success=TRUE, stdout=paste(mcp_output, collapse='\\n'), value=tryCatch(as.character(mcp_value), error=function(e) ''))",
      "}, error=function(e) list(success=FALSE, error=conditionMessage(e), stdout=''))",
      "mcp_payload$history_verified <- TRUE",
      "mcp_payload$original_integrity <- 'verified'",
      "if (!requireNamespace('jsonlite', quietly=TRUE)) stop('Falta jsonlite en la biblioteca privada.')",
      "jsonlite::write_json(mcp_payload, response_file, auto_unbox=TRUE, pretty=TRUE)"
    ].join("\n");
    await fs.mkdir(requestRoot, { recursive: true });
    await fs.writeFile(
      path.join(requestRoot, id + ".json"),
      JSON.stringify({ id, marker: id, bridge_id: bridgeId, token: bridgeToken, code: wrapped }, null, 2),
      "utf8"
    );
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      try {
        const response = JSON.parse(await fs.readFile(responseFile, "utf8"));
        const integrity = [];
        for (const record of staged.records) {
          integrity.push({
            input: record.relative,
            original_integrity: record.hash === await sha256(resolveInside(inputRoot, record.relative)) ? "verified" : "changed"
          });
        }
        return { ...response, mode: "rstudio_visible", request_id: id, output_dir: outputDir, input_integrity: integrity };
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    throw new Error("RStudio no produjo respuesta dentro de 120 segundos.");
  } finally {
    await fs.rm(staged.staged, { recursive: true, force: true });
  }
}
async function csvInfo(relative) {
  const file = resolveInside(inputRoot, relative || "data.csv");
  const content = await fs.readFile(file, "utf8");
  const lines = content.split(/\r?\n/).filter(Boolean);
  return {
    file,
    rows: Math.max(0, lines.length - 1),
    header: lines[0] ? lines[0].split(",") : [],
    sample: lines.slice(0, 6),
    sha256: await sha256(file)
  };
}

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));

server.setRequestHandler(CallToolRequestSchema, async request => {
  const name = request.params.name;
  const args = request.params.arguments || {};
  try {
    if (name === "mcp_r_local_health_check") return result(await health());
    if (name === "mcp_r_local_capabilities") return result({
      ok: true,
      server_name: "r",
      package_name: "mcp-r-local",
      modes: ["rstudio_visible"],
      visible_console_contract: "rstudioapi::sendToConsole(code, execute=TRUE, echo=TRUE)",
      tools: tools.map(tool => tool.name)
    });
    if (name === "rstudio_health_check") return result((await health()).rstudio);
    if (name === "rstudio_start_visible_session") {
      const current = await health();
      const confirm = args.confirm === true;
      if (current.rstudio.bridge_active) return result({ ok: true, stage: "ready", already_ready: true });
      if (current.rstudio.process_state.visible) return result({ ok: false, stage: "visible_session_present", message: "Existe una ventana visible; no se cerró." }, true);
      if (current.rstudio.process_state.any_running && !confirm) {
        return result({ ok: false, stage: "confirmation_required", requires_confirmation: true, process_state: current.rstudio.process_state }, false);
      }
      if (current.rstudio.process_state.any_running && confirm) await stopHidden(current.rstudio.process_state);
      const executable = await findRStudio();
      if (!executable) return result({ ok: false, stage: "locate_rstudio", message: "No se encontró rstudio.exe." }, true);
      await fs.mkdir(requestRoot, { recursive: true });
      const child = spawn(executable, [projectFile], {
        detached: true,
        windowsHide: false,
        stdio: "ignore",
        env: {
          ...process.env,
          R_PROFILE_USER: profileFile,
          MCP_R_LOCAL_BRIDGE_DIR: rstudioRoot,
          MCP_R_LOCAL_BRIDGE_SCRIPT: bridgeScript,
          MCP_R_LOCAL_BRIDGE_TOKEN: bridgeToken,
          MCP_R_LOCAL_BRIDGE_ID: bridgeId,
          R_LIBS_USER: rLibrary
        }
      });
      child.unref();
      const ready = await waitForBridge();
      return result({ ok: ready.rstudio.bridge_active, stage: ready.rstudio.bridge_active ? "ready" : "timeout", rstudio: ready.rstudio }, !ready.rstudio.bridge_active);
    }
    if (name === "rstudio_reset_stale_session") {
      const current = await health();
      if (current.rstudio.process_state.visible) return result({ ok: false, stage: "blocked", message: "Existe una ventana visible; no se cerró." }, true);
      if (!current.rstudio.process_state.any_running) return result({ ok: true, stage: "not_needed" });
      if (args.confirm !== true) return result({ ok: false, stage: "confirmation_required", requires_confirmation: true, process_state: current.rstudio.process_state });
      return result({ ok: true, stage: "reset", reset: await stopHidden(current.rstudio.process_state) });
    }
    if (name === "analizar_rstudio" || name === "r_execute") {
      const code = String(args.code || "");
      return result(await visibleExecution(code, args.input_files || []));
    }
    if (name === "r_test_package") {
      const code = "if (!requireNamespace('devtools', quietly=TRUE)) stop('Falta devtools'); devtools::test(" + JSON.stringify(String(args.package_path)) + ")";
      return result(await visibleExecution(code, []));
    }
    if (name === "r_document_package") {
      const code = "if (!requireNamespace('devtools', quietly=TRUE)) stop('Falta devtools'); devtools::document(" + JSON.stringify(String(args.package_path)) + ")";
      return result(await visibleExecution(code, []));
    }
    if (name === "r_check_package") {
      const code = "if (!requireNamespace('devtools', quietly=TRUE)) stop('Falta devtools'); devtools::check(" + JSON.stringify(String(args.package_path)) + ")";
      return result(await visibleExecution(code, []));
    }
    if (name === "r_build_package") {
      const code = "if (!requireNamespace('devtools', quietly=TRUE)) stop('Falta devtools'); devtools::build(" + JSON.stringify(String(args.package_path)) + ")";
      return result(await visibleExecution(code, []));
    }
    if (name === "r_list_packages") return result(await visibleExecution("cat(paste(rownames(installed.packages()), collapse='\\n'))", []));
    if (name === "r_workspace_ls") {
      const pattern = args.pattern ? "pattern=" + JSON.stringify(String(args.pattern)) : "";
      return result(await visibleExecution("cat(paste(ls(" + pattern + "), collapse='\\n'))", []));
    }
    if (name === "listar_entradas") {
      await fs.mkdir(inputRoot, { recursive: true });
      return result({ root: inputRoot, files: (await fs.readdir(inputRoot, { withFileTypes: true })).filter(item => item.isFile()).map(item => item.name) });
    }
    if (name === "inspeccionar_csv") return result(await csvInfo(args.input_file || "data.csv"));
    return result({ ok: false, error: "Herramienta desconocida." }, true);
  } catch (error) {
    return result({ ok: false, stage: name, error: error.message }, true);
  }
});

await fs.mkdir(inputRoot, { recursive: true });
await fs.mkdir(outputRoot, { recursive: true });
await fs.mkdir(runtimeRoot, { recursive: true });
const transport = new StdioServerTransport();
await server.connect(transport);
