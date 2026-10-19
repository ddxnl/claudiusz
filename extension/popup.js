const $ = (id) => document.getElementById(id);
const t = (key, ...subs) => chrome.i18n.getMessage(key, subs);
for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
for (const el of document.querySelectorAll("[data-i18n-placeholder]")) el.placeholder = t(el.dataset.i18nPlaceholder);
const status = (text) => ($("status").textContent = text);

chrome.storage.local.get(["apiKey", "model", "effort", "enabled", "customPrompt", "backend"]).then((s) => {
  $("backend").value = s.backend === "subscription" ? "subscription" : "api";
  showBackend();
  $("apiKey").value = s.apiKey ?? "";
  $("model").value = s.model ?? "claude-sonnet-5-5";
  $("effort").value = s.effort ?? "medium";
  $("customPrompt").value = s.customPrompt ?? "";
  $("enabled").checked = s.enabled ?? true;
});

function showBackend() {
  const subscription = $("backend").value === "subscription";
  $("apiBox").hidden = subscription;
  $("hostBox").hidden = !subscription;
  if (subscription) checkHost();
}

const INSTALL_CMD = "curl -fsSL https://raw.githubusercontent.com/DanielSzewczuk/claudiusz/main/scripts/install.sh | sh";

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
  showBackend();
  status(t("saved"));
});
$("apiKey").addEventListener("change", async (e) => {
  await chrome.storage.local.set({ apiKey: e.target.value.trim() });
  status(t("savedKey"));
});
for (const id of ["model", "effort"]) {
  $(id).addEventListener("change", async (e) => {
    await chrome.storage.local.set({ [id]: e.target.value });
    status(t("saved"));
  });
}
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
