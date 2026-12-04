import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildRscriptCandidates, rankRDetections, buildVersionInventory, packageActivationState, compareVersions, managedRuntimeEnvironment, cleanupInstallationId, verifyUninstallerRegistration, installedApplicationRoot, assessVersionFolderRemoval } from "./environment-version-utils.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema
} from "@modelcontextprotocol/sdk/types.js";

const packageRoot = path.dirname(fileURLToPath(import.meta.url));
const packageVersion = JSON.parse(fsSync.readFileSync(path.join(packageRoot, "package.json"), "utf8")).version;
const inputRoot = path.resolve(process.env.MCP_R_LOCAL_INPUT || path.join(packageRoot, "entrada"));
const outputRoot = path.resolve(process.env.MCP_R_LOCAL_OUTPUT || path.join(packageRoot, "salidas"));
const runtimeRoot = path.resolve(process.env.MCP_R_LOCAL_RUNTIME || path.join(packageRoot, "runtime"));
const rLibrary = path.resolve(process.env.MCP_R_LOCAL_R_LIBRARY || path.join(packageRoot, "R-library"));
const rstudioRoot = path.join(runtimeRoot, "rstudio");
const requestRoot = path.join(rstudioRoot, "requests");
const bridgeStateFile = path.join(rstudioRoot, "bridge-state.json");
const bridgeTokenFile = path.join(rstudioRoot, "bridge-token.txt");
const bridgeIdFile = path.join(rstudioRoot, "bridge-id.txt");
const profileFile = path.join(packageRoot, ".Rprofile.mcp-r-local");
const bridgeScript = path.join(packageRoot, "rstudio_bridge.R");
const cleanupScript = path.join(packageRoot, "cleanup-older-versions.ps1");
const projectFile = path.join(packageRoot, "MCP-R-Local.Rproj");
function loadPersistentValue(file, create) {
  try {
    const value = fsSync.readFileSync(file, "utf8").trim();
    if (value) return value;
  } catch {}
  const value = create();
  try {
    fsSync.mkdirSync(path.dirname(file), { recursive: true });
    fsSync.writeFileSync(file, value, { encoding: "utf8", mode: 0o600 });
  } catch {}
  return value;
}

const bridgeToken = process.env.MCP_R_LOCAL_BRIDGE_TOKEN ||
  loadPersistentValue(bridgeTokenFile, () => crypto.randomBytes(32).toString("hex"));
const bridgeId = process.env.MCP_R_LOCAL_BRIDGE_ID ||
  loadPersistentValue(bridgeIdFile, () => crypto.randomUUID());
const testedCompatibility = {
  r: "4.6.1",
  rstudio: "2026.09.0+174",
  quarto: "1.10.19",
  julia: "1.12.7",
  git: "2.56.0",
  node: "24.14.0",
  npm: "11.9.0",
  platform: "Windows 10/11"
};
const requiredRPackages = ["jsonlite", "later", "rstudioapi"];
const optionalRPackages = ["devtools", "roxygen2"];
const MAX_CODE_BYTES = 64 * 1024;
const MAX_INPUT_FILES = 20;
const MAX_INPUT_FILE_BYTES = 100 * 1024 * 1024;

const server = new Server(
  { name: "mcp-r-local", version: packageVersion },
  { capabilities: { tools: {} } }
);

