// Version of the native host (host/ plus the src/ files it imports). Bump it whenever the host side changes,
// so the extension can tell that an installed helper is out of date and offer an update.
// 1: first release (no version in status). 2: --safe-mode, 4 parallel runs, self-update.
// 3: updates come from the latest GitHub release instead of the main branch.
export const HOST_VERSION = 3;

/** "outdated" when the helper reports an older version (or none), else "ok". */
export function hostVersionState(reported, expected = HOST_VERSION) {
  return typeof reported === "number" && reported >= expected ? "ok" : "outdated";
}
