import assert from "node:assert/strict";
import test from "node:test";
import {
  buildRscriptCandidates,
  buildVersionInventory,
  packageActivationState,
  rankRDetections
} from "../environment-version-utils.js";

test("detecta R 4.6.2 en Program Files aunque PATH siga usando R 4.6.1", () => {
  const oldExe = "C:\\Program Files\\R\\R-4.6.1\\bin\\x64\\Rscript.exe";
  const newExe = "C:\\Program Files\\R\\R-4.6.2\\bin\\x64\\Rscript.exe";
  const candidates = buildRscriptCandidates({
    activeExecutable: oldExe,
    activeSource: "PATH",
    standardInstallDirs: [
      "C:\\Program Files\\R\\R-4.6.1",
      "C:\\Program Files\\R\\R-4.6.2"
    ],
    pathExecutables: [oldExe],
    platform: "win32"
  });
  assert.ok(candidates.candidates.some(item => item.executable.toLowerCase() === newExe.toLowerCase()));

  const ranked = rankRDetections([
    { version: "4.6.1", executable: oldExe, detected_via: "PATH" },
    { version: "4.6.2", executable: newExe, detected_via: "standard_install_location" }
  ], oldExe, "win32");
  assert.equal(ranked.selected.version, "4.6.2");
  assert.equal(ranked.active.version, "4.6.1");
  assert.equal(ranked.active_is_highest_installed, false);
  assert.deepEqual(ranked.available_installations.map(item => item.version), ["4.6.2", "4.6.1"]);
});

test("enumera todas las versiones y separa anteriores para los cuatro componentes", () => {
  const scenarios = {
    R: ["4.6.2", "4.6.1"],
    RStudio: ["2026.11.1+204", "2026.09.0+174"],
    Quarto: ["1.11.9", "1.10.19"],
    Julia: ["1.13.4", "1.13.1"]
  };
  for (const [component, versions] of Object.entries(scenarios)) {
    const inventory = buildVersionInventory(versions.map((version, index) => ({
      version,
      executable: "C:\\Apps\\" + component + "\\" + version + "\\app.exe",
      detected_via: index === 0 ? "standard_install_location" : "PATH",
      active: index === 1
    })), "win32");
    assert.deepEqual(inventory.available_installations.map(item => item.version), versions, component);
    assert.equal(inventory.multiple_versions_detected, true, component);
    assert.deepEqual(inventory.older_installations.map(item => item.version), [versions[1]], component);
    assert.equal(inventory.cleanup_requires_confirmation, true, component);
  }
});

test("detecta que un MCP antiguo sigue cargado y bloquea trabajo hasta activar el nuevo", () => {
  const pending = packageActivationState("0.8.6", "0.8.10");
  assert.equal(pending.activation_status, "activation_required");
  assert.equal(pending.activation_required, true);
  assert.equal(pending.activation_confirmation_required, true);
  assert.match(pending.activation_next_action, /No ejecutes diagnóstico de versiones ni análisis/);
  const current = packageActivationState("0.8.10", "0.8.10");
  assert.equal(current.activation_status, "current");
  assert.equal(current.activation_required, false);
  const unknown = packageActivationState("0.8.6", null);
  assert.equal(unknown.activation_status, "unverified");
  assert.equal(unknown.activation_confirmation_required, true);
});
