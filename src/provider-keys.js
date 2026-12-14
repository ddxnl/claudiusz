// API keys per provider. The Anthropic key stays in the old apiKey field; the others are kept by provider id.

/** A stored entry is a string; an object with a key is how an earlier version saved it. */
const keyOf = (entry) => (typeof entry === "string" ? entry : typeof entry?.key === "string" ? entry.key : "");

/** @param stored { apiKey?: string, providerKeys?: {[id]: string} } as read from chrome.storage.local */
export function keyFor(stored, provider) {
  return provider.id === "api" ? (stored.apiKey ?? "") : keyOf(stored.providerKeys?.[provider.id]);
}

/** The storage patch that saves (or, for an empty key, removes) a provider's key. */
export function keyPatch(stored, provider, key) {
  const clean = String(key ?? "").trim();
  if (provider.id === "api") return { apiKey: clean };
  const providerKeys = { ...stored.providerKeys };
  if (clean) providerKeys[provider.id] = clean;
  else delete providerKeys[provider.id];
  return { providerKeys };
}
