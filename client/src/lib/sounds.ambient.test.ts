import { afterEach, describe, expect, it, vi } from "vitest";
import { conditionsFor } from "./atmosphere";

// jsdom has no Web Audio. This fake records the graph the manager builds:
// which sources are playing, what the master level is heading to, and whether
// the context is running, which is everything a listener can hear.

class FakeParam {
  value = 0;
  target = 0;
  setValueAtTime(v: number) { this.value = v; this.target = v; }
  linearRampToValueAtTime(v: number) { this.target = v; }
  cancelScheduledValues() {}
}

class FakeNode {
  connected: unknown[] = [];
  disconnected = false;
  connect(to: unknown) { this.connected.push(to); }
  disconnect() { this.disconnected = true; }
}

class FakeSource extends FakeNode {
  started = false;
  stopped = false;
  loop = false;
  buffer: unknown = null;
  frequency = new FakeParam();
  start() { this.started = true; }
  stop() { this.stopped = true; }
}

class FakeContext {
  static instances: FakeContext[] = [];
  static startState: AudioContextState = "running";
  state: AudioContextState = FakeContext.startState;
  currentTime = 0;
  sampleRate = 8000;
  destination = new FakeNode();
  sources: FakeSource[] = [];
  masters: { gain: FakeParam; node: FakeNode }[] = [];
  resumeCalls = 0;
  constructor() { FakeContext.instances.push(this); }
  createGain() {
    const node = Object.assign(new FakeNode(), { gain: new FakeParam() });
    const connect = node.connect.bind(node);
    node.connect = (to: unknown) => {
      if (to === this.destination) this.masters.push({ gain: node.gain, node });
      connect(to);
    };
    return node;
  }
  createBiquadFilter() { return Object.assign(new FakeNode(), { type: "lowpass", frequency: new FakeParam(), Q: new FakeParam() }); }
  createBufferSource() { const s = new FakeSource(); this.sources.push(s); return s; }
  createOscillator() { const s = new FakeSource(); this.sources.push(s); return s; }
  createBuffer(_channels: number, length: number) { const data = new Float32Array(length); return { getChannelData: () => data }; }
  resume() {
    this.resumeCalls++;
    if (FakeContext.startState === "running") this.state = "running";
    return Promise.resolve();
  }
  suspend() { this.state = "suspended"; return Promise.resolve(); }
  playing() { return this.sources.filter((s) => s.started && !s.stopped); }
}

class FakeAudio {
  static instances: FakeAudio[] = [];
  currentTime = 0;
  volume = 1;
  plays = 0;
  pauses = 0;
  constructor(public src: string) { FakeAudio.instances.push(this); }
  play() { this.plays++; return Promise.resolve(); }
  pause() { this.pauses++; }
}

async function load({ supported = true, muted = false, startState = "running" as AudioContextState } = {}) {
  vi.resetModules();
  vi.useFakeTimers();
  FakeContext.instances = [];
  FakeContext.startState = startState;
  FakeAudio.instances = [];
  const map = new Map<string, string>(muted ? [["duodoro-muted", "true"]] : []);
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
  });
  vi.stubGlobal("Audio", FakeAudio);
  vi.stubGlobal("AudioContext", supported ? FakeContext : undefined);
  return import("./sounds");
}

