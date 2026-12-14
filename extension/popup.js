const $ = (id) => document.getElementById(id);
const t = (key, ...subs) => chrome.i18n.getMessage(key, subs);
for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
for (const el of document.querySelectorAll("[data-i18n-placeholder]")) el.placeholder = t(el.dataset.i18nPlaceholder);
const status = (text) => ($("status").textContent = text);

chrome.storage.local.get(["effort", "enabled", "customPrompt"]).then((s) => {
  $("effort").value = s.effort ?? "medium";
  $("customPrompt").value = s.customPrompt ?? "";
  $("enabled").checked = s.enabled ?? true;
});

// Answer sources and models come from the service worker: the list refreshed at browser start, or the bundled one.
const PROVIDER_LABEL = { api: "optApi", subscription: "optSubscription" }; // translated; other providers use the name from the list
const KEY_PLACEHOLDER = { api: "sk-ant-...", aistudio: "AIza..." };
let current = null; // the selected provider

const providerName = (p) => (PROVIDER_LABEL[p.id] ? t(PROVIDER_LABEL[p.id]) : p.label ?? p.id);
const accessPattern = (baseUrl) => `${new URL(baseUrl).protocol}//${new URL(baseUrl).hostname}/*`; // any port, as chrome.permissions wants

async function loadModels() {
  const r = await chrome.runtime.sendMessage({ type: "get-models" });
  $("backend").replaceChildren(...r.providers.map((p) => new Option(providerName(p), p.id)));
  $("backend").value = r.backend;
  current = r.providers.find((p) => p.id === r.backend);
  $("model").replaceChildren(...current.models.map((m) => new Option(m.default ? t("modelWithDefault", m.label) : m.label, m.id)));
  $("model").value = r.model;
  $("apiKey").value = r.key;
  showBackend();
}
loadModels();

function showBackend() {
  const subscription = current.protocol === "claude-code";
  $("apiBox").hidden = subscription;
  $("hostBox").hidden = !subscription;
  showEffort();
  if (subscription) checkHost();
  else showProvider(current);
}

// Only Claude and models marked "reasoning" in the list use the effort setting.
function showEffort() {
  const model = current.models.find((m) => m.id === $("model").value);
  $("effortBox").hidden = current.protocol === "openai" && model?.reasoning !== true;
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

function setHost(text, hint = "", install = false) {
  $("hostStatus").textContent = text;
  $("hostHint").textContent = hint;
  $("installBox").hidden = !install;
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
    setHost(r.subscriptionType ? t("hostConnectedPlan", r.subscriptionType) : t("hostConnected"));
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
  // The service worker saves the key together with the address of the provider it was entered for.
  await chrome.runtime.sendMessage({ type: "set-key", provider: current.id, key: e.target.value });
  status(t("savedKey"));
});
$("allowAccess").addEventListener("click", async () => {
  await chrome.permissions.request({ origins: [accessPattern(current.baseUrl)] }); // must run straight from the click
  await showProvider(current);
});
$("model").addEventListener("change", async (e) => {
  const { models = {} } = await chrome.storage.local.get("models"); // one choice per provider
  await chrome.storage.local.set({ models: { ...models, [current.id]: e.target.value } });
  showEffort();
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
$("copyCmd").addEventListener("click", async () => {
  await navigator.clipboard.writeText(INSTALL_CMD);
  status(t("commandCopied"));
});
$("clear").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "clear-cache" });
  status(t("cacheCleared"));
});
