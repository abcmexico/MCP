import path from "node:path";
import crypto from "node:crypto";

function cleanExecutable(value) {
  let cleaned = String(value || "").trim();
  if (cleaned.length >= 2 && cleaned.startsWith('"') && cleaned.endsWith('"')) cleaned = cleaned.slice(1, -1);
  if (cleaned.length >= 2 && cleaned.startsWith("'") && cleaned.endsWith("'")) cleaned = cleaned.slice(1, -1);
  return cleaned;
}

function pathApi(platform) {
  return platform === "win32" ? path.win32 : path;
}

function pathKey(value, platform) {
  const p = pathApi(platform);
  return p.resolve(cleanExecutable(value)).replace(/[\\/]+$/, "").toLowerCase();
}

function isPathInside(candidate, root) {
  if (!candidate || !root) return false;
  const relative = path.win32.relative(path.win32.resolve(root), path.win32.resolve(candidate));
  return relative === "" || (!relative.startsWith("..") && !path.win32.isAbsolute(relative));
}

function normalizedVersion(value) {
  const match = String(value || "").match(/\d+(?:\.\d+){1,3}(?:\+\d+)?/);
  return match ? match[0] : null;
}

function expectedPublisher(component) {
  return {
    r: /r foundation|r core team/i,
    rstudio: /posit software|rstudio\s*,?\s*pbc/i,
    quarto: /posit software|rstudio\s*,?\s*pbc/i,
    julia: /julialang|julia computing|julia language|julia team/i
  }[component] || null;
}

function expectedDisplayName(component) {
  return {
    r: /^(?:r for windows|r x64|r \(x64\)|r\s+\d)/i,
    rstudio: /^(?:rstudio|posit desktop)/i,
    quarto: /^quarto(?:\s|$)/i,
    julia: /^julia(?:\s|$)/i
  }[component] || null;
}

