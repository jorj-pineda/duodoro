// ─────────────────────────────────────────────────────────────────────────────
// Sound Manager
//
// DROP your audio files into:  client/public/sounds/
//
// Expected files (see FILES below for the exact name each key maps to):
//   victory.mp3       — celebration jingle (played when focus session ends)
//   break-start.mp3   — short chime for break start
//   break-finished.wav — short chime when the break ends
//   session-start.mp3 — short chime for focus start
//   click.wav         — UI click feedback
//
// Files are loaded on first play and cached. Missing files are silently ignored.
//
// To swap any of these for your own, drop the file in and update FILES —
// the extension is explicit precisely so formats can be mixed.
// Ambient soundscapes are synthesised rather than loaded: see the bottom of
// this file. They share the mute flag, so the one speaker button silences
// everything the app can play.
// ─────────────────────────────────────────────────────────────────────────────

import type { NoiseColor, SoundLayer, Soundscape } from "./atmosphere";

type SoundName = 'victory' | 'break-start' | 'session-start' | 'break-finished' | 'click';

const FILES: Record<SoundName, string> = {
  victory: 'victory.mp3',
  'break-start': 'break-start.mp3',
  'break-finished': 'break-finished.wav',
  'session-start': 'session-start.mp3',
  click: 'click.wav',
};

// Clicks fire constantly; at full volume the tick gets tiring fast.
const DEFAULT_VOLUME: Partial<Record<SoundName, number>> = { click: 0.25, 'break-finished': 0.65 };

const cache: Partial<Record<SoundName, HTMLAudioElement>> = {};

// ── Mute ─────────────────────────────────────────────────────────────────────
// One module-level flag rather than a React context: playSound is called from
// useGameSession's socket handlers, which aren't inside a provider and can fire
// while nothing is mounted. Kept in sync across every toggle instance by the
// listener set below, which useSound subscribes to.

const MUTE_KEY = "duodoro-muted";

let muted = readStoredMute();
const listeners = new Set<() => void>();

function readStoredMute(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === "true";
  } catch {
    // SSR, or localStorage blocked in private mode — default to audible.
    return false;
  }
}

export function isMuted(): boolean {
  return muted;
}

export function setMuted(next: boolean): void {
  muted = next;
  try {
    localStorage.setItem(MUTE_KEY, String(next));
  } catch {
    // Unavailable — the choice still holds for this page's lifetime.
  }
  // Stop whatever is already playing, or muting mid-jingle does nothing until
  // the current clip finishes.
  if (next) {
    for (const audio of Object.values(cache)) {
      audio?.pause();
    }
  }
  syncAmbient();
  listeners.forEach((fn) => fn());
}

