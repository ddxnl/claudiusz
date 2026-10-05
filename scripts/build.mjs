import { build } from "esbuild";

const common = { bundle: true, target: "chrome120", logLevel: "info", legalComments: "none" };

await build({ ...common, entryPoints: ["src/background.js"], outfile: "extension/background.js", format: "esm" });
await build({ ...common, entryPoints: ["src/content.js"], outfile: "extension/content.js", format: "iife" });
