// Checks every package in package-lock.json (including transitive deps) against osv.dev.
// Exits with code 1 if any known vulnerability is found.
import { readFileSync } from "node:fs";

const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8"));

const seen = new Set();
const packages = [];
for (const [path, info] of Object.entries(lock.packages ?? {})) {
  if (!path || !info.version) continue; // root entry
  const name = info.name ?? path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
  const key = `${name}@${info.version}`;
  if (seen.has(key)) continue;
  seen.add(key);
  packages.push({ name, version: info.version });
}

const res = await fetch("https://api.osv.dev/v1/querybatch", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    queries: packages.map((p) => ({ version: p.version, package: { name: p.name, ecosystem: "npm" } })),
  }),
});
if (!res.ok) {
  console.error(`osv.dev request failed: ${res.status} ${await res.text()}`);
  process.exit(2);
}
const { results } = await res.json();

let vulnerable = 0;
results.forEach((r, i) => {
  const ids = (r.vulns ?? []).map((v) => v.id);
  const p = packages[i];
  if (ids.length) {
    vulnerable++;
    console.log(`VULN  ${p.name}@${p.version}: ${ids.join(", ")}`);
  } else {
    console.log(`ok    ${p.name}@${p.version}`);
  }
});

console.log(`\n${packages.length} packages checked, ${vulnerable} vulnerable`);
process.exit(vulnerable ? 1 : 0);
