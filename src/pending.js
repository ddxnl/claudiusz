// Counts, per browser tab, the answers that are still being prepared, so the toolbar icon can show it
// (the form page itself stays free of UI).

/** @param {(tabId: number, count: number) => void} onChange called with the new count whenever it changes */
export function createPendingTracker(onChange) {
  const counts = new Map(); // tabId -> answers still being prepared

  function bump(tabId, by) {
    const next = Math.max((counts.get(tabId) ?? 0) + by, 0);
    if (next) counts.set(tabId, next);
    else counts.delete(tabId);
    onChange(tabId, next);
  }

  return {
    count: (tabId) => counts.get(tabId) ?? 0,
    /** Counts the tab as waiting until `promise` settles, then passes its outcome on unchanged. Without a tab id it does nothing. */
    track(tabId, promise) {
      if (tabId == null) return promise;
      bump(tabId, 1);
      return promise.finally(() => bump(tabId, -1));
    },
  };
}
