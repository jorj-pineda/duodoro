// ─────────────────────────────────────────────────────────────────────────────
// Shared garden — a pixel garden two partners grow with their saved rounds.
//
// The garden is a pure function of one number, the completed duo rounds the
// milestones card already loaded. Nothing is stored, bought or lost.
//
// Two things grow it. The stage table unlocks the big pieces: a path, trees, a
// pond, a bench. Every round also moves one flower a step, from sprout to bud to
// bloom, so no saved round goes by without a visible change. Thirty-three
// flowers take ninety-nine rounds; the hundredth brings the butterflies.
// ─────────────────────────────────────────────────────────────────────────────

import type { PixelMap } from "@/components/PixelSprite";
import { isClear, overlay, place } from "./pixelMap";

export const GARDEN_WIDTH = 88;
export const GARDEN_HEIGHT = 32;

/** Each flower takes three rounds: sprout, bud, bloom. */
const FLOWER_STEPS = 3;
const FLOWER_COUNT = 33;

export type GardenFeature =
  | "sprout" | "flower" | "path" | "sapling" | "pond"
  | "tree" | "bench" | "blossomTree" | "lantern" | "butterflies";

export interface GardenStage {
  feature: GardenFeature;
  /** Completed duo rounds that unlock it. */
  rounds: number;
  /** How the hint and the description name it. */
  noun: string;
  /** A later feature that replaces this one once it grows. */
  grownInto?: GardenFeature;
}

export const GARDEN_STAGES: readonly GardenStage[] = [
  { feature: "sprout", rounds: 1, noun: "the first sprout" },
  { feature: "flower", rounds: FLOWER_STEPS, noun: "the first flower" },
  { feature: "path", rounds: 6, noun: "stepping stones" },
  { feature: "sapling", rounds: 10, noun: "a sapling", grownInto: "tree" },
  { feature: "pond", rounds: 15, noun: "a little pond" },
  { feature: "tree", rounds: 25, noun: "a shade tree" },
  { feature: "bench", rounds: 35, noun: "a bench for two" },
  { feature: "blossomTree", rounds: 50, noun: "a blossom tree" },
  { feature: "lantern", rounds: 75, noun: "a lantern" },
  { feature: "butterflies", rounds: FLOWER_COUNT * FLOWER_STEPS + 1, noun: "butterflies" },
];

/** A sprite and the cell its top-left corner sits on. */
interface Stamp { x: number; y: number; art: readonly string[] }

function stamp({ x, y, art }: Stamp): PixelMap {
  return place(y, art.map(row => ".".repeat(x) + row + ".".repeat(GARDEN_WIDTH - x - row.length)), GARDEN_HEIGHT, GARDEN_WIDTH);
}

// Grass rows 18–29 on an earth bank, with rounded corners.
const PLOT: Stamp = { x: 0, y: 18, art: Array.from({ length: 14 }, (_, i) => {
  const y = 18 + i;
  const inset = y === 18 ? 2 : y === 19 || y === 31 ? 1 : 0;
  const row = Array.from({ length: GARDEN_WIDTH - inset * 2 }, (_, j) => {
    const x = inset + j;
    if (y === 18) return "G";
    if (y === 30) return "s";
    if (y === 31) return "d";
    return (x * 7 + y * 11) % 23 === 0 ? "h" : "g";
  }).join("");
  return ".".repeat(inset) + row + ".".repeat(inset);
}) };

const SHADE_TREE: Stamp = { x: 5, y: 1, art: [
  "......LLLLL......",
  "....LLHHHLLLL....",
  "...LHHHHLLLLMM...",
  "..LHHHLLLLLMMMMD.",
  ".LLHLLLLLLMMMMMD.",
  ".LLLLLLLMMMMMMDD.",
  "LLLLLLMMMMMMMMDMD",
  "MLLLMMMMMMMMDDDDD",
  "MMMMMMMMMMDDDMDDD",
  ".MMMMMMMDDDDDDDD.",
  ".DMMMDDDDBKkDDDD.",
  "..DDDD.DDBKkDDD..",
  "......D.BKKk.....",
  ".......BKKk......",
  ".......BKk.......",
  ".......BKk.......",
  ".......BKk.......",
  ".......BKkk......",
  "......BBKKkk.....",
] };

