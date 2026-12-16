"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import type { WorldId } from "@/lib/avatarData";
import { conditionsFor, nextWeatherChangeAt, weatherAt, type Conditions, type Soundscape, type Weather } from "@/lib/atmosphere";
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

// ── Weather ─────────────────────────────────────────────────────────────────

/** The weather now in `worldId`, re-read when the slot turns over. */
export function useWeather(worldId: WorldId): Weather {
  const subscribe = useCallback((notify: () => void) => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { notify(); schedule(); }, Math.max(0, nextWeatherChangeAt(Date.now()) - Date.now()) + 50);
    };
    // Timers in a background tab can be held back past the boundary.
    const onVisible = () => { if (document.visibilityState === "visible") { notify(); schedule(); } };
    schedule();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  const snapshot = useCallback(() => weatherAt(worldId, Date.now()), [worldId]);
  return useSyncExternalStore(subscribe, snapshot, () => "clear");
}

/** The room's conditions, honouring this device's weather preference. */
export function useRoomConditions(worldId: WorldId): Conditions {
  const weather = useWeather(worldId);
  const [weatherOn] = useAtmospherePref("weather");
  const effective = weatherOn ? weather : "clear";
  return useMemo(() => conditionsFor(worldId, effective), [worldId, effective]);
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
