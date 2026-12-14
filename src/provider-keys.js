// API keys per provider. A key is stored together with the origin it was entered for, and it is only used while the
// provider still points at that origin. If the server list moves a provider to another address, the key stays unused
// until the user enters it again, so a changed list cannot send an old key somewhere new.
import { originOf } from "./remote-config.js";

const originFor = (provider) => (provider.baseUrl ? originOf(provider.baseUrl) : null);

/**
 * @param stored { apiKey?: string, providerKeys?: {[id]: {key, origin}} } as read from chrome.storage.local
 * @returns {{ key: string, changed: boolean }} changed = a key exists but was saved for another address
 */
export function keyFor(stored, provider) {
  if (provider.id === "api") return { key: stored.apiKey ?? "", changed: false }; // fixed address, kept in the old field
  const entry = stored.providerKeys?.[provider.id];
  if (!entry?.key) return { key: "", changed: false };
  if (entry.origin !== originFor(provider)) return { key: "", changed: true };
  return { key: entry.key, changed: false };
}

/** The storage patch that saves (or, for an empty key, removes) a provider's key. */
export function keyPatch(stored, provider, key) {
  const clean = String(key ?? "").trim();
  if (provider.id === "api") return { apiKey: clean };
  const providerKeys = { ...stored.providerKeys };
  if (clean) providerKeys[provider.id] = { key: clean, origin: originFor(provider) };
  else delete providerKeys[provider.id];
  return { providerKeys };
}