export function subscribeMuted(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function playSound(name: SoundName, volume?: number): void {
  if (muted) return;
  try {
    if (!cache[name]) {
      cache[name] = new Audio(`/sounds/${FILES[name]}`);
    }
    const audio = cache[name]!;
    audio.currentTime = 0;
    audio.volume = volume ?? DEFAULT_VOLUME[name] ?? 0.8;
    audio.play().catch(() => {
      // File missing or autoplay blocked — silently skip
    });
  } catch {
    // DOM not available (SSR) or other error — silently skip
  }
}

// ── Ambient soundscape ───────────────────────────────────────────────────────
// Procedural noise beds built from Web Audio nodes: no files, no network, a few
// filters and gains per world. One soundscape plays at a time. `setAmbient`
// says what should be playing; `syncAmbient` makes the audio graph match that
// and the mute flag, so muting, unmuting, swapping worlds and leaving the room
// are all the same operation.
//
// Browsers start an AudioContext suspended until the page has had a user
// gesture. Resuming is retried on the next pointer or key press rather than
// assumed, so a stored opt-in on a fresh page load waits quietly instead of
// throwing or nagging.

/** Master level for the whole soundscape: background, well under the chimes. */
const AMBIENT_VOLUME = 0.5;
const FADE_IN_S = 1.5;
const FADE_OUT_S = 0.8;
const MUTE_FADE_S = 0.05;
const NOISE_SECONDS = 4;

interface Voice {
  key: string;
  gain: GainNode;
  sources: AudioScheduledSourceNode[];
  nodes: AudioNode[];
}

let wanted: Soundscape | null = null;
let context: AudioContext | null = null;
let voice: Voice | null = null;
const noise = new Map<NoiseColor, AudioBuffer>();
let gestureArmed = false;

type ContextConstructor = new () => AudioContext;

function contextConstructor(): ContextConstructor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { AudioContext?: ContextConstructor; webkitAudioContext?: ContextConstructor };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/** Whether this browser can synthesise ambient sound at all. */
export function ambientSupported(): boolean {
  return contextConstructor() !== null;
}

/** Play `scape` while unmuted, or stop ambient sound with `null`. */
export function setAmbient(scape: Soundscape | null): void {
  wanted = scape;
  syncAmbient();
}

/**
 * Create and resume the audio context inside a user gesture. Safari only lets
 * a context start from the gesture's own call stack, and the soundscape itself
 * starts a render later, from an effect.
 */
export function unlockAmbient(): void {
  const ctx = ensureContext();
  if (ctx && ctx.state !== "running") ctx.resume().catch(() => {});
}

function syncAmbient(): void {
  const target = muted ? null : wanted;
  if (voice && voice.key !== target?.key) {
    // Muting is a request for silence now; a world or weather change crossfades.
    fadeOut(voice, muted ? MUTE_FADE_S : FADE_OUT_S);
    voice = null;
  }
  if (!target) return;
  const ctx = ensureContext();
  if (!ctx) return;
  resumeContext(ctx);
  if (!voice) voice = startVoice(ctx, target);
}

function ensureContext(): AudioContext | null {
  if (context) return context;
  const Ctor = contextConstructor();
  if (!Ctor) return null;
  try {
    context = new Ctor();
  } catch {
    return null;
  }
  return context;
}

function resumeContext(ctx: AudioContext): void {
  if (ctx.state === "running") return;
  ctx.resume().catch(() => {});
  if (gestureArmed) return;
  gestureArmed = true;
  const retry = () => {
    window.removeEventListener("pointerdown", retry, true);
    window.removeEventListener("keydown", retry, true);
    gestureArmed = false;
    if (context && !muted && wanted) context.resume().catch(() => {});
  };
  window.addEventListener("pointerdown", retry, true);
  window.addEventListener("keydown", retry, true);
}

function startVoice(ctx: AudioContext, scape: Soundscape): Voice | null {
  try {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(AMBIENT_VOLUME, ctx.currentTime + FADE_IN_S);
    gain.connect(ctx.destination);
    const built: Voice = { key: scape.key, gain, sources: [], nodes: [gain] };
    for (const layer of scape.layers) buildLayer(ctx, layer, built);
    for (const source of built.sources) source.start();
    return built;
  } catch {
    return null;
  }
}

function buildLayer(ctx: AudioContext, layer: SoundLayer, into: Voice): void {
  const level = ctx.createGain();
  const steady = layer.gain * (1 - (layer.swell?.depth ?? 0) / 2);
  level.gain.value = steady;
  level.connect(into.gain);
  into.nodes.push(level);

  if (layer.kind === "noise") {
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer(ctx, layer.color);
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = layer.filter;
    filter.frequency.value = layer.frequency;
    if (layer.q !== undefined) filter.Q.value = layer.q;
    source.connect(filter);
    filter.connect(level);
    into.sources.push(source);
    into.nodes.push(source, filter);
  } else {
    const tone = ctx.createOscillator();
    tone.frequency.value = layer.frequency;
    tone.connect(level);
    into.sources.push(tone);
    into.nodes.push(tone);
  }

  if (layer.swell) {
    const lfo = ctx.createOscillator();
    lfo.frequency.value = layer.swell.hz;
    const depth = ctx.createGain();
    depth.gain.value = (layer.gain * layer.swell.depth) / 2;
    lfo.connect(depth);
    depth.connect(level.gain);
    into.sources.push(lfo);
    into.nodes.push(lfo, depth);
  }
}

function fadeOut(old: Voice, seconds: number): void {
  const ctx = context;
  if (!ctx) return;
  const now = ctx.currentTime;
  try {
    old.gain.gain.cancelScheduledValues(now);
    old.gain.gain.setValueAtTime(old.gain.gain.value, now);
    old.gain.gain.linearRampToValueAtTime(0, now + seconds);
  } catch {
    // A node that cannot ramp is still stopped below.
  }
  setTimeout(() => {
    for (const source of old.sources) {
      try { source.stop(); } catch { /* Already stopped. */ }
    }
    for (const node of old.nodes) node.disconnect();
    // Nothing left to play: let the audio thread sleep.
    if (!voice && ctx.state === "running") ctx.suspend().catch(() => {});
  }, seconds * 1000 + 50);
}

/**
 * A few seconds of looped noise per colour, made once per context.
 *
 * The loop is detrended so its last sample meets its first: brown noise
 * wanders, and a loop that jumps at the seam clicks every four seconds.
 */
function noiseBuffer(ctx: AudioContext, color: NoiseColor): AudioBuffer {
  const cached = noise.get(color);
  if (cached) return cached;
  const length = Math.floor(ctx.sampleRate * NOISE_SECONDS);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  fillNoise(data, color);
  noise.set(color, buffer);
  return buffer;
}

export function fillNoise(data: Float32Array, color: NoiseColor): void {
  let b0 = 0, b1 = 0, b2 = 0, brown = 0;
  for (let i = 0; i < data.length; i++) {
    const white = Math.random() * 2 - 1;
    if (color === "white") {
      data[i] = white;
    } else if (color === "pink") {
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.2;
    } else {
      brown = (brown + white * 0.02) / 1.02;
      data[i] = brown * 3.5;
    }
  }
  const last = data.length - 1;
  if (last < 1) return;
  const drift = data[last] - data[0];
  let peak = 0;
  for (let i = 0; i <= last; i++) {
    data[i] -= (drift * i) / last;
    peak = Math.max(peak, Math.abs(data[i]));
  }
  if (peak > 1) for (let i = 0; i <= last; i++) data[i] /= peak;
}
