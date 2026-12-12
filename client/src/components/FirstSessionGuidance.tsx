"use client";
import { useCallback, useSyncExternalStore } from "react";

const changed = "duodoro:first-session-guidance";
const fallback = new Set<string>();
// A neutral first frame avoids reading browser storage during SSR/hydration.
const serverSnapshot = () => true;

export default function FirstSessionGuidance({ userId, room = false }: { userId: string; room?: boolean }) {
  const key = `duodoro:first-session-guidance:${userId}${room ? ":room" : ""}`;
  const subscribe = useCallback((notify: () => void) => {
    const storage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) { fallback.delete(key); notify(); }
    };
    window.addEventListener("storage", storage);
    window.addEventListener(changed, notify);
    return () => { window.removeEventListener("storage", storage); window.removeEventListener(changed, notify); };
  }, [key]);
  const read = useCallback(() => {
    if (fallback.has(key)) return true;
    try { return localStorage.getItem(key) === "1"; } catch { return false; }
  }, [key]);
  const dismissed = useSyncExternalStore(subscribe, read, serverSnapshot);
  function dismiss() {
    try { localStorage.setItem(key, "1"); } catch { fallback.add(key); }
    window.dispatchEvent(new Event(changed));
  }
  if (dismissed) return null;
  return <aside aria-label={room ? "Room setup guidance" : "First-session guidance"} className="w-full border-l-2 border-accent pl-4 space-y-1.5 text-sm text-muted">
    <h2 className="font-semibold text-ink">{room ? "Before you start" : "Your first focus session"}</h2>
    <p>{room ? "Choose your timer settings before starting." : "Choose Focus to open a room, pick your timer settings, then choose Start solo."}</p>
    <p>Invite a friend with a link. The host chooses Start session once both are ready.</p>
    <p>Opening a room doesn&apos;t start the timer.</p>
    <p>Saving an intention shares it with your room partner. Reflections written after a session stay private.</p>
    <button type="button" className="min-h-11 text-xs font-semibold text-accent hover:underline" onClick={dismiss}>{room ? "Dismiss room setup tip" : "Dismiss getting-started tip"}</button>
  </aside>;
}
