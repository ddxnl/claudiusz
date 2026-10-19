// Dev page: groups the trace written by the service worker per question and shows what was sent and received.
const KEY = "dev:trace";
const $ = (id) => document.getElementById(id);
let events = [];
const opened = new Set(); // <details> the user opened, kept across live re-renders

const fmtTime = (ms) => new Date(ms).toLocaleTimeString("pl-PL");
const fmtDur = (ms) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

/** Reduces one question's events to a state shown as a badge. */
function summarize(list) {
  if (list[0].qid === "page") {
    const scan = list.findLast((e) => e.ev === "scan");
    const state = !scan.enabled ? ["rejected", "rozszerzenie wyłączone na stronie"] : scan.found ? ["done", `znaleziono pytań: ${scan.found}`] : ["failed", "nie znaleziono żadnych pytań"];
    return { title: `Strona formularza (${scan.frame})`, state, dur: "", backend: "", problem: state[0] !== "done" };
  }
  const last = list[list.length - 1];
  const find = (ev) => list.findLast((e) => e.ev === ev);
  const title = (find("received") ?? find("detected"))?.title ?? "(bez tytułu)";
  const result = find("result");
  const failed = find("failed");
  const rejected = find("rejected");
  let state = ["waiting", "czeka"];
  if (result) state = result.verified ? ["done", "gotowe"] : ["unverified", "niezweryfikowane"];
  else if (failed) state = ["failed", `błąd: ${failed.code ?? failed.message.slice(0, 40)}`];
  else if (rejected) state = ["rejected", `odrzucone: ${rejected.reason}`];
  else if (find("page-failed") && !find("received")) state = ["failed", `strona: ${find("page-failed").error}`];
  else if (list.some((e) => e.ev === "started")) state = ["running", "w toku"];
  else if (list.some((e) => e.ev === "queued")) state = ["waiting", "w kolejce"];
  else if (!find("received") && find("detected")) state = ["failed", "wykryte, ale nie wysłane do tła"];
  const received = find("received");
  const dur = result ? fmtDur(result.ms) : last ? fmtDur(Date.now() - list[0].t) : "";
  return { title, state, dur, backend: received ? `${received.backend}/${received.model}` : "", problem: state[0] === "failed" || state[0] === "unverified" || state[0] === "rejected" };
}

function eventRow(q, e, i) {
  const { t, qid, ev, ...rest } = e;
  const d = document.createElement("details");
  d.className = "ev";
  const id = `${q}:${i}:${ev}`;
  d.open = opened.has(id);
  d.addEventListener("toggle", () => (d.open ? opened.add(id) : opened.delete(id)));
  const s = document.createElement("summary");
  const time = document.createElement("span");
  time.className = "t";
  time.textContent = fmtTime(t);
  const name = document.createElement("strong");
  name.textContent = ev + (rest.round ? ` #${rest.round}` : "");
  const brief = document.createElement("span");
  brief.className = "meta";
  brief.textContent = [rest.ms != null && fmtDur(rest.ms), rest.waitedMs != null && `czekało ${fmtDur(rest.waitedMs)}`, rest.searches != null && `${rest.searches} wyszuk.`, rest.code, rest.reason].filter(Boolean).join(" · ");
  s.append(time, name, brief);
  const pre = document.createElement("pre");
  pre.textContent = JSON.stringify(rest, null, 2);
  d.append(s, pre);
  return d;
}

function render() {
  const onlyProblems = $("onlyProblems").checked;
  const groups = new Map();
  for (const e of events) {
    if (!groups.has(e.qid)) groups.set(e.qid, []);
    groups.get(e.qid).push(e);
  }
  const list = $("list");
  list.replaceChildren();
  let shown = 0;
  for (const [qid, evs] of [...groups].reverse()) {
    const sum = summarize(evs);
    if (onlyProblems && !sum.problem) continue;
    shown++;
    const q = document.createElement("details");
    q.className = "q";
    q.open = opened.has(`q:${qid}`);
    q.addEventListener("toggle", () => (q.open ? opened.add(`q:${qid}`) : opened.delete(`q:${qid}`)));
    const head = document.createElement("summary");
    const badge = document.createElement("span");
    badge.className = `badge ${sum.state[0]}`;
    badge.textContent = sum.state[1];
    const title = document.createElement("span");
    title.className = "title";
    title.textContent = sum.title;
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent = [sum.backend, sum.dur].filter(Boolean).join(" · ");
    head.append(badge, title, meta);
    const body = document.createElement("div");
    body.className = "events";
    evs.forEach((e, i) => body.append(eventRow(qid, e, i)));
    q.append(head, body);
    list.append(q);
  }
  if (!shown) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = events.length ? "Brak pytań z problemami." : "Brak zdarzeń. Po przeładowaniu rozszerzenia odśwież też kartę formularza (F5), bo stary skrypt na stronie przestaje działać.";
    list.append(empty);
  }
  $("hint").textContent = `${groups.size} pytań, ${events.length} zdarzeń`;
}

const yesNo = (v) => (v ? "tak" : "nie");

async function renderSettings() {
  const s = await chrome.storage.local.get(["debug", "enabled", "backend", "apiKey", "model"]);
  $("debug").checked = s.debug ?? false;
  const box = $("settings");
  box.replaceChildren();
  const parts = [
    ["tryb dev", yesNo(s.debug ?? false)],
    ["rozszerzenie włączone", yesNo(s.enabled ?? true)],
    ["źródło", s.backend === "subscription" ? "subskrypcja" : `klucz API (${s.apiKey ? "jest" : "brak klucza"})`],
    ["model", s.model ?? "domyślny"],
  ];
  parts.forEach(([k, v], i) => {
    if (i) box.append(" | ");
    const b = document.createElement("b");
    b.textContent = v;
    box.append(`${k}: `, b);
  });
  if (!s.debug) box.append(" (włącz tryb dev u góry, zdarzenia zapisują się dopiero wtedy)");
}

async function load() {
  events = (await chrome.storage.local.get(KEY))[KEY] ?? [];
  render();
  renderSettings();
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local") renderSettings();
  if (area === "local" && changes[KEY]) {
    events = changes[KEY].newValue ?? [];
    render();
  }
});
$("onlyProblems").addEventListener("change", render);
$("debug").addEventListener("change", (e) => chrome.storage.local.set({ debug: e.target.checked }));
$("clear").addEventListener("click", async () => {
  await chrome.storage.local.remove(KEY);
  opened.clear();
});
$("copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText(JSON.stringify(events, null, 2));
  $("hint").textContent = "Skopiowano.";
});
setInterval(() => events.length && render(), 5000); // keeps the running timers fresh
load();
