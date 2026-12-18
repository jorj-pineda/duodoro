"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { readPostcard, type Postcard, type PostcardDraft } from "@/lib/postcards";

type State = {
  userId: string;
  postcards: Postcard[] | null;
  loadError: boolean;
  inboxError: string | null;
  sendError: string | null;
  busy: boolean;
};
type Outcome = { error?: string; postcards?: (cards: Postcard[]) => Postcard[] };

const initial = (userId: string): State =>
  ({ userId, postcards: null, loadError: false, inboxError: null, sendError: null, busy: false });

const SEND_UNCONFIRMED = "Couldn't confirm your postcard was sent. Send again to retry. It won't arrive twice.";
const SEND_ERRORS: Record<string, string> = {
  P0002: "That friend is unavailable. Check your friends list and try again.",
  PT429: "Postcard limit reached: 20 a day, and 5 unopened per friend. Try again later.",
  "22023": "Check your message: up to 200 characters and 6 lines of plain text.",
  PT409: "This draft changed while sending. Send it again.",
};
const OPEN_FAILED = "Couldn't open this postcard. Try again.";
const DISMISS_FAILED = "Couldn't dismiss this postcard. Try again.";

// State is tagged with the user it belongs to, so a different signed-in user
// never sees the previous user's cards or late responses.
export function usePostcards(userId: string) {
  const [stored, setStored] = useState(() => initial(userId));
  const state = stored.userId === userId ? stored : initial(userId);
  const owner = useRef<string | null>(null);
  const reads = useRef(0);
  const writing = useRef<object | null>(null);

  useEffect(() => {
    const requests = reads;
    owner.current = userId;
    writing.current = null;
    return () => { owner.current = null; ++requests.current; };
  }, [userId]);

  const update = useCallback((change: (current: State) => Partial<State>) => {
    setStored(previous => {
      const base = previous.userId === userId ? previous : initial(userId);
      return { ...base, ...change(base) };
    });
  }, [userId]);

  const refresh = useCallback(async () => {
    if (writing.current) return;
    const request = ++reads.current;
    let cards: (Postcard | null)[] | undefined;
    try {
      const { data, error } = await getSupabase().rpc("list_postcards");
      cards = error ? undefined : data?.map(row => readPostcard(row, userId));
    } catch { cards = undefined; }
    if (reads.current !== request) return;
    if (!cards || cards.some(card => !card)) update(() => ({ loadError: true }));
    else update(() => ({ postcards: cards as Postcard[], loadError: false }));
  }, [update, userId]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) void refresh(); });
    const visible = () => { if (document.visibilityState === "visible") void refresh(); };
    const timer = window.setInterval(visible, 60_000);
    window.addEventListener("focus", visible);
    window.addEventListener("online", visible);
    document.addEventListener("visibilitychange", visible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener("focus", visible);
      window.removeEventListener("online", visible);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [refresh]);

  // One write at a time. Starting a write discards any read in flight, and
  // reads wait while it runs, so a stale list cannot undo the write.
  async function write(errorKey: "inboxError" | "sendError", failure: string, run: () => Promise<Outcome>) {
    if (owner.current !== userId || writing.current) return false;
    const token = {};
    writing.current = token;
    ++reads.current;
    update(() => ({ busy: true, [errorKey]: null }));
    let outcome: Outcome;
    try { outcome = await run(); } catch { outcome = { error: failure }; }
    if (writing.current === token) writing.current = null;
    if (owner.current !== userId) return false;
    const { error, postcards } = outcome;
    update(current => ({
      busy: false,
      [errorKey]: error ?? null,
      ...(postcards && current.postcards ? { postcards: postcards(current.postcards) } : {}),
    }));
    return !error;
  }

  const open = (card: Postcard) => write("inboxError", OPEN_FAILED, async () => {
    const { data, error } = await getSupabase().rpc("mark_postcard_read", { p_id: card.id });
    if (error?.code === "P0002") {
      return { error: "That postcard is no longer available.", postcards: cards => cards.filter(item => item.id !== card.id) };
    }
    const opened = !error && data?.length === 1 ? readPostcard(data[0], userId) : null;
    if (!opened || opened.id !== card.id || !opened.read_at) return { error: OPEN_FAILED };
    return { postcards: cards => cards.map(item => item.id === card.id ? opened : item) };
  });

  const dismiss = (card: Postcard) => write("inboxError", DISMISS_FAILED, async () => {
    const { error } = await getSupabase().rpc("dismiss_postcard", { p_id: card.id });
    return error ? { error: DISMISS_FAILED } : { postcards: cards => cards.filter(item => item.id !== card.id) };
  });

  const send = (draft: PostcardDraft) => write("sendError", SEND_UNCONFIRMED, async () => {
    const { data, error } = await getSupabase().rpc("send_postcard", {
      p_id: draft.id, p_recipient_id: draft.recipientId, p_stamp: draft.stamp, p_message: draft.message,
    });
    if (error) return { error: SEND_ERRORS[error.code] ?? SEND_UNCONFIRMED };
    return data === draft.id ? {} : { error: SEND_UNCONFIRMED };
  });

  const unread = state.postcards?.filter(card => !card.read_at).length ?? 0;
  return { ...state, unread, refresh, open, dismiss, send };
}
