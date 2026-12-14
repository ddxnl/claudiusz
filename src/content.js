// Runs on Google Forms pages. No visible UI: answers are prefetched, then
// focusing a text field types the answer and hovering a correct option selects it.
import { parseForm, optionValue, normalize, OTHER_VALUE, OTHER_CHOICE } from "./parse.js";

const formId = location.pathname.match(/\/forms\/d\/(?:e\/)?([^/]+)/)?.[1] ?? location.pathname;

const questions = new Map(); // qid -> question
const answers = new Map(); // qid -> answer object from submit_answer
const holderQid = new WeakMap(); // [data-params] question element -> qid
const requested = new Set();
const pressed = new WeakSet(); // options we already clicked: never click twice (no toggling back, no overriding the user)
const failed = new Set();
let form = { title: "", description: "", url: location.href };
let enabled = true;
let hovered = null;
let focusedInput = null;

const TEXT_KINDS = new Set(["text", "paragraph", "date", "time"]);

// ---------- prefetch ----------

// ---------- dev console ----------
// One line per load always (shows which version runs); with "Tryb dev" on, every step is printed in this page's console.

const LOG_STYLE = "color:#7a5af8;font-weight:bold";
const log = (...args) => console.log("%c[forms-solver]", LOG_STYLE, ...args);
let debug = false;

log(`v${chrome.runtime.getManifest().version} załadowany`, window === window.top ? "(strona)" : "(iframe)", location.href);

function printEvent(qid, ev, data) {
  const title = questions.get(qid)?.title ?? data?.title ?? "";
  const label = `${qid === "page" ? "strona" : `#${qid} ${title}`.trim()} · ${ev}`;
  if (ev === "prompt") {
    console.groupCollapsed("%c[forms-solver]", LOG_STYLE, label);
    console.log("system:\n" + data.system);
    for (const block of data.content) console.log(block.type === "text" ? block.text : block);
    console.groupEnd();
  } else {
    log(label, data && Object.keys(data).length ? data : "");
  }
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "trace-log" && debug) printEvent(msg.qid, msg.ev, msg.data);
});
chrome.storage.local.get("debug").then((s) => (debug = s.debug ?? false));

let lastScanLog = "";
function traceScan(state) {
  const sig = JSON.stringify(state);
  if (sig === lastScanLog) return;
  lastScanLog = sig;
  trace("page", "scan", { ...state, frame: window === window.top ? "top" : "iframe", url: location.href });
}

// Writes to this page's console and, so the dev page has it too, to the service worker (which drops it unless "debug" is on).
const trace = (qid, ev, data = {}) => {
  if (debug) printEvent(qid, ev, data);
  chrome.runtime.sendMessage({ type: "trace", qid, ev, data }).catch(() => {});
};

async function request(qid) {
  if (requested.has(qid)) return;
  requested.add(qid);
  trace(qid, "detected", { title: questions.get(qid)?.title, kind: questions.get(qid)?.kind });
  let res = null;
  try {
    res = await chrome.runtime.sendMessage({ type: "solve", formId, form, question: questions.get(qid) });
  } catch {}
  if (!res?.ok) {
    failed.add(qid); // retried when settings change
    trace(qid, "page-failed", { error: res?.error ?? "no response from the service worker" });
    return;
  }
  trace(qid, "page-answered", {});
  answers.set(qid, res.result.answer);
  onAnswer(qid);
}

function scan() {
  if (!enabled) {
    traceScan({ enabled: false, found: 0 });
    return;
  }
  const parsed = parseForm(document);
  traceScan({ enabled: true, found: parsed.questions.length });
  form = { title: parsed.title, description: parsed.description, url: location.href };
  for (const { holder, question } of parsed.questions) {
    holderQid.set(holder, question.qid);
    if (!questions.has(question.qid)) questions.set(question.qid, question);
    request(question.qid);
  }
}

let scanTimer = 0;
new MutationObserver((records) => {
  const added = records.some((r) =>
    [...r.addedNodes].some((n) => n instanceof Element && (n.matches("[data-params]") || n.querySelector("[data-params]")))
  );
  if (!added) return;
  clearTimeout(scanTimer);
  scanTimer = setTimeout(scan, 300);
}).observe(document.documentElement, { childList: true, subtree: true });

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if ("enabled" in changes) enabled = changes.enabled.newValue ?? true;
  if ("debug" in changes) {
    debug = changes.debug.newValue ?? false;
    log(debug ? "tryb dev włączony: zdarzenia pojawią się tutaj" : "tryb dev wyłączony");
  }
  if (enabled && (changes.apiKey || changes.backend || changes.model || changes.effort || changes.fast || changes.enabled)) {
    for (const qid of failed) requested.delete(qid);
    failed.clear();
    scan();
  }
});

chrome.storage.local.get("enabled").then(({ enabled: e }) => {
  enabled = e ?? true;
  scan();
});

// ---------- helpers ----------

function holderOf(el) {
  return el.closest("[data-params]");
}

function qidOf(el) {
  const holder = holderOf(el);
  return holder ? holderQid.get(holder) : undefined;
}

