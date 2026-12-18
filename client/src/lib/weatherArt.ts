// ─────────────────────────────────────────────────────────────────────────────
// Weather art — repeating pixel tiles for rain and snow, and the firefly.
//
// Precipitation is one tile drawn at the scene's art pixel and repeated as a
// background, then slid down by exactly one tile on a stepped transform. Each
// step is one art pixel, so drops never sit between device pixels, and the
// browser composites the slide without re-rendering anything per frame.
// ─────────────────────────────────────────────────────────────────────────────

import type { PixelMap, PixelPalette } from "@/components/PixelSprite";
import { hash32 } from "./rotation";
import { RAIN_PALETTE, SCENERY, SNOW_FLAKE_PALETTE, WHITE } from "./palette";

/**
 * Time of day: the sky each tint paints over a world's own, top to horizon,
 * and the wash it lays over the scenery. Built from the scenery ramps so dusk
 * is the same violet the night skyline is already painted in. Dawn is pale and
 * pink, sunset deep and orange, so the two never read as each other.
 */
export const DAYLIGHT = {
  dawn: { sky: [SCENERY.night[3], SCENERY.night[5], SCENERY.brass[3]], wash: SCENERY.night[5] },
  sunset: { sky: [SCENERY.night[2], SCENERY.tomato[2], SCENERY.brass[2]], wash: SCENERY.tomato[2] },
  night: { sky: [SCENERY.night[0], SCENERY.night[1], SCENERY.night[1]], wash: SCENERY.night[0] },
} as const;

/** Rare moments in the sky and grass. */
export const STAR_PALETTE = { H: WHITE, T: SCENERY.alpine[4], t: SCENERY.alpine[2] } as const;
export const RAINBOW_BANDS = [SCENERY.tomato[1], SCENERY.brass[2], SCENERY.mint[3], SCENERY.alpine[2], SCENERY.night[4]] as const;
export const BUTTERFLY_PALETTES = [
  { W: SCENERY.brass[2], w: SCENERY.brass[1], b: SCENERY.walnut[0] },
  { W: SCENERY.cream[3], w: SCENERY.cream[2], b: SCENERY.walnut[0] },
] as const;

export interface Tile {
  map: PixelMap;
  palette: PixelPalette;
  /** Seconds to fall one full tile height. */
  seconds: number;
  opacity: number;
}

interface Streak {
  /** Cells per drop, head included. */
  length: number;
  count: number;
}

/**
 * A `cols` x `rows` tile with `count` streaks: a bright head ('R' / 'S') led by
 * `length - 1` dim cells above it. Streaks wrap vertically, because the tile
 * repeats, and never share a column, so two never merge into one long drop.
 */
function streakTile(cols: number, rows: number, seed: number, head: string, tail: string, { length, count }: Streak): PixelMap {
  const grid = Array.from({ length: rows }, () => Array<string>(cols).fill("."));
  const used = new Set<number>();
  for (let i = 0; used.size < Math.min(count, cols / 2) && i < count * 8; i++) {
    const x = hash32(seed + i * 7919) % cols;
    if (used.has(x) || used.has((x + 1) % cols) || used.has((x + cols - 1) % cols)) continue;
    used.add(x);
    const y = hash32(seed ^ (i * 104729 + 1)) % rows;
    for (let k = 0; k < length; k++) grid[(y - k + rows) % rows][x] = k === 0 ? head : tail;
  }
  return grid.map((row) => row.join(""));
}

export const RAIN_TILES: readonly Tile[] = [
  // Far: fewer, shorter, slower and fainter, for depth without a second density.
  { map: streakTile(36, 30, 11, "r", "r", { length: 2, count: 5 }), palette: RAIN_PALETTE, seconds: 0.9, opacity: 0.35 },
  { map: streakTile(40, 32, 23, "R", "r", { length: 3, count: 6 }), palette: RAIN_PALETTE, seconds: 0.55, opacity: 0.6 },
];

export const SNOW_TILES: readonly Tile[] = [
  { map: streakTile(44, 44, 37, "s", "s", { length: 1, count: 7 }), palette: SNOW_FLAKE_PALETTE, seconds: 14, opacity: 0.55 },
  { map: streakTile(48, 48, 41, "S", "S", { length: 1, count: 8 }), palette: SNOW_FLAKE_PALETTE, seconds: 9, opacity: 0.9 },
];

/** A firefly: a bright body in a dim glow. */
export const FIREFLY: PixelMap = [".f.", "fFf", ".f."];

/**
 * `map` as an SVG data URI at `px` CSS px per cell, merging horizontal runs
 * the way `PixelSprite` does.
 */
export function tileDataUri(map: PixelMap, palette: PixelPalette, px: number): string {
  const rows = map.length;
  const cols = map.reduce((m, r) => Math.max(m, r.length), 0);
  let rects = "";
  map.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const key = row[x];
      const fill = palette[key];
      if (!fill) { x++; continue; }
      let end = x + 1;
      while (row[end] === key) end++;
      rects += `<rect x="${x * px}" y="${y * px}" width="${(end - x) * px}" height="${px}" fill="${fill}"/>`;
      x = end;
    }
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${cols * px}" height="${rows * px}" shape-rendering="crispEdges">${rects}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

// ── Time of day ─────────────────────────────────────────────────────────────

/** A shooting star falling to the lower left: a white head and a fading tail. */
export const SHOOTING_STAR: PixelMap = ["......t", ".....t.", "....T..", "...T...", "..T....", ".HT....", "HH....."];

/** A butterfly's two poses, wings spread and wings raised. */
export const BUTTERFLY_OPEN: PixelMap = ["WW...WW", "WWWbWWW", ".wwbww.", ".ww.ww."];
export const BUTTERFLY_SHUT: PixelMap = ["..W.W..", "..WbW..", "..wbw..", "...b..."];

/**
 * A half ring of `bands` bands, each `thickness` cells deep, whose outer edge
 * is `radius` cells from the middle of its bottom row, outermost band first
 * ('0', '1', …). Whole cells only: a cell is in a band when its distance from
 * the centre rounds into that band's ring.
 */
export function rainbowArc(radius: number, bands: number, thickness = 1): PixelMap {
  const rows: string[] = [];
  for (let y = 0; y <= radius; y++) {
    let row = "";
    for (let x = 0; x <= radius * 2; x++) {
      const d2 = (x - radius) ** 2 + (radius - y) ** 2;
      let cell = ".";
      for (let k = 0; k < bands; k++) {
        const outer = radius - k * thickness + 0.5;
        const inner = outer - thickness;
        if (d2 <= outer * outer && d2 > inner * inner) cell = String(k);
      }
      row += cell;
    }
    rows.push(row);
  }
  return rows;
}
