"use client";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useMotionPreference } from "./useMotionPreference";
import { HOP_CUES, PLAY_MS, hopperAt, nextPlay } from "@/lib/companionPlay";

export type PlaySide = "me" | "partner";

export interface CompanionPlay {
  startsAt: number;
  initiator: PlaySide;
  hopper: PlaySide | null;
}

const subscribe = (notify: () => void) => {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
};
const visible = () => document.visibilityState === "visible";
const serverVisible = () => false;

/** A timer this late was throttled or slept through; skip it rather than play catch-up. */
const LATE_MS = 250;

/**
 * The pair's current ball game, or null between games.
 *
 * `scope` names everything that cancels a game when it changes (phase, either
 * pet); a new scope starts waiting for the next scheduled game, never the one
 * that was cut off.
 */
export function useCompanionPlay(meId: string, partnerId: string | null, enabled: boolean, scope: string) {
  const pageVisible = useSyncExternalStore(subscribe, visible, serverVisible);
  const reducedMotion = useMotionPreference();
  const active = enabled && partnerId !== null && pageVisible && reducedMotion !== true;
  const lifetime = useMemo(() => ({ active, meId, partnerId, scope }), [active, meId, partnerId, scope]);
  const [play, setPlay] = useState<{ lifetime: object; value: CompanionPlay } | null>(null);

  useEffect(() => {
    if (!lifetime.active || lifetime.partnerId === null) return;
    const pair = [lifetime.meId, lifetime.partnerId] as const;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const at = (time: number, run: () => void) => {
      if (time <= Date.now()) return run();
      const timer = setTimeout(() => { timers.delete(timer); run(); }, time - Date.now());
      timers.add(timer);
    };
    const wait = () => {
      const next = nextPlay(Date.now(), pair);
      at(next.startsAt, () => {
        if (Date.now() - next.startsAt > LATE_MS) return wait();
        const initiator: PlaySide = next.initiatorId === lifetime.meId ? "me" : "partner";
        const receiver: PlaySide = initiator === "me" ? "partner" : "me";
        for (const cue of HOP_CUES) {
          const role = hopperAt(cue);
          const hopper = role === "initiator" ? initiator : role === "receiver" ? receiver : null;
          at(next.startsAt + cue, () => setPlay({ lifetime, value: { startsAt: next.startsAt, initiator, hopper } }));
        }
        at(next.startsAt + PLAY_MS, () => { setPlay(null); wait(); });
      });
    };
    wait();
    return () => { for (const timer of timers) clearTimeout(timer); };
  }, [lifetime]);

  return active && play?.lifetime === lifetime ? play.value : null;
}
