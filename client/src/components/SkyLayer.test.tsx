import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import GameWorld, { type GamePhase } from "./GameWorld";
import { DEFAULT_AVATAR, type WorldId } from "@/lib/avatarData";
import { DAY_MS, WASH, conditionsFor, dayPhaseAt, momentAt, type Moment, type Weather } from "@/lib/atmosphere";
import { ART_PX } from "@/lib/scene";

const me = { id: "me", avatar: DEFAULT_AVATAR };
const partner = { id: "them", avatar: DEFAULT_AVATAR };
const DAY0 = Math.floor(Date.UTC(2026, 11, 16, 9) / DAY_MS) * DAY_MS;
const hour = (h: number) => DAY0 + h * 60_000;

interface Options { phase?: GamePhase; quietFocus?: boolean; weather?: Weather; off?: boolean }

/** The room as DuoTimer builds it at the current (fake) time. */
function room(worldId: WorldId, opts: Options = {}) {
  const now = Date.now();
  const conditions = conditionsFor(worldId, opts.off ? "clear" : opts.weather ?? "clear", opts.off ? null : dayPhaseAt(now));
  return render(
    <GameWorld worldId={worldId} phase={opts.phase ?? "waiting"} focusProgress={0} returningProgress={0}
      me={me} partner={partner} conditions={conditions} quietFocus={opts.quietFocus} />,
  );
}

const opacity = (el: Element | null) => Number((el as HTMLElement | null)?.style.opacity ?? NaN);
const tint = (c: HTMLElement, name: string) => c.querySelector(`[data-sky-tint="${name}"]`);
const wash = (c: HTMLElement, name: string) => c.querySelector(`[data-daylight="${name}"]`);
const moments = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLElement>("[data-moment]"));

/** The first moment of `kind` in `worldId` on or after the test day. */
function firstMoment(worldId: WorldId, kind: Moment) {
  for (let t = DAY0; t < DAY0 + 400 * DAY_MS; t += 1000) {
    const m = momentAt(worldId, t);
    if (m?.kind === kind && m.start === t) return m;
  }
  throw new Error(`no ${kind} in ${worldId}`);
}

beforeEach(() => {
  vi.useFakeTimers();
  // The scene places stars and moments off its measured size.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1200);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(700);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the sky over a room", () => {
  it("is the world as painted at noon, with the sun up", () => {
    vi.setSystemTime(hour(12));
    const { container } = room("forest");
    for (const name of ["dawn", "sunset", "night"]) {
      expect(opacity(tint(container, name))).toBe(0);
      expect(opacity(wash(container, name))).toBe(0);
    }
    expect(container.querySelector("[data-sun]")).not.toBeNull();
    expect(container.querySelector("[data-moon]")).toBeNull();
  });

  it("turns to night with stars and the moon where the sun was, and darkens the scenery", () => {
    vi.setSystemTime(hour(23));
    const { container } = room("forest");
    expect(opacity(tint(container, "night"))).toBe(1);
    expect(opacity(container.querySelector("[data-sky-stars]"))).toBe(1);
    expect(container.querySelectorAll("[data-star]").length).toBeGreaterThan(10);
    expect(opacity(wash(container, "night"))).toBeCloseTo(WASH.open.night);
    expect(container.querySelector("[data-moon]")).not.toBeNull();
    expect(container.querySelector("[data-sun]")).toBeNull();
  });

  it("warms at sunset and is pink at dawn", () => {
    vi.setSystemTime(hour(18));
    expect(opacity(tint(room("beach").container, "sunset"))).toBe(1);
    vi.setSystemTime(hour(6));
    expect(opacity(tint(room("mountain").container, "dawn"))).toBe(1);
  });

  it("follows the clock while the room stays open", () => {
    vi.setSystemTime(hour(17));
    const { container } = room("forest");
    const before = opacity(tint(container, "sunset"));
    act(() => { vi.advanceTimersByTime(30_000); });
    expect(opacity(tint(container, "sunset"))).toBeGreaterThan(before);
  });

  it("catches up at once when a sleeping tab comes back", () => {
    vi.setSystemTime(hour(12));
    const { container } = room("forest");
    // A background tab's timers can be held back: the clock moves, nothing fires.
    vi.setSystemTime(hour(23));
    expect(opacity(tint(container, "night"))).toBe(0);
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(opacity(tint(container, "night"))).toBe(1);
  });

  it("only dims an interior, half as much, and never paints its walls as sky", () => {
    vi.setSystemTime(hour(23));
    for (const id of ["cafe", "library"] as const) {
      const { container } = room(id);
      expect(container.querySelector("[data-sky]")).toBeNull();
      expect(opacity(wash(container, "night"))).toBeCloseTo(WASH.window.night);
      expect(WASH.window.night).toBeLessThan(WASH.open.night);
    }
  });

  it("leaves the moon base and the grocery lit as painted at every hour", () => {
    vi.setSystemTime(hour(23));
    for (const id of ["space", "grocery"] as const) {
      const { container } = room(id);
      expect(container.querySelector("[data-sky]")).toBeNull();
      expect(container.querySelectorAll("[data-daylight]")).toHaveLength(0);
    }
  });

  it("keeps the painted daylight when this device has weather switched off", () => {
    vi.setSystemTime(hour(23));
    const { container } = room("forest", { off: true });
    expect(container.querySelector("[data-sky]")).toBeNull();
    expect(container.querySelectorAll("[data-daylight]")).toHaveLength(0);
    expect(container.querySelector("[data-sun]")).not.toBeNull();
  });

  it("puts every star on the art pixel grid", () => {
    vi.setSystemTime(hour(23));
    const stars = Array.from(room("forest").container.querySelectorAll<HTMLElement>("[data-star]"));
    for (const star of stars) {
      expect(parseFloat(star.style.left) % ART_PX).toBe(0);
      expect(parseFloat(star.style.top) % ART_PX).toBe(0);
      expect(star.style.width).toBe(`${ART_PX}px`);
    }
  });

  it("darkens the nearest scenery too: the light sits above every layer of decor", () => {
    vi.setSystemTime(hour(23));
    const { container } = room("forest");
    const layer = container.querySelector<HTMLElement>("[data-weather]")!;
    expect(layer).toHaveClass("z-[7]");
    const decor = Array.from(container.querySelectorAll<HTMLElement>("[style*='z-index']")).filter((el) => !layer.contains(el));
    expect(decor.length).toBeGreaterThan(0);
    for (const el of decor) expect(Number(el.style.zIndex)).toBeLessThan(7);
  });
});

