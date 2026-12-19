// One tab return fires both visibilitychange and focus.
const TAB_RETURN_MS = 1_000;

/**
 * Calls `refresh` once when the page becomes visible or the window regains
 * focus. Returns a function that removes the listeners.
 */
export function onTabReturn(refresh: () => void): () => void {
  // A time window rather than an in-flight flag, so a hung read never blocks a later return.
  let refreshedAt = -Infinity;
  const listener = () => {
    if (document.visibilityState !== "visible" || performance.now() - refreshedAt < TAB_RETURN_MS) return;
    refreshedAt = performance.now();
    refresh();
  };
  document.addEventListener("visibilitychange", listener);
  window.addEventListener("focus", listener);
  return () => {
    document.removeEventListener("visibilitychange", listener);
    window.removeEventListener("focus", listener);
  };
}
