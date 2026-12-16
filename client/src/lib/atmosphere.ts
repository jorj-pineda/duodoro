// ─────────────────────────────────────────────────────────────────────────────
// Atmosphere — weather, light and ambient sound for each world.
//
// Derived from the wall clock like the rotation, never stored or broadcast:
// both people in a room have the same world, so the same 20-minute slot gives
// them the same weather with no round trip. Two clocks a few seconds apart can
// disagree for those few seconds at a boundary, which is the same tolerance
// the rotation already lives with.
//
// Client only. Weather is decoration, so nothing on the server needs to agree
// with it and it is not part of the cross-package rotation pin.
// ─────────────────────────────────────────────────────────────────────────────

import type { WorldId } from "./avatarData";
import { hash32 } from "./rotation";
import { WEATHER_LIGHT } from "./palette";

export type Weather = "clear" | "rain" | "snow" | "fireflies";

/**
 * Where the room is. Indoors, weather happens on the other side of a window:
 * it is heard and it changes the light, but nothing falls through the ceiling.
 */
export type Setting = "outdoors" | "indoors";

export type NoiseColor = "white" | "pink" | "brown";

/** A slow amplitude wobble, so a noise bed breathes instead of hissing flat. */
export interface Swell {
  hz: number;
  /** 0–1, how far the level dips below `gain` at the bottom of each swell. */
  depth: number;
}

/** One voice of a procedural soundscape. Levels are before the master volume. */
export type SoundLayer =
  | {
      kind: "noise";
      color: NoiseColor;
      filter: "lowpass" | "highpass" | "bandpass";
      frequency: number;
      q?: number;
      gain: number;
      swell?: Swell;
    }
  | { kind: "tone"; frequency: number; gain: number; swell?: Swell };

export interface Soundscape {
  /** Stable identity: the same key is the same sound, so it is not restarted. */
  key: string;
  layers: readonly SoundLayer[];
}

interface WorldAtmosphere {
  setting: Setting;
  /** Weather this world can have, with relative odds per slot. */
  forecast: readonly (readonly [Weather, number])[];
  /** The world's own sound, under whatever the weather adds. */
  bed: readonly SoundLayer[];
}

export const ATMOSPHERES: Record<WorldId, WorldAtmosphere> = {
  forest: {
    setting: "outdoors",
    forecast: [["clear", 3], ["rain", 2], ["fireflies", 2]],
    // Wind through leaves.
    bed: [{ kind: "noise", color: "pink", filter: "bandpass", frequency: 1600, q: 0.7, gain: 0.05, swell: { hz: 0.09, depth: 0.7 } }],
  },
  space: {
    // No air, no weather. The hum is the ship.
    setting: "indoors",
    forecast: [["clear", 1]],
    bed: [
      { kind: "noise", color: "brown", filter: "lowpass", frequency: 140, gain: 0.14 },
      { kind: "tone", frequency: 55, gain: 0.018, swell: { hz: 0.05, depth: 0.5 } },
    ],
  },
  beach: {
    setting: "outdoors",
    forecast: [["clear", 4], ["rain", 1]],
    // Waves: a low swell with foam hissing on the same beat.
    bed: [
      { kind: "noise", color: "brown", filter: "lowpass", frequency: 650, gain: 0.24, swell: { hz: 0.11, depth: 0.85 } },
      { kind: "noise", color: "white", filter: "highpass", frequency: 3200, gain: 0.012, swell: { hz: 0.11, depth: 0.9 } },
    ],
  },
  city: {
    setting: "outdoors",
    forecast: [["clear", 2], ["rain", 2]],
    // Distant traffic.
    bed: [{ kind: "noise", color: "brown", filter: "lowpass", frequency: 260, gain: 0.12, swell: { hz: 0.03, depth: 0.3 } }],
  },
  mountain: {
    setting: "outdoors",
    forecast: [["snow", 3], ["clear", 2]],
    // Wind over a ridge.
    bed: [{ kind: "noise", color: "pink", filter: "bandpass", frequency: 620, q: 1.2, gain: 0.07, swell: { hz: 0.06, depth: 0.8 } }],
  },
  library: {
    setting: "indoors",
    forecast: [["clear", 2], ["rain", 1]],
    bed: [{ kind: "noise", color: "brown", filter: "lowpass", frequency: 220, gain: 0.05 }],
  },
  cafe: {
    setting: "indoors",
    forecast: [["clear", 2], ["rain", 1]],
    // Low murmur that rises and falls like a room of conversations.
    bed: [{ kind: "noise", color: "pink", filter: "bandpass", frequency: 450, q: 0.9, gain: 0.06, swell: { hz: 0.2, depth: 0.35 } }],
  },
  grocery: {
    setting: "indoors",
    forecast: [["clear", 1]],
    // Refrigerators and the mains hum of the lights.
    bed: [
      { kind: "noise", color: "brown", filter: "lowpass", frequency: 300, gain: 0.05 },
      { kind: "tone", frequency: 120, gain: 0.006 },
    ],
  },
};

