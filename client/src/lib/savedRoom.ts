import { isSessionId } from "./storedData";

// sessionStorage key mirroring the active session id, so a full page reload
// can silently rejoin within the server's reconnect grace window. localStorage
// is the source of truth so a closed tab can still resume; sessionStorage is
// kept as a same-tab mirror.
const SAVED_ROOM_KEY = "duodoro:session";

export function readSavedRoom() {
  if (typeof window === "undefined") return null;
  try {
    const stored =
      localStorage.getItem(SAVED_ROOM_KEY) ?? sessionStorage.getItem(SAVED_ROOM_KEY);
    // A stored value that is not a session id cannot name a live session, so
    // resuming it only produces a doomed join and a "Session not found" toast
    // for something that was never a session. Drop it instead, and clear it so
    // the next read is cheap.
    if (!isSessionId(stored)) {
      if (stored !== null) clearSavedRoom();
      return null;
    }
    return stored;
  } catch {
    return null;
  }
}

export function writeSavedRoom(sessionId: string) {
  try {
    localStorage.setItem(SAVED_ROOM_KEY, sessionId);
    sessionStorage.setItem(SAVED_ROOM_KEY, sessionId);
  } catch {}
}

export function clearSavedRoom() {
  try {
    localStorage.removeItem(SAVED_ROOM_KEY);
    sessionStorage.removeItem(SAVED_ROOM_KEY);
  } catch {}
}
