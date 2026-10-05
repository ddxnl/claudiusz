// Parses the saved test form in a real (headless) Chromium DOM, with all network blocked.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { chromium } from "playwright";
import { questionFromParams } from "../src/parse.js";
import { buildAnswerTool } from "../src/solver.js";

const html = readFileSync(new URL("./fixtures/form.html", import.meta.url), "utf8");
let browser, parsed;

before(async () => {
  const bundle = await build({
    entryPoints: ["src/parse.js"],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "FormsParse",
  });
  browser = await chromium.launch({ channel: "chromium" }); // full Chromium in new headless mode
  const page = await browser.newPage();
  await page.route("**/*", (route) => route.abort());
  await page.setContent(html, { waitUntil: "domcontentloaded" });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  parsed = await page.evaluate(() => {
    const f = FormsParse.parseForm(document);
    return { title: f.title, description: f.description, questions: f.questions.map((x) => x.question) };
  });
});

after(() => browser?.close());

test("finds all 5 questions with the right kinds", () => {
  assert.equal(parsed.title, "Quiz");
  assert.deepEqual(
    parsed.questions.map((q) => [q.title, q.kind]),
    [
      ["Kiedy mamy w Polsce dzień niepodległości", "text"],
      ["Kto jest autorem tego obrazka", "text"],
      ["Które formy edukacji są edukacją średnią?", "checkbox"],
      ["Kto jest liderem Koła IoT INFOTECH", "choice"],
      ["Rozwiąż podane zadanie", "text"],
    ]
  );
});

test("reads options", () => {
  const byTitle = Object.fromEntries(parsed.questions.map((q) => [q.title, q]));
  assert.deepEqual(byTitle["Które formy edukacji są edukacją średnią?"].options, ["Technikum", "Liceum", "Zawodówka", "Podstawówka"]);
  assert.deepEqual(byTitle["Kto jest liderem Koła IoT INFOTECH"].options, ["Daniel Szewczuk", "Jakub Siedlecki", "Maksymilian Bielecki"]);
});

test("assigns question images to the right questions", () => {
  const withImages = parsed.questions.filter((q) => q.images.length).map((q) => q.title);
  assert.deepEqual(withImages, ["Kto jest autorem tego obrazka", "Rozwiąż podane zadanie"]);
  for (const q of parsed.questions) {
    for (const img of q.images) {
      assert.match(img.url, /^https:\/\/docs\.google\.com\/forms-images-rt\//);
      assert.equal(img.option, null);
    }
  }
});

test("pure parser handles other option, scale and grid", () => {
  const radio = questionFromParams([1, "Q", null, 2, [[11, [["A"], ["B"], ["", null, null, null, true]], 1]]]);
  assert.deepEqual(radio.options, ["A", "B"]);
  assert.equal(radio.hasOther, true);

  const scale = questionFromParams([2, "Rate", null, 5, [[12, [["1"], ["2"], ["3"]], 1, ["bad", "good"]]]]);
  assert.equal(scale.kind, "scale");
  assert.deepEqual(scale.scale, { low: "bad", high: "good" });

  const grid = questionFromParams([3, "Grid", null, 7, [[13, [["c1"], ["c2"]], 1, ["r1"]], [14, [["c1"], ["c2"]], 1, ["r2"]]]]);
  assert.deepEqual(grid.rows, ["r1", "r2"]);
  assert.deepEqual(grid.columns, ["c1", "c2"]);

  assert.equal(questionFromParams([4, "Section", null, 8, []]), null);
});

test("answer tool schema only allows the real options", () => {
  const q = parsed.questions.find((x) => x.kind === "checkbox");
  const tool = buildAnswerTool(q);
  assert.equal(tool.strict, true);
  assert.deepEqual(tool.input_schema.properties.choices.items.enum, q.options);
  assert.deepEqual(tool.input_schema.required.sort(), ["choices", "kind", "other_text", "sources"]);
});