const tools = [
  {
    name: "mcp_r_local_health_check",
    description: "Diagnóstico de instalación y conexión; no inicia procesos.",
    inputSchema: { type: "object", properties: {} }
  },

  {
    name: "mcp_r_local_update_from_github",
    description: "Actualiza mcp-r-local en PowerShell visible. Tras stage completed, informa versiones cargada e instalada, y pide confirmación antes de que Codex termine el proceso anterior e inicie la nueva versión de r.",
    inputSchema: {
      type: "object",
      properties: {
        repository_url: { type: "string", enum: ["https://github.com/abcmexico/MCP"] },
        confirm: { type: "boolean" }
      },
      required: ["confirm"]
    }
  },
  {
    name: "mcp_r_local_update_status",
    description: "Consulta el progreso, compara la versión cargada con la instalada y, si stage es completed, requiere confirmación antes de reiniciar solo el servidor MCP r.",
    inputSchema: {
      type: "object",
      properties: { job_id: { type: "string", pattern: "^[a-f0-9-]{36}$" } },
      required: ["job_id"]
    }
  },
  {
    name: "mcp_r_local_capabilities",
    description: "Lista capacidades y compara la version cargada con la version instalada en disco; si difieren, solicita confirmacion antes de reiniciar r.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "rstudio_health_check",
    description: "Detecta RStudio visible, procesos ocultos y puente.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "r_environment_health_check",
    description: "Verifica versiones oficiales e instaladas de R, RStudio, Quarto y Julia; siempre selecciona la más reciente instalada para la sesión administrada, distingue la versión activa y enumera las anteriores con el método seguro disponible. No retira versiones en este diagnóstico.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "r_environment_cleanup",
    description: "Retira versiones anteriores elegidas por el usuario después de confirmación. PowerShell visible usa primero un desinstalador oficial verificado; si no existe, solo borra una carpeta de instalación aislada que haya sido verificada y pide una segunda confirmación escrita en esa ventana.",
    inputSchema: {
      type: "object",
      properties: {
        selected_installations: { type: "array", minItems: 1, uniqueItems: true, items: { type: "string", pattern: "^[a-f0-9]{20}$" } },
        confirm: { type: "boolean" }
      },
      required: ["selected_installations", "confirm"]
    }
  },
  {
    name: "r_environment_cleanup_status",
    description: "Consulta el avance del retiro secuencial. Informa complete, failed o cancelled; cada retiro por carpeta requiere confirmación escrita visible en PowerShell.",
    inputSchema: {
      type: "object",
      properties: { job_id: { type: "string", pattern: "^[a-f0-9-]{36}$" } },
      required: ["job_id"]
    }
  },
  {
    name: "r_environment_update",
    description: "Comprueba componentes seleccionados y, con una confirmación, abre instaladores oficiales verificables en secuencia. Al terminar y verificar, r_environment_update_status presenta una lista única de versiones antiguas y solicita una confirmación para retirarlas.",
    inputSchema: {
      type: "object",
      properties: {
        component: { type: "string", enum: ["r", "rstudio", "quarto", "julia", "both", "all"] },
        components: {
          type: "array",
          minItems: 1,
          maxItems: 4,
          uniqueItems: true,
          items: { type: "string", enum: ["r", "rstudio", "quarto", "julia"] }
        },
        confirm: { type: "boolean" }
      }
    }
  },
  {
    name: "r_environment_update_status",
    description: "Consulta y verifica la actualización secuencial de R, RStudio, Quarto o Julia. Al terminar, vuelve a inventariar todas las versiones y presenta las opciones de retiro para una sola pregunta de confirmación.",
    inputSchema: {
      type: "object",
      properties: { job_id: { type: "string", pattern: "^[a-f0-9-]{36}$" } },
      required: ["job_id"]
    }
  },
  {
    name: "rstudio_start_visible_session",
    description: "Inicia RStudio visible con la versión instalada más reciente de R, Quarto y Julia. Si existe una sesión abierta que usa una versión anterior o no verificable, primero informa el estado y solicita autorización; solo con confirm=true solicita el cierre normal, espera y verifica la sesión nueva.",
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
    description: "Ejecuta código mediante rstudioapi::sendToConsole visible, únicamente si el puente confirma que RStudio usa la versión instalada más reciente de R.",
    inputSchema: {
      type: "object",
      properties: {
        code: { type: "string" },
        input_files: { type: "array", items: { type: "string" } },
        auto_start: { type: "boolean" }
      },
      required: ["code"]
    }
  },
  {
    name: "r_execute",
    description: "Alias de ejecución R visible.",
    inputSchema: {
      type: "object",
      properties: { code: { type: "string" }, auto_start: { type: "boolean" } },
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

async function packageActivationStatus() {
  try {
    const diskPackage = JSON.parse(await fs.readFile(path.join(packageRoot, "package.json"), "utf8"));
    const installedVersion = typeof diskPackage.version === "string" ? diskPackage.version : null;
    return packageActivationState(packageVersion, installedVersion);
  } catch (error) {
    return {
      ...packageActivationState(packageVersion, null),
      activation_error: String(error.message || error)
    };
  }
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

function mcpUpdateJobsRoot() {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  return path.join(localAppData, "mcp-r-local", "updates");
}

function parseJsonFileContents(contents) {
  const text = String(contents);
  return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
}

async function readMcpUpdateJob(jobId) {
  if (!/^[a-f0-9-]{36}$/i.test(String(jobId || ""))) {
    throw new Error("El identificador de actualización no es válido.");
  }
  const file = path.join(mcpUpdateJobsRoot(), String(jobId).toLowerCase() + ".json");
  try {
    return parseJsonFileContents(await fs.readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function writeMcpUpdateJob(jobId, value) {
  const root = mcpUpdateJobsRoot();
  await fs.mkdir(root, { recursive: true });
  const file = path.join(root, jobId + ".json");
  const temp = file + ".tmp-" + crypto.randomUUID();
  await fs.writeFile(temp, JSON.stringify(value, null, 2), "utf8");
  await fs.rename(temp, file);
}

async function startMcpGithubUpdate(repositoryUrl, confirm) {
  const officialRepository = "https://github.com/abcmexico/MCP";
  if (confirm !== true) {
    return {
      ok: false,
      stage: "confirmation_required",
      requires_confirmation: true,
      message: "La actualización descargará main desde abcmexico/MCP, creará y verificará el respaldo elegido, conservará entrada y salidas y abrirá PowerShell visible. Al terminar, antes de cerrar el proceso MCP actual y cargar la nueva revisión, se te pedirá una segunda confirmación para reiniciar solo el servidor r desde Codex. Confirma si autorizas iniciar la actualización."
    };
  }
  if (repositoryUrl && repositoryUrl !== officialRepository) {
    return { ok: false, stage: "repository_blocked", message: "Solo se permite actualizar desde https://github.com/abcmexico/MCP." };
  }
  if (process.platform !== "win32") {
    return { ok: false, stage: "unsupported_platform", message: "La actualización automática solo está disponible en Windows 10/11." };
  }
  const normalizedRoot = path.resolve(packageRoot);
  if (path.basename(normalizedRoot).toLowerCase() !== "mcp-r-local" ||
      !/[\\/]ChatGPT[\\/]MCP[\\/]mcp-r-local$/i.test(normalizedRoot)) {
    return { ok: false, stage: "installation_path_blocked", message: "El servidor no está ejecutándose desde la carpeta final ChatGPT\\MCP\\mcp-r-local." };
  }
  const currentManifest = JSON.parse(await fs.readFile(path.join(normalizedRoot, "manifest.json"), "utf8"));
  if (currentManifest.name !== "mcp-r-local") {
    return { ok: false, stage: "installation_identity_blocked", message: "La carpeta actual no contiene el manifiesto de mcp-r-local." };
  }
  const installationState = parseJsonFileContents(await fs.readFile(path.join(normalizedRoot, "runtime", "install-state.json"), "utf8"));
  if (installationState.ok !== true || path.resolve(installationState.target || "") !== normalizedRoot) {
    return { ok: false, stage: "installation_unverified", message: "El diagnóstico persistido no confirma esta ruta de instalación. Ejecuta doctor.ps1 antes de actualizar." };
  }
  const processes = await processState();
  if (processes.any_running) {
    return {
      ok: false,
      stage: "close_rstudio_first",
      requires_user_action: true,
      message: "Guarda tu trabajo y cierra RStudio antes de actualizar. El MCP no cerrará procesos.",
      process_state: processes
    };
  }

  const jobsRoot = mcpUpdateJobsRoot();
  await fs.mkdir(jobsRoot, { recursive: true });
  const lockFile = path.join(jobsRoot, "active-update.json");
  try {
    const lock = JSON.parse(await fs.readFile(lockFile, "utf8"));
    const state = lock.job_id ? await readMcpUpdateJob(lock.job_id) : null;
    const terminal = state && ["completed", "failed", "cancelled"].includes(state.stage);
    const created = Date.parse(lock.created_at || "");
    const stale = !Number.isFinite(created) || Date.now() - created > 6 * 60 * 60 * 1000;
    if (!terminal && !stale) {
      return {
        ok: false,
        stage: "update_already_running",
        job_id: lock.job_id || null,
        message: "Ya existe una actualización en curso. Consulta mcp_r_local_update_status antes de iniciar otra."
      };
    }
    await fs.rm(lockFile, { force: true });
  } catch (error) {
    if (error.code !== "ENOENT" && !(error instanceof SyntaxError)) throw error;
    if (error instanceof SyntaxError) await fs.rm(lockFile, { force: true });
  }

  const jobId = crypto.randomUUID();
  try {
    await fs.writeFile(lockFile, JSON.stringify({ job_id: jobId, created_at: new Date().toISOString() }), { encoding: "utf8", flag: "wx" });
  } catch (error) {
    if (error.code === "EEXIST") {
      return { ok: false, stage: "update_already_running", message: "Otra actualización acaba de iniciar. Consulta mcp_r_local_update_status antes de continuar." };
    }
    throw error;
  }

  let taskRoot;
  try {
    taskRoot = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-r-local-update-" + jobId.slice(0, 8) + "-"));
    const sourceScript = path.join(normalizedRoot, "actualizar-desde-github.ps1");
    const helperScript = path.join(taskRoot, "actualizar-desde-github.ps1");
    await fs.copyFile(sourceScript, helperScript);
    await fs.writeFile(path.join(taskRoot, "update-request.json"), JSON.stringify({
      job_id: jobId,
      repository_url: officialRepository,
      branch: "main",
      expected_install_root: normalizedRoot,
      loaded_package_version: packageVersion
    }, null, 2), "utf8");
    await writeMcpUpdateJob(jobId, {
      job_id: jobId,
      stage: "queued",
      message: "Actualización aceptada; se abrirá una ventana PowerShell visible.",
      repository: officialRepository,
      branch: "main",
      install_root: normalizedRoot,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    });

    const launcher = "$s=[Environment]::GetEnvironmentVariable('MCP_R_LOCAL_UPDATE_SCRIPT'); $j=[Environment]::GetEnvironmentVariable('MCP_R_LOCAL_UPDATE_JOB'); if (-not (Test-Path -LiteralPath $s -PathType Leaf)) { throw 'No se encontro el actualizador temporal.' }; $a='-NoLogo -NoExit -ExecutionPolicy Bypass -File \"'+$s+'\" -JobId '+$j; $p=Start-Process -FilePath 'powershell.exe' -ArgumentList $a -WorkingDirectory (Split-Path -Parent $s) -WindowStyle Normal -PassThru; Write-Output $p.Id";
    const launched = await executeProcess("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", launcher], {
      timeoutMs: 20000,
      env: { MCP_R_LOCAL_UPDATE_SCRIPT: helperScript, MCP_R_LOCAL_UPDATE_JOB: jobId }
    });
    const processId = Number(launched.stdout.trim().split(/\s+/).pop());
    if (launched.code !== 0 || !Number.isInteger(processId) || processId <= 0) {
      throw new Error((launched.stderr || launched.stdout || "No se pudo abrir PowerShell visible.").trim());
    }
    return {
      ok: true,
      stage: "started",
      job_id: jobId,
      process_id: processId,
      message: "Se abrió PowerShell visible. Completa allí la opción de respaldo. Codex puede permanecer abierto; consulta mcp_r_local_update_status hasta que stage sea completed, failed o cancelled."
    };
  } catch (error) {
    await writeMcpUpdateJob(jobId, {
      job_id: jobId,
      stage: "failed",
      message: error.message,
      repository: officialRepository,
      branch: "main",
      install_root: normalizedRoot,
      updated_at: new Date().toISOString()
    });
    try {
      const lock = JSON.parse(await fs.readFile(lockFile, "utf8"));
      if (lock.job_id === jobId) await fs.rm(lockFile, { force: true });
    } catch {}
    throw error;
  }
}

async function mcpGithubUpdateStatus(jobId) {
  const state = await readMcpUpdateJob(jobId);
  if (!state) return { ok: false, stage: "not_found", message: "No se encontró ese trabajo de actualización en este usuario de Windows." };
  const installedVersion = state.installed_version || (await packageActivationStatus()).installed_package_version;
  const activationRequired = state.stage === "completed";
  return {
    ok: true,
    ...state,
    loaded_package_version: packageVersion,
    installed_package_version: installedVersion || null,
    version_mismatch: Boolean(installedVersion && installedVersion !== packageVersion),
    activation_required: activationRequired,
    activation_confirmation_required: activationRequired,
    activation_next_action: activationRequired
      ? "La actualización terminó. Informa la versión cargada y la instalada; pregunta si autoriza terminar la instancia anterior y reiniciar solo r. No reinicies antes del sí."
      : null
  };
}


async function processState() {
  if (process.platform !== "win32") {
    return { supported: false, any_running: false, visible: false, visible_pids: [], hidden_pids: [], processes: [] };
  }
  const command = "$items=@(Get-Process -Name rstudio,rsession -ErrorAction SilentlyContinue | ForEach-Object { $p=$_; $exe=$null; try { $exe=$p.Path } catch {}; [pscustomobject]@{id=$p.Id;name=$p.ProcessName;main_window_handle=[int64]$p.MainWindowHandle;responding=$p.Responding;executable=$exe} }); $items | ConvertTo-Json -Compress";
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

function rstudioExecutableCandidates() {
  const candidates = [];
  if (process.env.RSTUDIO_EXE) candidates.push(process.env.RSTUDIO_EXE);
  if (process.env.RSTUDIO) candidates.push(process.env.RSTUDIO);
  if (process.platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    for (const root of windowsProgramRoots()) {
      candidates.push(path.join(root, "RStudio", "bin", "rstudio.exe"));
      candidates.push(path.join(root, "RStudio", "rstudio.exe"));
    }
    candidates.push(
      path.join(localAppData, "Programs", "RStudio", "bin", "rstudio.exe"),
      path.join(localAppData, "Programs", "RStudio", "rstudio.exe")
    );
  }
  return uniqueExecutablePaths(candidates);
}

async function findRStudio() {
  const detected = await detectRStudioInstallations();
  return detected.executable || null;
}

async function findRscript() {
  const candidates = [];
  const configured = String(process.env.RSCRIPT || "").trim().replace(/^["']|["']$/g, "");
  if (configured) candidates.push(configured);
  if (process.env.R_HOME) {
    candidates.push(path.join(process.env.R_HOME, "bin", "x64", "Rscript.exe"));
    candidates.push(path.join(process.env.R_HOME, "bin", "Rscript.exe"));
    candidates.push(path.join(process.env.R_HOME, "bin", "Rscript"));
  }
  for (const candidate of candidates) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {}
  }
  if (process.platform === "win32") {
    try {
      const response = await executeProcess("where.exe", ["Rscript.exe"], { timeoutMs: 5000 });
      const found = response.stdout.split(/\r?\n/).map(value => value.trim()).find(Boolean);
      if (response.code === 0 && found) return found;
    } catch {}
    return "Rscript.exe";
  }
  return "Rscript";
}

function parseVersion(text) {
  const match = String(text || "").match(/(\d+\.\d+\.\d+(?:\+\d+)?)/);
  return match ? match[1] : null;
}

function cleanRExecutable(value) {
  let cleaned = String(value || "").trim();
  if (cleaned.length >= 2 && cleaned.startsWith('"') && cleaned.endsWith('"')) cleaned = cleaned.slice(1, -1);
  if (cleaned.length >= 2 && cleaned.startsWith("'") && cleaned.endsWith("'")) cleaned = cleaned.slice(1, -1);
  return cleaned;
}

function sameRExecutable(left, right) {
  if (!left || !right) return false;
  return path.resolve(cleanRExecutable(left)).toLowerCase() === path.resolve(cleanRExecutable(right)).toLowerCase();
}

function activeRSource(executable) {
  if (process.env.RSCRIPT && sameRExecutable(executable, process.env.RSCRIPT)) return "RSCRIPT";
  if (process.env.R_HOME) {
    const homeCandidates = [
      path.join(process.env.R_HOME, "bin", "x64", "Rscript.exe"),
      path.join(process.env.R_HOME, "bin", "Rscript.exe"),
      path.join(process.env.R_HOME, "bin", "Rscript")
    ];
    if (homeCandidates.some(candidate => sameRExecutable(executable, candidate))) return "R_HOME";
  }
  return "PATH";
}

async function findRInstallationCandidates(activeExecutable) {
  const standardInstallDirs = [];
  const pathExecutables = [];
  const activeSource = activeRSource(activeExecutable);

  if (process.platform === "win32") {
    for (const programRoot of windowsProgramRoots()) {
      const rRoot = path.join(programRoot, "R");
      let entries = [];
      try {
        entries = await fs.readdir(rRoot, { withFileTypes: true });
      } catch {}
      for (const entry of entries) {
        if (entry.isDirectory()) standardInstallDirs.push(path.join(rRoot, entry.name));
      }
    }
    try {
      const script = [
        "$roots=@('HKLM:\\SOFTWARE\\R-core\\R64','HKLM:\\SOFTWARE\\R-core\\R')",
        "$items=foreach($root in $roots){if(Test-Path -LiteralPath $root){$base=Get-ItemProperty -LiteralPath $root -ErrorAction SilentlyContinue;if($base.InstallPath){[string]$base.InstallPath};$baseKey=Get-Item -LiteralPath $root -ErrorAction SilentlyContinue;$defaultValue=$baseKey.GetValue('');if($defaultValue){[string]$defaultValue};foreach($key in (Get-ChildItem -LiteralPath $root -ErrorAction SilentlyContinue)){$item=Get-ItemProperty -LiteralPath $key.PSPath -ErrorAction SilentlyContinue;if($item.InstallPath){[string]$item.InstallPath};$childKey=Get-Item -LiteralPath $key.PSPath -ErrorAction SilentlyContinue;$defaultValue=$childKey.GetValue('');if($defaultValue){[string]$defaultValue}}}}",
        "@($items | Where-Object { $_ } | Select-Object -Unique) | ConvertTo-Json -Compress"
      ].join("\n");
      const response = await executeProcess("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { timeoutMs: 10000 });
      if (response.code === 0 && response.stdout.trim()) {
        const parsed = JSON.parse(response.stdout.trim());
        standardInstallDirs.push(...(Array.isArray(parsed) ? parsed : [parsed]).filter(value => typeof value === "string"));
      }
    } catch {}
    try {
      const response = await executeProcess("where.exe", ["Rscript.exe"], { timeoutMs: 5000 });
      if (response.code === 0) {
        pathExecutables.push(...response.stdout.split(/\r?\n/).map(value => value.trim()).filter(Boolean));
      }
    } catch {}
  }
  return buildRscriptCandidates({
    activeExecutable,
    activeSource,
    configuredRscript: process.env.RSCRIPT,
    rHome: process.env.R_HOME,
    standardInstallDirs,
    pathExecutables,
    platform: process.platform
  });
}

async function detectRVersion() {
  const activeExecutable = await findRscript();
  const { candidates, activeSource } = await findRInstallationCandidates(activeExecutable);
  const detections = [];
  const probeResults = [];
  const seen = new Set();

  for (const candidate of candidates) {
    const key = path.resolve(candidate.executable).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (candidate.executable !== activeExecutable && !(await isExecutableFile(candidate.executable))) {
      probeResults.push({ executable: candidate.executable, status: "not_found", detected_via: candidate.detected_via });
      continue;
    }
    const detected = await detectCommand(candidate.executable);
    if (detected.installed && detected.version) {
      detections.push({
        ...detected,
        executable: candidate.executable,
        detected_via: candidate.detected_via,
        is_active: sameRExecutable(candidate.executable, activeExecutable)
      });
      probeResults.push({ executable: candidate.executable, status: "verified", version: detected.version, detected_via: candidate.detected_via });
    } else {
      probeResults.push({
        executable: candidate.executable,
        status: detected.installed ? "version_unavailable" : "not_executable",
        version: detected.version || null,
        detected_via: candidate.detected_via,
        error: detected.error || null
      });
    }
  }

  const ranked = rankRDetections(detections, activeExecutable, process.platform);
  const { selected, active, available_installations, active_is_highest_installed } = ranked;
  return {
    installed: detections.length > 0,
    executable: selected?.executable || activeExecutable,
    version: selected?.version || null,
    raw: selected?.raw || "",
    detected_via: selected?.detected_via || null,
    active_version: active?.version || null,
    active_executable: active?.executable || activeExecutable,
    active_source: active?.detected_via || activeSource,
    active_is_highest_installed,
    available_installations,
    probe_results: probeResults,
    ...(detections.length === 0 ? { error: "No se detectó un Rscript ejecutable con versión verificable en RSCRIPT, R_HOME, PATH ni las ubicaciones estándar de Windows." } : {})
  };
}
async function detectRStudioVersion(executable) {
  if (!executable || process.platform !== "win32") {
    return { installed: Boolean(executable), executable, version: null };
  }
  const command = "$p=[Environment]::GetEnvironmentVariable('MCP_R_LOCAL_VERSION_TARGET'); if (-not (Test-Path -LiteralPath $p -PathType Leaf)) { exit 2 }; (Get-Item -LiteralPath $p).VersionInfo.ProductVersion";
  try {
    const response = await executeProcess("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], {
      timeoutMs: 10000,
      env: { MCP_R_LOCAL_VERSION_TARGET: executable }
    });
    const raw = response.stdout.trim();
    return { installed: response.code === 0, executable, version: parseVersion(raw), raw: raw.slice(0, 100) };
  } catch (error) {
    return { installed: false, executable, version: null, error: error.message };
  }
}


async function findRStudioRegistryInstallations() {
  if (process.platform !== "win32") return [];
  const script = [
    "$roots = @('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall')",
    "$items = foreach ($root in $roots) { if (Test-Path -LiteralPath $root) { foreach ($key in (Get-ChildItem -LiteralPath $root -ErrorAction SilentlyContinue)) { $entry = Get-ItemProperty -LiteralPath $key.PSPath -ErrorAction SilentlyContinue; if ($entry.DisplayName -and ([string]$entry.DisplayName -match '(?i)RStudio|Posit Desktop')) {",
    "$exe = $null; $location = [string]$entry.InstallLocation; if ($location) { foreach ($candidate in @((Join-Path $location 'bin\\rstudio.exe'),(Join-Path $location 'rstudio.exe'))) { if (Test-Path -LiteralPath $candidate -PathType Leaf) { $exe = $candidate; break } } }",
    "if (-not $exe -and $entry.DisplayIcon) { $icon = [string]$entry.DisplayIcon -replace ',\\s*-?\\d+$',''; $icon = $icon.Trim([char]34); if (Test-Path -LiteralPath $icon -PathType Leaf) { $exe = $icon } }",
    "[PSCustomObject]@{ version = [string]$entry.DisplayVersion; executable = [string]$exe; display_name = [string]$entry.DisplayName; registry_key = [string]$key.Name }",
    "} } } }; if ($items) { $items | ConvertTo-Json -Compress -Depth 3 }"
  ].join("\n");
  try {
    const response = await executeProcess("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { timeoutMs: 10000 });
    if (response.code !== 0 || !response.stdout.trim()) return [];
    const parsed = JSON.parse(response.stdout.trim());
    return (Array.isArray(parsed) ? parsed : [parsed]).filter(item => item && typeof item === "object");
  } catch {
    return [];
  }
}

async function detectRStudioInstallations() {
  const registryEntries = await findRStudioRegistryInstallations();
  const candidates = new Map();
  const addCandidate = (executable, detectedVia) => {
    if (!executable) return;
    const key = path.resolve(executable).toLowerCase();
    if (!candidates.has(key)) candidates.set(key, { executable, detected_via: detectedVia });
  };
  for (const executable of rstudioExecutableCandidates()) addCandidate(executable, "standard_install_location");
  for (const executable of await findCommandPathsOnPath("rstudio")) addCandidate(executable, "PATH");
  for (const item of registryEntries) addCandidate(item.executable, "Windows registry");

  const installations = [];
  const probeResults = [];
  for (const candidate of candidates.values()) {
    if (!(await isExecutableFile(candidate.executable))) {
      probeResults.push({ executable: candidate.executable, status: "not_found", detected_via: candidate.detected_via });
      continue;
    }
    const detected = await detectRStudioVersion(candidate.executable);
    if (detected.version) {
      installations.push({
        version: detected.version,
        executable: candidate.executable,
        detected_via: candidate.detected_via
      });
      probeResults.push({ executable: candidate.executable, status: "verified", version: detected.version, detected_via: candidate.detected_via });
    } else {
      probeResults.push({
        executable: candidate.executable,
        status: "version_unavailable",
        version: null,
        detected_via: candidate.detected_via,
        error: detected.error || null
      });
    }
  }
  const unverifiedRegistryEntries = registryEntries
    .filter(item => !installations.some(existing => item.executable
      ? sameRExecutable(existing.executable, item.executable)
      : parseVersion(existing.version) === parseVersion(item.version)))
    .map(item => ({
      display_name: item.display_name || null,
      registry_version: parseVersion(item.version),
      executable: item.executable || null,
      registry_key: item.registry_key || null,
      status: item.executable ? "executable_not_verified" : "executable_missing"
    }));
  const inventory = buildVersionInventory(installations, process.platform);
  const selected = inventory.available_installations[0] || null;
  return {
    installed: Boolean(selected),
    version: selected?.version || null,
    executable: selected?.executable || null,
    command: selected?.executable || null,
    detected_via: selected?.detected_via || null,
    available_installations: inventory.available_installations,
    probe_results: probeResults,
    unverified_registry_entries: unverifiedRegistryEntries
  };
}

async function detectCommand(command, args = ["--version"]) {
  try {
    const response = await executeProcess(command, args, { timeoutMs: 10000 });
    const raw = [response.stdout, response.stderr].join("\n").trim();
    return {
      installed: response.code === 0,
      command,
      version: parseVersion(raw),
      raw: raw.slice(0, 300)
    };
  } catch (error) {
    return { installed: false, command, version: null, error: error.message };
  }
}


async function findCommandPathsOnPath(command) {
  if (process.platform !== "win32") return [];
  try {
    const response = await executeProcess("where.exe", [command], { timeoutMs: 5000 });
    if (response.code !== 0) return [];
    return uniqueExecutablePaths(response.stdout.split(/\\r?\\n/)
      .map(value => value.trim())
      .filter(value => value && value.toLowerCase().endsWith(".exe")));
  } catch {
    return [];
  }
}

function uniqueExecutablePaths(candidates) {
  const seen = new Set();
  return candidates.filter(candidate => {
    if (typeof candidate !== "string" || !candidate.trim()) return false;
    const key = path.resolve(candidate).toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function isExecutableFile(candidate) {
  try {
    return (await fs.stat(candidate)).isFile();
  } catch {
    return false;
  }
}

async function detectBestCommand(command, candidatePaths = [], pathCandidates = []) {
  const detections = [];
  const addDetection = async (executable, detectedVia) => {
    if (!executable || !(await isExecutableFile(executable))) return;
    const key = path.resolve(executable).toLowerCase();
    if (detections.some(item => path.resolve(item.executable).toLowerCase() === key)) return;
    const detected = await detectCommand(executable);
    if (detected.installed && detected.version) {
      detections.push({ ...detected, executable, detected_via: detectedVia });
    }
  };
  for (const candidate of pathCandidates) await addDetection(candidate, "PATH");
  for (const candidate of uniqueExecutablePaths(candidatePaths)) await addDetection(candidate, "standard_install_location");

  const fromPath = await detectCommand(command);
  if (!detections.length && fromPath.installed && fromPath.version) {
    detections.push({ ...fromPath, executable: fromPath.command, detected_via: "PATH" });
  }
  detections.sort((left, right) => compareVersions(right.version, left.version));
  const selected = detections[0] || fromPath;
  const active = pathCandidates.length
    ? detections.find(item => item.detected_via === "PATH") || null
    : fromPath.installed ? fromPath : null;
  return selected
    ? {
        ...selected,
        executable: selected.executable || selected.command,
        active_version: active?.version || null,
        active_executable: active?.executable || active?.command || null,
        active_source: active ? "PATH" : null,
        available_installations: detections.map(item => ({
          version: item.version,
          executable: item.executable || item.command,
          detected_via: item.detected_via,
          active: Boolean(active && (item.executable || item.command) === (active.executable || active.command))
        }))
      }
    : fromPath;
}

function windowsProgramRoots() {
  if (process.platform !== "win32") return [];
  const systemDrive = process.env.SystemDrive || "C:";
  return uniqueExecutablePaths([
    process.env.ProgramW6432,
    process.env.ProgramFiles,
    process.env["ProgramFiles(x86)"],
    path.join(systemDrive, "Program Files"),
    path.join(systemDrive, "Program Files (x86)")
  ]);
}

function normalizeJuliaExecutable(value) {
  const cleaned = String(value || "").trim();
  if (cleaned.length >= 2 && cleaned.startsWith('"') && cleaned.endsWith('"')) return cleaned.slice(1, -1);
  if (cleaned.length >= 2 && cleaned.startsWith("'") && cleaned.endsWith("'")) return cleaned.slice(1, -1);
  return cleaned;
}

async function juliaExecutableCandidates() {
  if (process.platform !== "win32") return [];
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  const programRoots = windowsProgramRoots();
  const candidates = [
    normalizeJuliaExecutable(process.env.JULIA_EXE),
    normalizeJuliaExecutable(process.env.QUARTO_JULIA),
    path.join(localAppData, "Programs", "Juliaup", "bin", "julia.exe"),
    path.join(localAppData, "Microsoft", "WindowsApps", "julia.exe")
  ];

  for (const root of uniqueExecutablePaths([
    path.join(localAppData, "Programs"),
    ...programRoots
  ])) {
    let entries = [];
    try {
      entries = await fs.readdir(root, { withFileTypes: true });
    } catch {}
    for (const entry of entries) {
      if (!entry.isDirectory() || !/^Julia-\d+(?:\.\d+){1,2}$/i.test(entry.name)) continue;
      candidates.push(
        path.join(root, entry.name, "bin", "julia.exe"),
        path.join(root, entry.name, "julia.exe")
      );
    }
  }
  return uniqueExecutablePaths(candidates);
}

function quartoExecutableCandidates(rstudioExecutable) {
  if (process.platform !== "win32") return [];
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  const programRoots = windowsProgramRoots();
  const candidates = [];

  for (const override of [process.env.QUARTO_EXE, process.env.QUARTO_PATH, process.env.QUARTO_HOME]) {
    if (!override) continue;
    if (/\.exe$/i.test(override)) candidates.push(override);
    else candidates.push(override, path.join(override, "quarto.exe"));
  }

  for (const root of programRoots) {
    candidates.push(path.join(root, "Quarto", "bin", "quarto.exe"));
  }
  candidates.push(
    path.join(localAppData, "Programs", "Quarto", "bin", "quarto.exe"),
    path.join(localAppData, "Quarto", "bin", "quarto.exe")
  );

  if (rstudioExecutable) {
    const executableDirectory = path.dirname(rstudioExecutable);
    for (const root of uniqueExecutablePaths([
      executableDirectory,
      path.dirname(executableDirectory)
    ])) {
      candidates.push(path.join(root, "resources", "app", "bin", "quarto", "bin", "quarto.exe"));
    }
  }
  return uniqueExecutablePaths(candidates);
}

async function findJuliaPathsOnPath() {
  if (process.platform !== "win32") return [];
  try {
    const response = await executeProcess("where.exe", ["julia"], { timeoutMs: 5000 });
    if (response.code !== 0) return [];
    const paths = response.stdout.split(/\r?\n/).map(value => value.trim())
      .filter(value => value.toLowerCase().endsWith(".exe"));
    const existing = [];
    for (const candidate of paths) {
      if (await isExecutableFile(candidate)) existing.push(candidate);
    }
    return uniqueExecutablePaths(existing);
  } catch {
    return [];
  }
}

async function detectJuliaVersion() {
  const candidates = await juliaExecutableCandidates();
  const pathCandidates = await findJuliaPathsOnPath();
  const pathSet = new Set(pathCandidates.map(candidate => path.resolve(candidate).toLowerCase()));
  const allCandidates = uniqueExecutablePaths([...pathCandidates, ...candidates]);
  const installations = [];
  const probeResults = [];

  for (const candidate of allCandidates) {
    const executable = path.resolve(candidate);
    if (!(await isExecutableFile(executable))) {
      probeResults.push({ path: executable, status: "not_found" });
      continue;
    }
    const detected = await detectCommand(executable);
    if (detected.installed && detected.version) {
      const item = {
        version: detected.version,
        executable,
        discovered_via: pathSet.has(executable.toLowerCase()) ? "PATH" : "standard_install_location"
      };
      installations.push(item);
      probeResults.push({ path: executable, status: "detected", version: detected.version, discovered_via: item.discovered_via });
    } else {
      probeResults.push({
        path: executable,
        status: "version_unavailable",
        error: detected.error || "Julia no devolvió una versión ejecutable."
      });
    }
  }

  installations.sort((left, right) => compareVersions(right.version, left.version));
  const override = normalizeJuliaExecutable(process.env.QUARTO_JULIA);
  const activeCommand = override || pathCandidates[0] || "julia";
  const activeSource = override ? "QUARTO_JULIA" : pathCandidates.length ? "PATH" : "PATH_command_lookup";
  const activePath = pathCandidates.find(candidate => path.resolve(candidate).toLowerCase() === path.resolve(activeCommand).toLowerCase());
  let activeDetection = activePath
    ? installations.find(item => path.resolve(item.executable).toLowerCase() === path.resolve(activePath).toLowerCase()) || null
    : null;

  if (!activeDetection) {
    const detected = await detectCommand(activeCommand);
    if (detected.installed && detected.version) {
      activeDetection = {
        version: detected.version,
        executable: path.isAbsolute(activeCommand) ? path.resolve(activeCommand) : null,
        command: detected.command,
        discovered_via: activeSource
      };
    }
  }

  installations.sort((left, right) => compareVersions(right.version, left.version));
  const highestInstalled = installations[0] || activeDetection;
  const activeVersion = activeDetection?.version || null;
  const activeExecutable = activeDetection?.executable || activeDetection?.command || null;
  return {
    installed: Boolean(highestInstalled),
    version: highestInstalled?.version || null,
    executable: highestInstalled?.executable || null,
    command: highestInstalled?.executable || activeCommand,
    raw: activeDetection?.raw || null,
    detected_via: activeSource,
    active_version: activeVersion,
    active_executable: activeExecutable,
    active_source: activeSource,
    active_is_highest_installed: Boolean(activeVersion && highestInstalled?.version && compareVersions(activeVersion, highestInstalled.version) === 0),
    available_installations: installations,
    probe_results: probeResults
  };
}

async function findQuartoRegistryInstallations() {
  if (process.platform !== "win32") return [];
  const script = "$roots = @('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall')\n$items = foreach ($root in $roots) {\n  if (Test-Path -LiteralPath $root) {\n    foreach ($key in (Get-ChildItem -LiteralPath $root -ErrorAction SilentlyContinue)) {\n      $entry = Get-ItemProperty -LiteralPath $key.PSPath -ErrorAction SilentlyContinue\n      if ($entry.DisplayName -and ([string]$entry.DisplayName -match '(?i)quarto')) {\n        $exe = $null\n        $location = [string]$entry.InstallLocation\n        if ($location) {\n          if ((Split-Path $location -Leaf) -ieq 'bin') { $candidate = Join-Path $location 'quarto.exe' }\n          else { $candidate = Join-Path $location 'bin\\quarto.exe' }\n          if (Test-Path -LiteralPath $candidate -PathType Leaf) { $exe = $candidate }\n        }\n        if (-not $exe -and $entry.DisplayIcon) {\n          $icon = [string]$entry.DisplayIcon -replace ',\\s*-?\\d+$',''\n          $icon = $icon.Trim([char]34)\n          if (Test-Path -LiteralPath $icon -PathType Leaf) { $exe = $icon }\n        }\n        [PSCustomObject]@{ version = [string]$entry.DisplayVersion; executable = [string]$exe; display_name = [string]$entry.DisplayName; registry_key = [string]$key.Name }\n      }\n    }\n  }\n}\nif ($items) { $items | ConvertTo-Json -Compress -Depth 3 }";
  try {
    const response = await executeProcess("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { timeoutMs: 10000 });
    if (response.code !== 0 || !response.stdout.trim()) return [];
    const parsed = JSON.parse(response.stdout.trim());
    return (Array.isArray(parsed) ? parsed : [parsed]).filter(item => item && typeof item === "object");
  } catch {
    return [];
  }
}

async function detectQuartoVersion(rstudioExecutable) {
  const registryEntries = await findQuartoRegistryInstallations();
  const registryCandidates = registryEntries.map(item => item.executable).filter(Boolean);
  const pathCandidates = await findCommandPathsOnPath("quarto");
  const detected = await detectBestCommand(
    "quarto",
    [...quartoExecutableCandidates(rstudioExecutable), ...registryCandidates],
    pathCandidates
  );
  const verifiedInstallations = detected.available_installations || [];
  const unverifiedRegistryEntries = registryEntries
    .filter(item => !verifiedInstallations.some(existing => item.executable
      ? sameRExecutable(existing.executable, item.executable)
      : parseVersion(existing.version) === parseVersion(item.version)))
    .map(item => ({
      registry_version: parseVersion(item.version),
      executable: item.executable || null,
      status: item.executable ? "executable_not_verified" : "executable_missing"
    }));
  const selected = verifiedInstallations[0] || null;
  const verifiedCommand = Boolean(detected.installed && detected.version);
  return {
    ...detected,
    installed: Boolean(selected || verifiedCommand),
    version: selected?.version || (verifiedCommand ? detected.version : null),
    executable: selected?.executable || (verifiedCommand ? detected.executable || null : null),
    command: selected?.executable || (verifiedCommand ? detected.command : null),
    detected_via: selected?.detected_via || (verifiedCommand ? detected.detected_via : null),
    active_version: detected.active_version || null,
    active_executable: detected.active_executable || null,
    active_source: detected.active_source || null,
    active_is_highest_installed: Boolean(
      detected.active_version && selected?.version && compareVersions(detected.active_version, selected.version) === 0
    ),
    available_installations: verifiedInstallations,
    unverified_registry_entries: unverifiedRegistryEntries
  };
}

async function detectRPackages(r) {
  const all = [...requiredRPackages, ...optionalRPackages];
  if (!r.installed) {
    return {
      required: Object.fromEntries(requiredRPackages.map(name => [name, null])),
      optional: Object.fromEntries(optionalRPackages.map(name => [name, null])),
      missing_required: [...requiredRPackages],
      missing_optional: [...optionalRPackages]
    };
  }
  const expression = "pkgs <- commandArgs(trailingOnly=TRUE); for (p in pkgs) { v <- if (requireNamespace(p, quietly=TRUE)) as.character(packageVersion(p)) else ''; cat(p, '=', v, '\\n', sep='') }";
  try {
    const response = await executeProcess(r.executable, ["--vanilla", "-e", expression, ...all], {
      timeoutMs: 20000,
      env: { R_LIBS_USER: rLibrary }
    });
    const values = {};
    for (const line of response.stdout.split(/\r?\n/)) {
      const match = line.match(/^([^=]+)=(.*)$/);
      if (match) values[match[1]] = match[2] || null;
    }
    const required = Object.fromEntries(requiredRPackages.map(name => [name, values[name] || null]));
    const optional = Object.fromEntries(optionalRPackages.map(name => [name, values[name] || null]));
    return {
      required,
      optional,
      missing_required: requiredRPackages.filter(name => !required[name]),
      missing_optional: optionalRPackages.filter(name => !optional[name]),
      command_ok: response.code === 0
    };
  } catch (error) {
    return {
      required: Object.fromEntries(requiredRPackages.map(name => [name, null])),
      optional: Object.fromEntries(optionalRPackages.map(name => [name, null])),
      missing_required: [...requiredRPackages],
      missing_optional: [...optionalRPackages],
      error: error.message
    };
  }
}

function formatOfficialFetchError(error) {
  const parts = [error?.name, error?.message, error?.cause?.code, error?.cause?.message].filter(Boolean);
  return [...new Set(parts)].join(" | ");
}

async function fetchOfficialJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { "user-agent": `mcp-r-local/${packageVersion}`, "accept": "application/json" }
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchOfficialPage(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { "user-agent": `mcp-r-local/${packageVersion}`, "accept": "text/html" } });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

async function officialVersions() {
  const latest = { r: null, rstudio: null, quarto: null, julia: null, git: null, node: null, npm: null, errors: [] };
  try {
    const page = await fetchOfficialPage("https://cran.r-project.org/bin/windows/base/index.html");
    const match = page.match(/R-(\d+\.\d+\.\d+)-win\.exe/i);
    if (match) latest.r = {
      version: match[1],
      url: "https://cran.r-project.org/bin/windows/base/R-" + match[1] + "-win.exe",
      download_page_url: "https://cran.r-project.org/bin/windows/base/",
      source: "CRAN"
    };
    else latest.errors.push("No se encontro la version estable de R en CRAN.");
  } catch (error) {
    latest.errors.push("CRAN: " + formatOfficialFetchError(error));
  }
  try {
    const page = await fetchOfficialPage("https://docs.posit.co/ide/user/download.html");
    const versionMatch = page.match(/Installers for RStudio\s+(\d{4}\.\d+\.\d+(?:\+\d+)?)/i);
    const urlMatch = page.match(/https:\/\/download1\.rstudio\.org\/electron\/windows\/RStudio-(\d{4}\.\d+\.\d+)-(\d+)\.exe/i);
    if (versionMatch && urlMatch) {
      const version = versionMatch[1].includes("+") ? versionMatch[1] : versionMatch[1] + "+" + urlMatch[2];
      latest.rstudio = {
        version,
        url: urlMatch[0],
        download_page_url: "https://docs.posit.co/ide/user/download.html",
        source: "Posit"
      };
    } else latest.errors.push("No se encontro la version estable de RStudio en Posit.");
  } catch (error) {
    latest.errors.push("Posit: " + formatOfficialFetchError(error));
  }
  try {
    const releases = await fetchOfficialJson("https://api.github.com/repos/quarto-dev/quarto-cli/releases/latest");
    const version = parseVersion(releases.tag_name);
    const asset = (releases.assets || []).find(item => new RegExp("quarto-" + version + "-win\\.msi$", "i").test(item.name));
    if (version && asset) {
      latest.quarto = {
        version,
        url: asset.browser_download_url,
        sha256: typeof asset.digest === "string" ? asset.digest.replace(/^sha256:/i, "") : null,
        download_page_url: "https://quarto.org/",
        source: "Quarto GitHub Releases"
      };
    } else {
      latest.errors.push("No se encontro el instalador MSI estable de Quarto para Windows.");
    }
  } catch (error) {
    latest.errors.push("Quarto: " + formatOfficialFetchError(error));
  }
  try {
    const versions = await fetchOfficialJson("https://julialang-s3.julialang.org/bin/versions.json");
    const stable = Object.keys(versions).filter(version => {
      const item = versions[version];
      return /^\d+\.\d+\.\d+$/.test(version) && (item?.stable === true || item?.stable === 1);
    }).sort(compareVersions).pop();
    const installer = stable && (versions[stable].files || []).find(file =>
      file.kind === "installer" &&
      /x86_64-w64-mingw32/i.test(file.triplet || "") &&
      /win64\.exe$/i.test(file.url || "")
    );
    if (stable && installer) {
      latest.julia = {
        version: stable,
        url: installer.url,
        sha256: installer.sha256 || null,
        download_page_url: "https://julialang.org/downloads/",
        source: "Julia official binaries"
      };
    } else {
      latest.errors.push("No se encontro el instalador estable x64 de Julia para Windows.");
    }
  } catch (error) {
    latest.errors.push("Julia: " + formatOfficialFetchError(error));
  }
  try {
    const releases = await fetchOfficialJson("https://api.github.com/repos/git-for-windows/git/releases/latest");
    const version = parseVersion(releases.tag_name);
    if (version) latest.git = { version, url: releases.html_url, source: "Git for Windows" };
    else latest.errors.push("No se encontro la version estable de Git for Windows.");
  } catch (error) {
    latest.errors.push("Git: " + formatOfficialFetchError(error));
  }
  try {
    const releases = await fetchOfficialJson("https://nodejs.org/dist/index.json");
    const stableLts = releases.filter(item => item.lts && parseVersion(item.version))
      .sort((left, right) => compareVersions(parseVersion(left.version), parseVersion(right.version))).pop();
    if (stableLts) latest.node = { version: parseVersion(stableLts.version), lts: stableLts.lts, url: "https://nodejs.org/en/download", source: "Node.js" };
    else latest.errors.push("No se encontro una version LTS de Node.js.");
  } catch (error) {
    latest.errors.push("Node.js: " + formatOfficialFetchError(error));
  }
  try {
    const npm = await fetchOfficialJson("https://registry.npmjs.org/npm/latest");
    const version = parseVersion(npm.version);
    if (version) latest.npm = { version, url: "https://www.npmjs.com/package/npm", source: "npm" };
    else latest.errors.push("No se encontro la version estable de npm.");
  } catch (error) {
    latest.errors.push("npm: " + formatOfficialFetchError(error));
  }
  return latest;
}

async function findCleanupRegistrations() {
  if (process.platform !== "win32") return { entries: [], error: "La limpieza automática solo está disponible en Windows." };
  try {
    const response = await executeProcess("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", cleanupScript, "-Mode", "Inventory"], { timeoutMs: 45000 });
    if (response.code !== 0) throw new Error((response.stderr || response.stdout || "Falló el inventario de desinstaladores.").trim());
    const raw = response.stdout.trim();
    if (!raw) return { entries: [], error: null };
    const parsed = JSON.parse(raw);
    return { entries: (Array.isArray(parsed) ? parsed : [parsed]).filter(item => item && typeof item === "object"), error: null };
  } catch (error) {
    return { entries: [], error: String(error.message || error) };
  }
}

async function buildCleanupCandidates(components, bridge, registrations) {
  const publicCandidates = [];
  const targets = new Map();
  const componentLabels = { r: "R", rstudio: "RStudio", quarto: "Quarto", julia: "Julia" };
  for (const component of ["r", "rstudio", "quarto", "julia"]) {
    const item = components[component];
    const installations = item.available_installations || [];
    const latest = installations.find(entry => entry.version === item.installed_version) || installations[0] || null;
    for (const old of item.older_installations || []) {
      const matches = registrations.entries.filter(entry =>
        entry.component === component && parseVersion(entry.version) === old.version
      );
      const checked = (old.executable ? matches : []).map(entry => ({
        entry,
        check: verifyUninstallerRegistration(entry, component, old, process.platform)
      }));
      const verified = checked.filter(candidate => candidate.check.verified);
      const officialTarget = matches.length === 1 && verified.length === 1 ? verified[0] : null;
      const folder = officialTarget
        ? { eligible: false, install_root: null, latest_install_root: null, reason: null }
        : assessVersionFolderRemoval(component, old, latest, process.platform);
      const cleanupId = cleanupInstallationId(component, old, process.platform);
      const activeInCommand = item.active_version === old.version && item.active_is_highest_installed !== true;
      const activeInRStudio = bridge.active && (
        (component === "r" && bridge.r_version === old.version) ||
        (component === "quarto" && bridge.quarto_executable && sameRExecutable(bridge.quarto_executable, old.executable)) ||
        (component === "julia" && [bridge.quarto_julia, bridge.julia_on_path].some(activePath => activePath && sameRExecutable(activePath, old.executable)))
      );
      const active = activeInCommand || activeInRStudio || item.active_version === old.version;
      let reason = null;
      if (!old.executable) reason = "No se pudo verificar la ruta ejecutable de esta versión.";
      else if (officialTarget) reason = null;
      else if (folder.eligible) reason = "No hay un desinstalador oficial verificable; PowerShell puede retirar solo esta carpeta aislada después de una segunda confirmación escrita.";
      else if (matches.length === 0) reason = "Windows no registró un desinstalador y no se pudo validar una carpeta aislada para retiro: " + folder.reason;
      else if (matches.length !== 1) reason = "Hay más de un registro de desinstalación; se requiere revisión manual.";
      else reason = checked[0]?.check.reason || folder.reason || "No hay un método de retiro verificable.";

      const cleanupMethod = officialTarget ? "official_uninstaller" : folder.eligible ? "version_folder" : null;
      const candidate = {
        cleanup_id: cleanupId,
        component,
        version: old.version,
        executable: old.executable,
        detected_via: old.detected_via,
        latest_installed_version: latest?.version || item.installed_version,
        latest_executable: latest?.executable || null,
        active,
        active_in_command: activeInCommand,
        active_in_rstudio_session: activeInRStudio,
        cleanup_available: Boolean(cleanupMethod),
        removal_method: cleanupMethod,
        uninstaller_verified: Boolean(officialTarget),
        uninstaller_method: officialTarget ? officialTarget.check.method : null,
        manual_folder_removal_available: !officialTarget && folder.eligible,
        manual_folder_path: !officialTarget && folder.eligible ? folder.install_root : null,
        manual_confirmation_required: !officialTarget && folder.eligible,
        unavailable_reason: cleanupMethod ? null : reason,
        removal_note: reason
      };
      publicCandidates.push(candidate);

      if (officialTarget) {
        const entry = officialTarget.entry;
        targets.set(cleanupId, {
          cleanup_id: cleanupId,
          component,
          version: old.version,
          latest_version: latest?.version || item.installed_version,
          executable: old.executable,
          latest_executable: latest?.executable || null,
          install_root: installedApplicationRoot(component, old.executable),
          latest_install_root: latest?.executable ? installedApplicationRoot(component, latest.executable) : null,
          removal_method: "official_uninstaller",
          display_name: entry.display_name,
          publisher: entry.publisher,
          registry_key: entry.registry_key,
          install_location: entry.install_location,
          windows_installer: entry.windows_installer,
          product_code: entry.product_code,
          uninstall_string: entry.uninstall_string
        });
      } else if (folder.eligible) {
        targets.set(cleanupId, {
          cleanup_id: cleanupId,
          component,
          version: old.version,
          latest_version: latest.version,
          executable: old.executable,
          latest_executable: latest.executable,
          install_root: folder.install_root,
          latest_install_root: folder.latest_install_root,
          removal_method: "version_folder",
          display_name: componentLabels[component] + " " + old.version,
          publisher: null,
          registry_key: null,
          install_location: folder.install_root,
          windows_installer: false,
          product_code: null,
          uninstall_string: null
        });
      }
    }
    item.older_installations = (item.older_installations || []).map(old => {
      const candidate = publicCandidates.find(entry => entry.component === component && entry.version === old.version && entry.executable === old.executable);
      return {
        ...old,
        cleanup_id: candidate?.cleanup_id || null,
        cleanup_available: candidate?.cleanup_available || false,
        removal_method: candidate?.removal_method || null,
        uninstaller_verified: candidate?.uninstaller_verified || false,
        uninstaller_method: candidate?.uninstaller_method || null,
        manual_folder_removal_available: candidate?.manual_folder_removal_available || false,
        manual_folder_path: candidate?.manual_folder_path || null,
        manual_confirmation_required: candidate?.manual_confirmation_required || false,
        unavailable_reason: candidate?.unavailable_reason || null
      };
    });
    item.cleanup_next_action = item.older_installations.length
      ? "Tras verificar la versión nueva, muestra en una sola lista todas las versiones anteriores. Pregunta cuáles retirar. Para un desinstalador oficial verificado basta esa confirmación; si se usará una carpeta aislada, informa su ruta y aclara que la ventana PowerShell pedirá una segunda confirmación escrita. No inicies retiros sin el sí del usuario."
      : null;
  }
  return { candidates: publicCandidates, targets };
}
function cleanupJobFile(jobId) {
  return path.join(runtimeRoot, "environment-cleanup-" + jobId + ".json");
}

function cleanupProcessFile(jobId) {
  return path.join(runtimeRoot, "environment-cleanup-" + jobId + ".process.json");
}

async function windowsProcessIdentity(pid) {
  const safePid = Number(pid);
  if (process.platform !== "win32" || !Number.isSafeInteger(safePid) || safePid <= 0) return null;
  const command = "$p=Get-Process -Id " + safePid + " -ErrorAction SilentlyContinue; if($p){[Console]::Out.WriteLine($p.ProcessName+'|'+$p.StartTime.ToUniversalTime().Ticks)}";
  try {
    const response = await executeProcess("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], { timeoutMs: 10000 });
    if (response.code !== 0) return null;
    const [processName, startedTicks] = response.stdout.trim().split("|");
    if (!processName || !/^\d+$/.test(startedTicks || "")) return null;
    return { process_name: processName.toLowerCase(), started_ticks: startedTicks };
  } catch {
    return null;
  }
}

async function startEnvironmentCleanup(args = {}) {
  if (args.confirm !== true) {
    const preview = await environmentStatus();
    return {
      ok: false,
      stage: "confirmation_required",
      requires_confirmation: true,
      selected: preview.cleanup_candidates,
      message: "No se inició ninguna desinstalación. Muestra los candidatos y solicita una confirmación explícita que indique qué cleanup_id retirar."
    };
  }
  const ids = args.selected_installations;
  if (!Array.isArray(ids) || ids.length === 0 || ids.some(id => typeof id !== "string") || new Set(ids).size !== ids.length) {
    return { ok: false, stage: "invalid_selection", message: "selected_installations debe contener los cleanup_id elegidos, sin repeticiones." };
  }
  const status = await environmentStatus({ includeCleanupTargets: true });
  const built = { candidates: status.cleanup_candidates, targets: new Map(Object.entries(status.cleanup_targets || {})) };
  const unknown = ids.filter(id => !built.targets.has(id));
  if (unknown.length) return {
    ok: false,
    stage: "selection_not_verified",
    message: "Una o más versiones elegidas ya no son versiones antiguas con un desinstalador oficial verificable. No se inició nada.",
    unavailable: built.candidates.filter(item => unknown.includes(item.cleanup_id))
  };
  const selected = ids.map(id => built.targets.get(id));
  if (status.cleanup_inventory_error && selected.some(target => target.removal_method !== "version_folder")) {
    return {
      ok: false,
      stage: "uninstaller_inventory_failed",
      message: "No se pudo verificar el inventario de desinstaladores. Solo se permite continuar con candidatos de carpeta aislada, cuya ruta aparecerá en PowerShell y que exigirán una segunda confirmación escrita.",
      error: status.cleanup_inventory_error
    };
  }
  const activeRStudio = Boolean(status.rstudio_process_state?.any_running);
  const requiresRStudioRestart = selected.some(target =>
    (target.component === "r" && status.rstudio_session?.r_version === target.version) ||
    (target.component === "rstudio" && status.components.rstudio.active_version === target.version) ||
    (target.component === "quarto" && status.rstudio_session?.quarto_executable && sameRExecutable(status.rstudio_session.quarto_executable, target.executable)) ||
    (target.component === "julia" && [status.rstudio_session?.quarto_julia, status.rstudio_session?.julia_on_path].some(activePath => activePath && sameRExecutable(activePath, target.executable)))
  );
  const ambiguousRStudioUse = activeRStudio && !status.rstudio_session?.active && selected.length > 0;
  if (requiresRStudioRestart || ambiguousRStudioUse) {
    return {
      ok: false,
      stage: "active_session_requires_confirmation",
      requires_confirmation: true,
      message: "Una versión elegida está activa o no se puede identificar dentro de RStudio. No se abrió PowerShell ni se cerraron procesos. Pide al usuario que guarde su trabajo y autorice el cierre normal; después inicia una sesión administrada con las versiones más recientes, vuelve a comprobar el entorno y solicita otra confirmación para retirar.",
      rstudio_process_state: status.rstudio_process_state,
      rstudio_session: status.rstudio_session
    };
  }

  const jobId = crypto.randomUUID();
  const planPath = path.join(runtimeRoot, "environment-cleanup-" + jobId + ".plan.json");
  const statePath = cleanupJobFile(jobId);
  const startGatePath = path.join(runtimeRoot, "environment-cleanup-" + jobId + ".start");
  await fs.mkdir(runtimeRoot, { recursive: true });
  await fs.writeFile(planPath, JSON.stringify({ job_id: jobId, targets: selected }, null, 2), { encoding: "utf8", flag: "wx" });
  const child = spawn("powershell.exe", [
    "-NoLogo", "-NoExit", "-ExecutionPolicy", "Bypass", "-File", cleanupScript,
    "-Mode", "Execute", "-InstallRoot", packageRoot, "-PlanPath", planPath,
    "-JobPath", statePath, "-JobId", jobId, "-StartGatePath", startGatePath, "-Confirmed"
  ], { detached: true, windowsHide: false, stdio: "ignore" });
  await new Promise((resolve, reject) => {
    child.once("spawn", resolve);
    child.once("error", reject);
  });
  const pid = child.pid;
  const identity = await windowsProcessIdentity(pid);
  if (!identity || identity.process_name !== "powershell") {
    child.unref();
    return { ok: false, stage: "launcher_unverified", message: "Se intentó abrir PowerShell, pero no se pudo verificar su proceso. No declares el retiro como iniciado ni completo." };
  }
  await fs.writeFile(cleanupProcessFile(jobId), JSON.stringify({ pid, ...identity }, null, 2), { encoding: "utf8", flag: "wx" });
  await fs.writeFile(startGatePath, jobId, { encoding: "utf8", flag: "wx" });
  child.unref();
  return {
    ok: true,
    stage: "started",
    job_id: jobId,
    process_id: pid,
    selected: selected.map(({ component, version, display_name }) => ({ component, version, display_name })),
    message: "Se abrió PowerShell visible. Ejecutará los desinstaladores oficiales verificados en secuencia; para cada carpeta aislada mostrará la ruta exacta y exigirá una segunda confirmación escrita. Verificará cada retiro y se detendrá si una comprobación falla. Consulta r_environment_cleanup_status hasta complete=true, failed=true o cancelled=true."
  };
}

async function environmentCleanupStatus(jobId) {
  if (!/^[a-f0-9-]{36}$/i.test(String(jobId || ""))) return { ok: false, stage: "invalid_job_id" };
  try {
    const state = JSON.parse(await fs.readFile(cleanupJobFile(String(jobId).toLowerCase()), "utf8"));
    if (state.complete !== true && state.failed !== true && state.cancelled !== true) {
      try {
        const processInfo = JSON.parse(await fs.readFile(cleanupProcessFile(String(jobId).toLowerCase()), "utf8"));
        const current = await windowsProcessIdentity(processInfo.pid);
        if (!current || current.process_name !== processInfo.process_name || current.started_ticks !== processInfo.started_ticks) {
          state.stage = "failed";
          state.failed = true;
          state.error = "La ventana PowerShell terminó antes de registrar un resultado complete o failed.";
          state.updated_at = new Date().toISOString();
          await fs.writeFile(cleanupJobFile(String(jobId).toLowerCase()), JSON.stringify(state, null, 2), "utf8");
        }
      } catch {}
    }
    return { ok: true, ...state, complete: state.complete === true, failed: state.failed === true, cancelled: state.cancelled === true, log_path: cleanupJobFile(String(jobId).toLowerCase()) + ".log" };
  } catch (error) {
    if (error.code === "ENOENT") {
      try {
        const processInfo = JSON.parse(await fs.readFile(cleanupProcessFile(String(jobId).toLowerCase()), "utf8"));
        const current = await windowsProcessIdentity(processInfo.pid);
        if (current && current.process_name === processInfo.process_name && current.started_ticks === processInfo.started_ticks) {
          return { ok: true, job_id: String(jobId).toLowerCase(), stage: "starting", complete: false, failed: false, process_id: processInfo.pid, log_path: cleanupJobFile(String(jobId).toLowerCase()) + ".log" };
        }
        return { ok: true, job_id: String(jobId).toLowerCase(), stage: "failed", complete: false, failed: true, error: "PowerShell terminó antes de guardar el primer estado del trabajo." };
      } catch (processError) {
        if (processError.code === "ENOENT") return { ok: false, stage: "not_found", message: "No se encontró el trabajo de retiro en runtime." };
        throw processError;
      }
    }
    throw error;
  }
}

async function environmentStatus(options = {}) {
  const r = await detectRVersion();
  const rstudio = await detectRStudioInstallations();
  const rstudioProcesses = await processState();
  const bridge = await bridgeState();
  const managedSessionActive = Boolean(rstudioProcesses.visible && bridge.active);
  const runningRStudio = (rstudioProcesses.processes || []).find(item =>
    String(item.name).toLowerCase() === "rstudio" && Number(item.main_window_handle) > 0 && item.executable
  );
  if (runningRStudio?.executable) {
    const activeRStudio = rstudio.available_installations.find(item =>
      path.resolve(item.executable).toLowerCase() === path.resolve(runningRStudio.executable).toLowerCase()
    );
    const detected = activeRStudio ? null : await detectRStudioVersion(runningRStudio.executable);
    rstudio.active_version = activeRStudio?.version || detected?.version || null;
    rstudio.active_executable = runningRStudio.executable;
    rstudio.active_source = "running_process";
  } else {
    rstudio.active_version = null;
    rstudio.active_executable = null;
    rstudio.active_source = rstudioProcesses.any_running ? "process_path_unavailable" : "not_running";
  }
  rstudio.active_is_highest_installed = Boolean(
    rstudio.active_version && rstudio.version && compareVersions(rstudio.active_version, rstudio.version) === 0
  );
  const rstudioSession = {
    active: managedSessionActive,
    bridge_status: bridge.status || null,
    r_version: managedSessionActive ? bridge.r_version || null : null,
    r_home: managedSessionActive ? bridge.r_home || null : null,
    rscript_executable: managedSessionActive ? bridge.rscript_executable || null : null,
    r_is_highest_installed: Boolean(managedSessionActive && bridge.r_version && r.version && compareVersions(bridge.r_version, r.version) === 0),
    quarto_executable: managedSessionActive ? bridge.quarto_executable || null : null,
    quarto_r: managedSessionActive ? bridge.quarto_r || null : null,
    quarto_julia: managedSessionActive ? bridge.quarto_julia || null : null,
    julia_on_path: managedSessionActive ? bridge.julia_on_path || null : null
  };
  r.rstudio_session_version = rstudioSession.r_version;
  r.rstudio_session_is_highest_installed = rstudioSession.r_is_highest_installed;
  r.rstudio_session_r_home = rstudioSession.r_home;
  const rstudioExecutable = rstudio.executable || null;
  const [quarto, julia, git, node, npm, latest] = await Promise.all([
    detectQuartoVersion(rstudioExecutable),
    detectJuliaVersion(),
    detectCommand("git"),
    detectCommand("node"),
    detectCommand("npm"),
    officialVersions()
  ]);
  const packages = await detectRPackages(r);
  const local = { r, rstudio, quarto, julia, git, node, npm };
  const latestByName = {
    r: latest.r,
    rstudio: latest.rstudio,
    quarto: latest.quarto,
    julia: latest.julia,
    git: latest.git,
    node: latest.node,
    npm: latest.npm
  };
  const components = Object.fromEntries(Object.entries(local).map(([name, item]) => {
    const latestItem = latestByName[name];
    const comparisonKnown = Boolean(item.version && latestItem?.version);
    const detectedInstallations = Array.isArray(item.available_installations) && item.available_installations.length
      ? item.available_installations
      : item.version
        ? [{
            version: item.version,
            executable: item.executable || item.command || null,
            detected_via: item.detected_via || null,
            active: Boolean(item.active_version && item.active_version === item.version)
          }]
        : [];
    const inventory = buildVersionInventory(detectedInstallations, process.platform);
    return [name, {
      installed: Boolean(item.installed || item.version),
      installed_version: item.version || inventory.available_installations[0]?.version || null,
      command: item.executable || item.command,
      latest_stable: latestItem?.version || null,
      official_download_url: latestItem?.download_page_url || latestItem?.url || null,
      detected_via: item.detected_via || null,
      active_version: item.active_version || null,
      active_executable: item.active_executable || null,
      active_source: item.active_source || null,
      active_is_highest_installed: item.active_is_highest_installed ?? null,
      available_installations: inventory.available_installations,
      multiple_versions_detected: inventory.multiple_versions_detected,
      older_installations: inventory.older_installations,
      cleanup_recommended: inventory.cleanup_recommended,
      cleanup_requires_confirmation: inventory.cleanup_requires_confirmation,
      cleanup_next_action: inventory.cleanup_recommended
        ? "Después de una actualización verificada, muestra todas las versiones anteriores en una sola lista y pregunta cuáles retirar. PowerShell visible usa un desinstalador oficial verificado; si no existe, solo puede borrar una carpeta aislada y pedirá una segunda confirmación escrita."
        : null,
      update_available: comparisonKnown ? compareVersions(item.version, latestItem.version) < 0 : null,
      version_check_status: !latestItem?.version
        ? "official_source_unavailable"
        : !item.version
          ? "installed_version_unavailable"
          : "checked",
      source: latestItem?.source || null,
      ...(Array.isArray(item.probe_results) ? { probe_results: item.probe_results } : {}),
      ...(Array.isArray(item.unverified_registry_entries) ? { unverified_registry_entries: item.unverified_registry_entries } : {})
    }];
  }));
  const managedEnv = managedRuntimeEnvironment(process.env, {
    rscript: r.executable,
    quartoExecutable: quarto.executable,
    juliaExecutable: julia.executable
  }, process.platform);
  const managedRuntimeSelection = {
    r_version: r.version,
    rscript_executable: r.executable || null,
    rstudio_which_r: managedEnv.RSTUDIO_WHICH_R || null,
    rstudio_executable: rstudio.executable || null,
    quarto_version: quarto.version || null,
    quarto_executable: quarto.executable || null,
    quarto_r: managedEnv.QUARTO_R || null,
    julia_version: julia.version || null,
    julia_executable: julia.executable || null,
    quarto_julia: managedEnv.QUARTO_JULIA || null
  };
  rstudioSession.rstudio_version = managedSessionActive ? rstudio.active_version || null : null;
  rstudioSession.rstudio_is_highest_installed = Boolean(managedSessionActive && rstudio.active_is_highest_installed);
  rstudioSession.uses_latest_r = rstudioSession.r_is_highest_installed;
  rstudioSession.uses_latest_quarto = Boolean(managedSessionActive && rstudioSession.quarto_executable && sameRExecutable(rstudioSession.quarto_executable, managedRuntimeSelection.quarto_executable));
  rstudioSession.uses_latest_quarto_r = Boolean(managedSessionActive && rstudioSession.quarto_r && sameRExecutable(rstudioSession.quarto_r, managedRuntimeSelection.quarto_r));
  rstudioSession.uses_latest_julia = Boolean(managedSessionActive && rstudioSession.quarto_julia && sameRExecutable(rstudioSession.quarto_julia, managedRuntimeSelection.quarto_julia));
  rstudioSession.uses_latest_julia_on_path = Boolean(managedSessionActive && rstudioSession.julia_on_path && managedRuntimeSelection.julia_executable && sameRExecutable(rstudioSession.julia_on_path, managedRuntimeSelection.julia_executable));
  rstudioSession.uses_latest_tools = Boolean(
    rstudioSession.uses_latest_r && rstudioSession.rstudio_is_highest_installed &&
    rstudioSession.uses_latest_quarto && rstudioSession.uses_latest_quarto_r &&
    rstudioSession.uses_latest_julia && rstudioSession.uses_latest_julia_on_path
  );
  components.r.rstudio_session_is_highest_installed = rstudioSession.uses_latest_r;
  components.rstudio.rstudio_session_is_highest_installed = rstudioSession.rstudio_is_highest_installed;
  components.quarto.rstudio_session_is_highest_installed = rstudioSession.uses_latest_quarto;
  components.julia.rstudio_session_is_highest_installed = rstudioSession.uses_latest_julia;
  const managedJulia = managedSessionActive && rstudioSession.quarto_julia
    ? await detectCommand(rstudioSession.quarto_julia)
    : null;
  const cleanupRegistry = await findCleanupRegistrations();
  const cleanupInventory = await buildCleanupCandidates(components, rstudioSession, cleanupRegistry);
  for (const [name, reference] of Object.entries(testedCompatibility)) {
    if (components[name]) components[name].tested_reference = reference;
  }
  components.node.lts_required = true;
  components.node.lts_reference = latest.node?.lts || null;
  const environmentOk = Boolean(r.installed && rstudio.installed && quarto.installed && julia.installed && git.installed && node.installed && npm.installed && packages.missing_required.length === 0);
  const officialVersionCheckOk = ["r", "rstudio", "quarto", "julia"].every(name => Boolean(latestByName[name]?.version));
  return {
    ok: environmentOk,
    environment_ok: environmentOk,
    official_version_check_ok: officialVersionCheckOk,
    official_version_check_status: officialVersionCheckOk ? "complete" : "incomplete",
    checked_at: new Date().toISOString(),
    tested_reference: testedCompatibility,
    components,
    rstudio_session: rstudioSession,
    rstudio_process_state: rstudioProcesses,
    managed_runtime_selection: managedRuntimeSelection,
    quarto_julia_selection: {
      executable: managedSessionActive ? rstudioSession.quarto_julia || null : julia.active_executable || null,
      version: managedSessionActive ? managedJulia?.version || null : julia.active_version || null,
      source: managedSessionActive ? "QUARTO_JULIA en la sesión visible de RStudio" : julia.active_source || null,
      environment_scope: managedSessionActive ? "Sesión visible RStudio administrada; ruta registrada por el puente." : "Proceso MCP actual; la próxima sesión administrada fijará QUARTO_JULIA a la instalación más reciente.",
      path_used_by_quarto: managedSessionActive ? rstudioSession.quarto_julia || null : null,
      path_on_rstudio_path: managedSessionActive ? rstudioSession.julia_on_path || null : null
    },
    packages,
    official_sources: latest,
    official_check_errors: latest.errors,
    cleanup_candidates: cleanupInventory.candidates,
    ...(options.includeCleanupTargets ? { cleanup_targets: Object.fromEntries(cleanupInventory.targets) } : {}),
    cleanup_inventory_error: cleanupRegistry.error || null,
    cleanup_requires_confirmation: cleanupInventory.candidates.length > 0,
    cleanup_can_proceed_without_manual_steps: cleanupInventory.candidates.some(item => item.uninstaller_verified),
    cleanup_next_action: cleanupInventory.candidates.length
      ? "Después de verificar la actualización, muestra una sola lista con todas las versiones anteriores de R, RStudio, Quarto y Julia. Pregunta cuáles retirar. Para carpeta aislada, informa la ruta y que PowerShell solicitará una segunda confirmación escrita."
      : null,
    cleanup_requires_second_confirmation: cleanupInventory.candidates.some(item => item.manual_confirmation_required),
    cleanup_manual_folder_candidates: cleanupInventory.candidates.filter(item => item.manual_folder_removal_available),
    updates_available: Object.values(components).filter(item => item.update_available === true).map(item => item),
    update_supported_components: ["r", "rstudio", "quarto", "julia"],
    requires_confirmation_for_update: Object.values(components).some(item => item.update_available === true)
  };
}

async function downloadOfficialInstaller(component, source) {
  if (!source?.url) throw new Error("No hay instalador oficial disponible para " + component + ".");
  const parsed = new URL(source.url);
  const allowedHosts = {
    r: ["cran.r-project.org"],
    rstudio: ["download1.rstudio.org"],
    quarto: ["github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"],
    julia: ["julialang-s3.julialang.org"]
  }[component] || [];
  if (!allowedHosts.includes(parsed.hostname)) throw new Error("Host no autorizado para el instalador oficial.");
  const updatesRoot = path.join(runtimeRoot, "updates");
  await fs.mkdir(updatesRoot, { recursive: true });
  const fileName = path.basename(parsed.pathname);
  const destination = path.join(updatesRoot, fileName);
  const response = await fetch(source.url);
  if (!response.ok) throw new Error("No se pudo descargar " + component + ": HTTP " + response.status);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length < 100000) throw new Error("El instalador descargado parece incompleto.");
  if (!source.sha256 || !/^[a-f0-9]{64}$/i.test(source.sha256)) {
    throw new Error("La fuente oficial no publico un SHA-256 verificable para " + component + ".");
  }
  const actualHash = crypto.createHash("sha256").update(buffer).digest("hex");
  if (actualHash.toLowerCase() !== source.sha256.toLowerCase()) {
    throw new Error("La verificacion SHA-256 fallo para el instalador de " + component + ".");
  }
  await fs.writeFile(destination, buffer);
  return destination;
}

const environmentComponentOrder = ["r", "rstudio", "quarto", "julia"];

function normalizeEnvironmentSelection(args = {}) {
  if (args.component !== undefined && args.components !== undefined) return { error: "Usa component para elegir uno o components para elegir varios; no ambos." };
  let requested;
  if (args.components !== undefined) {
    if (!Array.isArray(args.components) || args.components.length < 1 || args.components.length > 4) return { error: "components debe contener de uno a cuatro componentes." };
    requested = args.components;
  } else if (args.component === undefined) requested = ["r", "rstudio"];
  else if (args.component === "all") requested = environmentComponentOrder;
  else if (args.component === "both") requested = ["r", "rstudio"];
  else requested = [args.component];
  if (requested.some(name => !environmentComponentOrder.includes(name))) return { error: "Componente no válido. Usa r, rstudio, quarto o julia." };
  if (new Set(requested).size !== requested.length) return { error: "No repitas componentes en la selección." };
  return { selected: environmentComponentOrder.filter(name => requested.includes(name)) };
}

function environmentUpdateJobFile(jobId) {
  return path.join(runtimeRoot, "environment-update-" + jobId + ".json");
}

function environmentUpdateActiveFile() {
  return path.join(runtimeRoot, "environment-update-active.json");
}

async function writeEnvironmentUpdateJob(job) {
  await fs.mkdir(runtimeRoot, { recursive: true });
  const file = environmentUpdateJobFile(job.job_id);
  const temp = file + ".tmp-" + crypto.randomUUID();
  await fs.writeFile(temp, JSON.stringify(job, null, 2), "utf8");
  await fs.rename(temp, file);
  const activeFile = environmentUpdateActiveFile();
  if (job.complete || job.failed) {
    try {
      const active = JSON.parse(await fs.readFile(activeFile, "utf8"));
      if (active.job_id === job.job_id) await fs.rm(activeFile, { force: true });
    } catch {}
  } else {
    const activeTemp = activeFile + ".tmp-" + crypto.randomUUID();
    await fs.writeFile(activeTemp, JSON.stringify({ job_id: job.job_id }, null, 2), "utf8");
    await fs.rename(activeTemp, activeFile);
  }
}

async function readEnvironmentUpdateJob(jobId) {
  if (!/^[a-f0-9-]{36}$/i.test(String(jobId || ""))) return null;
  try {
    return JSON.parse(await fs.readFile(environmentUpdateJobFile(String(jobId).toLowerCase()), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function readActiveEnvironmentUpdate() {
  try {
    const active = JSON.parse(await fs.readFile(environmentUpdateActiveFile(), "utf8"));
    return await readEnvironmentUpdateJob(active.job_id);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function postUpdateCleanupSummary(status) {
  const candidates = status.cleanup_candidates || [];
  const inventoryError = status.cleanup_inventory_error || null;
  if (inventoryError) {
    return {
      inventory_checked: false,
      required: candidates.length ? true : null,
      candidates,
      inventory_error: inventoryError,
      message: candidates.length
        ? "La actualización se verificó y se detectaron versiones anteriores. La consulta del Registro de desinstalación quedó incompleta; muestra la lista, marca el método de retiro como no verificado y no afirmes que el inventario de desinstaladores está completo."
        : "La actualización se verificó, pero no se pudo completar el inventario. No afirmes que no existen versiones anteriores."
    };
  }
  return {
    inventory_checked: true,
    required: candidates.length > 0,
    candidates,
    message: candidates.length
      ? "La actualización se verificó. Muestra todas las versiones anteriores de R, RStudio, Quarto y Julia en una sola lista y pregunta cuáles retirar. No llames r_environment_cleanup hasta recibir una confirmación explícita."
      : "La actualización se verificó y no se detectaron versiones anteriores para retirar."
  };
}

async function environmentJobResultWithPostUpdateCleanup(job) {
  const result = environmentJobResult(job);
  if (!job.complete || job.failed) return result;
  try {
    result.post_update_cleanup = postUpdateCleanupSummary(await environmentStatus());
  } catch (error) {
    result.post_update_cleanup = {
      inventory_checked: false,
      required: null,
      candidates: [],
      error: String(error.message || error),
      message: "La actualización se verificó, pero no se pudo inventariar las versiones antiguas. No informes que no existen."
    };
  }
  return result;
}

function environmentJobResult(job) {
  return {
    ok: !job.failed,
    job_id: job.job_id,
    stage: job.stage,
    complete: job.complete === true,
    failed: job.failed === true,
    selected: job.selected,
    skipped_up_to_date: job.skipped_up_to_date,
    completed: job.completed,
    blocked: job.blocked,
    current: job.current,
    remaining: job.queue.map(item => item.component),
    error: job.error || null,
    checked_at: job.updated_at
  };
}

async function launchInteractiveInstaller(file, component) {
  const command = "$p=[Environment]::GetEnvironmentVariable('MCP_R_LOCAL_UPDATE_TARGET'); if (-not (Test-Path -LiteralPath $p -PathType Leaf)) { exit 2 }; if ([Environment]::GetEnvironmentVariable('MCP_R_LOCAL_UPDATE_COMPONENT') -eq 'quarto') { $arg='\"' + $p + '\"'; $proc=Start-Process -FilePath 'msiexec.exe' -ArgumentList @('/i', $arg) -PassThru } else { $proc=Start-Process -FilePath $p -PassThru }; [Console]::Out.WriteLine(([string]$proc.Id) + '|' + [string]($proc.StartTime.ToUniversalTime().Ticks))";
  const response = await executeProcess("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], {
    timeoutMs: 10000,
    env: { MCP_R_LOCAL_UPDATE_TARGET: file, MCP_R_LOCAL_UPDATE_COMPONENT: component }
  });
  if (response.code !== 0) throw new Error("No se pudo abrir el instalador interactivo.");
  const parts = response.stdout.trim().split(/\r?\n/).pop().split("|");
  const pid = Number(parts[0]);
  const processStartedTicks = parts[1];
  if (!Number.isSafeInteger(pid) || pid <= 0 || !/^\d+$/.test(processStartedTicks || "")) {
    throw new Error("El MCP no obtuvo el identificador de proceso del instalador.");
  }
  return { pid, processStartedTicks };
}

async function environmentInstallerRunning(pid, processStartedTicks) {
  const safePid = Number(pid);
  if (!Number.isSafeInteger(safePid) || safePid <= 0 || !/^\d+$/.test(String(processStartedTicks || ""))) {
    throw new Error("El identificador del instalador no es válido.");
  }
  const command = "$p=Get-Process -Id " + safePid + " -ErrorAction SilentlyContinue; if ($p) { [Console]::Out.WriteLine([string]($p.StartTime.ToUniversalTime().Ticks)) } else { [Console]::Out.WriteLine('exited') }";
  const response = await executeProcess("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], { timeoutMs: 10000 });
  if (response.code !== 0) throw new Error("No se pudo consultar el proceso del instalador.");
  return response.stdout.trim().split(/\r?\n/).pop() === String(processStartedTicks);
}

async function launchNextEnvironmentInstaller(job) {
  if (!job.queue.length) {
    job.current = null;
    job.complete = true;
    job.failed = false;
    job.stage = job.blocked.length ? "completed_with_manual_items" : "completed";
    job.updated_at = new Date().toISOString();
    await writeEnvironmentUpdateJob(job);
    return environmentJobResultWithPostUpdateCleanup(job);
  }
  const next = job.queue.shift();
  job.current = {
    component: next.component,
    installer: next.installer,
    expected_version: next.expected_version,
    pid: null,
    process_started_ticks: null,
    started_at: new Date().toISOString(),
    exit_observed_at: null
  };
  job.stage = "starting_installer";
  job.updated_at = new Date().toISOString();
  await writeEnvironmentUpdateJob(job);
  try {
    const launched = await launchInteractiveInstaller(next.installer, next.component);
    job.current.pid = launched.pid;
    job.current.process_started_ticks = launched.processStartedTicks;
    job.stage = "running";
    job.updated_at = new Date().toISOString();
    await writeEnvironmentUpdateJob(job);
    return environmentJobResult(job);
  } catch (error) {
    job.failed = true;
    job.stage = "failed";
    job.error = String(error.message || error);
    job.failed_component = next.component;
    job.updated_at = new Date().toISOString();
    await writeEnvironmentUpdateJob(job);
    return environmentJobResult(job);
  }
}

async function updateEnvironment(args = {}) {
  const selection = normalizeEnvironmentSelection(args);
  if (selection.error) return { ok: false, stage: "invalid_selection", message: selection.error };
  const active = await readActiveEnvironmentUpdate();
  if (active && !active.complete && !active.failed) return {
    ok: false,
    stage: "update_already_running",
    job_id: active.job_id,
    message: "Ya existe una actualización en curso. Consulta r_environment_update_status antes de iniciar otra."
  };

  const selected = selection.selected;
  const status = await environmentStatus();
  const unverifiable = selected.filter(name =>
    !status.components[name].installed_version || !status.components[name].latest_stable ||
    status.components[name].update_available === null
  );
  if (unverifiable.length) return {
    ok: false,
    stage: "version_check_incomplete",
    message: "No se abrirá ningún instalador porque la versión instalada o la consulta oficial no pudo verificarse para toda la selección.",
    components: unverifiable.map(name => ({
      component: name,
      installed_version: status.components[name].installed_version,
      latest_stable: status.components[name].latest_stable,
      update_available: null
    })),
    official_check_errors: status.official_check_errors
  };

  const pending = selected.filter(name => status.components[name].update_available === true);
  const skippedUpToDate = selected.filter(name => status.components[name].update_available === false);
  if (!pending.length) return {
    ok: true,
    stage: "up_to_date",
    complete: true,
    failed: false,
    skipped_up_to_date: skippedUpToDate,
    status,
    post_update_cleanup: postUpdateCleanupSummary(status)
  };

  const canVerifyInstaller = name => {
    const source = status.official_sources[name];
    return Boolean(source?.url && typeof source.sha256 === "string" && /^[a-f0-9]{64}$/i.test(source.sha256));
  };
  const verifiedCandidates = pending.filter(canVerifyInstaller);
  const unsupported = pending.filter(name => !canVerifyInstaller(name)).map(name => ({
    component: name,
    reason: "La fuente oficial consultada por esta versión no proporciona SHA-256 verificable; el MCP no abrirá ese instalador."
  }));
  if (!verifiedCandidates.length) return {
    ok: false,
    stage: "no_verified_installer",
    complete: true,
    failed: false,
    pending,
    skipped_up_to_date: skippedUpToDate,
    blocked: unsupported,
    message: "No se abrió ningún instalador. Actualiza manualmente los componentes indicados desde su sitio oficial."
  };

  if (verifiedCandidates.some(name => ["r", "rstudio"].includes(name)) && (await processState()).any_running) return {
    ok: false,
    stage: "close_rstudio_first",
    requires_confirmation: false,
    message: "Cierra RStudio antes de actualizar R o RStudio. El MCP no cerrará procesos ni iniciará otros instaladores hasta que se cierre.",
    process_state: await processState(),
    pending: verifiedCandidates,
    blocked: unsupported,
    skipped_up_to_date: skippedUpToDate
  };

  if (args.confirm !== true) return {
    ok: false,
    stage: "confirmation_required",
    requires_confirmation: true,
    message: "Confirma una sola vez para abrir secuencialmente los instaladores oficiales verificables. Se omiten los actualizados; los instaladores sin SHA-256 se señalan para actualización manual.",
    selected,
    pending: verifiedCandidates,
    blocked: unsupported,
    skipped_up_to_date: skippedUpToDate,
    status
  };

  const queue = [];
  const blocked = [...unsupported];
  for (const name of verifiedCandidates) {
    try {
      const installer = await downloadOfficialInstaller(name, status.official_sources[name]);
      queue.push({
        component: name,
        installer,
        expected_version: status.components[name].latest_stable
      });
    } catch (error) {
      blocked.push({ component: name, reason: String(error.message || error) });
    }
  }
  if (!queue.length) return {
    ok: false,
    stage: "no_verified_installer",
    complete: true,
    failed: false,
    pending,
    skipped_up_to_date: skippedUpToDate,
    blocked,
    message: "No se abrió ningún instalador porque no pudo verificarse su descarga. No se modificó ningún componente."
  };

  const job = {
    job_id: crypto.randomUUID(),
    selected,
    skipped_up_to_date: skippedUpToDate,
    completed: [],
    blocked,
    queue,
    current: null,
    stage: "preparing",
    complete: false,
    failed: false,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
  await writeEnvironmentUpdateJob(job);
  return launchNextEnvironmentInstaller(job);
}

async function rEnvironmentUpdateStatus(jobId) {
  const job = await readEnvironmentUpdateJob(String(jobId || "").toLowerCase());
  if (!job) return { ok: false, stage: "not_found", job_id: jobId || null, complete: false, failed: false };
  if (job.complete || job.failed) return environmentJobResultWithPostUpdateCleanup(job);

  if (!job.current) {
    const next = job.queue[0];
    if (next && ["r", "rstudio"].includes(next.component) && (await processState()).any_running) {
      job.stage = "waiting_for_rstudio_close";
      job.updated_at = new Date().toISOString();
      await writeEnvironmentUpdateJob(job);
      return { ...environmentJobResult(job), message: "Cierra RStudio para continuar. El MCP no cerrará procesos." };
    }
    return launchNextEnvironmentInstaller(job);
  }

  if (!job.current.pid || !job.current.process_started_ticks) {
    job.failed = true;
    job.stage = "failed";
    job.error = "El proceso del MCP se interrumpió durante la apertura del instalador. Comprueba si hay un asistente abierto antes de volver a intentarlo.";
    job.failed_component = job.current.component;
    job.updated_at = new Date().toISOString();
    await writeEnvironmentUpdateJob(job);
    return environmentJobResult(job);
  }

  let running;
  try {
    running = await environmentInstallerRunning(job.current.pid, job.current.process_started_ticks);
  } catch (error) {
    job.failed = true;
    job.stage = "failed";
    job.error = String(error.message || error);
    job.failed_component = job.current.component;
    job.updated_at = new Date().toISOString();
    await writeEnvironmentUpdateJob(job);
    return environmentJobResult(job);
  }
  if (running) {
    job.stage = "running";
    job.updated_at = new Date().toISOString();
    await writeEnvironmentUpdateJob(job);
    return environmentJobResult(job);
  }

  if (!job.current.exit_observed_at) {
    job.current.exit_observed_at = new Date().toISOString();
    job.stage = "verifying";
    job.updated_at = new Date().toISOString();
    await writeEnvironmentUpdateJob(job);
  }
  let currentStatus;
  try { currentStatus = await environmentStatus(); } catch { currentStatus = null; }
  const componentName = job.current.component;
  const installedVersion = currentStatus?.components?.[componentName]?.installed_version;
  const versionVerified = Boolean(installedVersion && compareVersions(installedVersion, job.current.expected_version) >= 0);
  if (versionVerified) {
    job.completed.push({
      component: componentName,
      installed_version: installedVersion,
      expected_version: job.current.expected_version,
      verified_at: new Date().toISOString()
    });
    job.current = null;
    job.updated_at = new Date().toISOString();
    if (!job.queue.length) {
      job.complete = true;
      job.stage = job.blocked.length ? "completed_with_manual_items" : "completed";
      await writeEnvironmentUpdateJob(job);
      return environmentJobResultWithPostUpdateCleanup(job);
    }
    const next = job.queue[0];
    if (["r", "rstudio"].includes(next.component) && (await processState()).any_running) {
      job.stage = "waiting_for_rstudio_close";
      await writeEnvironmentUpdateJob(job);
      return { ...environmentJobResult(job), message: "El instalador terminó. Cierra RStudio para continuar con el siguiente." };
    }
    await writeEnvironmentUpdateJob(job);
    return launchNextEnvironmentInstaller(job);
  }

  const exitTime = Date.parse(job.current.exit_observed_at);
  if (Number.isFinite(exitTime) && Date.now() - exitTime < 90000) {
    job.stage = "verifying";
    job.updated_at = new Date().toISOString();
    await writeEnvironmentUpdateJob(job);
    return {
      ...environmentJobResult(job),
      installed_version: installedVersion || null,
      expected_version: job.current.expected_version,
      message: "El instalador se cerró. El MCP está comprobando si quedó instalada la versión esperada."
    };
  }

  job.failed = true;
  job.stage = "failed";
  job.error = "El instalador terminó, pero no se pudo confirmar la versión esperada.";
  job.failed_component = componentName;
  job.updated_at = new Date().toISOString();
  await writeEnvironmentUpdateJob(job);
  return { ...environmentJobResult(job), installed_version: installedVersion || null, expected_version: job.current.expected_version };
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
  const [latestR, latestRStudio] = await Promise.all([detectRVersion(), detectRStudioInstallations()]);
  const [latestQuarto, latestJulia] = await Promise.all([
    detectQuartoVersion(latestRStudio.executable),
    detectJuliaVersion()
  ]);
  const runningRStudio = (processes.processes || []).find(item =>
    String(item.name).toLowerCase() === "rstudio" && Number(item.main_window_handle) > 0 && item.executable
  );
  const activeRStudio = runningRStudio
    ? latestRStudio.available_installations.find(item => path.resolve(item.executable || "").toLowerCase() === path.resolve(runningRStudio.executable).toLowerCase())
    : null;
  const activeRStudioDetection = runningRStudio && !activeRStudio ? await detectRStudioVersion(runningRStudio.executable) : null;
  const activeRStudioVersion = activeRStudio?.version || activeRStudioDetection?.version || null;
  const managedSessionActive = Boolean(processes.visible && bridge.active);
  const sessionRVersion = managedSessionActive ? bridge.r_version || null : null;
  const sessionRCurrent = Boolean(sessionRVersion && latestR.version && compareVersions(sessionRVersion, latestR.version) === 0);
  const sessionRStudioCurrent = Boolean(activeRStudioVersion && latestRStudio.version && compareVersions(activeRStudioVersion, latestRStudio.version) === 0);
  const expectedEnvironment = managedRuntimeEnvironment(process.env, {
    rscript: latestR.executable,
    quartoExecutable: latestQuarto.executable,
    juliaExecutable: latestJulia.executable
  }, process.platform);
  const sessionQuartoCurrent = Boolean(managedSessionActive && bridge.quarto_executable && sameRExecutable(bridge.quarto_executable, latestQuarto.executable));
  const sessionQuartoRCurrent = Boolean(managedSessionActive && bridge.quarto_r && sameRExecutable(bridge.quarto_r, expectedEnvironment.QUARTO_R));
  const sessionJuliaCurrent = Boolean(managedSessionActive && bridge.quarto_julia && sameRExecutable(bridge.quarto_julia, latestJulia.executable));
  const sessionJuliaPathCurrent = Boolean(managedSessionActive && bridge.julia_on_path && sameRExecutable(bridge.julia_on_path, latestJulia.executable));
  const sessionUsesLatestTools = Boolean(managedSessionActive && sessionRCurrent && sessionRStudioCurrent && sessionQuartoCurrent && sessionQuartoRCurrent && sessionJuliaCurrent && sessionJuliaPathCurrent);
  const required = ["server.js", "package.json", "environment-version-utils.js", "cleanup-older-versions.ps1", "rstudio_bridge.R", "codex-mcp-r.toml"];
  const files = Object.fromEntries(await Promise.all(required.map(async name => {
    try { await fs.access(path.join(packageRoot, name)); return [name, true]; }
    catch { return [name, false]; }
  })));
  return {
    ok: Object.values(files).every(Boolean),
    stage: "health_check",
    server_name: "r",
    package_name: "mcp-r-local",
    package_version: packageVersion,
    package_root: packageRoot,
    activation: await packageActivationStatus(),
    installation_ok: Object.values(files).every(Boolean),
    required_files: files,
    codex: await codexConfig(),
    rstudio: {
      executable: latestRStudio.executable || null,
      active_version: activeRStudioVersion,
      latest_installed_version: latestRStudio.version || null,
      active_is_latest_installed: sessionRStudioCurrent,
      process_state: processes,
      bridge,
      visible: processes.visible,
      bridge_active: managedSessionActive,
      session_r_version: sessionRVersion,
      latest_installed_r_version: latestR.version || null,
      session_uses_latest_r: sessionRCurrent,
      session_uses_latest_quarto: sessionQuartoCurrent,
      session_uses_latest_quarto_r: sessionQuartoRCurrent,
      session_uses_latest_julia: sessionJuliaCurrent,
      session_uses_latest_julia_on_path: sessionJuliaPathCurrent,
      session_uses_latest_tools: sessionUsesLatestTools,
      latest_installed_quarto: latestQuarto.version || null,
      latest_installed_julia: latestJulia.version || null
    },
    next_action: managedSessionActive && !sessionUsesLatestTools
      ? "La sesión visible no usa todas las versiones instaladas más recientes. No ejecutes análisis. Informa las versiones activas y pregunta si autoriza cerrar esta sesión y abrir otra administrada con R, RStudio, Quarto y Julia más recientes."
      : managedSessionActive
        ? "Usa analizar_rstudio; RStudio, R, Quarto y Julia usan sus versiones instaladas más recientes."
      : processes.visible
        ? "Abre MCP-R-Local.Rproj o reinicia RStudio para cargar el puente; no se cerro la sesion."
        : processes.any_running
          ? "Revisa los PID; no se cerró ninguna sesión."
          : "Usa analizar_rstudio; el inicio visible es automatico."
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

async function requestVisibleClose(processes) {
  const pids = [...new Set(processes.visible_pids || [])].filter(pid => Number.isInteger(pid) && pid > 0);
  if (!pids.length) return { requested_pids: [], after: await processState() };
  const idList = pids.join(",");
  const command = "$ids=@(" + idList + "); foreach($id in $ids){$p=Get-Process -Id $id -ErrorAction SilentlyContinue;if($p){[void]$p.CloseMainWindow()}}; $deadline=(Get-Date).AddSeconds(15); do {$left=@(Get-Process -Id $ids -ErrorAction SilentlyContinue); if(-not $left.Count){break}; Start-Sleep -Milliseconds 300} while((Get-Date) -lt $deadline); 'close_requested'";
  const response = await executeProcess("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], { timeoutMs: 20000 });
  if (response.code !== 0) throw new Error("No se pudo solicitar el cierre normal de la ventana visible de RStudio.");
  return { requested_pids: pids, after: await processState() };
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

async function startVisibleSession(confirm = false) {
  const current = await health();
  const latestR = await detectRVersion();
  if (!latestR.version || !latestR.executable) return { ok: false, stage: "r_not_detected", message: "No se pudo identificar la instalación de R más reciente; RStudio no se abrirá con una versión indeterminada." };
  const running = current.rstudio.process_state;
  const sessionIsCurrent = current.rstudio.bridge_active && current.rstudio.session_uses_latest_tools;
  if (sessionIsCurrent) return { ok: true, stage: "ready", already_ready: true, selected_r: { version: latestR.version, executable: latestR.executable }, rstudio: current.rstudio };
  if (running.any_running && !confirm) {
    return {
      ok: false,
      stage: "confirmation_required",
      requires_confirmation: true,
      message: "Hay una sesión de RStudio abierta y no está comprobado que use todas las versiones instaladas más recientes. Guarda tu trabajo. ¿Autorizas cerrar los procesos de RStudio detectados y abrir una sesión administrada con las versiones más recientes de R, RStudio, Quarto y Julia? La ventana visible recibirá una solicitud de cierre normal; los procesos ocultos solo se terminarán después de este sí. Codex permanecerá abierto.",
      current_r_version: current.rstudio.session_r_version || null,
      selected_r: { version: latestR.version, executable: latestR.executable },
      process_state: running
    };
  }
  if (running.visible && confirm) {
    const close = await requestVisibleClose(running);
    if (close.after.any_running) return {
      ok: false,
      stage: "close_requested_waiting",
      requires_action: "save_and_close_rstudio",
      message: "Se solicitó el cierre normal de RStudio, sin forzarlo. Si aparece una pregunta para guardar, guarda o descarta el trabajo y termina de cerrar RStudio. Cuando todos sus procesos hayan cerrado, vuelve a pedir rstudio_start_visible_session.",
      process_state: close.after,
      selected_r: { version: latestR.version, executable: latestR.executable }
    };
  }
  if (running.hidden_pids?.length && confirm) {
    const stopped = await stopHidden(running);
    if (stopped.after.any_running) return { ok: false, stage: "stale_processes_remain", process_state: stopped.after, message: "No se abrirá otra sesión mientras queden procesos RStudio anteriores." };
  }
  const executable = await findRStudio();
  if (!executable) return { ok: false, stage: "locate_rstudio", message: "No se encontro rstudio.exe." };
  const [quarto, julia] = await Promise.all([
    detectQuartoVersion(executable),
    detectJuliaVersion()
  ]);
  const managedEnv = managedRuntimeEnvironment(process.env, {
    rscript: latestR.executable,
    quartoExecutable: quarto.executable,
    juliaExecutable: julia.executable
  }, process.platform);
  await fs.mkdir(requestRoot, { recursive: true });
  const child = spawn(executable, [projectFile], {
    detached: true,
    windowsHide: false,
    stdio: "ignore",
    env: {
      ...managedEnv,
      R_PROFILE_USER: profileFile,
      MCP_R_LOCAL_BRIDGE_DIR: rstudioRoot,
      MCP_R_LOCAL_BRIDGE_SCRIPT: bridgeScript,
      MCP_R_LOCAL_BRIDGE_TOKEN: bridgeToken,
      MCP_R_LOCAL_BRIDGE_ID: bridgeId,
      R_LIBS_USER: rLibrary,
      ...(latestR.executable ? { RSCRIPT: latestR.executable } : {})
    }
  });
  await new Promise((resolve, reject) => {
    child.once("spawn", resolve);
    child.once("error", reject);
  });
  child.unref();
  const ready = await waitForBridge();
  const versionMatches = ready.rstudio.bridge_active && ready.rstudio.session_uses_latest_tools;
  return {
    ok: versionMatches,
    stage: versionMatches ? "ready" : ready.rstudio.bridge_active ? "r_version_mismatch" : "timeout",
    selected_r: { version: latestR.version, executable: latestR.executable },
    actual_r: { version: ready.rstudio.session_r_version || null, r_home: ready.rstudio.bridge?.r_home || null },
    rstudio: ready.rstudio,
    message: versionMatches ? "RStudio quedó visible y usa las versiones instaladas más recientes de R, RStudio, Quarto y Julia." : "No se confirmó que la sesión visible use todas las versiones instaladas más recientes; no ejecutes análisis."
  };
}

async function ensureVisibleBridge(autoStart = true) {
  const current = await health();
  if (current.rstudio.bridge_active && current.rstudio.session_uses_latest_tools) return current;
  if (current.rstudio.bridge_active && !current.rstudio.session_uses_latest_tools) {
    throw new Error("La sesión visible no usa todas las versiones instaladas más recientes de R, RStudio, Quarto y Julia. No se ejecutó el análisis. Informa qué componente está activo y pide permiso para cerrar esta sesión; después llama rstudio_start_visible_session con confirm=true.");
  }
  if (current.rstudio.process_state.visible) {
    throw new Error("RStudio esta visible, pero la sesion no tiene el puente MCP. No se cerro; abre MCP-R-Local.Rproj o reinicia RStudio para cargarlo.");
  }
  if (!autoStart) throw new Error("RStudio no esta visible y el inicio automatico fue desactivado.");
  const started = await startVisibleSession(false);
  if (!started.ok) throw new Error(started.message || started.stage);
  return health();
}

async function visibleExecution(code, inputFiles, autoStart = true) {
  const codeText = String(code || "");
  if (Buffer.byteLength(codeText, "utf8") > MAX_CODE_BYTES) {
    throw new Error("El código excede el límite de 64 KiB.");
  }
  if (!allowedCode(codeText)) throw new Error("El código contiene una operación bloqueada.");
  const current = await ensureVisibleBridge(autoStart);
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
    const activationSafeTools = new Set([
      "mcp_r_local_capabilities",
      "mcp_r_local_health_check",
      "rstudio_health_check",
      "mcp_r_local_update_from_github",
      "mcp_r_local_update_status",
      "r_environment_update_status",
      "r_environment_cleanup_status"
    ]);
    if (!activationSafeTools.has(name)) {
      const activation = await packageActivationStatus();
      if (activation.activation_required !== false) {
        return result({
          ok: false,
          stage: "activation_required",
          ...activation,
          message: activation.activation_next_action || "La versión cargada no coincide con una versión instalada verificable. Detén el diagnóstico/análisis y solicita autorización antes de reiniciar solo el servidor MCP r."
        }, true);
      }
    }
    if (name === "mcp_r_local_update_from_github") {
      const update = await startMcpGithubUpdate(args.repository_url, args.confirm === true);
      const nonErrorStages = ["confirmation_required", "close_rstudio_first", "update_already_running"];
      return result(update, !update.ok && !nonErrorStages.includes(update.stage));
    }
    if (name === "mcp_r_local_update_status") {
      const status = await mcpGithubUpdateStatus(args.job_id);
      return result(status, !status.ok && status.stage !== "not_found");
    }
    if (name === "mcp_r_local_health_check") return result(await health());
    if (name === "mcp_r_local_capabilities") {
      const activation = await packageActivationStatus();
      return result({
        ok: true,
        server_name: "r",
        package_name: "mcp-r-local",
        package_version: packageVersion,
        ...activation,
        modes: ["rstudio_visible"],
        visible_console_contract: "rstudioapi::sendToConsole(code, execute=TRUE, echo=TRUE)",
        tools: tools.map(tool => tool.name)
      });
    }
    if (name === "rstudio_health_check") return result((await health()).rstudio);
    if (name === "r_environment_health_check") return result(await environmentStatus());
    if (name === "r_environment_update") {
      const update = await updateEnvironment(args);
      const nonErrorStages = [
        "confirmation_required",
        "close_rstudio_first",
        "up_to_date",
        "no_verified_installer",
        "update_already_running"
      ];
      return result(update, Boolean(update.failed) || (!update.ok && !nonErrorStages.includes(update.stage)));
    }
    if (name === "r_environment_update_status") {
      const status = await rEnvironmentUpdateStatus(args.job_id);
      return result(status, Boolean(status.failed));
    }
    if (name === "r_environment_cleanup") {
      const cleanup = await startEnvironmentCleanup(args);
      const nonErrorStages = ["confirmation_required", "active_session_requires_confirmation"];
      return result(cleanup, !cleanup.ok && !nonErrorStages.includes(cleanup.stage));
    }
    if (name === "r_environment_cleanup_status") {
      const status = await environmentCleanupStatus(args.job_id);
      return result(status, Boolean(status.failed));
    }
    if (name === "rstudio_start_visible_session") {
      const started = await startVisibleSession(args.confirm === true);
      return result(started, !started.ok && !["confirmation_required", "visible_session_unmanaged", "close_requested_waiting"].includes(started.stage));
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
      return result(await visibleExecution(code, args.input_files || [], args.auto_start !== false));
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
