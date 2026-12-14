// Sets one version in package.json, package-lock.json and extension/manifest.json.
// Usage: npm run bump -- patch | minor | major | x.y.z     (see CLAUDE.md for the release steps)
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { nextVersion } from "../src/version.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => JSON.parse(readFileSync(join(root, f), "utf8"));
const write = (f, data) => writeFileSync(join(root, f), JSON.stringify(data, null, 2) + "\n");

const how = process.argv[2];
if (!how) {
  console.error("Usage: npm run bump -- patch | minor | major | x.y.z");
  process.exit(1);
}
const pkg = read("package.json");
const manifest = read("extension/manifest.json");
if (pkg.version !== manifest.version) console.warn(`Note: package.json ${pkg.version} and manifest ${manifest.version} differed; both get the new version.`);
const version = nextVersion(pkg.version, how);

pkg.version = version;
write("package.json", pkg);
const lock = read("package-lock.json");
lock.version = version;
if (lock.packages?.[""]) lock.packages[""].version = version;
write("package-lock.json", lock);
manifest.version = version;
write("extension/manifest.json", manifest);

console.log(version);