function setNativeValue(el, value) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function typeInto(el, text) {
  if (!text) return;
  el.focus();
  // insertText fires real input events, which Google Forms listens to.
  if (!document.execCommand("insertText", false, text) || el.value !== text) setNativeValue(el, text);
}

function rowLabel(el) {
  return el.closest("[role=radiogroup][aria-label],[role=group][aria-label]")?.getAttribute("aria-label") ?? "";
}

function matches(qid, el) {
  const a = answers.get(qid);
  const q = questions.get(qid);
  if (!a || !q) return false;
  const v = optionValue(el);
  const isOther = v === OTHER_VALUE;
  switch (q.kind) {
    case "choice":
    case "dropdown":
    case "scale":
      return isOther ? a.choice === OTHER_CHOICE : normalize(v) === normalize(a.choice);
    case "checkbox":
      return isOther ? a.choices.includes(OTHER_CHOICE) : a.choices.some((c) => normalize(c) === normalize(v));
    case "grid":
    case "checkgrid": {
      const row = a.rows.find((r) => normalize(r.row) === normalize(rowLabel(el)));
      return !!row && row.columns.some((c) => normalize(c) === normalize(v));
    }
  }
  return false;
}

// ---------- choice questions: hover selects the correct option ----------

function optionFromTarget(t) {
  if (!(t instanceof Element)) return null;
  const direct = t.closest("[role=radio],[role=checkbox],[role=option]");
  if (direct) return direct;
  return t.closest("label")?.querySelector("[role=radio],[role=checkbox]") ?? null;
}

function press(el) {
  const opts = { bubbles: true, cancelable: true, view: window };
  el.dispatchEvent(new MouseEvent("mousedown", opts));
  el.dispatchEvent(new MouseEvent("mouseup", opts));
  el.click();
}

function fillOther(el, qid) {
  const text = answers.get(qid)?.other_text;
  const input = holderOf(el)?.querySelector("input[type=text]");
  if (input && !input.value && text) typeInto(input, text);
}

function trySelect(el) {
  const qid = qidOf(el);
  if (qid === undefined || pressed.has(el) || !matches(qid, el)) return;
  if (el.getAttribute("role") === "option") {
    pressed.add(el);
    if (el.getAttribute("aria-selected") !== "true") press(el);
    return;
  }
  if (el.getAttribute("aria-checked") === "true") return; // never uncheck
  pressed.add(el);
  el.click();
  if (optionValue(el) === OTHER_VALUE) fillOther(el, qid);
}

document.addEventListener(
  "mouseover",
  (e) => {
    if (!enabled) return;
    hovered = optionFromTarget(e.target);
    if (hovered) trySelect(hovered);
  },
  true
);

// ---------- text / date / time: focusing the field types the answer ----------

function fieldByLabel(item, re) {
  return [...item.querySelectorAll("input")].find((i) => re.test(i.getAttribute("aria-label") ?? ""));
}

function fillDate(item, date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date ?? "");
  if (!m) return;
  const native = item.querySelector("input[type=date]");
  if (native) {
    if (!native.value) setNativeValue(native, m[0]);
    return;
  }
  const parts = [
    [/dzie|day/i, m[3]],
    [/miesi|month/i, m[2]],
    [/rok|year/i, m[1]],
  ];
  for (const [re, val] of parts) {
    const input = fieldByLabel(item, re);
    if (input && !input.value) setNativeValue(input, val);
  }
}

function fillTime(item, time) {
  const m = /^(\d{1,2}):(\d{2})/.exec(time ?? "");
  if (!m) return;
  const native = item.querySelector("input[type=time]");
  if (native) {
    if (!native.value) setNativeValue(native, `${m[1].padStart(2, "0")}:${m[2]}`);
    return;
  }
  const hour = fieldByLabel(item, /godz|hour/i);
  const minute = fieldByLabel(item, /minut/i);
  if (hour && !hour.value) setNativeValue(hour, m[1]);
  if (minute && !minute.value) setNativeValue(minute, m[2]);
}

function fillInput(el, qid) {
  const a = answers.get(qid);
  const q = questions.get(qid);
  if (!a || !q || document.activeElement !== el) return;
  const item = holderOf(el);
  if (q.kind === "text" || q.kind === "paragraph") {
    if (!el.value) typeInto(el, a.answer);
  } else if (q.kind === "date") {
    fillDate(item, a.date);
  } else if (q.kind === "time") {
    fillTime(item, a.time);
  }
}

document.addEventListener(
  "focusin",
  (e) => {
    if (!enabled) return;
    const el = e.target;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
    const qid = qidOf(el);
    if (qid === undefined || !TEXT_KINDS.has(questions.get(qid)?.kind)) return;
    focusedInput = { el, qid };
    setTimeout(() => fillInput(el, qid), 0);
  },
  true
);

document.addEventListener(
  "focusout",
  (e) => {
    if (focusedInput?.el === e.target) focusedInput = null;
  },
  true
);

// An answer arrived while the user was already hovering / focused on that question.
function onAnswer(qid) {
  if (hovered?.isConnected && hovered.matches(":hover") && qidOf(hovered) === qid) trySelect(hovered);
  if (focusedInput?.qid === qid) fillInput(focusedInput.el, qid);
}
