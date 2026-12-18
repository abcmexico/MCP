#!/usr/bin/env node
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const VERSION = "0.1.0";
const APP_STATE_SCRIPT = path.join(ROOT, "scripts", "app-state.ps1");
const INSTALL_STATE = path.join(ROOT, "runtime", "install-state.json");
let upstreamClient;
let upstreamTransport;

const appTools = [
  {
    name: "next_ai_drawio_health_check",
    description: "Comprueba la instalación local, la configuración de Codex, que el servidor de diagramas responda y el estado de Next AI Draw.io Desktop. El preview MCP puede funcionar aunque la aplicación Desktop esté cerrada.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "next_ai_drawio_open_desktop",
    description: "Abre Next AI Draw.io Desktop si está instalado y cerrado. Reutiliza una ventana visible. Si encuentra un proceso oculto, no abre otra instancia ni lo cierra; informa los PID y solicita decisión del usuario.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "next_ai_drawio_close_hidden_sessions",
    description: "Cierra únicamente procesos ocultos de Next AI Draw.io Desktop después de confirmación explícita. Nunca cierra ventanas visibles. Puede perder cambios aún no guardados; llama primero sin confirmación para obtener el aviso y los PID.",
    inputSchema: {
      type: "object",
      properties: { confirm: { type: "boolean", description: "Debe ser true solo después de que el usuario autorice cerrar los PID ocultos identificados." } },
      required: ["confirm"],
      additionalProperties: false,
    },
  },
];

function result(value, isError = false) {
  return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }], ...(isError ? { isError: true } : {}) };
}

function getDesktopState() {
  if (process.platform !== "win32") {
    return { supported: false, installed: false, running: false, visible: false, visible_pids: [], hidden_pids: [], message: "La detección de la aplicación Desktop está implementada para Windows." };
  }
  try {
    const raw = execFileSync("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", APP_STATE_SCRIPT], {
      encoding: "utf8", windowsHide: true, timeout: 15000, maxBuffer: 1024 * 1024,
    });
    return JSON.parse(raw.trim());
  } catch (error) {
    return { supported: true, scan_error: error.message, installed: false, running: false, visible: false, visible_pids: [], hidden_pids: [], message: "No se pudo consultar el estado de Next AI Draw.io Desktop." };
  }
}

function getInstallState() {
  try { return JSON.parse(readFileSync(INSTALL_STATE, "utf8")); }
  catch { return { ok: false, message: "No existe el registro de instalación del paquete." }; }
}

function verifiedHiddenDesktopProcesses(state) {
  if (!state.executable) return [];
  const expected = path.win32.normalize(state.executable).toLowerCase();
  return (state.processes ?? []).filter((item) => {
    if (item.visible || !item.pid || !item.executable) return false;
    return path.win32.normalize(item.executable).toLowerCase() === expected;
  });
}

async function healthCheck() {
  const desktop = getDesktopState();
  const install = getInstallState();
  const configurationPath = path.join(process.env.USERPROFILE ?? "", ".codex", "config.toml");
  let configured = false;
  try { configured = /^\s*\[mcp_servers\.next-ai-drawio\]\s*$/m.test(readFileSync(configurationPath, "utf8")); }
  catch { /* missing Codex config */ }
  let upstream = { ready: false };
  try { upstream = { ready: true, tools: (await upstreamClient.listTools()).tools.map((tool) => tool.name) }; }
  catch (error) { upstream = { ready: false, error: error.message }; }
  const hidden = desktop.hidden_pids ?? [];
  return result({
    server_name: "next-ai-drawio",
    package_name: "mcp-next-ai-drawio-local",
    package_version: VERSION,
    package_root: ROOT,
    installed: install.ok === true,
    configured,
    runtime_ready: upstream.ready,
    integration_active: upstream.ready,
    preview_state: upstream.ready ? "MCP preview server connected; the browser canvas opens when start_session runs." : "unavailable",
    upstream_mcp: upstream,
    desktop,
    next_action: hidden.length
      ? `Hay procesos ocultos de Next AI Draw.io Desktop con PID ${hidden.join(", ")}. No se cerraron. Si quieres cerrarlos, autoriza explícitamente la herramienta next_ai_drawio_close_hidden_sessions.`
      : desktop.installed
        ? "Puedes pedir un diagrama en lenguaje natural; Codex abrirá el preview local al iniciar una sesión."
        : "Next AI Draw.io Desktop no está instalado; el preview del MCP sigue disponible en el navegador.",
  });
}

