const $ = (id) => document.getElementById(id);
const t = (key, ...subs) => chrome.i18n.getMessage(key, subs);
for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
for (const el of document.querySelectorAll("[data-i18n-placeholder]")) el.placeholder = t(el.dataset.i18nPlaceholder);
const status = (text) => ($("status").textContent = text);

chrome.storage.local.get(["effort", "enabled", "customPrompt", "fast"]).then((s) => {
  $("effort").value = s.effort ?? "medium";
  $("customPrompt").value = s.customPrompt ?? "";
  $("enabled").checked = s.enabled ?? true;
  $("fast").checked = s.fast ?? false;
});

// Providers and models come from the service worker. Models are what the provider's API says the key can use,
// or a built-in list until then.
const PROVIDER_LABEL = { api: "optApi", subscription: "optSubscription" }; // translated; other providers have a fixed name
const KEY_PLACEHOLDER = { api: "sk-ant-...", aistudio: "AIza..." };
let current = null; // the selected provider

const providerName = (p) => (PROVIDER_LABEL[p.id] ? t(PROVIDER_LABEL[p.id]) : p.label ?? p.id);
const accessPattern = (baseUrl) => `${new URL(baseUrl).protocol}//${new URL(baseUrl).hostname}/*`; // any port, as chrome.permissions wants

// The service worker answers with the providers and models. No answer (worker stopped, failed to start, or older than
// this popup) must not leave the popup blank without a word, so the problem is thrown here and shown by workerProblem.
// A worker that failed to start never answers at all, so the first request has a time limit (timeoutMs).
async function ask(message, timeoutMs = 0) {
  let reply = chrome.runtime.sendMessage(message);
  if (timeoutMs) {
    const silence = new Promise((_, reject) => setTimeout(() => reject(new Error("no answer from the background worker")), timeoutMs));
    reply = Promise.race([reply, silence]);
  }
  const r = await reply;
  if (!Array.isArray(r?.providers)) throw new Error(r === undefined ? "no reply from the background worker" : "unexpected reply from the background worker");
  return r;
}

// Shows (or, with null, clears) why the popup cannot work, and blocks the fields that need the worker so that a key
// typed or pasted now is not silently lost.
function workerProblem(err) {
  $("workerError").hidden = !err;
  if (err) $("workerError").textContent = t("workerUnreachable", String(err?.message ?? err));
  for (const id of ["backend", "apiKey", "model"]) $(id).disabled = Boolean(err);
}

// Shows what is stored at once, then asks the provider's API for the current models and shows those.
async function loadModels({ force = false } = {}) {
  try {
    render(await ask({ type: "get-models" }, 5000), true); // never waits for the network, so it is quick
  } catch (err) {
    current = null;
    return workerProblem(err);
  }
  workerProblem(null);
  if (!current.needsKey) return;
  try {
    render(await ask({ type: "refresh-models", force }), false);
  } catch (err) {
    // The stored list is already shown; only say why the live one is missing.
    $("modelsHint").hidden = false;
    $("modelsHint").textContent = t("modelsLoadFailed", String(err?.message ?? err));
  }
}
loadModels();

function render(r, first) {
  current = r.providers.find((p) => p.id === r.backend);
  $("backend").replaceChildren(...r.providers.map((p) => new Option(providerName(p), p.id)));
  $("backend").value = r.backend;
  $("model").replaceChildren(...r.models.map((m) => new Option(m.id === r.defaultModel ? t("modelWithDefault", m.label) : m.label, m.id)));
  $("model").value = r.model;
  const hint = $("modelsHint");
  hint.hidden = !current.needsKey || r.live;
  // "no-permission" is explained by the access button, so it only gets the general text.
  hint.textContent = r.error && r.error !== "no-permission" ? t("modelsLoadFailed", r.error) : t("modelsBuiltIn");
  if (first) {
    $("apiKey").value = r.key; // not on the second pass, so a key being typed is not overwritten
    showBackend();
  }
}

$("version").textContent = `v${chrome.runtime.getManifest().version}`;
let releaseUrl = "";
chrome.runtime
  .sendMessage({ type: "update-status", force: true })
  .then((r) => {
    if (!r?.ok || !r.available) return;
    releaseUrl = r.url;
    $("updateText").textContent = t("updateAvailable", r.latest, r.current);
    $("updateBox").hidden = false;
  })
  .catch(() => {});
$("openRelease").addEventListener("click", () => chrome.tabs.create({ url: releaseUrl }));

function showBackend() {
  const subscription = current.protocol === "claude-code";
  $("apiBox").hidden = subscription;
  $("hostBox").hidden = !subscription;
  $("effortBox").hidden = current.protocol === "openai"; // effort is a Claude setting
  if (subscription) checkHost();
  else showProvider(current);
}

