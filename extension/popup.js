const $ = (id) => document.getElementById(id);
const status = (text) => ($("status").textContent = text);

chrome.storage.local.get(["apiKey", "model", "effort", "enabled", "customPrompt"]).then((s) => {
  $("apiKey").value = s.apiKey ?? "";
  $("model").value = s.model ?? "claude-sonnet-5-5";
  $("effort").value = s.effort ?? "medium";
  $("customPrompt").value = s.customPrompt ?? "";
  $("enabled").checked = s.enabled ?? true;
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
$("clear").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "clear-cache" });
  status("Cache wyczyszczony – odśwież formularz.");
});