async function openDesktop() {
  const state = getDesktopState();
  if (!state.installed || !state.executable || !existsSync(state.executable)) {
    return result({ ok: false, blocked: true, stage: "desktop_discovery", message: "No se encontró Next AI Draw.io Desktop. El preview MCP en el navegador sigue disponible.", desktop: state });
  }
  if (state.visible_pids?.length) return result({ ok: true, started: false, reused: true, pids: state.visible_pids, message: "Ya hay una ventana visible de Next AI Draw.io Desktop." });
  if (state.hidden_pids?.length) return result({ ok: false, blocked: true, stage: "hidden_session", pids: state.hidden_pids, message: "Existe una sesión oculta. No se abrió una segunda instancia ni se cerró la sesión. Pide al usuario que decida si desea cerrar esos PID." });
  const child = spawn(state.executable, [], { detached: true, stdio: "ignore", windowsHide: false });
  child.unref();
  return result({ ok: true, started: true, pid: child.pid ?? null, message: "Next AI Draw.io Desktop se inició. El canvas del MCP se muestra en el preview local del navegador." });
}

function closeHidden(confirm) {
  const state = getDesktopState();
  const hidden = verifiedHiddenDesktopProcesses(state).map((item) => item.pid);
  if (!hidden.length) return result({ ok: true, closed: [], remaining: [], message: "No se encontraron procesos ocultos verificables de Next AI Draw.io Desktop." });
  if (!confirm) return result({ requires_confirmation: true, pids: hidden, warning: "Cerrar por la fuerza un proceso oculto puede perder cambios no guardados. Las ventanas visibles nunca se cierran.", next_step: "Pregunta al usuario si autoriza cerrar estos PID. Solo tras un sí vuelve a llamar con confirm=true." });
  const closed = [];
  const failures = [];
  for (const pid of hidden) {
    const stillHidden = getDesktopState();
    if (!verifiedHiddenDesktopProcesses(stillHidden).some((item) => item.pid === pid)) continue;
    try {
      execFileSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { encoding: "utf8", windowsHide: true, timeout: 15000, stdio: "pipe" });
      closed.push(pid);
    } catch (error) { failures.push({ pid, error: error.message }); }
  }
  const remaining = verifiedHiddenDesktopProcesses(getDesktopState()).map((item) => item.pid);
  return result({ ok: failures.length === 0 && remaining.length === 0, closed, failures, remaining, message: failures.length ? "No se pudieron cerrar todos los procesos ocultos." : "Se cerraron los procesos ocultos autorizados." }, failures.length > 0);
}

async function main() {
  const require = (await import("node:module")).createRequire(import.meta.url);
  const upstreamEntry = require.resolve("@next-ai-drawio/mcp-server");
  upstreamTransport = new StdioClientTransport({ command: process.execPath, args: [upstreamEntry], env: { ...process.env } });
  upstreamClient = new Client({ name: "mcp-next-ai-drawio-local-proxy", version: VERSION }, { capabilities: {} });
  await upstreamClient.connect(upstreamTransport);

  const server = new Server({ name: "next-ai-drawio", version: VERSION }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const upstream = await upstreamClient.listTools();
    return { tools: [...appTools, ...upstream.tools] };
  });
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args = {} } = request.params;
    if (name === "next_ai_drawio_health_check") return healthCheck();
    if (name === "next_ai_drawio_open_desktop") return openDesktop();
    if (name === "next_ai_drawio_close_hidden_sessions") return closeHidden(args.confirm === true);
    return upstreamClient.callTool({ name, arguments: args });
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
  const shutdown = async () => {
    try { await upstreamTransport?.close(); } catch { /* already closed */ }
    process.exit(0);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

main().catch((error) => {
  console.error(`Next AI Draw.io MCP no pudo iniciar: ${error.message}`);
  process.exit(1);
});
