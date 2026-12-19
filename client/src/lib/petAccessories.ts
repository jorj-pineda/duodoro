import type { PixelMap } from "@/components/PixelSprite";
import type { PetAccessory } from "../../../shared/socketContract";
import { PET_ART } from "./petMaps";
import { isClear, overlay, place } from "./pixelMap";
import type { PetStage } from "./petLevel";
import type { PetType } from "./types";

export type { PetAccessory };
export { PET_ACCESSORIES, isPetAccessory, earnedPetAccessories, wornPetAccessory } from "../../../shared/petAccessories";

// Each accessory is redrawn per stage, like the companions: more cells at the
// same art pixel, never a scaled sprite. Keys come from PET_ACCESSORY_PALETTE.
//   L leaf   l leaf shadow   S stem
//   R ribbon r ribbon shadow K knot
//   G gold   g gold shadow   J jewel
export const PET_ACCESSORY_ART: Record<PetAccessory, Record<PetStage, PixelMap>> = {
  sprout: {
    young: ["L.l", ".S.", ".S."],
    grown: ["LL.ll", ".LSl.", "..S..", "..S.."],
    full: ["LLL.lll", ".LLSll.", "...S...", "...S...", "...S..."],
  },
  bow: {
    young: ["RKR", "r.r"],
    grown: ["RR.RR", "RrKrR", ".r.r."],
    full: ["RRR.RRR", "RrRKRrR", "RRR.RRR", "..r.r.."],
  },
  crown: {
    young: ["G.G", "GGG"],
    grown: ["G.G", "GJG", "ggg"],
    full: ["G.G.G", "GGJGG", "ggggg"],
  },
};

/** At least this share of an accessory shows in front of ears and horns. */
const MIN_VISIBLE = 0.75;

/** The skull: the first row at least half the map wide, ears and horns excluded. */
function headOf(map: PixelMap): { row: number; center: number } | null {
  const width = map[0]?.length ?? 0;
  for (let row = 0; row < map.length; row++) {
    let start = -1;
    for (let x = 0; x <= width; x++) {
      if (x < width && !isClear(map[row][x])) { if (start < 0) start = x; continue; }
      if (start >= 0 && x - start >= Math.ceil(width / 2)) return { row, center: Math.floor((start + x - 1) / 2) };
      start = -1;
    }
  }
  return null;
}

/** Follow the current pose, raising the accessory just enough to clear ears or horns. */
export function accessoryAnchor(type: PetType, stage: PetStage, accessory: PetAccessory, pose?: PixelMap) {
  const rest = PET_ART[type][stage].frames[0];
  // A rabbit flicks just its ear tips. Keep its headwear steady during that frame.
  const earFlick = type === "rabbit" && pose?.slice(1).every((row, i) => row === rest[i + 1]);
  const map = !pose || earFlick ? rest : pose;
  const art = PET_ACCESSORY_ART[accessory][stage];
  const head = headOf(map);
  if (!head) return null;
  const width = map[0].length;
  const artWidth = art[0].length;
  const left = Math.min(Math.max(head.center - Math.floor(artWidth / 2), 0), width - artWidth);
  const filled = art.flatMap((row, y) => [...row].flatMap((cell, x) => (isClear(cell) ? [] : [[x, y]])));
  for (let top = head.row - art.length; ; top--) {
    const visible = filled.filter(([x, y]) => isClear(map[top + y]?.[left + x])).length;
    if (visible >= filled.length * MIN_VISIBLE) return { top, left };
  }
}

/**
 * The companion wearing its accessory. The canvas only grows upward, so the
 * feet stay on the bottom row and the width the room lays out is unchanged.
 * The companion paints over the accessory: ears and horns stay in front.
 */
export function wearAccessory(map: PixelMap, type: PetType, stage: PetStage, accessory: PetAccessory): PixelMap {
  const anchor = accessoryAnchor(type, stage, accessory, map);
  if (!anchor) return map;
  const width = map[0].length;
  const art = PET_ACCESSORY_ART[accessory][stage];
  const pad = Math.max(0, -anchor.top);
  const canvas = [...Array.from({ length: pad }, () => ".".repeat(width)), ...map];
  const rows = art.map((row) => ".".repeat(anchor.left) + row + ".".repeat(width - anchor.left - row.length));
  return overlay(place(anchor.top + pad, rows, canvas.length, width), canvas);
}
