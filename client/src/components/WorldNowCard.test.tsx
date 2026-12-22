import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Profiler } from "react";
import { render, screen, act } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import WorldNowCard from "./WorldNowCard";
import { worldAt, nextRotationAt, ROTATION_MS } from "@/lib/rotation";
import { getWorld } from "@/lib/avatarData";

// The card is a readout of the server's rotation, so what it has to get right
// is agreement with the clock — including *after* a boundary passes with the
// page still open.

const label = (t: number) => getWorld(worldAt(t)).label;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("WorldNowCard", () => {
  it("names the world the rotation is on", () => {
    const now = Date.parse("2026-08-12T09:07:30Z");
    vi.setSystemTime(now);
    render(<WorldNowCard />);
    act(() => void vi.advanceTimersByTime(0));
    expect(screen.getByText(label(now))).toBeInTheDocument();
  });

  it("counts down in minutes, then in seconds for the final minute", () => {
    const now = Date.parse("2026-08-12T09:07:30Z");
    vi.setSystemTime(now);
    render(<WorldNowCard />);
    act(() => void vi.advanceTimersByTime(0));
    // 09:07:30 -> 09:30:00 is 22:30.
    expect(screen.getByText("22m")).toBeInTheDocument();

    act(() => void vi.advanceTimersByTime(90_000));
    expect(screen.getByText("21m")).toBeInTheDocument();

    act(() => void vi.advanceTimersByTime(20 * 60_000));
    expect(screen.getByText("1m")).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(1));
    expect(screen.getByText("0:59")).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(59_000));
    expect(screen.getByText("0:00")).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(1000));
    expect(screen.getByText("59m")).toBeInTheDocument();
  });

  it("never shows a countdown the clock has moved past", () => {
    // It wakes only when the text would change, so a wake scheduled a moment
    // late would leave the old number up. Sample between wakes, across the
    // final minute and the changeover.
    const shown = (t: number) => {
      const ms = nextRotationAt(t) - t;
      return ms >= 60_000 ? `${Math.floor(ms / 60_000)}m` : `0:${String(Math.floor(ms / 1000)).padStart(2, "0")}`;
    };
    vi.setSystemTime(Date.parse("2026-08-12T09:27:00.137Z"));
    const { container } = render(<WorldNowCard />);
    const countdown = container.querySelector(".font-mono")!;
    const world = container.querySelector("[data-world]")!;
    for (let t = 0; t < 4.5 * 60_000; t += 100) {
      act(() => void vi.advanceTimersByTime(100));
      expect(countdown.textContent).toBe(shown(Date.now()));
      expect(world.getAttribute("data-world")).toBe(worldAt(Date.now()));
    }
  });

  it("renders once a minute while minutes are left, and once a second after", () => {
    // 1 s re-renders were 600 per 10 minutes for a readout that changes 10 times.
    const renders = (from: number, ms: number) => {
      vi.setSystemTime(from);
      let commits = 0;
      const { unmount } = render(<Profiler id="card" onRender={() => void commits++}><WorldNowCard /></Profiler>);
      act(() => void vi.advanceTimersByTime(0));
      commits = 0;
      for (let t = 0; t < ms; t += 1000) act(() => void vi.advanceTimersByTime(1000));
      unmount();
      return commits;
    };
    const rotation = nextRotationAt(Date.parse("2026-08-12T09:07:30Z"));
    expect(renders(rotation - 45 * 60_000 + 500, 10 * 60_000)).toBe(10);
    expect(renders(rotation - 60_000 + 500, 59_000)).toBe(59);
  });

  it("sleeps while the tab is hidden and catches up when it is shown", () => {
    let hidden = false;
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => (hidden ? "hidden" : "visible"));
    const setHidden = (value: boolean) => act(() => {
      hidden = value;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    vi.setSystemTime(Date.parse("2026-08-12T09:07:30Z"));
    render(<WorldNowCard />);
    act(() => void vi.advanceTimersByTime(0));
    expect(screen.getByText("22m")).toBeInTheDocument();

    setHidden(true);
    expect(vi.getTimerCount()).toBe(0);
    vi.setSystemTime(Date.parse("2026-08-12T09:37:30Z"));
    setHidden(false);
    expect(screen.getByText("52m")).toBeInTheDocument();
    expect(screen.getByText(label(Date.now()))).toBeInTheDocument();
  });

  it("changes world when the boundary passes with the page open", () => {
    // A tab left open across a rotation must not keep advertising the old
    // world; someone reading it would press Focus and land somewhere else.
    const now = Date.parse("2026-08-12T09:07:30Z");
    vi.setSystemTime(now);
    render(<WorldNowCard />);
    act(() => void vi.advanceTimersByTime(0));
    const before = label(now);
    expect(screen.getByText(before)).toBeInTheDocument();

    act(() => void vi.advanceTimersByTime(nextRotationAt(now) - now + 1));
    expect(screen.queryByText(before)).not.toBeInTheDocument();
    expect(screen.getByText(label(Date.now()))).toBeInTheDocument();
  });

  it("re-reads the clock rather than decrementing", () => {
    // A timer can fire long after it was due (a throttled tab, a sleeping
    // laptop). Counting down from a stored value drifts by however long it
    // slept; re-reading recovers on the next wake. Simulated here by moving
    // the clock further than the timers.
    const now = Date.parse("2026-08-12T09:00:30Z");
    vi.setSystemTime(now);
    render(<WorldNowCard />);
    act(() => void vi.advanceTimersByTime(0));
    expect(screen.getByText("29m")).toBeInTheDocument();

    act(() => {
      // The next wake is due at 09:01:00; the wall clock reaches 09:10:30 first.
      vi.setSystemTime(now + 10 * 60_000 - 30_001);
      vi.advanceTimersByTime(30_001);
    });
    expect(screen.getByText("19m")).toBeInTheDocument();
  });

  it("shows one world, not a gallery of them", () => {
    // Guard on the premise: the picker is gone because there is nothing to
    // pick. A second world on this screen would put the choice back.
    vi.setSystemTime(Date.parse("2026-08-12T09:00:00Z"));
    const { container } = render(<WorldNowCard />);
    act(() => void vi.advanceTimersByTime(0));
    expect(container.querySelectorAll("[data-world]")).toHaveLength(1);
    expect(container.querySelector("[data-world]")).toHaveAttribute("data-world", worldAt(Date.now()));
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("puts nothing time-derived in the server-rendered markup", () => {
    // Next renders this on the server, where "now" is a different number than
    // it is at hydration. Anything clock-derived in the first pass is a
    // guaranteed mismatch, which is why the hook starts at null and fills in
    // from an effect. renderToStaticMarkup is that first pass exactly —
    // testing-library's render() already flushes effects, so it cannot show
    // this.
    vi.setSystemTime(Date.parse("2026-08-12T09:00:00Z"));
    const markup = renderToStaticMarkup(<WorldNowCard />);
    expect(markup).not.toMatch(/Changes in/);
    expect(markup).not.toMatch(/\d\d:\d\d/);
  });

  it("agrees with the schedule for a full cycle", () => {
    const start = Date.parse("2026-08-12T00:30:00Z");
    const seen: string[] = [];
    for (let i = 0; i < 8; i++) {
      const t = start + i * ROTATION_MS;
      vi.setSystemTime(t);
      const { unmount } = render(<WorldNowCard />);
      act(() => void vi.advanceTimersByTime(0));
      seen.push(screen.getByText(label(t)).textContent!);
      unmount();
    }
    expect(new Set(seen).size).toBe(8);
  });
});
