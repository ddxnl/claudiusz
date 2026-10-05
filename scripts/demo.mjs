// Opens a visible Chromium with the extension loaded and the test form open. Close the window to exit.
import { chromium } from "playwright";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

try {
  process.loadEnvFile(".env");
} catch {}
const FORM_URL =
  process.argv[2] ?? "https://docs.google.com/forms/d/e/1FAIpQLSdICcWmK6YGZTc3JCJ-W8TnAMnS3eGJeqkHe-W5Q0Fyl4L-_Q/viewform";
const ext = resolve("extension");

const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "forms-solver-demo-")), {
  channel: "chromium",
  headless: false,
  viewport: null,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--window-size=1200,950"],
});
const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
if (process.env.ANTHROPIC_API_KEY) await sw.evaluate((k) => chrome.storage.local.set({ apiKey: k }), process.env.ANTHROPIC_API_KEY);

const page = context.pages()[0] ?? (await context.newPage());
await page.goto(FORM_URL);
console.log("Chromium is open. Wait ~20 s for answers, then click text fields / hover options. Close the window to exit.");
await new Promise((resolve) => context.on("close", resolve));
