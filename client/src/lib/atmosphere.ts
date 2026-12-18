// ─────────────────────────────────────────────────────────────────────────────
// Atmosphere — weather, time of day, light and ambient sound for each world.
//
// Derived from the wall clock like the rotation, never stored or broadcast:
// both people in a room have the same world, so the same 20-minute slot gives
// them the same weather, and the same minute the same hour of a 24-minute day,
// with no round trip. Two clocks a few seconds apart can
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

/**
 * How much of the sky a room can see. `open` gets the whole day: the sky turns,
 * stars come out and rare moments happen. `window` only feels the light
 * change. `sealed` is lit the same at every hour: a ship, a shop with no
 * windows, or a room whose weather has been switched off.
 */
export type Exposure = "open" | "window" | "sealed";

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
  sky: Exposure;
  /** Rare moments this world can have, in the order they are tried. */
  moments: readonly Moment[];
  /** Weather this world can have, with relative odds per slot. */
  forecast: readonly (readonly [Weather, number])[];
  /** The world's own sound, under whatever the weather adds. */
  bed: readonly SoundLayer[];
}

export const ATMOSPHERES: Record<WorldId, WorldAtmosphere> = {
  forest: {
    setting: "outdoors",
    sky: "open",
    moments: ["shooting-star", "butterflies", "rainbow"],
    forecast: [["clear", 3], ["rain", 2], ["fireflies", 2]],
    // Wind through leaves.
    bed: [{ kind: "noise", color: "pink", filter: "bandpass", frequency: 1600, q: 0.7, gain: 0.05, swell: { hz: 0.09, depth: 0.7 } }],
  },
  space: {
    // No air, no weather. The hum is the ship.
    setting: "indoors",
    sky: "sealed",
    moments: [],
    forecast: [["clear", 1]],
    bed: [
      { kind: "noise", color: "brown", filter: "lowpass", frequency: 140, gain: 0.14 },
      { kind: "tone", frequency: 55, gain: 0.018, swell: { hz: 0.05, depth: 0.5 } },
    ],
  },
  beach: {
    setting: "outdoors",
    sky: "open",
    moments: ["shooting-star", "rainbow"],
    forecast: [["clear", 4], ["rain", 1]],
    // Waves: a low swell with foam hissing on the same beat.
    bed: [
      { kind: "noise", color: "brown", filter: "lowpass", frequency: 650, gain: 0.24, swell: { hz: 0.11, depth: 0.85 } },
      { kind: "noise", color: "white", filter: "highpass", frequency: 3200, gain: 0.012, swell: { hz: 0.11, depth: 0.9 } },
    ],
  },
  city: {
    setting: "outdoors",
    sky: "open",
    moments: ["shooting-star"],
    forecast: [["clear", 2], ["rain", 2]],
    // Distant traffic.
    bed: [{ kind: "noise", color: "brown", filter: "lowpass", frequency: 260, gain: 0.12, swell: { hz: 0.03, depth: 0.3 } }],
  },
  mountain: {
    setting: "outdoors",
    sky: "open",
    moments: ["shooting-star"],
    forecast: [["snow", 3], ["clear", 2]],
    // Wind over a ridge.
    bed: [{ kind: "noise", color: "pink", filter: "bandpass", frequency: 620, q: 1.2, gain: 0.07, swell: { hz: 0.06, depth: 0.8 } }],
  },
  library: {
    setting: "indoors",
    sky: "window",
    moments: [],
    forecast: [["clear", 2], ["rain", 1]],
    bed: [{ kind: "noise", color: "brown", filter: "lowpass", frequency: 220, gain: 0.05 }],
  },
  cafe: {
    setting: "indoors",
    sky: "window",
    moments: [],
    forecast: [["clear", 2], ["rain", 1]],
    // Low murmur that rises and falls like a room of conversations.
    bed: [{ kind: "noise", color: "pink", filter: "bandpass", frequency: 450, q: 0.9, gain: 0.06, swell: { hz: 0.2, depth: 0.35 } }],
  },
  grocery: {
    setting: "indoors",
    sky: "sealed",
    moments: [],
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
  // The dark comes from the time of day now; fireflies only come out in it.
  fireflies: { outdoors: null, indoors: null },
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
  sky: Exposure;
  /** The time of day, or null when this device keeps the room as painted. */
  phase: DayPhase | null;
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

/**
 * Everything the room shows and plays for a world under a given weather at a
 * given time of day. `phase` is null when this device has switched weather
 * off: the room keeps its painted light and its sky stops turning.
 */
export function conditionsFor(worldId: WorldId, forecast: Weather, phase: DayPhase | null): Conditions {
  const { setting, bed, sky } = ATMOSPHERES[worldId];
  const weather = forecast === "fireflies" && (phase === "day" || phase === "dawn") ? "clear" : forecast;
  return {
    weather,
    setting,
    sky: phase === null ? "sealed" : sky,
    phase,
    particles: setting === "outdoors" && weather !== "clear" ? weather : null,
    light: LIGHT[weather][setting],
    soundscape: { key: `${worldId}:${weather}`, layers: [...bed, ...WEATHER_SOUND[weather][setting]] },
  };
}

// ── Time of day ─────────────────────────────────────────────────────────────

export type DayPhase = "dawn" | "day" | "sunset" | "night";

/** The colours a sky can turn. Day is the world as painted, so it has none. */
export type Tint = "dawn" | "sunset" | "night";
export const TINTS: readonly Tint[] = ["dawn", "sunset", "night"];
export type Tints = Readonly<Record<Tint, number>>;

/**
 * A whole day passes in this long, an hour for each minute of the clock, so a
 * 25-minute focus sees dawn, day, sunset and night once each.
 */
export const DAY_MS = 24 * 60 * 1000;
const HOUR_MS = DAY_MS / 24;

/**
 * How much of each tint covers the sky through the day, linear between rows.
 * Each turn takes an hour and a half, so the light never jumps.
 */
const DAY_CURVE: readonly (readonly [hour: number, tints: Tints])[] = [
  [0, { dawn: 0, sunset: 0, night: 1 }],
  [4.5, { dawn: 0, sunset: 0, night: 1 }],
  [6, { dawn: 1, sunset: 0, night: 0 }],
  [7.5, { dawn: 0, sunset: 0, night: 0 }],
  [16.5, { dawn: 0, sunset: 0, night: 0 }],
  [18, { dawn: 0, sunset: 1, night: 0 }],
  [19.5, { dawn: 0, sunset: 0, night: 1 }],
  [24, { dawn: 0, sunset: 0, night: 1 }],
];

/** How strongly each tint washes over the scenery, by how much sky the room sees. */
export const WASH: Record<Exposure, Tints> = {
  open: { dawn: 0.12, sunset: 0.16, night: 0.46 },
  window: { dawn: 0.06, sunset: 0.1, night: 0.24 },
  sealed: { dawn: 0, sunset: 0, night: 0 },
};

/** The tints at `now`, to the nearest hundredth so an unchanged sky compares equal. */
export function tintsAt(now: number): Tints {
  const ms = ((now % DAY_MS) + DAY_MS) % DAY_MS;
  let i = 1;
  while (DAY_CURVE[i][0] * HOUR_MS <= ms && i < DAY_CURVE.length - 1) i++;
  const [fromHour, from] = DAY_CURVE[i - 1];
  const [toHour, to] = DAY_CURVE[i];
  const t = (ms - fromHour * HOUR_MS) / ((toHour - fromHour) * HOUR_MS);
  const mix = (tint: Tint) => Math.round((from[tint] + (to[tint] - from[tint]) * t) * 100) / 100;
  return { dawn: mix("dawn"), sunset: mix("sunset"), night: mix("night") };
}

/** Whichever tint holds most of the sky, or day when none holds half. */
export function dayPhaseOf(tints: Tints): DayPhase {
  return TINTS.find((tint) => tints[tint] >= 0.5) ?? "day";
}

export function dayPhaseAt(now: number): DayPhase {
  return dayPhaseOf(tintsAt(now));
}

// ── Moments ─────────────────────────────────────────────────────────────────
// Rare and brief: a few times a session at most, and only when the sky fits.
// Rolled from the clock like the weather, so both people see the same star.

export type Moment = "shooting-star" | "butterflies" | "rainbow";

interface MomentRule {
  phases: readonly DayPhase[];
  ms: number;
  /** What the sky must be doing when it starts. */
  needs: "clear" | "after-rain";
}

const MOMENT_RULES: Record<Moment, MomentRule> = {
  "shooting-star": { phases: ["night"], ms: 1600, needs: "clear" },
  butterflies: { phases: ["day"], ms: 14_000, needs: "clear" },
  rainbow: { phases: ["dawn", "day", "sunset"], ms: 45_000, needs: "after-rain" },
};

/** Each slot has one chance in `MOMENT_ODDS` of a moment. */
export const MOMENT_SLOT_MS = 3 * 60 * 1000;
const MOMENT_ODDS = 3;
const LONGEST_MOMENT_MS = Math.max(...Object.values(MOMENT_RULES).map((rule) => rule.ms));
/** A rainbow follows rain only while the rain is fresh. */
const AFTER_RAIN_MS = 6 * 60 * 1000;

export interface MomentAt {
  kind: Moment;
  start: number;
  end: number;
}

function skyAllows(worldId: WorldId, needs: MomentRule["needs"], at: number): boolean {
  const now = weatherAt(worldId, at);
  if (needs === "clear") return now === "clear" || now === "fireflies";
  return now !== "rain" && weatherAt(worldId, at - WEATHER_MS) === "rain" && at % WEATHER_MS < AFTER_RAIN_MS;
}

/** The moment, if any, that slot `slot` holds in `worldId`. */
function momentInSlot(worldId: WorldId, slot: number): MomentAt | null {
  const { moments, sky } = ATMOSPHERES[worldId];
  if (sky !== "open" || moments.length === 0) return null;
  const roll = hash32(Math.imul(slot, 0x85ebca6b) ^ worldSalt(worldId) ^ 0x27d4eb2f);
  if (roll % MOMENT_ODDS !== 0) return null;
  // Whole seconds into the slot, early enough that even the longest ends in it.
  const start = slot * MOMENT_SLOT_MS + (Math.floor(roll / MOMENT_ODDS) % ((MOMENT_SLOT_MS - LONGEST_MOMENT_MS) / 1000)) * 1000;
  const phase = dayPhaseAt(start);
  const kind = moments.find((m) => MOMENT_RULES[m].phases.includes(phase) && skyAllows(worldId, MOMENT_RULES[m].needs, start));
  return kind ? { kind, start, end: start + MOMENT_RULES[kind].ms } : null;
}

/** The moment happening in `worldId` at `now`, if one is. */
export function momentAt(worldId: WorldId, now: number): MomentAt | null {
  const moment = momentInSlot(worldId, Math.floor(now / MOMENT_SLOT_MS));
  return moment && now >= moment.start && now < moment.end ? moment : null;
}

/** When `momentAt` can next change: this slot's moment starting or ending, or the next slot. */
export function nextMomentChangeAt(worldId: WorldId, now: number): number {
  const slot = Math.floor(now / MOMENT_SLOT_MS);
  const moment = momentInSlot(worldId, slot);
  if (moment && now < moment.start) return moment.start;
  if (moment && now < moment.end) return moment.end;
  return (slot + 1) * MOMENT_SLOT_MS;
}
