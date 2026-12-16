"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { useLocalDay } from "@/hooks/useDailyFocusGoal";
import type { DuoStreak, SharedFocus } from "@/lib/sharedMilestones";

type DuoTotals = { partner_id: string; partner_name: string; total_co_focus_time: number; sessions_together: number };
const toSharedFocus = (row: DuoTotals, streak: DuoStreak | null): SharedFocus =>
  ({ partnerId: row.partner_id, partnerName: row.partner_name, seconds: Number(row.total_co_focus_time), rounds: Number(row.sessions_together), streak });

async function fetchSharedFocus(): Promise<SharedFocus[]> {
  const sb = getSupabase();
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const streaks = await sb.rpc("get_duo_streaks", { tz });
  // PostgREST reports a function missing from its schema as PGRST202: keep
  // milestones on the original totals until the streak migration is applied.
  if (streaks.error?.code === "PGRST202") {
    const { data, error } = await sb.rpc("get_duo_stats");
    if (error) throw error;
    return (data ?? []).map(row => toSharedFocus(row, null));
  }
  if (streaks.error) throw streaks.error;
  return (streaks.data ?? []).map(row => toSharedFocus(row, { current: row.current_streak, best: row.best_streak }));
}

export function useSharedMilestones(userId: string, connected: boolean) {
  const [state, setState] = useState<{ owner: string; rows: SharedFocus[]; loaded: boolean; error: string | null }>({ owner: userId, rows: [], loaded: false, error: null });
  const requests = useRef(0);
  // The current streak depends on the local day, so reload when it rolls over.
  const day = useLocalDay();
  const load = useCallback(async () => {
    const request = ++requests.current;
    try {
      const rows = await fetchSharedFocus();
      if (request === requests.current) setState({ owner: userId, rows, loaded: true, error: null });
    } catch {
      if (request === requests.current) setState({ owner: userId, rows: [], loaded: false, error: "Couldn't load your shared milestones. Try again." });
    }
  }, [userId]);
  useEffect(() => {
    let cancelled = false;
    const version = requests;
    queueMicrotask(() => { if (!cancelled) void load(); });
    return () => { cancelled = true; ++version.current; };
  }, [load, connected, day]);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    window.addEventListener("focus", refresh); document.addEventListener("visibilitychange", refresh);
    const interval = setInterval(refresh, 30_000);
    return () => { clearInterval(interval); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [load]);
  return { ...(state.owner === userId ? state : { rows: [], loaded: false, error: null }), retry: load };
}
