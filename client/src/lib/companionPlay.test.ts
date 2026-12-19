import { PET_ART } from "./petMaps";
import { wearAccessory } from "./petAccessories";
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  HOP_CUES, HOP_MS, HOP_PEAK_MS, HOP_PEAK_CELLS, PLAY_MS, PLAY_SLOT_MS,
  playSize, ballAt, ballPosition, hopperAt, nextPlay, playInSlot,
} from "./companionPlay";

const PAIR = ["socket-a", "socket-b"] as const;
const MIRRORED = ["socket-b", "socket-a"] as const;

describe("companion play schedule", () => {
  it("gives both mirrored views the same plays and the same initiator", () => {
    for (let slot = 0; slot < 500; slot++) expect(playInSlot(slot, MIRRORED)).toEqual(playInSlot(slot, PAIR));
    const now = Date.UTC(2026, 11, 18, 12);
    expect(nextPlay(now, MIRRORED)).toEqual(nextPlay(now, PAIR));
  });

  it("is occasional, keeps each play inside its slot, and lets either companion start", () => {
    const plays = Array.from({ length: 2000 }, (_, slot) => ({ slot, play: playInSlot(slot, PAIR) }))
      .filter((entry) => entry.play !== null);
    expect(plays.length / 2000).toBeGreaterThan(0.4);
    expect(plays.length / 2000).toBeLessThan(0.6);
    for (const { slot, play } of plays) {
      expect(play!.startsAt).toBeGreaterThanOrEqual(slot * PLAY_SLOT_MS);
      expect(play!.startsAt + PLAY_MS).toBeLessThanOrEqual((slot + 1) * PLAY_SLOT_MS);
    }
    expect(new Set(plays.map(({ play }) => play!.initiatorId))).toEqual(new Set(PAIR));
  });

  it("never replays a play already under way or missed while hidden", () => {
    const first = nextPlay(0, PAIR);
    expect(first.startsAt).toBeGreaterThan(0);
    expect(nextPlay(first.startsAt, PAIR).startsAt).toBeGreaterThan(first.startsAt + PLAY_MS);
    const afterSleep = first.startsAt + 10 * PLAY_SLOT_MS;
    expect(nextPlay(afterSleep, PAIR).startsAt).toBeGreaterThan(afterSleep);
  });
});

describe("companion play timeline", () => {
  it("starts with the initiator heading the ball off and ends with it caught back", () => {
    expect(hopperAt(0)).toBe("initiator");
    expect(ballAt(0)).toMatchObject({ from: "initiator", t: 0, fromPeak: false, toPeak: true });
    expect(hopperAt(PLAY_MS - 1)).toBe("initiator");
    expect(hopperAt(PLAY_MS)).toBeNull();
  });

  it("lands every catch at the top of the catcher's hop and throws it straight back", () => {
    const tosses: { from: string; end: number }[] = [];
    for (let ms = 0; ms < PLAY_MS; ms++) {
      const flight = ballAt(ms);
      const next = ballAt(ms + 1);
      if (flight && next?.from !== flight.from) tosses.push({ from: flight.from, end: ms + 1 });
    }
    expect(tosses.map((t) => t.from)).toEqual(["initiator", "receiver"]);
    for (const { from, end } of tosses) {
      const catcher = from === "initiator" ? "receiver" : "initiator";
      expect(hopperAt(end - HOP_PEAK_MS)).toBe(catcher);
      expect(hopperAt(end - HOP_PEAK_MS - 1)).not.toBe(catcher);
    }
  });

  it("only changes the hopping pet on its cues", () => {
    for (let ms = 0; ms <= PLAY_MS; ms++) {
      if (hopperAt(ms) !== hopperAt(ms - 1)) expect(HOP_CUES).toContain(ms);
    }
  });

  it("times hops to the stylesheet's whole jump cycle and its held peak", () => {
    const css = readFileSync(path.join(__dirname, "../app/globals.css"), "utf8");
    expect(css).toMatch(/\.pixel-jump\s*\{\s*animation:\s*jump-anim 0\.9s/);
    expect(HOP_MS).toBe(900);
    const frames = css.match(/@keyframes jump-anim\s*\{([^}]*\}[^@]*?)\n\}/)?.[1] ?? "";
    const lift = (pct: number) => Number(frames.match(new RegExp(`${pct}%\\s*\\{ transform: translateY\\(calc\\((-?\\d+) \\* var\\(--jump-px\\)`))?.[1]);
    expect([lift(30), lift(40)]).toEqual([-HOP_PEAK_CELLS, -HOP_PEAK_CELLS]);
    expect(HOP_PEAK_MS).toBeGreaterThanOrEqual(0.3 * HOP_MS);
    expect(HOP_PEAK_MS).toBeLessThan(0.4 * HOP_MS);
  });
});

describe("ball position", () => {
  const size = { artPx: 3, width: 15, apex: 108 };
  const left = { x: 40, head: 24 };
  const right = { x: 1000, head: 36 };

  it("meets both worn sprites on the compact grid at the peak of a hop", () => {
    const compact = { artPx: 2, width: 10, apex: 72 };
    for (const [type, accessory] of [["cat", "sprout"], ["dog", "crown"]] as const) {
      const head = playSize(type, "grown", accessory).h * compact.artPx;
      const rendered = wearAccessory(PET_ART[type].grown.frames[0], type, "grown", accessory);
      for (const t of [0, 1]) {
        const flight = { from: "initiator" as const, t, fromPeak: true, toPeak: true };
        const ball = ballPosition(flight, { ...left, head }, { ...right, head }, compact);
        expect(ball.lift).toBe((rendered.length + 6) * compact.artPx);
      }
    }
  });

  it("hops six art pixels on a compact screen", () => {
    const flight = { from: "initiator" as const, t: 0, fromPeak: true, toPeak: true };
    expect(ballPosition(flight, left, right, { ...size, artPx: 2 }).lift).toBe(left.head + 12);
  });

  it("stays on the art-pixel grid for the whole flight", () => {
    for (let ms = 0; ms < PLAY_MS; ms += 7) {
      const flight = ballAt(ms);
      if (!flight) continue;
      const { x, lift } = ballPosition(flight, left, right, size);
      expect(x % 3).toBe(0);
      expect(lift % 3).toBe(0);
    }
  });

  it("leaves the thrower's head, clears the people, and lands on the catcher's raised head", () => {
    const flight = (t: number) => ({ from: "initiator" as const, t, fromPeak: false, toPeak: true });
    expect(ballPosition(flight(0), left, right, size)).toEqual({ x: 33, lift: 24 });
    expect(ballPosition(flight(0.5), left, right, size).lift).toBeGreaterThanOrEqual(size.apex);
    const landing = ballPosition(flight(1), left, right, size);
    expect(Math.abs(landing.x + 7.5 - right.x)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(landing.lift - (right.head + size.artPx * HOP_PEAK_CELLS))).toBeLessThanOrEqual(1.5);
  });
});
