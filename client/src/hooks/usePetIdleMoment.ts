"use client";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useMotionPreference } from "./useMotionPreference";
import { PET_IDLE_ROUTINES, type PetIdleMoment } from "@/lib/petIdle";

const subscribe = (notify: () => void) => {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
};
const visible = () => document.visibilityState === "visible";
const serverVisible = () => false;
const quietGap = () => 7000 + Math.random() * 5000;

export function usePetIdleMoment(enabled: boolean, identity: string) {
  const pageVisible = useSyncExternalStore(subscribe, visible, serverVisible);
  const reducedMotion = useMotionPreference();
  const active = enabled && pageVisible && reducedMotion !== true;
  // A new phase, companion or visibility lifetime cannot revive an old pose.
  const scope = useMemo(() => ({ active, identity }), [active, identity]);
  const [pose, setPose] = useState<{ scope: object; moment: PetIdleMoment } | null>(null);
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout>;
    let cancelled = false;
    // Shows each step of a routine, then rest for a quiet gap before the next.
    const play = (routine: number, step: number, delay: number) => {
      const steps = PET_IDLE_ROUTINES[routine];
      timer = setTimeout(() => {
        if (cancelled) return;
        if (step < steps.length) {
          setPose({ scope, moment: steps[step].moment });
          play(routine, step + 1, steps[step].ms);
        } else {
          setPose({ scope, moment: "rest" });
          play((routine + 1) % PET_IDLE_ROUTINES.length, 0, quietGap());
        }
      }, delay);
    };
    play(0, 0, quietGap());
    return () => { cancelled = true; clearTimeout(timer); };
  }, [active, scope]);
  return active && pose?.scope === scope ? pose.moment : "rest";
}