const rain = conditionsFor("city", "rain", "night").soundscape;
const clear = conditionsFor("city", "clear", "night").soundscape;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("ambient soundscape", () => {
  it("makes no sound and opens no audio context until asked", async () => {
    const sounds = await load();
    sounds.playSound("break-finished");
    expect(FakeContext.instances).toHaveLength(0);
  });

  it("plays every layer of the soundscape and fades the master in", async () => {
    const sounds = await load();
    sounds.setAmbient(rain);
    const ctx = FakeContext.instances[0];
    // One source per layer, plus one LFO per layer that swells.
    const expected = rain.layers.length + rain.layers.filter((l) => l.swell).length;
    expect(ctx.playing()).toHaveLength(expected);
    expect(ctx.masters[0].gain.value).toBe(0);
    expect(ctx.masters[0].gain.target).toBeGreaterThan(0);
  });

  it("does not restart a soundscape it is already playing", async () => {
    const sounds = await load();
    sounds.setAmbient(rain);
    const ctx = FakeContext.instances[0];
    const before = ctx.sources.length;
    sounds.setAmbient({ ...rain, layers: [...rain.layers] });
    expect(ctx.sources).toHaveLength(before);
  });

  it("crossfades to a new soundscape and stops the old one after the fade", async () => {
    const sounds = await load();
    sounds.setAmbient(rain);
    const ctx = FakeContext.instances[0];
    const old = ctx.playing();
    sounds.setAmbient(clear);
    expect(ctx.masters[0].gain.target).toBe(0);
    expect(ctx.masters[1].gain.target).toBeGreaterThan(0);
    expect(old.every((s) => !s.stopped)).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(old.every((s) => s.stopped && s.disconnected)).toBe(true);
    expect(ctx.playing()).toHaveLength(clear.layers.length + clear.layers.filter((l) => l.swell).length);
    expect(ctx.state).toBe("running");
  });

  it("stops everything and lets the audio thread sleep when the room is left", async () => {
    const sounds = await load();
    sounds.setAmbient(rain);
    const ctx = FakeContext.instances[0];
    sounds.setAmbient(null);
    vi.advanceTimersByTime(1000);
    expect(ctx.playing()).toHaveLength(0);
    expect(ctx.state).toBe("suspended");
  });

  it("follows the mute button both ways", async () => {
    const sounds = await load();
    sounds.setAmbient(rain);
    const ctx = FakeContext.instances[0];
    sounds.setMuted(true);
    vi.advanceTimersByTime(200);
    expect(ctx.playing()).toHaveLength(0);
    expect(ctx.state).toBe("suspended");
    sounds.setMuted(false);
    expect(ctx.playing().length).toBeGreaterThan(0);
    expect(ctx.state).toBe("running");
  });

  it("stays silent when the page loads muted", async () => {
    const sounds = await load({ muted: true });
    sounds.setAmbient(rain);
    expect(FakeContext.instances).toHaveLength(0);
  });

  it("waits for a gesture when the browser starts the context suspended", async () => {
    const sounds = await load({ startState: "suspended" });
    sounds.setAmbient(rain);
    const ctx = FakeContext.instances[0];
    expect(ctx.state).toBe("suspended");
    FakeContext.startState = "running";
    window.dispatchEvent(new Event("pointerdown"));
    expect(ctx.state).toBe("running");
  });

  it("unlocks the context from the gesture that opts in", async () => {
    const sounds = await load({ startState: "suspended" });
    sounds.unlockAmbient();
    expect(FakeContext.instances[0].resumeCalls).toBe(1);
  });

  it("does nothing, quietly, where Web Audio is missing", async () => {
    const sounds = await load({ supported: false });
    expect(sounds.ambientSupported()).toBe(false);
    expect(() => { sounds.unlockAmbient(); sounds.setAmbient(rain); sounds.setMuted(true); sounds.setAmbient(null); }).not.toThrow();
  });

  it("leaves the break chime alone while ambience plays", async () => {
    const sounds = await load();
    sounds.setAmbient(rain);
    sounds.playSound("break-finished");
    const chime = FakeAudio.instances.find((a) => a.src.endsWith("break-finished.wav"))!;
    expect(chime.plays).toBe(1);
    expect(chime.volume).toBe(0.65);
    sounds.setAmbient(null);
    sounds.playSound("break-finished");
    expect(chime.plays).toBe(2);
  });
});

describe("noise loops", () => {
  for (const color of ["white", "pink", "brown"] as const) {
    it(`${color} noise meets itself at the seam and never clips`, async () => {
      const { fillNoise } = await load();
      const data = new Float32Array(32000);
      fillNoise(data, color);
      expect(Math.abs(data[data.length - 1] - data[0])).toBeLessThan(1e-3);
      expect(Math.max(...data.map(Math.abs))).toBeLessThanOrEqual(1);
      expect(Math.max(...data.map(Math.abs))).toBeGreaterThan(0.01);
    });
  }
});
