// Error for a failed HTTP call, with the status and the message the server gave (Anthropic, OpenAI and Google all
// use { error: { message } }; Google sometimes wraps it in an array).
export function httpError(status, bodyText) {
  let detail = "";
  try {
    const e = JSON.parse(bodyText);
    detail = (Array.isArray(e) ? e[0] : e)?.error?.message ?? "";
  } catch {}
  return Object.assign(new Error(`HTTP ${status}${detail ? `: ${String(detail).slice(0, 200)}` : ""}`), { status });
}
