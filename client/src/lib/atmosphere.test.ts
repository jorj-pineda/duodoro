import { describe, expect, it } from "vitest";
import { WORLDS, type WorldId } from "./avatarData";
import { ROTATION_WORLDS } from "./rotation";
import {
  ATMOSPHERES,
  DAY_MS,
  MOMENT_SLOT_MS,
  WEATHER_MS,
  conditionsFor,
  dayPhaseAt,
  momentAt,
  nextMomentChangeAt,
  nextWeatherChangeAt,
  tintsAt,
  weatherAt,
  type DayPhase,
  type MomentAt,
  type Weather,
} from "./atmosphere";
import { rainbowArc } from "./weatherArt";

const WORLD_IDS = WORLDS.map((w) => w.id as WorldId);
const T0 = Date.UTC(2026, 11, 16, 9, 0, 0);

describe("atmosphere registry", () => {
  it("covers every world in the rotation", () => {
    for (const id of ROTATION_WORLDS) expect(ATMOSPHERES[id]).toBeDefined();
  });

  it("never rains, snows or glows inside", () => {
    for (const id of WORLD_IDS) {
      if (ATMOSPHERES[id].setting !== "indoors") continue;
      for (const [weather] of ATMOSPHERES[id].forecast) expect(conditionsFor(id, weather, "night").particles).toBeNull();
    }
  });

  it("keeps every soundscape quiet and audible", () => {
    for (const id of WORLD_IDS) {
      for (const [weather] of ATMOSPHERES[id].forecast) {
        const { soundscape } = conditionsFor(id, weather, "night");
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
    expect(conditionsFor("forest", "clear", "night").light).toBeNull();
    expect(conditionsFor("city", "rain", "night").light!.opacity).toBeGreaterThan(conditionsFor("cafe", "rain", "night").light!.opacity);
  });

  it("adds the rain to an interior's sound without drawing it", () => {
    const dry = conditionsFor("library", "clear", "night");
    const wet = conditionsFor("library", "rain", "night");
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

// One minute of the clock is one hour of the day.
const DAY0 = Math.floor(T0 / DAY_MS) * DAY_MS;
const hour = (h: number) => DAY0 + h * 60_000;

describe("time of day", () => {
  it("is night at three, dawn at six, plain day at noon and sunset at six in the evening", () => {
    expect(tintsAt(hour(3))).toEqual({ dawn: 0, sunset: 0, night: 1 });
    expect(tintsAt(hour(6))).toEqual({ dawn: 1, sunset: 0, night: 0 });
    expect(tintsAt(hour(12))).toEqual({ dawn: 0, sunset: 0, night: 0 });
    expect(tintsAt(hour(18))).toEqual({ dawn: 0, sunset: 1, night: 0 });
    expect([3, 6, 12, 18, 23].map((h) => dayPhaseAt(hour(h)))).toEqual(["night", "dawn", "day", "sunset", "night"]);
  });

  it("shows a whole day, night included, inside one 25-minute focus whenever it starts", () => {
    for (let start = DAY0; start < DAY0 + DAY_MS; start += 37_000) {
      const seen = new Set<DayPhase>();
      for (let t = start; t <= start + 25 * 60_000; t += 15_000) seen.add(dayPhaseAt(t));
      expect(seen).toEqual(new Set(["dawn", "day", "sunset", "night"]));
    }
  });

  it("turns gradually: no second moves any tint by more than two hundredths", () => {
    let prev = tintsAt(DAY0 - 1000);
    for (let t = DAY0; t < DAY0 + DAY_MS; t += 1000) {
      const next = tintsAt(t);
      for (const tint of ["dawn", "sunset", "night"] as const) expect(Math.abs(next[tint] - prev[tint])).toBeLessThanOrEqual(0.02 + 1e-9);
      prev = next;
    }
  });

  it("repeats every day and agrees across midnight", () => {
    expect(tintsAt(hour(5.5) + 3 * DAY_MS)).toEqual(tintsAt(hour(5.5)));
    expect(tintsAt(DAY0 - 1)).toEqual(tintsAt(DAY0));
  });

  it("only brings fireflies out after dark", () => {
    for (const phase of ["dawn", "day"] as const) {
      const lit = conditionsFor("forest", "fireflies", phase);
      expect([lit.weather, lit.particles]).toEqual(["clear", null]);
    }
    for (const phase of ["sunset", "night"] as const) {
      const dark = conditionsFor("forest", "fireflies", phase);
      expect([dark.weather, dark.particles]).toEqual(["fireflies", "fireflies"]);
    }
  });

  it("lets interiors feel the hour through their windows, and keeps the ship and the shop as painted", () => {
    expect(conditionsFor("forest", "clear", "night").sky).toBe("open");
    expect(conditionsFor("cafe", "clear", "night").sky).toBe("window");
    expect(conditionsFor("library", "clear", "night").sky).toBe("window");
    expect(conditionsFor("space", "clear", "night").sky).toBe("sealed");
    expect(conditionsFor("grocery", "clear", "night").sky).toBe("sealed");
  });

  it("stops the sky turning when this device has switched weather off", () => {
    const off = conditionsFor("forest", "clear", null);
    expect(off.sky).toBe("sealed");
    expect(off.phase).toBeNull();
  });
});

/** Every moment in `worldId` over `days` days, found by reading every second. */
function momentsOver(worldId: WorldId, days: number): MomentAt[] {
  const found = new Map<number, MomentAt>();
  for (let t = DAY0; t < DAY0 + days * DAY_MS; t += 1000) {
    const m = momentAt(worldId, t);
    if (m) found.set(m.start, m);
  }
  return [...found.values()];
}

describe("moments", () => {
  const week = 7 * 24 * 60; // seven real days, in 24-minute days
  const forest = momentsOver("forest", week / 24);

  it("happens in the forest in every kind it allows", () => {
    expect(new Set(forest.map((m) => m.kind))).toEqual(new Set(["shooting-star", "butterflies", "rainbow"]));
  });

  it("is rare and brief: a few a session at most, and never on screen for long", () => {
    const hours = (week / 24) * DAY_MS / 3_600_000;
    expect(forest.length / hours).toBeLessThanOrEqual(8);
    expect(forest.length / hours).toBeGreaterThanOrEqual(1);
    const shown = forest.reduce((sum, m) => sum + (m.end - m.start), 0);
    expect(shown / (hours * 3_600_000)).toBeLessThan(0.05);
    for (const m of forest) expect(m.end - m.start).toBeLessThanOrEqual(45_000);
  });

  it("only happens when the sky fits it", () => {
    for (const id of ["forest", "beach", "city", "mountain"] as const) {
      for (const m of momentsOver(id, 3)) {
        const phase = dayPhaseAt(m.start);
        const weather = weatherAt(id, m.start);
        if (m.kind === "shooting-star") {
          expect(phase).toBe("night");
          expect(["clear", "fireflies"]).toContain(weather);
        } else if (m.kind === "butterflies") {
          expect(phase).toBe("day");
          // Fireflies wait for dark, so a fireflies slot is a clear day.
          expect(conditionsFor(id, weather, phase).weather).toBe("clear");
        } else {
          expect(phase).not.toBe("night");
          expect(weather).not.toBe("rain");
          expect(weatherAt(id, m.start - WEATHER_MS)).toBe("rain");
          expect(m.start % WEATHER_MS).toBeLessThan(6 * 60_000);
        }
        expect(ATMOSPHERES[id].moments).toContain(m.kind);
      }
    }
  });

  it("never happens indoors or on the moon", () => {
    for (const id of ["space", "library", "cafe", "grocery"] as const) expect(momentsOver(id, 2)).toEqual([]);
  });

  it("starts and ends at the same instant for both people, and never crosses into the next slot", () => {
    for (const m of forest) {
      expect(m.start % 1000).toBe(0);
      expect(Math.floor(m.start / MOMENT_SLOT_MS)).toBe(Math.floor((m.end - 1) / MOMENT_SLOT_MS));
      expect(momentAt("forest", m.start - 1)).toBeNull();
      expect(momentAt("forest", m.end - 1)).toEqual(m);
      expect(momentAt("forest", m.end)).toBeNull();
    }
  });

  it("tells the clock when to wake, so no moment is slept through", () => {
    const woken = new Set<number>();
    for (let t = DAY0; t < DAY0 + 2 * DAY_MS; t = nextMomentChangeAt("forest", t)) {
      const m = momentAt("forest", t);
      if (m) woken.add(m.start);
    }
    expect([...woken].sort()).toEqual(momentsOver("forest", 2).map((m) => m.start).sort());
  });
});

describe("rainbow art", () => {
  it("is a symmetric arc of bands, outermost first, each as thick as asked", () => {
    const radius = 30;
    const arc = rainbowArc(radius, 5, 2);
    expect(arc).toHaveLength(radius + 1);
    for (const row of arc) expect([...row].reverse().join("")).toBe(row);
    const middle = arc.map((row) => row[radius]).join("");
    expect(middle.replace(/\./g, "")).toBe("0011223344");
  });
});
