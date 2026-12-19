import { describe, expect, it } from "vitest";
import { PET_STAGE_SIZE } from "./petMaps";
import { PET_STAGES } from "./petLevel";
import { PAT_HAND_LIFT, PAT_HAND_PALETTE, PAT_HAND_PRESS, PAT_HEART, PAT_HEART_PALETTE } from "./petPatSprites";

const art = [
  ["PAT_HAND_LIFT", PAT_HAND_LIFT, PAT_HAND_PALETTE],
  ["PAT_HAND_PRESS", PAT_HAND_PRESS, PAT_HAND_PALETTE],
  ["PAT_HEART", PAT_HEART, PAT_HEART_PALETTE],
] as const;

describe("pet pat art", () => {
  for (const [name, map, palette] of art) {
    it(`${name} is rectangular and draws only palette colours`, () => {
      expect(new Set(map.map(row => row.length)).size).toBe(1);
      for (const key of map.join("").replaceAll(".", "")) expect(palette).toHaveProperty(key);
      expect(map[0].replaceAll(".", "")).not.toBe("");
      expect(map.at(-1)!.replaceAll(".", "")).not.toBe("");
    });

    // Centring over a pet splits the spare width in two. Outlined art is two cells
    // wider, so an odd map width keeps that half on whole art pixels for every stage.
    it(`${name} centres on whole art pixels over every pet stage`, () => {
      for (const stage of PET_STAGES) expect(Math.abs(PET_STAGE_SIZE[stage].w - (map[0].length + 2)) % 2).toBe(0);
    });
  }

  it("the press pose keeps the lifted hand's width so swapping poses does not shift it", () => {
    expect(PAT_HAND_PRESS[0].length).toBe(PAT_HAND_LIFT[0].length);
  });
});
