import assert from "node:assert/strict";
import test from "node:test";
import {
  buildRscriptCandidates,
  buildVersionInventory,
  cleanupInstallationId,
  managedRuntimeEnvironment,
  packageActivationState,
  rankRDetections,
  verifyUninstallerRegistration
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
  assert.equal(ranked.selected.executable, newExe, "el MCP debe fijar la instalación más reciente");
  assert.equal(ranked.active.version, "4.6.1");
  assert.equal(ranked.active_is_highest_installed, false);
  assert.deepEqual(ranked.available_installations.map(item => item.version), ["4.6.2", "4.6.1"]);
});

test("RStudio administrado fija R, Quarto y Julia a las rutas instaladas más recientes", () => {
  const env = managedRuntimeEnvironment({ PATH: "C:\\Windows\\System32;C:\\Old\\bin" }, {
    rscript: "C:\\Program Files\\R\\R-4.6.2\\bin\\x64\\Rscript.exe",
    quartoExecutable: "C:\\Program Files\\Quarto\\bin\\quarto.exe",
    juliaExecutable: "C:\\Users\\user\\AppData\\Local\\Programs\\Julia-1.13.4\\bin\\julia.exe"
  }, "win32");
  assert.equal(env.RSTUDIO_WHICH_R, "C:\\Program Files\\R\\R-4.6.2");
  assert.equal(env.QUARTO_R, "C:\\Program Files\\R\\R-4.6.2\\bin\\x64");
  assert.equal(env.QUARTO_JULIA, "C:\\Users\\user\\AppData\\Local\\Programs\\Julia-1.13.4\\bin\\julia.exe");
  assert.match(env.PATH, /^C:\\Program Files\\Quarto\\bin;C:\\Users\\user\\AppData\\Local\\Programs\\Julia-1\.13\.4\\bin;C:\\Program Files\\R\\R-4\.6\.2\\bin\\x64;/);
});

test("solo permite retirar versiones antiguas con desinstalador oficial verificable", () => {
  const installation = { version: "4.6.1", executable: "C:\\Program Files\\R\\R-4.6.1\\bin\\x64\\Rscript.exe" };
  const registered = {
    display_name: "R for Windows 4.6.1",
    version: "4.6.1",
    publisher: "The R Foundation for Statistical Computing",
    registry_key: "HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{11111111-1111-1111-1111-111111111111}",
    windows_installer: true,
    product_code: "{11111111-1111-1111-1111-111111111111}",
    uninstall_string: 'MsiExec.exe /I{11111111-1111-1111-1111-111111111111}'
  };
  assert.equal(verifyUninstallerRegistration(registered, "r", installation).verified, true);
  assert.equal(verifyUninstallerRegistration({ ...registered, publisher: "R Core Team" }, "r", installation).verified, true);
  assert.equal(verifyUninstallerRegistration({ ...registered, publisher: "Unknown publisher" }, "r", installation).verified, false);
  assert.equal(verifyUninstallerRegistration({ ...registered, version: "4.6.2" }, "r", installation).verified, false);

  const exe = verifyUninstallerRegistration({
    display_name: "Julia 1.13.1",
    version: "1.13.1",
    publisher: "Julia Computing",
    registry_key: "HKEY_CURRENT_USER\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Julia-1.13.1",
    install_location: "C:\\Users\\user\\AppData\\Local\\Programs\\Julia-1.13.1",
    uninstall_string: '"C:\\Users\\user\\AppData\\Local\\Programs\\Julia-1.13.1\\uninstall.exe"',
    uninstaller_path: "C:\\Users\\user\\AppData\\Local\\Programs\\Julia-1.13.1\\uninstall.exe",
    signature_status: "Valid",
    signer: "CN=Julia Computing"
  }, "julia", { version: "1.13.1", executable: "C:\\Users\\user\\AppData\\Local\\Programs\\Julia-1.13.1\\bin\\julia.exe" });
  assert.equal(exe.verified, true);
  assert.equal(verifyUninstallerRegistration({
    display_name: "Julia 1.13.1", version: "1.13.1", publisher: "Julia Computing",
    registry_key: "HKEY_CURRENT_USER\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Julia-1.13.1",
    install_location: "C:\\Users\\user\\AppData\\Local\\Programs\\Julia-1.13.1",
    uninstaller_path: "C:\\Users\\user\\AppData\\Local\\Programs\\Julia-1.13.1\\uninstall.exe",
    signature_status: "NotSigned", signer: ""
  }, "julia", { version: "1.13.1", executable: "C:\\Users\\user\\AppData\\Local\\Programs\\Julia-1.13.1\\bin\\julia.exe" }).verified, false);
  assert.equal(verifyUninstallerRegistration({
    display_name: "Julia 1.13.1", version: "1.13.1", publisher: "Julia Computing",
    registry_key: "HKEY_CURRENT_USER\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Julia-1.13.1",
    install_location: "C:\\Users\\user\\AppData\\Local\\Programs\\Julia-1.13.1",
    uninstall_string: '"C:\\Other\\uninstall.exe"',
    uninstaller_path: "C:\\Other\\uninstall.exe",
    signature_status: "Valid", signer: "CN=Julia Computing"
  }, "julia", { version: "1.13.1", executable: "C:\\Users\\user\\AppData\\Local\\Programs\\Julia-1.13.1\\bin\\julia.exe" }).verified, false);
  assert.equal(cleanupInstallationId("julia", { version: "1.13.1", executable: "C:\\Julia\\julia.exe" }), cleanupInstallationId("julia", { version: "1.13.1", executable: "C:\\Julia\\julia.exe" }));
  assert.notEqual(cleanupInstallationId("julia", { version: "1.13.1", executable: "C:\\Julia\\julia.exe" }), cleanupInstallationId("julia", { version: "1.13.1", executable: "D:\\Julia\\julia.exe" }));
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
  const pending = packageActivationState("0.8.6", "0.8.11");
  assert.equal(pending.activation_status, "activation_required");
  assert.equal(pending.activation_required, true);
  assert.equal(pending.activation_confirmation_required, true);
  assert.match(pending.activation_next_action, /No ejecutes diagnóstico de versiones ni análisis/);
  const current = packageActivationState("0.8.11", "0.8.11");
  assert.equal(current.activation_status, "current");
  assert.equal(current.activation_required, false);
  const unknown = packageActivationState("0.8.6", null);
  assert.equal(unknown.activation_status, "unverified");
  assert.equal(unknown.activation_confirmation_required, true);
});
