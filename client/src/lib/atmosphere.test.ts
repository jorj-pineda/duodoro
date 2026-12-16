import { describe, expect, it } from "vitest";
import { WORLDS, type WorldId } from "./avatarData";
import { ROTATION_WORLDS } from "./rotation";
import {
  ATMOSPHERES,
  WEATHER_MS,
  conditionsFor,
  nextWeatherChangeAt,
  weatherAt,
  type Weather,
} from "./atmosphere";

const WORLD_IDS = WORLDS.map((w) => w.id as WorldId);
const T0 = Date.UTC(2026, 11, 16, 9, 0, 0);

describe("atmosphere registry", () => {
  it("covers every world in the rotation", () => {
    for (const id of ROTATION_WORLDS) expect(ATMOSPHERES[id]).toBeDefined();
  });

  it("never rains, snows or glows inside", () => {
    for (const id of WORLD_IDS) {
      if (ATMOSPHERES[id].setting !== "indoors") continue;
      for (const [weather] of ATMOSPHERES[id].forecast) expect(conditionsFor(id, weather).particles).toBeNull();
    }
  });

  it("keeps every soundscape quiet and audible", () => {
    for (const id of WORLD_IDS) {
      for (const [weather] of ATMOSPHERES[id].forecast) {
        const { soundscape } = conditionsFor(id, weather);
        expect(soundscape.layers.length).toBeGreaterThan(0);
        for (const layer of soundscape.layers) {
          expect(layer.gain).toBeGreaterThan(0);
          expect(layer.gain).toBeLessThanOrEqual(0.25);
          expect(layer.frequency).toBeGreaterThanOrEqual(40);
          expect(layer.frequency).toBeLessThanOrEqual(8000);
        }
      }
    }
  });

  it("gives clear weather no light change and rain a darker one outdoors than in", () => {
    expect(conditionsFor("forest", "clear").light).toBeNull();
    expect(conditionsFor("city", "rain").light!.opacity).toBeGreaterThan(conditionsFor("cafe", "rain").light!.opacity);
  });

  it("adds the rain to an interior's sound without drawing it", () => {
    const dry = conditionsFor("library", "clear");
    const wet = conditionsFor("library", "rain");
    expect(wet.particles).toBeNull();
    expect(wet.soundscape.layers.length).toBeGreaterThan(dry.soundscape.layers.length);
    expect(wet.soundscape.key).not.toBe(dry.soundscape.key);
  });
});

describe("weatherAt", () => {
  it("only ever picks weather from the world's own forecast", () => {
    for (const id of WORLD_IDS) {
      const allowed = new Set<Weather>(ATMOSPHERES[id].forecast.map(([w]) => w));
      for (let slot = 0; slot < 200; slot++) expect(allowed).toContain(weatherAt(id, T0 + slot * WEATHER_MS));
    }
  });

  it("gives both people in a room the same weather for the whole slot", () => {
    const start = Math.floor(T0 / WEATHER_MS) * WEATHER_MS;
    for (const id of WORLD_IDS) {
      const first = weatherAt(id, start);
      for (const offset of [1, 61_000, WEATHER_MS / 2, WEATHER_MS - 1]) expect(weatherAt(id, start + offset)).toBe(first);
    }
  });

  it("changes only on a slot boundary", () => {
    const now = T0 + 123_456;
    const next = nextWeatherChangeAt(now);
    expect(next % WEATHER_MS).toBe(0);
    expect(next).toBeGreaterThan(now);
    expect(next - now).toBeLessThanOrEqual(WEATHER_MS);
  });

  it("varies over a day where the forecast allows it", () => {
    for (const id of WORLD_IDS) {
      const seen = new Set(Array.from({ length: 72 }, (_, i) => weatherAt(id, T0 + i * WEATHER_MS)));
      expect(seen.size).toBe(ATMOSPHERES[id].forecast.length);
    }
  });

  // Pinned so a change to the hash or the odds is a visible decision. During a
  // deploy two people in one room can run different builds, and a quiet change
  // here is what would show only one of them rain.
  it("matches the pinned forecast", () => {
    const pinned = WORLD_IDS.map((id) => [id, Array.from({ length: 6 }, (_, i) => weatherAt(id, T0 + i * WEATHER_MS)).join(",")]);
    expect(Object.fromEntries(pinned)).toMatchInlineSnapshot(`
      {
        "beach": "clear,clear,clear,clear,clear,clear",
        "cafe": "clear,clear,rain,rain,rain,clear",
        "city": "clear,clear,clear,rain,rain,rain",
        "forest": "fireflies,rain,fireflies,fireflies,fireflies,clear",
        "grocery": "clear,clear,clear,clear,clear,clear",
        "library": "clear,clear,clear,clear,rain,clear",
        "mountain": "snow,snow,clear,clear,snow,snow",
        "space": "clear,clear,clear,clear,clear,clear",
      }
    `);
  });
});
