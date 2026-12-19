import { describe, expect, it } from "vitest";
import { PET_ART } from "./petMaps";
import { PET_STAGES } from "./petLevel";
import { petIdleMap } from "./petIdle";
import { PET_OPTIONS } from "./types";
import { isClear, keysUsed } from "./pixelMap";
import { PET_ACCESSORY_PALETTE } from "./palette";
import { PET_ACCESSORIES, PET_ACCESSORY_ART, accessoryAnchor, earnedPetAccessories, wearAccessory, wornPetAccessory } from "./petAccessories";

const COMBOS = PET_OPTIONS.flatMap(({ type }) => PET_STAGES.flatMap((stage) => PET_ACCESSORIES.map(({ id }) => ({ type, stage, id }))));

function poses(type: (typeof COMBOS)[number]["type"], stage: (typeof COMBOS)[number]["stage"]) {
  const { frames } = PET_ART[type][stage];
  return [frames[0], frames[1], petIdleMap(type, stage, "blink"), petIdleMap(type, stage, "fidget")];
}

describe("accessory registry", () => {
  it("draws every listed accessory at every stage from the shared palette", () => {
    expect(Object.keys(PET_ACCESSORY_ART).sort()).toEqual(PET_ACCESSORIES.map(({ id }) => id).sort());
    for (const { id } of PET_ACCESSORIES) {
      for (const stage of PET_STAGES) {
        const art = PET_ACCESSORY_ART[id][stage];
        expect(new Set(art.map((row) => row.length)).size).toBe(1);
        for (const key of keysUsed(art)) expect(PET_ACCESSORY_PALETTE).toHaveProperty(key);
      }
    }
    for (const { palette } of PET_OPTIONS.flatMap(({ type }) => PET_STAGES.map((stage) => PET_ART[type][stage]))) {
      for (const key of Object.keys(PET_ACCESSORY_PALETTE)) expect(palette).not.toHaveProperty(key);
    }
  });

  it("wears only what the saved total has earned", () => {
    expect(wornPetAccessory("crown", 53999)).toBeNull();
    expect(wornPetAccessory("crown", 54000)).toBe("crown");
    expect(wornPetAccessory("sprout", null)).toBeNull();
    expect(earnedPetAccessories(undefined)).toBeNull();
  });
});

describe.each(COMBOS)("$type $stage wearing a $id", ({ type, stage, id }) => {
  const art = PET_ACCESSORY_ART[id][stage];
  const accessoryCells = art.join("").replace(/\./g, "").length;

  it("keeps the feet on the bottom row, the width, and every companion pixel in every pose", () => {
    for (const pose of poses(type, stage)) {
      const worn = wearAccessory(pose, type, stage, id);
      const pad = worn.length - pose.length;
      expect(pad).toBeGreaterThanOrEqual(0);
      expect(worn.every((row) => row.length === pose[0].length)).toBe(true);
      expect(worn.at(-1)).toBe(pose.at(-1));
      pose.forEach((row, y) => [...row].forEach((cell, x) => { if (!isClear(cell)) expect(worn[y + pad][x]).toBe(cell); }));
    }
  });

  it("shows most of the accessory, touching the companion, at one anchor for every pose", () => {
    const rest = PET_ART[type][stage].frames[0];
    const worn = wearAccessory(rest, type, stage, id);
    const accessoryKeys = new Set(Object.keys(PET_ACCESSORY_PALETTE));
    const cellsOf = (map: readonly string[]) => map.flatMap((row, y) =>
      [...row].flatMap((cell, x) => (accessoryKeys.has(cell) ? [[x, y - (map.length - rest.length)]] : [])));
    const shown = cellsOf(worn);
    expect(shown.length / accessoryCells).toBeGreaterThanOrEqual(0.75);
    const companion = (x: number, y: number) => !isClear(rest[y]?.[x]);
    expect(shown.some(([x, y]) => [[0, 1], [0, -1], [1, 0], [-1, 0]].some(([dx, dy]) => companion(x + dx, y + dy)))).toBe(true);

    const anchor = accessoryAnchor(type, stage, id)!;
    const placed = new Set(art.flatMap((row, y) => [...row].flatMap((cell, x) => (isClear(cell) ? [] : [`${anchor.left + x},${anchor.top + y}`]))));
    for (const pose of poses(type, stage)) {
      for (const [x, y] of cellsOf(wearAccessory(pose, type, stage, id))) expect(placed).toContain(`${x},${y}`);
    }
  });
});

it("lowers the accessory with a sleeping pet instead of leaving it floating", () => {
  const sleeping = [".......", ".......", ".C.c.C.", ".CCCCC.", "cCcNcCc"];
  const worn = wearAccessory(sleeping, "cat", "young", "sprout");
  const forehead = worn.length - 3;
  expect(worn[forehead - 1][3]).toBe("S");
  expect(worn[forehead][3]).toBe("c");
});