// Key label, where the data goes, and the permission button for providers other than Anthropic.
async function showProvider(p) {
  $("apiKeyLabel").textContent = p.id === "api" ? t("apiKeyLabel") : t("apiKeyLabelFor", providerName(p));
  $("apiKey").placeholder = KEY_PLACEHOLDER[p.id] ?? "";
  const hint = $("providerHint");
  const button = $("allowAccess");
  hint.replaceChildren();
  hint.hidden = button.hidden = p.protocol !== "openai";
  if (p.protocol !== "openai") return;
  const host = new URL(p.baseUrl).host;
  for (const text of [t("dataGoesTo", host), t("noWebHint")]) hint.append(Object.assign(document.createElement("p"), { textContent: text }));
  button.textContent = t("allowAccess", host);
  const granted = await chrome.permissions.contains({ origins: [accessPattern(p.baseUrl)] });
  if (current === p) button.hidden = granted;
}

const INSTALL_CMD = "curl -fsSL https://raw.githubusercontent.com/ddxnl/claudiusz/main/scripts/install.sh | sh";

function setHost(text, hint = "", install = false, update = false) {
  $("hostStatus").textContent = text;
  $("hostHint").textContent = hint;
  $("installBox").hidden = !install;
  $("updateHost").hidden = !update;
  $("installCmd").value = INSTALL_CMD;
}

async function checkHost() {
  setHost(t("hostChecking"));
  let r;
  try {
    r = await chrome.runtime.sendMessage({ type: "host-status" });
  } catch {
    r = { ok: false, error: "no-host" };
  }
  if (r?.limitUntil) {
    const at = new Date(r.limitUntil).toLocaleTimeString(chrome.i18n.getUILanguage(), { hour: "2-digit", minute: "2-digit" });
    setHost(t("limitReached", at), t("limitHint"));
  } else if (r?.ok && r.loggedIn) {
    const connected = r.subscriptionType ? t("hostConnectedPlan", r.subscriptionType) : t("hostConnected");
    if (!r.outdated) setHost(connected);
    else if (r.canUpdate) setHost(connected, t("hostOutdated"), false, true);
    else setHost(connected, t("hostOutdatedManual"), true);
  } else if (r?.ok) {
    setHost(t("notLoggedIn"), t("notLoggedInHint"));
  } else if (r?.error === "no-cli") {
    setHost(t("noCli"), t("noCliHint"), true);
  } else if (r?.error === "no-host") {
    setHost(t("noHost"), t("noHostHint"), true);
  } else {
    setHost(t("hostError"), r?.message ?? "");
  }
}

$("backend").addEventListener("change", async (e) => {
  await chrome.storage.local.set({ backend: e.target.value });
  await loadModels(); // models and key depend on the answer source
  status(t("saved"));
});
$("apiKey").addEventListener("change", async (e) => {
  if (!current) return; // the worker did not answer; the error box says so
  // The service worker saves the key together with the address of the provider it was entered for.
  await chrome.runtime.sendMessage({ type: "set-key", provider: current.id, key: e.target.value });
  status(t("savedKey"));
  await loadModels({ force: true }); // a new key may give access to other models
});
$("allowAccess").addEventListener("click", async () => {
  if (!current) return;
  await chrome.permissions.request({ origins: [accessPattern(current.baseUrl)] }); // must run straight from the click
  await showProvider(current);
  await loadModels({ force: true }); // with access the model list can be loaded
});
$("model").addEventListener("change", async (e) => {
  if (!current) return;
  const { models = {} } = await chrome.storage.local.get("models"); // one choice per provider
  await chrome.storage.local.set({ models: { ...models, [current.id]: e.target.value } });
  status(t("saved"));
});
$("effort").addEventListener("change", async (e) => {
  await chrome.storage.local.set({ effort: e.target.value });
  status(t("saved"));
});
$("customPrompt").addEventListener("change", async (e) => {
  await chrome.storage.local.set({ customPrompt: e.target.value.trim() });
  status(t("savedInstructions"));
});
$("enabled").addEventListener("change", async (e) => {
  await chrome.storage.local.set({ enabled: e.target.checked });
  status(t(e.target.checked ? "statusEnabled" : "statusDisabled"));
});
$("fast").addEventListener("change", async (e) => {
  await chrome.storage.local.set({ fast: e.target.checked });
  status(t("saved"));
});
$("updateHost").addEventListener("click", async () => {
  $("updateHost").disabled = true;
  status(t("hostUpdating"));
  let r;
  try {
    r = await chrome.runtime.sendMessage({ type: "host-update" });
  } catch (err) {
    r = { ok: false, message: String(err?.message ?? err) };
  }
  $("updateHost").disabled = false;
  status(r?.ok ? t("hostUpdated") : `${t("hostUpdateFailed")} ${r?.message ?? ""}`);
  if (r?.ok) setTimeout(checkHost, 500); // the old helper exits once idle; the next call starts the new one
});
$("copyCmd").addEventListener("click", async () => {
  await navigator.clipboard.writeText(INSTALL_CMD);
  status(t("commandCopied"));
});
$("clear").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "clear-cache" });
  status(t("cacheCleared"));
});
