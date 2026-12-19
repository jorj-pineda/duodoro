import { PET_ART, PET_STAGE_SIZE } from "./petMaps";
import { wearAccessory, type PetAccessory } from "./petAccessories";
import type { PetStage } from "./petLevel";
import type { PetType } from "./types";

export function playSize(type: PetType, stage: PetStage, accessory?: PetAccessory | null) {
  const size = PET_STAGE_SIZE[stage];
  if (!accessory) return size;
  const map = PET_ART[type][stage].frames[0];
  return { w: size.w, h: wearAccessory(map, type, stage, accessory).length };
}

// Two companions occasionally knock a ball between them. Nothing is sent over
// the socket: both viewers derive the same play from the pair's player IDs and
// the wall clock, the way countdowns already trust each client's clock.

export type PlayRole = "initiator" | "receiver";

/** A hop plays the pet's existing `pixel-jump` cycle once from its start. */
interface Hop { who: PlayRole; at: number }
/** The ball arcs from one pet's head to the other's. */
interface Toss { from: PlayRole; at: number; ms: number }

/** One cycle of `jump-anim` in globals.css, and when it holds at its peak. */
export const HOP_MS = 900;
export const HOP_PEAK_MS = 315;
/** The art pixels `jump-anim` lifts a sprite at its peak. */
export const HOP_PEAK_CELLS = 6;
const TOSS_MS = 1400;

// The initiator headers the ball off as it jumps; each catch lands at the
// catcher's peak, and the receiver heads it straight back.
const TOSSES: readonly Toss[] = [
  { from: "initiator", at: 0, ms: TOSS_MS },
  { from: "receiver", at: TOSS_MS, ms: TOSS_MS },
];
const HOPS: readonly Hop[] = [
  { who: "initiator", at: 0 },
  { who: "receiver", at: TOSS_MS - HOP_PEAK_MS },
  { who: "initiator", at: 2 * TOSS_MS - HOP_PEAK_MS },
];

export const PLAY_MS = Math.max(...HOPS.map((h) => h.at + HOP_MS));

/** Every moment the hopping pet changes, for a renderer that steps on cues. */
export const HOP_CUES: readonly number[] = [...new Set(HOPS.flatMap((h) => [h.at, h.at + HOP_MS]))]
  .sort((a, b) => a - b);

export function hopperAt(elapsed: number): PlayRole | null {
  return HOPS.find((h) => elapsed >= h.at && elapsed < h.at + HOP_MS)?.who ?? null;
}

export interface BallFlight {
  from: PlayRole;
  /** 0 at the thrower's head, 1 at the catcher's. */
  t: number;
  /** Whether each end is at a hop's peak rather than a resting head. */
  fromPeak: boolean;
  toPeak: boolean;
}

export function ballAt(elapsed: number): BallFlight | null {
  const toss = TOSSES.find((s) => elapsed >= s.at && elapsed < s.at + s.ms);
  if (!toss) return null;
  const peakAt = (who: PlayRole, time: number) =>
    HOPS.some((h) => h.who === who && h.at + HOP_PEAK_MS === time);
  const to = toss.from === "initiator" ? "receiver" : "initiator";
  return {
    from: toss.from,
    t: (elapsed - toss.at) / toss.ms,
    fromPeak: peakAt(toss.from, toss.at),
    toPeak: peakAt(to, toss.at + toss.ms),
  };
}

/** Where the ball sits on a pet: its centre and the top of its head, in CSS px. */
export interface Perch { x: number; head: number }

/**
 * The ball's left edge and its height above the ground, on the art-pixel grid.
 * The arc rises to `apex` unless both heads are higher.
 */
export function ballPosition(flight: BallFlight, from: Perch, to: Perch, size: { artPx: number; width: number; apex: number }) {
  const snap = (value: number) => Math.round(value / size.artPx) * size.artPx;
  const y0 = from.head + (flight.fromPeak ? HOP_PEAK_CELLS * size.artPx : 0);
  const y1 = to.head + (flight.toPeak ? HOP_PEAK_CELLS * size.artPx : 0);
  const peak = Math.max(y0, y1, size.apex);
  const { t } = flight;
  return {
    x: snap(from.x + (to.x - from.x) * t - size.width / 2),
    lift: snap(y0 + (y1 - y0) * t + (peak - (y0 + y1) / 2) * 4 * t * (1 - t)),
  };
}

/** How often the pair get a chance to play, and how many of those chances they take. */
export const PLAY_SLOT_MS = 40_000;
const EDGE_MS = 4_000;

export interface PlayAppointment {
  startsAt: number;
  initiatorId: string;
}

function hash(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** The pair's play in one slot, if they play in it, kept inside the slot. */
export function playInSlot(slot: number, playerIds: readonly [string, string]): PlayAppointment | null {
  // Sorted so both mirrored views hash the same pair in the same order.
  const pair = [...playerIds].sort();
  const h = hash(`${slot}:${pair[0]}:${pair[1]}`);
  if (h % 2 === 0) return null;
  const span = PLAY_SLOT_MS - PLAY_MS - 2 * EDGE_MS;
  return {
    startsAt: slot * PLAY_SLOT_MS + EDGE_MS + ((h >>> 1) % span),
    initiatorId: pair[(h >>> 20) & 1],
  };
}

/** The first play that has not started yet. A play already under way, or
 *  missed while the tab slept, is never replayed. */
export function nextPlay(now: number, playerIds: readonly [string, string]): PlayAppointment {
  for (let slot = Math.floor(now / PLAY_SLOT_MS); ; slot++) {
    const play = playInSlot(slot, playerIds);
    if (play && play.startsAt > now) return play;
  }
}
