const $ = (id) => document.getElementById(id);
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
  setHost("Sprawdzam…");
  let r;
  try {
    r = await chrome.runtime.sendMessage({ type: "host-status" });
  } catch {
    r = { ok: false, error: "no-host" };
  }
  if (r?.limitUntil) {
    const at = new Date(r.limitUntil).toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });
    setHost(`Limit subskrypcji wyczerpany, wznowienie ok. ${at}.`, "Do tego czasu pytania nie są wysyłane. Możesz przełączyć się na klucz API.");
  } else if (r?.ok && r.loggedIn) {
    setHost(`Połączono z Claude Code${r.subscriptionType ? ` (plan ${r.subscriptionType})` : ""}.`);
  } else if (r?.ok) {
    setHost("Claude Code nie jest zalogowany.", "Uruchom w terminalu: claude, a potem /login.");
  } else if (r?.error === "no-cli") {
    setHost("Nie znaleziono Claude Code.", "Zainstaluj Claude Code i zaloguj się (claude, /login), potem wklej w terminal:", true);
  } else if (r?.error === "no-host") {
    setHost("Brak lokalnego pomocnika.", "Wklej w terminal, a potem przeładuj rozszerzenie:", true);
  } else {
    setHost("Błąd pomocnika.", r?.message ?? "");
  }
}

$("backend").addEventListener("change", async (e) => {
  await chrome.storage.local.set({ backend: e.target.value });
  showBackend();
  status("Zapisano.");
});
$("apiKey").addEventListener("change", async (e) => {
  await chrome.storage.local.set({ apiKey: e.target.value.trim() });
  status("Zapisano klucz.");
});
for (const id of ["model", "effort"]) {
  $(id).addEventListener("change", async (e) => {
    await chrome.storage.local.set({ [id]: e.target.value });
    status("Zapisano.");
  });
}
$("customPrompt").addEventListener("change", async (e) => {
  await chrome.storage.local.set({ customPrompt: e.target.value.trim() });
  status("Zapisano instrukcje.");
});
$("enabled").addEventListener("change", async (e) => {
  await chrome.storage.local.set({ enabled: e.target.checked });
  status(e.target.checked ? "Włączony." : "Wyłączony.");
});
$("copyCmd").addEventListener("click", async () => {
  await navigator.clipboard.writeText(INSTALL_CMD);
  status("Skopiowano komendę.");
});
$("clear").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "clear-cache" });
  status("Cache wyczyszczony – odśwież formularz.");
});
