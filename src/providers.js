// The answer sources the extension supports. Addresses are fixed here, in the code.
// protocol: anthropic (Anthropic API) | claude-code (local Claude Code CLI) | openai (Chat Completions API).
// No Chrome or Node APIs, so the service worker, the native host and the tests share it.

export const PROVIDERS = [
  { id: "api", protocol: "anthropic", label: null, baseUrl: null, needsKey: true },
  { id: "subscription", protocol: "claude-code", label: null, baseUrl: null, needsKey: false },
  // Google AI Studio: the Gemini API through its OpenAI-compatible endpoint, with a key created in AI Studio.
  { id: "aistudio", protocol: "openai", label: "Google AI Studio", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", needsKey: true },
];

/** Provider to use: the stored choice if it still exists, else the first one. */
export function pickProvider(stored) {
  return PROVIDERS.find((p) => p.id === stored) ?? PROVIDERS[0];
}

// No leading dash: the id is passed to `claude --model <id>` and sent in a JSON body. "/", ":" and "@" cover ids
// such as "models/x" or "name:tag".
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,95}$/;

export function isModelId(value) {
  return typeof value === "string" && MODEL_ID.test(value);
}

/** Match pattern for chrome.permissions: scheme and host, any port. */
export function originPattern(baseUrl) {
  const u = new URL(baseUrl);
  return `${u.protocol}//${u.hostname}/*`;
}