const SAPLING: Stamp = { x: 10, y: 11, art: [
  "..LHL..",
  ".LHLLM.",
  "LLLLMMD",
  ".LMMMD.",
  "..DKD..",
  "...K...",
  "...K...",
  "...K...",
  "..kKk..",
] };

const BLOSSOM_TREE: Stamp = { x: 68, y: 2, art: [
  ".....RRRRR.....",
  "...RRSSSRRRQ...",
  "..RSSSRRRRRQQ..",
  ".RSSRRRRRRQQQP.",
  ".RRRRRRRRQQQQP.",
  "RRRRRRRQQQQQPQP",
  "QRRRRQQQQQQPPPP",
  "QQQQQQQQQPPPQPP",
  ".QQQQQQPPPPPPP.",
  "..PPQPPBKkPPP..",
  "....PP.BKk.P...",
  ".......BKk.....",
  ".......BKk.....",
  ".......BKk.....",
  ".......BKk.....",
  ".......BKk.....",
  ".......BKk.....",
  "......BBKkk....",
] };

const BENCH: Stamp = { x: 37, y: 13, art: [
  ".KWWWWWWWWWWWK.",
  ".KwwwwwwwwwwwK.",
  ".K...........K.",
  "WWWWWWWWWWWWWWW",
  "wwwwwwwwwwwwwww",
  ".k...........k.",
  ".k...........k.",
] };

const LANTERN: Stamp = { x: 53, y: 8, art: [
  ".m.",
  "mmm",
  "XxX",
  "xxx",
  "mmm",
  ".m.",
  ".m.",
  ".m.",
  ".m.",
  ".m.",
  ".m.",
  "mmm",
] };

/** Grass shadows under what stands on the back edge. */
const SHADOWS: Record<"tree" | "blossomTree" | "bench", Stamp> = {
  tree: { x: 9, y: 19, art: ["hhhhhhhhh", "..hhhhh.."] },
  blossomTree: { x: 71, y: 19, art: ["hhhhhhhhh", "..hhhhh.."] },
  bench: { x: 37, y: 19, art: [".hhhhhhhhhhhhh.", "...hhhhhhhhh..."] },
};

const POND: Stamp = { x: 57, y: 21, art: [14, 20, 24, 26, 26, 24, 20, 14].map((width, i, widths) => {
  const start = 14 - width / 2;
  const cells = Array.from({ length: width }, (_, j) => {
    if (i === 0) return j % 3 === 1 ? "N" : "n";
    if (i === widths.length - 1 || j === 0 || j === width - 1) return "n";
    if ((i === 2 && j >= 6 && j < 10) || (i === 4 && j >= 14 && j < 19) || (i === 5 && j >= 5 && j < 8)) return "O";
    if (i === 1 && j >= 3 && j < 6) return "a";
    return "o";
  }).join("");
  return ".".repeat(start) + cells + ".".repeat(28 - start - width);
}) };

const LILY_PAD: Stamp = { x: 76, y: 23, art: ["eee.", ".eee"] };
const LOTUS: Stamp = { x: 77, y: 22, art: ["p"] };

const STEPPING_STONES: readonly Stamp[] = [{ x: 41, y: 21 }, { x: 38, y: 24 }, { x: 42, y: 27 }]
  .map(at => ({ ...at, art: [".NNN.", "nnnnn"] }));

const BUTTERFLIES: readonly Stamp[] = [
  { x: 22, y: 15, art: ["p.p", ".k."] },
  { x: 31, y: 13, art: ["y.y", ".k."] },
  { x: 61, y: 15, art: ["v.v", ".k."] },
];

const FRUIT: readonly Stamp[] = [[9, 6], [15, 4], [18, 8], [11, 9], [14, 7]].map(([x, y]) => ({ x, y, art: ["r"] }));

