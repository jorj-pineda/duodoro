"use client";
import { useEffect, useState } from "react";
import { worldAt, msUntilRotation } from "@/lib/rotation";
import { formatDuration, formatTime } from "@/lib/format";
import type { WorldId } from "@/lib/avatarData";
import { usePageVisible } from "./usePageVisible";

export interface RotationState {
  world: WorldId;
  /** Milliseconds until the world changes. */
  msLeft: number;
}

const MINUTE_MS = 60_000;

/** "42m" while a minute or more is left, then "0:59" down to "0:00". */
export function formatRotationCountdown(msLeft: number): string {
  return msLeft >= MINUTE_MS ? formatDuration(msLeft / 1000) : formatTime(msLeft / 1000);
}

/** Milliseconds until `formatRotationCountdown(msLeft)` shows different text. */
function msUntilCountdownChanges(msLeft: number): number {
  return (msLeft % (msLeft >= MINUTE_MS ? MINUTE_MS : 1000)) + 1;
}

/**
 * The world currently in play, and how long it has left.
 *
 * Starts as `null` and fills in from an effect rather than reading the clock
 * during render. The home screen is inside a client component but Next still
 * renders it on the server, and `Date.now()` is a different number there — a
 * countdown computed during render is a guaranteed hydration mismatch. `null`
 * means "not known yet", which the caller renders as a placeholder for one
 * frame.
 *
 * Wakes only when `formatRotationCountdown` would show something new: once a
 * minute, then once a second in the final minute. A hidden tab does not wake
 * at all and re-reads the clock when it is shown again. Each wake reads the
 * clock fresh instead of counting down from a stored value, the same reason
 * the session timer renders from `phaseStartTime` instead of decrementing.
 */
export function useRotatingWorld(): RotationState | null {
  const visible = usePageVisible();
  const [state, setState] = useState<RotationState | null>(null);

  useEffect(() => {
    if (!visible) return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const now = Date.now();
      const msLeft = msUntilRotation(now);
      setState({ world: worldAt(now), msLeft });
      timer = setTimeout(tick, msUntilCountdownChanges(msLeft));
    };
    tick();
    return () => clearTimeout(timer);
  }, [visible]);

  return state;
}
