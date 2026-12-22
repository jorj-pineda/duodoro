import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { msUntilNextTick, useSessionClock, type PhaseClock } from "./useSessionClock";
import { formatTime } from "@/lib/format";

const T0 = 1_800_000_000_000;
const focus: PhaseClock = { phase: "focus", serverMode: "pomodoro", phaseStartTime: T0, duration: 1500 };

const setVisibility = (state: "visible" | "hidden") => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  document.dispatchEvent(new Event("visibilitychange"));
};

// `readings` holds when each new reading was taken, in ms after T0, worked
// back from the elapsed time it shows.
function renderClock(clock: PhaseClock) {
  const readings: number[] = [];
  let renders = 0;
  const hook = renderHook((current: PhaseClock) => {
    renders++;
    const reading = useSessionClock(current);
    const at = Math.round((current.phaseStartTime ?? T0) + reading.flowElapsed * 1000 - T0);
    if (readings.at(-1) !== at) readings.push(at);
    return reading;
  }, { initialProps: clock });
  return { ...hook, readings, renders: () => renders };
}

describe("useSessionClock", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    setVisibility("visible");
  });
  afterEach(() => vi.useRealTimers());

  it.each([
    ["pomodoro countdown", focus, (r: { timeLeft: number }) => formatTime(r.timeLeft), -1],
    ["flow elapsed time", { ...focus, serverMode: "flow" as const }, (r: { flowElapsed: number }) => formatTime(r.flowElapsed), 1],
  ])("shows the %s once per second, just after each second of the phase, without a skip", async (_, clock, shown, step) => {
    // This client heard about the round 300 ms after it began.
    const { result, readings } = renderClock({ ...clock, phaseStartTime: T0 - 300 });
    const seen = [shown(result.current)];
    for (let at = 10; at <= 10_000; at += 10) {
      await act(async () => { await vi.advanceTimersByTimeAsync(10); });
      if (seen.at(-1) !== shown(result.current)) seen.push(shown(result.current));
    }
    expect(readings).toEqual([0, 725, 1725, 2725, 3725, 4725, 5725, 6725, 7725, 8725, 9725]);
    const seconds = seen.map(text => Number(text.split(":")[0]) * 60 + Number(text.split(":")[1]));
    expect(seconds.slice(1).map((value, i) => value - seconds[i])).toEqual(Array(10).fill(step));
  });

  it("catches up at once when a throttled tab returns, then ticks on the phase's seconds again", async () => {
    const { result, readings } = renderClock(focus);
    await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
    expect(formatTime(result.current.timeLeft)).toBe("24:58");

    // A background tab may run no timers at all; the clock jumps meanwhile.
    act(() => setVisibility("hidden"));
    vi.setSystemTime(T0 + 90_400);
    act(() => setVisibility("visible"));
    expect(formatTime(result.current.timeLeft)).toBe("23:29");
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(readings.slice(-2)).toEqual([90_400, 91_025]);
    expect(formatTime(result.current.timeLeft)).toBe("23:28");

    vi.setSystemTime(T0 + 120_000);
    act(() => { window.dispatchEvent(new Event("focus")); });
    expect(result.current.timeLeft).toBe(1380);
  });

  it("reads a new phase against the time it began, not the previous phase's last reading", () => {
    const { result, rerender } = renderClock({ ...focus, phase: "celebration" });
    // Celebration does not tick, so the last reading is four seconds old.
    vi.setSystemTime(T0 + 4000);
    rerender({ ...focus, phase: "break", phaseStartTime: T0 + 4000, duration: 300 });
    expect(result.current.timeLeft).toBe(300);
    expect(result.current.phaseProgress).toBe(0);
  });

  it.each([
    ["celebration", { ...focus, phase: "celebration" as const }],
    ["waiting", { ...focus, phase: "waiting" as const, phaseStartTime: null }],
    ["ready", { ...focus, phase: "ready" as const, phaseStartTime: null }],
    ["focus without a server start", { ...focus, phaseStartTime: null }],
  ])("does not re-render while %s shows no moving time", async (_, clock) => {
    const { renders } = renderClock(clock);
    const mounted = renders();
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(renders()).toBe(mounted);
  });

  it("steps the walk back every half second so the characters keep moving", async () => {
    const { readings } = renderClock({ ...focus, phase: "returning", duration: 300 });
    for (let at = 100; at <= 3500; at += 100) await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(readings).toEqual([0, 25, 525, 1025, 1525, 2025, 2525, 3025]);
  });
});

describe("msUntilNextTick", () => {
  it("lands just after the next second since the phase began, even when the server clock runs ahead", () => {
    expect(msUntilNextTick(focus, T0)).toBe(25);
    expect(msUntilNextTick(focus, T0 + 25)).toBe(1000);
    expect(msUntilNextTick(focus, T0 + 1400)).toBe(625);
    expect(msUntilNextTick(focus, T0 - 300)).toBe(325);
  });

  it("waits out a timer that fired a moment early instead of skipping that second", () => {
    expect(msUntilNextTick(focus, T0 + 1024)).toBe(1);
  });
});
