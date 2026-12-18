"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import type { WorldId } from "@/lib/avatarData";
import {
  conditionsFor, dayPhaseAt, momentAt, nextMomentChangeAt, nextWeatherChangeAt, tintsAt, weatherAt,
  type Conditions, type DayPhase, type Exposure, type MomentAt, type Soundscape, type Tints, type Weather,
} from "@/lib/atmosphere";
import { ambientSupported, setAmbient } from "@/lib/sounds";

// ── Device preferences ──────────────────────────────────────────────────────
// Local to this browser, like the mute button: one person's rain is not the
// other's business, and neither choice changes what the room shares.

export type AtmospherePref = "weather" | "ambient";

const KEYS: Record<AtmospherePref, string> = { weather: "duodoro-weather", ambient: "duodoro-ambient" };
/** Weather shows until turned off; ambient sound stays silent until asked for. */
const DEFAULTS: Record<AtmospherePref, boolean> = { weather: true, ambient: false };

const memory = new Map<AtmospherePref, boolean>();
const listeners = new Set<() => void>();

export function readAtmospherePref(pref: AtmospherePref): boolean {
  if (memory.has(pref)) return memory.get(pref)!;
  try {
    const raw = localStorage.getItem(KEYS[pref]);
    return raw === "true" ? true : raw === "false" ? false : DEFAULTS[pref];
  } catch {
    return DEFAULTS[pref];
  }
}

/** Returns whether the choice was persisted; it applies for this page either way. */
export function writeAtmospherePref(pref: AtmospherePref, value: boolean): boolean {
  let persisted = false;
  memory.set(pref, value);
  try {
    localStorage.setItem(KEYS[pref], String(value));
    memory.delete(pref);
    persisted = true;
  } catch {
    // Memory keeps it until reload.
  }
  listeners.forEach((fn) => fn());
  return persisted;
}

function subscribePrefs(notify: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && !Object.values(KEYS).includes(event.key)) return;
    notify();
  };
  listeners.add(notify);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(notify);
    window.removeEventListener("storage", onStorage);
  };
}

export function useAtmospherePref(pref: AtmospherePref) {
  const value = useSyncExternalStore(subscribePrefs, () => readAtmospherePref(pref), () => DEFAULTS[pref]);
  const set = useCallback((next: boolean) => writeAtmospherePref(pref, next), [pref]);
  return [value, set] as const;
}

const noSubscription = () => () => {};

export function useAmbientSupported(): boolean {
  return useSyncExternalStore(noSubscription, ambientSupported, () => true);
}

// ── The clock ───────────────────────────────────────────────────────────────

/** The light is re-read this often; CSS eases it between readings. */
const SKY_TICK_MS = 3000;
const nextTick = (now: number) => (Math.floor(now / SKY_TICK_MS) + 1) * SKY_TICK_MS;

/**
 * A subscription that notifies at each `nextAt` and whenever the tab comes
 * back, because timers in a background tab can be held back past a boundary.
 * Snapshots are compared, so a notification that changes nothing renders nothing.
 */
function clock(nextAt: (now: number) => number) {
  return (notify: () => void) => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      clearTimeout(timer);
      const now = Date.now();
      timer = setTimeout(() => { notify(); schedule(); }, Math.max(0, nextAt(now) - now) + 50);
    };
    const onVisible = () => { if (document.visibilityState === "visible") { notify(); schedule(); } };
    schedule();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  };
}

const weatherClock = clock(nextWeatherChangeAt);
const phaseClock = clock(nextTick);

/** The weather now in `worldId`, re-read when the slot turns over. */
export function useWeather(worldId: WorldId): Weather {
  const snapshot = useCallback(() => weatherAt(worldId, Date.now()), [worldId]);
  return useSyncExternalStore(weatherClock, snapshot, () => "clear");
}

export function useDayPhase(): DayPhase {
  return useSyncExternalStore(phaseClock, () => dayPhaseAt(Date.now()), () => "day");
}

/** The room's conditions, honouring this device's weather preference. */
export function useRoomConditions(worldId: WorldId): Conditions {
  const weather = useWeather(worldId);
  const phase = useDayPhase();
  const [weatherOn] = useAtmospherePref("weather");
  const effective = weatherOn ? weather : "clear";
  const time = weatherOn ? phase : null;
  return useMemo(() => conditionsFor(worldId, effective, time), [worldId, effective, time]);
}

// ── The sky ─────────────────────────────────────────────────────────────────

export interface SkyView {
  tints: Tints;
  moment: (MomentAt & { /** How far in it already was when this view first saw it. */ into: number }) | null;
}

const NO_SKY: SkyView = { tints: { dawn: 0, sunset: 0, night: 0 }, moment: null };

/**
 * Reads the sky for one room, returning the previous view while nothing a
 * viewer could see has changed, as useSyncExternalStore requires.
 */
function skyReader(worldId: WorldId, exposure: Exposure): () => SkyView {
  let last = NO_SKY;
  return () => {
    if (exposure === "sealed") return NO_SKY;
    const now = Date.now();
    const tints = tintsAt(now);
    const found = exposure === "open" ? momentAt(worldId, now) : null;
    const same = last.moment && found && last.moment.start === found.start;
    const moment = same ? last.moment : found && { ...found, into: now - found.start };
    if (moment === last.moment && tints.dawn === last.tints.dawn && tints.sunset === last.tints.sunset && tints.night === last.tints.night) return last;
    last = { tints, moment };
    return last;
  };
}

/** How the sky over `worldId` looks now, as far as a room with `exposure` can see it. */
export function useSky(worldId: WorldId, exposure: Exposure): SkyView {
  const subscribe = useMemo(() => clock((now) => Math.min(nextTick(now), nextMomentChangeAt(worldId, now))), [worldId]);
  const snapshot = useMemo(() => skyReader(worldId, exposure), [worldId, exposure]);
  return useSyncExternalStore(subscribe, snapshot, () => NO_SKY);
}

/**
 * Plays `scape` while `active` (in a room) and ambient sound is opted in.
 * Leaving, switching off and unmounting all stop it; a new world or weather
 * crossfades. The mute button is honoured inside the sound manager.
 */
export function useAmbientSoundscape(scape: Soundscape, active: boolean) {
  const [enabled] = useAtmospherePref("ambient");
  const playing = active && enabled;
  useEffect(() => {
    if (!playing) return;
    setAmbient(scape);
    return () => setAmbient(null);
  }, [playing, scape]);
}
