import { isSessionId } from "./storedData";

// sessionStorage key mirroring the active session id, so a full page reload
// can silently rejoin within the server's reconnect grace window. localStorage
// is the source of truth so a closed tab can still resume; sessionStorage is
// kept as a same-tab mirror.
const SAVED_ROOM_KEY = "duodoro:session";
// The account that was in the room. Another tab can sign out and in as someone
// else without being able to clear this tab's sessionStorage. It names the room
// too, so a room written without its owner is never credited to the wrong one.
const SAVED_ROOM_OWNER_KEY = "duodoro:session-owner";
const ownerRecord = (sessionId: string, accountId: string) => `${accountId}:${sessionId}`;

export function readSavedRoom(accountId: string) {
  try {
    for (const storage of [localStorage, sessionStorage]) {
      const sessionId = storage.getItem(SAVED_ROOM_KEY);
      // A stored value that is not a session id cannot name a live session, so
      // resuming it only produces a doomed join and a "Session not found" toast
      // for something that was never a session. Drop it instead, and clear it so
      // the next read is cheap.
      if (sessionId !== null && !isSessionId(sessionId)) {
        clearSavedRoom();
        return null;
      }
      if (sessionId && storage.getItem(SAVED_ROOM_OWNER_KEY) === ownerRecord(sessionId, accountId)) {
        return sessionId;
      }
    }
  } catch {}
  return null;
}

export function writeSavedRoom(sessionId: string, accountId: string) {
  try {
    for (const storage of [localStorage, sessionStorage]) {
      storage.setItem(SAVED_ROOM_KEY, sessionId);
      storage.setItem(SAVED_ROOM_OWNER_KEY, ownerRecord(sessionId, accountId));
    }
  } catch {}
}

export function clearSavedRoom() {
  try {
    for (const storage of [localStorage, sessionStorage]) {
      storage.removeItem(SAVED_ROOM_KEY);
      storage.removeItem(SAVED_ROOM_OWNER_KEY);
    }
  } catch {}
}
