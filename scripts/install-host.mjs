// Registers the native host with Chrome so the extension can reach the Claude Code CLI.
// Usage: npm run install-host [-- --uninstall] [-- --dir <NativeMessagingHosts dir>]
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, platform } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findClaude } from "../host/host.mjs";

export const HOST_NAME = "com.formssolver.host";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Chrome derives the extension id from the manifest "key": sha256 of the DER key, first 16 bytes, hex mapped to a-p. */
export function extensionId(key) {
  const digest = createHash("sha256").update(Buffer.from(key, "base64")).digest().subarray(0, 16);
  return [...digest].map((b) => String.fromCharCode(97 + (b >> 4)) + String.fromCharCode(97 + (b & 15))).join("");
}

// Chromium browsers read host manifests from their own profile root; only browsers that are installed get one.
function browserRoots() {
  const home = homedir();
  if (platform() === "darwin") {
    const base = join(home, "Library/Application Support");
    return ["Google/Chrome", "Chromium", "net.imput.helium", "BraveSoftware/Brave-Browser", "Microsoft Edge"].map((p) => join(base, p));
  }
  if (platform() === "linux") {
    return ["google-chrome", "chromium", "BraveSoftware/Brave-Browser", "microsoft-edge"].map((p) => join(home, ".config", p));
  }
  return [];
}

export function defaultDirs() {
  const roots = browserRoots();
  if (!roots.length) return [];
  const found = roots.filter((r) => existsSync(r));
  return (found.length ? found : roots.slice(0, 1)).map((r) => join(r, "NativeMessagingHosts"));
}

export function install({ dir, claudePath = findClaude(), hostDir = join(root, "host") } = {}) {
  const manifest = JSON.parse(readFileSync(join(root, "extension/manifest.json"), "utf8"));
  if (!manifest.key) throw new Error("extension/manifest.json has no \"key\"; the extension id would change per machine");
  const target = dir ?? defaultDirs()[0];
  if (!target) throw new Error("Windows needs a registry entry; see README (Subskrypcja, Windows).");
  // Chrome starts the host with a minimal PATH, so pin the node binary and the CLI location.
  const launcher = join(hostDir, "forms-solver-host");
  writeFileSync(launcher, `#!/bin/sh\nexec "${process.execPath}" "${join(hostDir, "host.mjs")}"\n`);
  chmodSync(launcher, 0o755);
  writeFileSync(join(hostDir, "config.json"), JSON.stringify({ claudePath }, null, 2) + "\n");
  mkdirSync(target, { recursive: true });
  const file = join(target, `${HOST_NAME}.json`);
  writeFileSync(
    file,
    JSON.stringify(
      {
        name: HOST_NAME,
        description: "Forms Solver: runs the local Claude Code CLI",
        path: launcher,
        type: "stdio",
        allowed_origins: [`chrome-extension://${extensionId(manifest.key)}/`],
      },
      null,
      2
    ) + "\n"
  );
  return { file, claudePath, id: extensionId(manifest.key) };
}

export function uninstall({ dir } = {}) {
  const file = join(dir ?? defaultDirs()[0], `${HOST_NAME}.json`);
  rmSync(file, { force: true });
  return file;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const argv = process.argv.slice(2);
  const dir = argv.includes("--dir") ? resolve(argv[argv.indexOf("--dir") + 1]) : undefined;
  const dirs = dir ? [dir] : defaultDirs();
  if (!dirs.length) throw new Error("Windows needs a registry entry; see README (Subskrypcja, Windows).");
  if (argv.includes("--uninstall")) {
    for (const d of dirs) console.log("Removed", uninstall({ dir: d }));
  } else {
    let info;
    for (const d of dirs) {
      info = install({ dir: d });
      console.log(`Host registered: ${info.file}`);
    }
    console.log(`Extension id:    ${info.id}`);
    console.log(info.claudePath ? `Claude CLI:      ${info.claudePath}` : "Claude CLI not found. Install Claude Code, run `claude` once to log in, then rerun this command.");
  }
}
