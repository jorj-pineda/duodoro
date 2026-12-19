import { describe, expect, it } from "vitest";
import { PET_IDLE_ROUTINES, petIdleMap, type PetIdleMoment } from "./petIdle";
import { PET_IDLE_POSES } from "./petIdleArt";
import { PET_ART, PET_STAGE_SIZE } from "./petMaps";
import { PET_STAGES } from "./petLevel";
import { PET_OPTIONS } from "./types";

const MOMENTS: readonly PetIdleMoment[] = ["blink", "fidget", ...PET_IDLE_POSES];
const eyes = (map: readonly string[]) => map.join("").split("E").length - 1;

/** Filled cells with no 8-way path down to the ground row. */
function floating(map: readonly string[]) {
  const filled = (x: number, y: number) => map[y]?.[x] !== undefined && map[y][x] !== ".";
  const reached = new Set<string>();
  const queue = [...map.at(-1)!].flatMap((_, x) => filled(x, map.length - 1) ? [[x, map.length - 1]] : []);
  while (queue.length) {
    const [x, y] = queue.pop()!;
    if (reached.has(`${x},${y}`)) continue;
    reached.add(`${x},${y}`);
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) if (filled(x + dx, y + dy)) queue.push([x + dx, y + dy]);
  }
  return map.flatMap((row, y) => [...row].flatMap((_, x) => filled(x, y) && !reached.has(`${x},${y}`) ? [[x, y]] : []));
}

describe("companion idle art", () => {
  for (const { type } of PET_OPTIONS) for (const stage of PET_STAGES) {
    it(`${type} ${stage} keeps its palette, grid and ground in every pose`, () => {
      const art = PET_ART[type][stage];
      const rest = art.frames[0];
      const original = [...rest];
      const { w, h } = PET_STAGE_SIZE[stage];
      expect(petIdleMap(type, stage, "rest")).toBe(rest);
      for (const moment of MOMENTS) {
        const pose = petIdleMap(type, stage, moment);
        expect(pose).toHaveLength(h);
        expect(pose.at(-1)).not.toMatch(/^\.+$/);
        for (const row of pose) {
          expect(row).toHaveLength(w);
          for (const cell of row) expect(cell === "." || cell in art.palette).toBe(true);
        }
        // Nothing drifts loose: a cell off the ground only floats where rest's does.
        for (const [x, y] of floating(pose)) expect(pose[y][x]).toBe(rest[y][x]);
      }
      for (const moment of ["blink", "fidget"] as const) {
        expect(petIdleMap(type, stage, moment).at(-1)).toBe(rest.at(-1));
      }
      expect(art.frames[0]).toEqual(original);
    });

    it(`${type} ${stage} draws a distinct pose for every moment`, () => {
      const poses = ["rest" as const, ...MOMENTS].map((moment) => petIdleMap(type, stage, moment).join("\n"));
      expect(new Set(poses).size).toBe(poses.length);
    });

    it(`${type} ${stage} sleeps, stretches and yawns with closed eyes and plays with open ones`, () => {
      for (const moment of ["blink", "stretch", "yawn", "sleep", "breathe"] as const) {
        expect(eyes(petIdleMap(type, stage, moment))).toBe(0);
      }
      for (const moment of ["fidget", "crouch", "pounce"] as const) {
        expect(eyes(petIdleMap(type, stage, moment))).toBe(eyes(PET_ART[type][stage].frames[0]));
      }
    });
  }
});

describe("companion idle routines", () => {
  const steps = PET_IDLE_ROUTINES.flat();

  it("plays every drawn pose and every original moment", () => {
    expect(new Set(steps.map((step) => step.moment))).toEqual(new Set(["rest", ...MOMENTS]));
  });

  it("holds poses gently and keeps each routine short", () => {
    for (const { ms } of steps) {
      expect(ms).toBeGreaterThanOrEqual(150);
      expect(ms).toBeLessThanOrEqual(1500);
    }
    for (const routine of PET_IDLE_ROUTINES) {
      expect(routine.reduce((total, step) => total + step.ms, 0)).toBeLessThanOrEqual(12_000);
    }
  });

  it("starts with the original glance and puts one between longer routines", () => {
    const glance = PET_IDLE_ROUTINES[0];
    expect(glance.map((step) => step.moment)).toEqual(["blink", "rest", "fidget"]);
    PET_IDLE_ROUTINES.forEach((routine, index) => {
      expect(routine === glance).toBe(index % 2 === 0);
    });
  });
});
