// End-to-end: real Chromium with the extension loaded, real Claude API, live test form.
// Usage: ANTHROPIC_API_KEY=... node tests/e2e.mjs   (never submits the form)
//        E2E_BACKEND=subscription node tests/e2e.mjs   (no API key: uses the logged-in Claude Code CLI via the native host)
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { classifyUrl } from "../src/trust.js";
import { findClaude } from "../host/host.mjs";
import { install } from "../scripts/install-host.mjs";

const FORM_URL =
  process.env.FORM_URL ??
  "https://docs.google.com/forms/d/e/1FAIpQLSdICcWmK6YGZTc3JCJ-W8TnAMnS3eGJeqkHe-W5Q0Fyl4L-_Q/viewform";
const OUT = resolve(process.env.E2E_OUT ?? "tests/out");
const TIMEOUT_MS = 6 * 60_000;
try {
  process.loadEnvFile(".env"); // optional: ANTHROPIC_API_KEY=... in .env (gitignored)
} catch {}
const subscription = process.env.E2E_BACKEND === "subscription";
const apiKey = process.env.ANTHROPIC_API_KEY;
if (subscription) {
  const claude = findClaude();
  let loggedIn = false;
  try {
    loggedIn = claude && JSON.parse(execFileSync(claude, ["auth", "status"], { encoding: "utf8", env: { ...process.env, ANTHROPIC_API_KEY: "" } })).loggedIn === true;
  } catch {}
  if (!loggedIn) {
    console.log("SKIP  Claude Code CLI is missing or not logged in.");
    process.exit(0);
  }
} else if (!apiKey) {
  console.error("Set ANTHROPIC_API_KEY (env or .env file) first, or run with E2E_BACKEND=subscription.");
  process.exit(2);
}

const ext = resolve("extension");
mkdirSync(OUT, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), "forms-solver-"));
if (subscription) install({ dir: join(profile, "NativeMessagingHosts") }); // Chromium also reads host manifests from the profile dir
const context = await chromium.launchPersistentContext(profile, {
  channel: "chromium",
  headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  viewport: { width: 1100, height: 900 },
});

const failures = [];
const check = (ok, msg) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`);
  if (!ok) failures.push(msg);
};

try {
  const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  await sw.evaluate(
    (cfg) => chrome.storage.local.set(cfg),
    subscription ? { backend: "subscription", enabled: true } : { apiKey, backend: "api", enabled: true }
  );

  const page = await context.newPage();
  await page.goto(FORM_URL, { waitUntil: "networkidle" });
  const total = await page.locator("[role=listitem] [data-params]").count();
  console.log(`form loaded, ${total} questions; waiting for prefetch...`);

  // Wait until every question has a cached answer in the service worker.
  const started = Date.now();
  let cache = {};
  while (Date.now() - started < TIMEOUT_MS) {
    cache = await sw.evaluate(() => chrome.storage.session.get(null));
    if (Object.keys(cache).length >= total) break;
    await page.waitForTimeout(2000);
  }
  console.log(`prefetch: ${Object.keys(cache).length}/${total} answers after ${Math.round((Date.now() - started) / 1000)}s\n`);
  check(Object.keys(cache).length === total, "all questions answered");

  const byQid = Object.fromEntries(Object.entries(cache).map(([k, v]) => [k.split(":")[2], v]));

  for (const item of await page.locator("[role=listitem]:has([data-params])").all()) {
    const params = await item.locator("[data-params]").getAttribute("data-params");
    const [qid, title, , type] = JSON.parse("[" + params.replace(/^%\.@\./, ""))[0];
    const r = byQid[String(qid)];
    console.log(`── ${title}`);
    if (!r) {
      check(false, `no answer for "${title}"`);
      continue;
    }
    console.log(`   answer: ${JSON.stringify(r.answer)}`);
    console.log(`   kind=${r.kind} verified=${r.verified} searches=${r.searches} ${r.ms}ms model=${r.model}`);
    for (const s of r.sources.accepted) console.log(`   ✓ [${s.tier}] ${s.url}`);
    for (const s of r.sources.rejected) console.log(`   ✗ (${s.reason}) ${s.url}`);
    check(r.sources.accepted.every((s) => classifyUrl(s.url) !== "blocked"), `"${title}": no blocked sources`);

    if (type === 0 || type === 1) {
      const input = item.locator("input[type=text], textarea").first();
      await input.click();
      await page.waitForTimeout(400);
      const value = await input.inputValue();
      console.log(`   field after click: "${value}"`);
      check(value.length > 0 && value === r.answer.answer, `"${title}": click fills the field`);
    } else if (type === 2 || type === 4) {
      const role = type === 2 ? "radio" : "checkbox";
      for (const opt of await item.locator(`[role=${role}]`).all()) {
        await opt.hover();
        await page.waitForTimeout(150);
      }
      await page.mouse.move(0, 0);
      const checked = await item.locator(`[role=${role}][aria-checked=true]`).evaluateAll((els) =>
        els.map((e) => e.getAttribute("data-value") ?? e.getAttribute("data-answer-value"))
      );
      console.log(`   selected after hover: ${JSON.stringify(checked)}`);
      const expected = type === 2 ? [r.answer.choice] : r.answer.choices;
      check(
        JSON.stringify([...checked].sort()) === JSON.stringify([...expected].sort()),
        `"${title}": hover selects exactly the answer`
      );
    }
    console.log();
  }

  const shot = join(OUT, "e2e.png");
  await page.screenshot({ path: shot, fullPage: true });
  console.log(`screenshot: ${shot}`);
} finally {
  await context.close();
}

console.log(failures.length ? `\n${failures.length} check(s) failed` : "\nall checks passed");
process.exit(failures.length ? 1 : 0);