describe("moments in the sky", () => {
  it("shows the shooting star for its moment and then takes it away", () => {
    const star = firstMoment("forest", "shooting-star");
    vi.setSystemTime(star.start - 2000);
    const { container } = room("forest");
    expect(moments(container)).toHaveLength(0);
    act(() => { vi.advanceTimersByTime(2100); });
    expect(moments(container).map((m) => m.dataset.moment)).toEqual(["shooting-star"]);
    const el = moments(container)[0];
    expect(el).toHaveClass("sky-shooting-star");
    expect(el.style.getPropertyValue("--sky-px")).toBe(`${ART_PX}px`);
    expect(parseFloat(el.style.left) % ART_PX).toBe(0);
    act(() => { vi.advanceTimersByTime(star.end - star.start); });
    expect(moments(container)).toHaveLength(0);
  });

  it("starts a moment partway through for someone who arrives late, in step with the other person", () => {
    const rainbow = firstMoment("forest", "rainbow");
    vi.setSystemTime(rainbow.start + 10_000);
    const [arc] = moments(room("forest").container);
    expect(arc.dataset.moment).toBe("rainbow");
    expect(arc.style.animationDelay).toBe("-10000ms");
    expect(arc.style.getPropertyValue("--sky-duration")).toBe(`${rainbow.end - rainbow.start}ms`);
  });

  it("sends butterflies across the grass in front of the scenery", () => {
    const flutter = firstMoment("forest", "butterflies");
    vi.setSystemTime(flutter.start + 1000);
    const { container } = room("forest");
    const flies = moments(container);
    expect(flies.length).toBe(2);
    for (const fly of flies) {
      expect(container.querySelector("[data-weather]")!.contains(fly)).toBe(true);
      expect(parseFloat(fly.style.bottom) % ART_PX).toBe(0);
      expect(fly.querySelectorAll(".sky-flap")).toHaveLength(2);
    }
  });

  it("holds every moment back during quiet focus and for reduced motion", () => {
    const star = firstMoment("forest", "shooting-star");
    vi.setSystemTime(star.start + 100);
    expect(moments(room("forest", { phase: "focus", quietFocus: true }).container)).toHaveLength(0);
    expect(moments(room("forest", { phase: "break", quietFocus: true }).container)).toHaveLength(1);
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("reduce"), media: query, onchange: null,
      addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
    }));
    expect(moments(room("forest").container)).toHaveLength(0);
  });
});