const WEATHER_SOUND: Record<Weather, Record<Setting, readonly SoundLayer[]>> = {
  clear: { outdoors: [], indoors: [] },
  rain: {
    outdoors: [
      { kind: "noise", color: "white", filter: "bandpass", frequency: 2600, q: 0.5, gain: 0.11 },
      { kind: "noise", color: "brown", filter: "lowpass", frequency: 420, gain: 0.08 },
    ],
    // Against the glass: the hiss is gone, the patter is left.
    indoors: [{ kind: "noise", color: "pink", filter: "lowpass", frequency: 1100, gain: 0.1, swell: { hz: 0.04, depth: 0.3 } }],
  },
  snow: {
    outdoors: [{ kind: "noise", color: "brown", filter: "bandpass", frequency: 480, q: 0.8, gain: 0.1, swell: { hz: 0.07, depth: 0.6 } }],
    indoors: [],
  },
  fireflies: { outdoors: [], indoors: [] },
};

/** What falls or floats in front of the scenery. Never set indoors. */
export type Particles = "rain" | "snow" | "fireflies";

export interface Light {
  color: string;
  opacity: number;
}

const LIGHT: Record<Weather, Record<Setting, Light | null>> = {
  clear: { outdoors: null, indoors: null },
  rain: {
    outdoors: { color: WEATHER_LIGHT.overcast, opacity: 0.2 },
    indoors: { color: WEATHER_LIGHT.overcast, opacity: 0.12 },
  },
  snow: { outdoors: { color: WEATHER_LIGHT.snowfall, opacity: 0.14 }, indoors: null },
  fireflies: { outdoors: { color: WEATHER_LIGHT.dusk, opacity: 0.42 }, indoors: null },
};

export const WEATHER_LABEL: Record<Weather, string> = {
  clear: "Clear",
  rain: "Rain",
  snow: "Snow",
  fireflies: "Fireflies",
};

export interface Conditions {
  weather: Weather;
  setting: Setting;
  particles: Particles | null;
  light: Light | null;
  soundscape: Soundscape;
}

/** Weather holds for this long, so a 25-minute focus sees at most one change. */
export const WEATHER_MS = 20 * 60 * 1000;

export function weatherSlotAt(now: number): number {
  return Math.floor(now / WEATHER_MS);
}

export function nextWeatherChangeAt(now: number): number {
  return (weatherSlotAt(now) + 1) * WEATHER_MS;
}

/** Integer fold of the world id, so each world rolls its own dice per slot. */
function worldSalt(worldId: WorldId): number {
  let h = 0;
  for (let i = 0; i < worldId.length; i++) h = Math.imul(h, 31) + worldId.charCodeAt(i);
  return h | 0;
}

/** The weather in `worldId` at `now`. Integer-only, like the rotation. */
export function weatherAt(worldId: WorldId, now: number): Weather {
  const { forecast } = ATMOSPHERES[worldId];
  const total = forecast.reduce((sum, [, odds]) => sum + odds, 0);
  let roll = hash32(Math.imul(weatherSlotAt(now), 0x9e3779b1) ^ worldSalt(worldId)) % total;
  for (const [weather, odds] of forecast) {
    if (roll < odds) return weather;
    roll -= odds;
  }
  return forecast[0][0];
}

/** Everything the room shows and plays for a world under a given weather. */
export function conditionsFor(worldId: WorldId, weather: Weather): Conditions {
  const { setting, bed } = ATMOSPHERES[worldId];
  return {
    weather,
    setting,
    particles: setting === "outdoors" && weather !== "clear" ? weather : null,
    light: LIGHT[weather][setting],
    soundscape: { key: `${worldId}:${weather}`, layers: [...bed, ...WEATHER_SOUND[weather][setting]] },
  };
}
