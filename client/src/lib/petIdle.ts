import { PET_ART } from "./petMaps";
import { PET_IDLE_ART, type PetIdlePose } from "./petIdleArt";
import type { PetStage } from "./petLevel";
import type { PetType } from "./types";

export type PetIdleMoment = "rest" | "blink" | "fidget" | PetIdlePose;

/** One pose held for `ms`; a routine always settles back to rest afterwards. */
export interface PetIdleStep { moment: PetIdleMoment; ms: number }
export type PetIdleRoutine = readonly [PetIdleStep, ...PetIdleStep[]];

const glance: PetIdleRoutine = [
  { moment: "blink", ms: 180 },
  { moment: "rest", ms: 1200 },
  { moment: "fidget", ms: 320 },
];
const stretch: PetIdleRoutine = [
  { moment: "stretch", ms: 1500 },
  { moment: "rest", ms: 400 },
  { moment: "yawn", ms: 1000 },
  { moment: "blink", ms: 200 },
];
const play: PetIdleRoutine = [
  { moment: "crouch", ms: 700 },
  { moment: "pounce", ms: 360 },
  { moment: "crouch", ms: 500 },
  { moment: "pounce", ms: 360 },
];
const breath: PetIdleStep[] = [{ moment: "sleep", ms: 1400 }, { moment: "breathe", ms: 1400 }];
const sleep: PetIdleRoutine = [
  { moment: "blink", ms: 600 },
  ...breath,
  ...breath,
  ...breath,
  { moment: "sleep", ms: 1000 },
  { moment: "blink", ms: 300 },
];

/** Played in order, each after a quiet rest; a glance comes between longer routines. */
export const PET_IDLE_ROUTINES: readonly PetIdleRoutine[] = [glance, stretch, glance, play, glance, sleep];

/** Discrete poses on the existing grid; the palette never changes. */
export function petIdleMap(type: PetType, stage: PetStage, moment: PetIdleMoment) {
  const base = PET_ART[type][stage].frames[0];
  if (moment === "rest") return base;
  if (moment === "blink") return base.map((row) => row.replaceAll("E", "c"));
  if (moment !== "fidget") return PET_IDLE_ART[type][stage][moment];
  const rows = base.map((row) => row.split(""));
  const move = (x: number, y: number, dx: number, dy: number) => {
    if (rows[y]?.[x] !== "c" || rows[dy]?.[dx] !== ".") return;
    rows[y][x] = ".";
    rows[dy][dx] = "c";
  };
  if (type === "rabbit") {
    // Only the ear tips tilt; their bases stay connected to the head.
    const tips = rows[0].flatMap((cell, x) => cell === "C" ? [x] : []);
    for (const x of tips) rows[0][x] = ".";
    for (const x of tips) rows[0][x + (x < rows[0].length / 2 ? -1 : 1)] = "C";
  } else if (type === "cat") {
    if (stage === "young") move(6, 3, 6, 2);
    if (stage === "grown") move(9, 6, 8, 6);
    if (stage === "full") move(13, 8, 12, 8);
  } else if (type === "dog") {
    if (stage === "young") rows[3][6] = "c";
    if (stage === "grown") move(8, 4, 8, 5);
    if (stage === "full") move(11, 6, 10, 6);
  } else {
    if (stage === "young") { move(0, 3, 0, 2); move(6, 3, 6, 2); }
    if (stage === "grown") { move(1, 5, 1, 6); move(9, 5, 9, 6); }
    if (stage === "full") { move(1, 7, 1, 8); move(13, 7, 13, 8); }
  }
  return rows.map((row) => row.join(""));
}