export function installedApplicationRoot(component, executable) {
  if (!executable) return "";
  const executablePath = path.win32.resolve(executable);
  const executableDir = path.win32.dirname(executablePath);
  if (component === "r") {
    let root = executableDir;
    while (["bin", "x64", "i386"].includes(path.win32.basename(root).toLowerCase())) {
      root = path.win32.dirname(root);
    }
    return root;
  }

  const productFolder = {
    rstudio: /^(?:RStudio|Posit Desktop)(?:$|[- _].*)/i,
    quarto: /^Quarto(?:$|[- _].*)/i,
    julia: /^Julia-\d+(?:\.\d+){1,3}$/i
  }[component];
  let current = executableDir;
  for (let depth = 0; depth < 10; depth++) {
    if (productFolder?.test(path.win32.basename(current))) return current;
    const parent = path.win32.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  return executableDir;
}
function safeApplicationFolder(component, version, root) {
  const productFolder = path.win32.basename(root);
  const parentFolder = path.win32.basename(path.win32.dirname(root));
  switch (component) {
    case "r":
      return productFolder.toLowerCase() === ("R-" + version).toLowerCase() &&
        parentFolder.toLowerCase() === "r";
    case "julia":
      return productFolder.toLowerCase() === ("Julia-" + version).toLowerCase();
    case "rstudio":
      return /^(?:RStudio|Posit Desktop)(?:$|[- _].*)/i.test(productFolder);
    case "quarto":
      return /^Quarto(?:$|[- _].*)/i.test(productFolder);
    default:
      return false;
  }
}

export function assessVersionFolderRemoval(component, installation, latestInstallation, platform = "win32") {
  const reject = reason => ({
    eligible: false,
    install_root: null,
    latest_install_root: null,
    reason
  });
  if (platform !== "win32") return reject("La retirada de carpetas solo se admite en Windows.");
  if (!installation?.version || !installation?.executable ||
      !latestInstallation?.version || !latestInstallation?.executable) {
    return reject("Falta una versión o ejecutable verificable.");
  }
  if (compareVersions(installation.version, latestInstallation.version) >= 0) {
    return reject("El candidato no es más antiguo que la versión que se conservará.");
  }

  const oldExecutable = cleanExecutable(installation.executable);
  const latestExecutable = cleanExecutable(latestInstallation.executable);
  if (!path.win32.isAbsolute(oldExecutable) || !path.win32.isAbsolute(latestExecutable)) {
    return reject("Las rutas de los ejecutables no son rutas absolutas de Windows.");
  }
  const installRoot = path.win32.resolve(installedApplicationRoot(component, oldExecutable));
  const latestInstallRoot = path.win32.resolve(installedApplicationRoot(component, latestExecutable));
  if (!installRoot || !latestInstallRoot ||
      !isPathInside(oldExecutable, installRoot) ||
      !isPathInside(latestExecutable, latestInstallRoot)) {
    return reject("No se pudo delimitar la carpeta de instalación de ambas versiones.");
  }

  const oldKey = installRoot.replace(/[\\/]+$/, "").toLowerCase();
  const latestKey = latestInstallRoot.replace(/[\\/]+$/, "").toLowerCase();
  const contains = (candidate, root) => candidate === root || candidate.startsWith(root + "\\");
  if (contains(oldKey, latestKey) || contains(latestKey, oldKey)) {
    return reject("Las rutas de las versiones se comparten o se contienen; no se puede borrar una carpeta con seguridad.");
  }
  if (!safeApplicationFolder(component, installation.version, installRoot) ||
      !safeApplicationFolder(component, latestInstallation.version, latestInstallRoot)) {
    return reject("Las carpetas no se reconocen como instalaciones aisladas del programa.");
  }

  return {
    eligible: true,
    install_root: installRoot,
    latest_install_root: latestInstallRoot,
    reason: null
  };
}

export function managedRuntimeEnvironment(baseEnv, { rscript, juliaExecutable, quartoExecutable } = {}, platform = "win32") {
  const p = pathApi(platform);
  const rscriptDir = rscript ? p.dirname(rscript) : "";
  const rHome = rscriptDir
    ? ["x64", "i386"].includes(p.basename(rscriptDir).toLowerCase())
      ? p.dirname(p.dirname(rscriptDir))
      : p.basename(rscriptDir).toLowerCase() === "bin"
        ? p.dirname(rscriptDir)
        : rscriptDir
    : "";
  const prepend = [quartoExecutable && p.dirname(quartoExecutable), juliaExecutable && p.dirname(juliaExecutable), rscriptDir]
    .filter(Boolean);
  const seen = new Set();
  const pathParts = [...prepend, ...String(baseEnv?.PATH || "").split(p.delimiter)]
    .filter(value => {
      if (!value) return false;
      const key = p.resolve(value).toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  return {
    ...(baseEnv || {}),
    PATH: pathParts.join(p.delimiter),
    ...(rHome ? { RSTUDIO_WHICH_R: rHome, QUARTO_R: rscriptDir } : {}),
    ...(juliaExecutable ? { QUARTO_JULIA: juliaExecutable } : {})
  };
}

export function cleanupInstallationId(component, installation, platform = "win32") {
  const identity = [component, installation?.version || "", installation?.executable || ""]
    .join("|").toLowerCase();
  return crypto.createHash("sha256").update(platform + "|" + identity).digest("hex").slice(0, 20);
}

export function verifyUninstallerRegistration(entry, component, installation, platform = "win32") {
  const block = reason => ({ verified: false, method: null, reason });
  if (platform !== "win32") return block("La desinstalación automática solo está disponible en Windows.");
  if (!entry || !installation) return block("No se encontró el registro del producto y versión exactos.");
  const displayName = String(entry.display_name || "").trim();
  const publisher = String(entry.publisher || "").trim();
  const expectedName = expectedDisplayName(component);
  const trustedPublisher = expectedPublisher(component);
  if (!expectedName || !expectedName.test(displayName)) return block("El nombre del producto del registro no coincide con el componente.");
  if (!trustedPublisher || !trustedPublisher.test(publisher)) return block("El editor registrado no coincide con el editor oficial esperado.");
  if (normalizedVersion(entry.version) !== normalizedVersion(installation.version)) return block("La versión registrada no coincide exactamente con la versión instalada.");
  if (!/^HKEY_(?:LOCAL_MACHINE|CURRENT_USER)\\.+\\Uninstall\\/i.test(String(entry.registry_key || ""))) {
    return block("No se pudo verificar la ubicación oficial de desinstalación en el registro de Windows.");
  }

  const productCode = String(entry.product_code || "").match(/^\{[0-9a-f-]{36}\}$/i)?.[0];
  const uninstallString = String(entry.uninstall_string || "");
  if (entry.windows_installer === true) {
    if (!productCode || !/msiexec(?:\.exe)?/i.test(uninstallString) || !new RegExp(productCode.replace(/[{}]/g, "\\$&"), "i").test(uninstallString)) {
      return block("El producto MSI no tiene un código y comando de desinstalación verificables.");
    }
    return { verified: true, method: "windows_installer", product_code: productCode, reason: null };
  }

  const uninstallerPath = String(entry.uninstaller_path || "");
  const installLocation = String(entry.install_location || "");
  const installationPath = String(installation.executable || "");
  const installRoot = installedApplicationRoot(component, installationPath);
  const contained = isPathInside(uninstallerPath, installLocation) ||
    isPathInside(uninstallerPath, installRoot);
  if (!uninstallerPath || !contained) return block("El desinstalador no está dentro de la carpeta registrada para esa instalación.");
  if (String(entry.signature_status || "").toLowerCase() !== "valid") return block("La firma digital del desinstalador no es válida o no se pudo comprobar.");
  if (!trustedPublisher.test(String(entry.signer || ""))) return block("La firma digital no corresponde al editor oficial esperado.");
  return { verified: true, method: "signed_official_exe", uninstaller_path: uninstallerPath, reason: null };
}

export function compareVersions(left, right) {
  const a = String(left || "").split(/[.+-]/).map(value => Number(value) || 0);
  const b = String(right || "").split(/[.+-]/).map(value => Number(value) || 0);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    if ((a[index] || 0) > (b[index] || 0)) return 1;
    if ((a[index] || 0) < (b[index] || 0)) return -1;
  }
  return 0;
}

export function buildRscriptCandidates({
  activeExecutable,
  activeSource = "PATH",
  configuredRscript,
  rHome,
  standardInstallDirs = [],
  pathExecutables = [],
  platform = process.platform
} = {}) {
  const p = pathApi(platform);
  const candidates = [];
  const seen = new Set();
  const add = (value, detected_via) => {
    const executable = cleanExecutable(value);
    if (!executable) return;
    const key = pathKey(executable, platform);
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ executable, detected_via });
  };

  add(activeExecutable, activeSource);
  add(configuredRscript, "RSCRIPT");
  if (rHome) {
    add(p.join(rHome, "bin", "x64", "Rscript.exe"), "R_HOME");
    add(p.join(rHome, "bin", "Rscript.exe"), "R_HOME");
    add(p.join(rHome, "bin", "Rscript"), "R_HOME");
  }
  if (platform === "win32") {
    for (const installDir of standardInstallDirs) {
      add(p.join(installDir, "bin", "x64", "Rscript.exe"), "standard_install_location");
      add(p.join(installDir, "bin", "Rscript.exe"), "standard_install_location");
    }
    for (const executable of pathExecutables) add(executable, "PATH");
  } else {
    add("Rscript", "PATH");
  }
  return { candidates, activeSource };
}

