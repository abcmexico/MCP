import fs from "node:fs";

const [packagePath, lockPath] = process.argv.slice(2);
if (!packagePath || !lockPath) {
  console.error("Uso: node validar-lock.mjs package.json package-lock.json");
  process.exit(2);
}

try {
  const pkg = JSON.parse(fs.readFileSync(packagePath, "utf8"));
  const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
  const expected = pkg.dependencies?.["@modelcontextprotocol/sdk"];
  const rootDependency = lock.packages?.[""]?.dependencies?.["@modelcontextprotocol/sdk"];
  const resolved = lock.packages?.["node_modules/@modelcontextprotocol/sdk"]?.version;

  if (!expected || expected !== rootDependency || expected !== resolved) {
    console.error(JSON.stringify({ package: expected, lockRoot: rootDependency, resolved }, null, 2));
    process.exit(1);
  }
  console.log("package.json y package-lock.json coinciden: SDK " + expected);
} catch (error) {
  console.error("No se pudo validar package.json/package-lock.json: " + error.message);
  process.exit(1);
}
