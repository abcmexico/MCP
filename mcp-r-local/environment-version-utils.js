import path from "node:path";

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
