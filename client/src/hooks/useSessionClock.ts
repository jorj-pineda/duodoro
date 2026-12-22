"use client";
import { useLayoutEffect, useState } from "react";
import type { GamePhase } from "@/components/GameWorld";

/** The server's account of the running phase. Every live time is derived from it and the clock. */
export type PhaseClock = {
  phase: GamePhase;
  serverMode: "pomodoro" | "flow";
  phaseStartTime: number | null;
  /** Seconds the current phase lasts: the focus length, or the break length with any agreed extension. */
  duration: number;
};

export type TimerReading = {
  timeLeft: number;
  flowElapsed: number;
  focusProgress: number;
  returningProgress: number;
  phaseProgress: number;
};

// Focus and break show whole seconds. The 3.5 s walk back keeps shorter steps
// so the characters move without pausing. Nothing else moves with time.
const TICK_MS: Partial<Record<GamePhase, number>> = { focus: 1000, break: 1000, returning: 500 };
// A countdown still shows the old second at the exact boundary (floor of a
// whole number), so each tick lands just after it.
const TICK_SLACK_MS = 25;

export function readTimer({ phase, serverMode, phaseStartTime, duration }: PhaseClock, now: number): TimerReading {
  const elapsedMs = phaseStartTime ? now - phaseStartTime : 0;
  const flowElapsed = Math.max(0, elapsedMs / 1000);
  return {
    timeLeft: phaseStartTime ? Math.max(0, duration - elapsedMs / 1000) : duration,
    flowElapsed,
    // Flow focus has no end; the walk spans the server's two-hour cap.
    focusProgress: phase === "focus" && phaseStartTime
      ? Math.min(1, serverMode === "flow" ? flowElapsed / (120 * 60) : elapsedMs / (duration * 1000))
      : 0,
    returningProgress: phase === "returning" && phaseStartTime ? Math.min(1, elapsedMs / 3500) : 0,
    // Meaningless for flow focus, where the duration is only the safety cap; the HUD hides it.
    phaseProgress: (phase === "focus" || phase === "break") && phaseStartTime
      ? Math.min(1, elapsedMs / (duration * 1000))
      : 0,
  };
}

/**
 * Milliseconds until just after the next whole tick since the phase began, or
 * null when nothing shown moves. Displays change on those boundaries, so one
 * render per tick shows every second without a skip. A timer that fires a
 * moment early gets a short delay to the same tick rather than skipping it.
 */
export function msUntilNextTick({ phase, phaseStartTime }: Pick<PhaseClock, "phase" | "phaseStartTime">, now: number): number | null {
  const period = TICK_MS[phase];
  if (!period || phaseStartTime === null) return null;
  const intoPeriod = (((now - phaseStartTime - TICK_SLACK_MS) % period) + period) % period;
  return period - intoPeriod;
}

/**
 * The live reading of a phase clock. Only the component that calls this
 * re-renders on ticks. It re-reads the time on every tick, on a new phase,
 * and when the tab returns, so a throttled tab catches up at once.
 */
export function useSessionClock(clock: PhaseClock): TimerReading {
  const [now, setNow] = useState(() => Date.now());
  const { phase, phaseStartTime } = clock;

  // A layout effect, so a new phase never paints with the previous phase's time.
  useLayoutEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      clearTimeout(timer);
      const current = Date.now();
      setNow(current);
      const delay = msUntilNextTick({ phase, phaseStartTime }, current);
      timer = delay === null ? undefined : setTimeout(tick, delay);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") tick();
    };
    tick();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", tick);
    };
  }, [phase, phaseStartTime]);

  return readTimer(clock, now);
}
