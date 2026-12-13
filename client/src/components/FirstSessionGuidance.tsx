"use client";
import { CloseIcon } from "./Icons";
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
  if (room) return (
    <aside aria-label="Room setup guidance" className="room-tip w-full rounded-2xl border border-line bg-surface px-4 pb-3 text-sm text-muted">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-ink">Room tips</h2>
        <button type="button" aria-label="Dismiss room setup tip" className="-mr-3 grid size-11 place-items-center hover:text-ink" onClick={dismiss}>
          <CloseIcon className="size-4" />
        </button>
      </div>
      <p>Set your timer. Start solo or invite a friend. The host starts when both are ready.</p>
      <p className="mt-2">Saved intentions are shared in this room. Reflections stay private.</p>
    </aside>
  );
  return <aside aria-label="First-session guidance" className="w-full border-l-2 border-accent pl-4 space-y-1.5 text-sm text-muted">
    <h2 className="font-semibold text-ink">Your first focus session</h2>
    <p>Choose Focus to open a room, pick your timer settings, then choose Start solo.</p>
    <p>Invite a friend with a link. The host chooses Start session once both are ready.</p>
    <p>Opening a room doesn&apos;t start the timer.</p>
    <p>Saving an intention shares it with your room partner. Reflections written after a session stay private.</p>
    <button type="button" className="min-h-11 text-xs font-semibold text-accent hover:underline" onClick={dismiss}>Dismiss getting-started tip</button>
  </aside>;
}