export function rankRDetections(detections, activeExecutable, platform = process.platform) {
  const ordered = [...detections].sort((left, right) =>
    compareVersions(right.version, left.version)
  );
  const selected = ordered.find(item => item.version) || ordered[0] || null;
  const activeKey = activeExecutable ? pathKey(activeExecutable, platform) : null;
  const active = detections.find(item => activeKey && pathKey(item.executable, platform) === activeKey) || null;
  const available_installations = ordered.map(item => ({
    version: item.version || null,
    executable: item.executable,
    detected_via: item.detected_via || null,
    active: Boolean(activeKey && pathKey(item.executable, platform) === activeKey)
  }));
  return {
    selected,
    active,
    available_installations,
    active_is_highest_installed: Boolean(active?.version && selected?.version && compareVersions(active.version, selected.version) === 0)
  };
}

export function buildVersionInventory(installations, platform = process.platform) {
  const unique = [];
  const seen = new Set();
  for (const item of installations || []) {
    if (!item || !item.version) continue;
    const executable = item.executable || item.command || item.path || null;
    if (!executable && unique.some(existing => existing.version === String(item.version))) continue;
    const key = executable
      ? pathKey(executable, platform) + "\u0000" + String(item.version)
      : String(item.version) + "\u0000" + String(item.detected_via || item.source || "");
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push({
      version: String(item.version),
      executable,
      detected_via: item.detected_via || item.source || null,
      active: Boolean(item.active)
    });
  }
  unique.sort((left, right) =>
    compareVersions(right.version, left.version) || Number(right.active) - Number(left.active)
  );
  const latest = unique[0] || null;
  const distinctVersions = [...new Set(unique.map(item => item.version))];
  const older_installations = latest
    ? unique.filter(item => compareVersions(item.version, latest.version) < 0)
    : [];
  return {
    available_installations: unique,
    multiple_versions_detected: distinctVersions.length > 1,
    older_installations,
    cleanup_recommended: older_installations.length > 0,
    cleanup_requires_confirmation: older_installations.length > 0
  };
}

export function packageActivationState(loadedVersion, installedVersion) {
  const loaded = typeof loadedVersion === "string" && loadedVersion.trim() ? loadedVersion.trim() : null;
  const installed = typeof installedVersion === "string" && installedVersion.trim() ? installedVersion.trim() : null;
  const verified = Boolean(loaded && installed);
  const activationRequired = verified ? loaded !== installed : null;
  const activationStatus = activationRequired === null
    ? "unverified"
    : activationRequired
      ? "activation_required"
      : "current";
  const nextAction = activationRequired === true
    ? "El servidor cargó la versión " + loaded + " y en disco está instalada la versión " + installed + ". No ejecutes diagnóstico de versiones ni análisis con la instancia antigua. Pregunta si autoriza reiniciar solo el servidor MCP r. Después del sí, reinicia r desde Codex > Configuración > Servidores MCP > Restart y comprueba package_version y activation_required=false."
    : activationRequired === null
      ? "No se pudo comparar la versión cargada con la instalada. No ejecutes diagnóstico de versiones ni análisis hasta identificar la instalación; informa este estado y solicita autorización antes de reiniciar solo r."
      : null;
  return {
    loaded_package_version: loaded,
    installed_package_version: installed,
    activation_status: activationStatus,
    activation_required: activationRequired,
    activation_confirmation_required: activationRequired !== false,
    activation_next_action: nextAction
  };
}