const PETALS = ["p", "y", "r", "b", "v"] as const;

/** Sprout on fresh soil, bud, bloom; the bottom row stands on the base. */
const FLOWER_ART = [
  ["l.l", "dld"],
  [".p.", "lel", ".e."],
  [".p.", "pcp", ".p.", "lel"],
] as const;

/** What each unlocked feature draws. */
const FEATURE_ART: Record<GardenFeature, readonly Stamp[]> = {
  sprout: [],
  flower: [],
  path: STEPPING_STONES,
  sapling: [SAPLING],
  pond: [POND, LILY_PAD],
  tree: [SHADOWS.tree, SHADE_TREE],
  bench: [SHADOWS.bench, BENCH],
  blossomTree: [SHADOWS.blossomTree, BLOSSOM_TREE],
  lantern: [LANTERN],
  butterflies: [...BUTTERFLIES, ...FRUIT, LOTUS],
};

const FULL_GROWN = overlay(...Object.values(FEATURE_ART).flat().map(stamp));

/** A bloom needs its own cells and a one-cell margin clear of every feature. */
function hasRoom(x: number, base: number): boolean {
  for (let y = base - 3; y <= base + 1; y++) {
    for (let dx = -1; dx <= 3; dx++) if (!isClear(FULL_GROWN[y]?.[x + dx])) return false;
  }
  return x >= 1 && x + 3 < GARDEN_WIDTH;
}

/**
 * Where the flowers go, in planting order. Four staggered rows so blooms sit
 * between each other; the garden fills outward from the path.
 */
const FLOWER_SPOTS: readonly { x: number; base: number; petal: string }[] = [20, 23, 26, 29]
  .flatMap((base, row) => Array.from({ length: 22 }, (_, i) => ({ x: (row % 2 ? 1 : 3) + i * 4, base })))
  .filter(({ x, base }) => hasRoom(x, base))
  .sort((a, b) => ((a.x - 40) ** 2 + ((a.base - 26) * 3) ** 2) - ((b.x - 40) ** 2 + ((b.base - 26) * 3) ** 2) || a.x - b.x)
  .slice(0, FLOWER_COUNT)
  .map((spot, i) => ({ ...spot, petal: PETALS[i % PETALS.length] }));

function flowerStamps(rounds: number): Stamp[] {
  return FLOWER_SPOTS.flatMap(({ x, base, petal }, i) => {
    const step = Math.min(FLOWER_STEPS, rounds - i * FLOWER_STEPS);
    if (step <= 0) return [];
    const art = FLOWER_ART[step - 1].map(row => row.replaceAll("p", petal));
    return [{ x, y: base - art.length + 1, art }];
  });
}

export interface Garden {
  map: PixelMap;
  /** Features in the garden now, earliest first. A grown sapling is the tree. */
  reached: readonly GardenStage[];
  next: GardenStage | null;
  roundsToNext: number;
  blooming: number;
  growing: number;
}

export function gardenAt(rawRounds: number): Garden {
  const rounds = Number.isFinite(rawRounds) ? Math.max(0, Math.floor(rawRounds)) : 0;
  const unlocked = GARDEN_STAGES.filter(stage => rounds >= stage.rounds);
  const reached = unlocked.filter(stage => !unlocked.some(later => later.feature === stage.grownInto));
  const flowers = flowerStamps(rounds);
  const blooming = Math.min(FLOWER_COUNT, Math.floor(rounds / FLOWER_STEPS));
  const next = GARDEN_STAGES.find(stage => rounds < stage.rounds) ?? null;
  const canvas = overlay(stamp(PLOT), ...flowers.map(stamp), ...reached.flatMap(stage => FEATURE_ART[stage.feature]).map(stamp));
  const top = canvas.findIndex(row => [...row].some(cell => !isClear(cell)));
  return {
    // Empty sky is cropped, so the garden grows taller as its trees do.
    map: canvas.slice(top),
    reached,
    next,
    roundsToNext: next ? next.rounds - rounds : 0,
    blooming,
    growing: flowers.length - blooming,
  };
}
