const $ = (id) => document.getElementById(id);
const t = (key, ...subs) => chrome.i18n.getMessage(key, subs);
for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
for (const el of document.querySelectorAll("[data-i18n-placeholder]")) el.placeholder = t(el.dataset.i18nPlaceholder);
const status = (text) => ($("status").textContent = text);

chrome.storage.local.get(["apiKey", "model", "effort", "enabled", "customPrompt", "backend", "fast"]).then((s) => {
  $("backend").value = s.backend === "subscription" ? "subscription" : "api";
  showBackend();
  $("apiKey").value = s.apiKey ?? "";
  $("model").value = s.model ?? "claude-sonnet-5-5";
  $("effort").value = s.effort ?? "medium";
  $("customPrompt").value = s.customPrompt ?? "";
  $("enabled").checked = s.enabled ?? true;
  $("fast").checked = s.fast ?? false;
});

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
  const subscription = $("backend").value === "subscription";
  $("apiBox").hidden = subscription;
  $("hostBox").hidden = !subscription;
  if (subscription) checkHost();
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
