import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import GameWorld from "./GameWorld";
import { DEFAULT_AVATAR } from "@/lib/avatarData";
import { HOP_PEAK_MS, PLAY_MS, nextPlay } from "@/lib/companionPlay";

const A = { id: "socket-a", avatar: DEFAULT_AVATAR };
const B = { id: "socket-b", avatar: DEFAULT_AVATAR };
const START = Date.UTC(2026, 11, 18, 12);
const PLAY = nextPlay(START, [A.id, B.id]);
const RECEIVER_HOP = 1400 - HOP_PEAK_MS;

type Props = Partial<ComponentProps<typeof GameWorld>>;

/** A's view: A's cat on the left. B's view is the mirror: A's cat on the right. */
function pair(extra: Props = {}) {
  const base = { worldId: "forest", phase: "waiting", focusProgress: 0, returningProgress: 0, connected: true } as const;
  const props = {
    a: { ...base, me: A, partner: B, myPet: "cat", partnerPet: "dog", ...extra } as const,
    b: { ...base, me: B, partner: A, myPet: "dog", partnerPet: "cat", ...extra } as const,
  };
  const a = render(<GameWorld {...props.a} />);
  const b = render(<GameWorld {...props.b} />);
  const hopping = (view: typeof a, pet: "cat" | "dog") =>
    within(view.container).queryByRole("img", { name: new RegExp(`${pet} companion`) })?.querySelector(".pixel-jump") != null;
  const ball = (view: typeof a) => view.container.querySelector<HTMLElement>("[data-companion-ball]");
  return {
    a, b, ball,
    /** Which companions are jumping, as each viewer sees them. */
    hops: () => ({
      a: { cat: hopping(a, "cat"), dog: hopping(a, "dog") },
      b: { cat: hopping(b, "cat"), dog: hopping(b, "dog") },
    }),
    rerender: (next: Props) => {
      a.rerender(<GameWorld {...props.a} {...next} />);
      b.rerender(<GameWorld {...props.b} {...next} />);
    },
  };
}

const initiatorPet = PLAY.initiatorId === A.id ? "cat" : "dog";
const receiverPet = initiatorPet === "cat" ? "dog" : "cat";
const only = (pet: "cat" | "dog" | null) => ({ cat: pet === "cat", dog: pet === "dog" });
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(START); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe("companions playing together", () => {
  it("shows both mirrored viewers the same companion starting and the other bouncing it back", () => {
    const scene = pair();
    advance(PLAY.startsAt - START - 1);
    expect(scene.hops()).toEqual({ a: only(null), b: only(null) });
    expect(scene.ball(scene.a)).toBeNull();
    advance(1);
    expect(scene.hops()).toEqual({ a: only(initiatorPet), b: only(initiatorPet) });
    expect(scene.ball(scene.a)).not.toBeNull();
    expect(scene.ball(scene.b)).not.toBeNull();
    advance(RECEIVER_HOP);
    expect(scene.hops()).toEqual({ a: only(receiverPet), b: only(receiverPet) });
    advance(PLAY_MS - RECEIVER_HOP);
    expect(scene.hops()).toEqual({ a: only(null), b: only(null) });
    expect(scene.ball(scene.a)).toBeNull();
  });

  it("draws the ball out of the way of taps and screen readers", () => {
    const scene = pair();
    advance(PLAY.startsAt - START + 100);
    for (const view of [scene.a, scene.b]) {
      expect(scene.ball(view)).toHaveAttribute("aria-hidden", "true");
      expect(scene.ball(view)).toHaveClass("pointer-events-none");
    }
  });

  for (const [what, change] of [
    ["a phase change", { phase: "focus" }],
    ["a partner disconnecting", { partnerDisconnected: true }],
    ["this viewer disconnecting", { connected: false }],
    ["a pet change", { myPet: "rabbit" }],
    ["a pet growing", { myPetStage: "full" }],
    ["a companion reaction", { myCompanionReaction: { id: "pat", sessionId: "room", playerId: A.id, reaction: "heart", target: "companion", pet: "cat" } }],
    ["a room reaction", { partnerReaction: { id: "wave", sessionId: "room", playerId: B.id, reaction: "wave" } }],
  ] as const) {
    it(`stops for ${what} and does not pick the game back up`, () => {
      const scene = pair();
      advance(PLAY.startsAt - START + 100);
      expect(scene.ball(scene.a)).not.toBeNull();
      scene.rerender(change as Props);
      expect(scene.ball(scene.a)).toBeNull();
      expect(scene.ball(scene.b)).toBeNull();
      expect(scene.hops().a.dog).toBe(false);
      scene.rerender({});
      advance(PLAY_MS);
      expect(scene.hops()).toEqual({ a: only(null), b: only(null) });
      expect(scene.ball(scene.a)).toBeNull();
    });
  }

  it("stops while the tab is hidden and does not catch up on return", () => {
    let hidden = false;
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => hidden ? "hidden" : "visible");
    const scene = pair();
    advance(PLAY.startsAt - START + 100);
    expect(scene.ball(scene.a)).not.toBeNull();
    hidden = true;
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(scene.ball(scene.a)).toBeNull();
    advance(PLAY_MS);
    hidden = false;
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(scene.ball(scene.a)).toBeNull();
    expect(scene.hops()).toEqual({ a: only(null), b: only(null) });
  });

  it("never plays with reduced motion, alone, or without both companions", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), addEventListener() {}, removeEventListener() {} }));
    const reduced = pair();
    vi.unstubAllGlobals();
    const solo = render(<GameWorld worldId="forest" phase="ready" focusProgress={0} returningProgress={0} me={A} partner={null} myPet="cat" connected />);
    const petless = pair({ partnerPet: null });
    advance(PLAY.startsAt - START + 100);
    expect(reduced.ball(reduced.a)).toBeNull();
    expect(reduced.hops()).toEqual({ a: only(null), b: only(null) });
    expect(solo.container.querySelector("[data-companion-ball]")).toBeNull();
    expect(petless.ball(petless.a)).toBeNull();
  });
});
