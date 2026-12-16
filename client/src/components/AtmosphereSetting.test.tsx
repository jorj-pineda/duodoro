import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { WorldId } from "@/lib/avatarData";
import { WEATHER_MS, nextWeatherChangeAt } from "@/lib/atmosphere";

const audio = vi.hoisted(() => ({ supported: true, setAmbient: vi.fn(), unlockAmbient: vi.fn() }));
vi.mock("@/lib/sounds", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/sounds")>()),
  ambientSupported: () => audio.supported,
  setAmbient: audio.setAmbient,
  unlockAmbient: audio.unlockAmbient,
}));

import AtmosphereSetting from "./AtmosphereSetting";
import { useAmbientSoundscape, useRoomConditions } from "@/hooks/useAtmosphere";
import { setMuted } from "@/lib/sounds";

// From the pinned forecast in atmosphere.test.ts: rain in the city and the
// cafe, three slots after this.
const RAINY = Date.UTC(2026, 11, 16, 9, 0, 0) + 3 * WEATHER_MS;

function Room({ world = "city", active = true }: { world?: WorldId; active?: boolean }) {
  const conditions = useRoomConditions(world);
  useAmbientSoundscape(conditions.soundscape, active);
  return (
    <>
      <span data-testid="weather">{conditions.weather}</span>
      <AtmosphereSetting weather={conditions.weather} setting={conditions.setting} />
    </>
  );
}

let stored: Map<string, string>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(RAINY);
  stored = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => void stored.set(k, v),
  });
  audio.supported = true;
  audio.setAmbient.mockClear();
  audio.unlockAmbient.mockClear();
  setMuted(false);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const weatherBox = () => screen.getByRole("checkbox", { name: /weather/i });
const ambientBox = () => screen.getByRole("checkbox", { name: /ambient sound/i });

describe("atmosphere controls", () => {
  it("shows the weather and stays silent by default", () => {
    render(<Room />);
    expect(weatherBox()).toBeChecked();
    expect(weatherBox()).toHaveAccessibleName("Weather, Rain");
    expect(ambientBox()).not.toBeChecked();
    expect(audio.setAmbient).not.toHaveBeenCalled();
  });

  it("names rain on an interior as outside", () => {
    render(<Room world="cafe" />);
    expect(weatherBox()).toHaveAccessibleName("Weather, Rain outside");
  });

  it("turns the weather off for this device and remembers it", () => {
    render(<Room />);
    fireEvent.click(weatherBox());
    expect(screen.getByTestId("weather")).toHaveTextContent("clear");
    expect(weatherBox()).toHaveAccessibleName("Weather");
    expect(stored.get("duodoro-weather")).toBe("false");
  });

  it("starts the soundscape from the opt-in gesture, and stops it when switched off", () => {
    render(<Room />);
    fireEvent.click(ambientBox());
    expect(audio.unlockAmbient).toHaveBeenCalledTimes(1);
    expect(audio.setAmbient).toHaveBeenLastCalledWith(expect.objectContaining({ key: "city:rain" }));
    expect(stored.get("duodoro-ambient")).toBe("true");
    fireEvent.click(ambientBox());
    expect(audio.setAmbient).toHaveBeenLastCalledWith(null);
    expect(audio.unlockAmbient).toHaveBeenCalledTimes(1);
  });

  it("stops the soundscape when the room is left", () => {
    stored.set("duodoro-ambient", "true");
    const view = render(<Room />);
    expect(audio.setAmbient).toHaveBeenLastCalledWith(expect.objectContaining({ key: "city:rain" }));
    view.rerender(<Room active={false} />);
    expect(audio.setAmbient).toHaveBeenLastCalledWith(null);
    view.rerender(<Room />);
    view.unmount();
    expect(audio.setAmbient).toHaveBeenLastCalledWith(null);
  });

  it("changes the soundscape when the weather changes", () => {
    stored.set("duodoro-ambient", "true");
    render(<Room />);
    for (let slot = 0; slot < 12 && screen.getByTestId("weather").textContent === "rain"; slot++) {
      act(() => { vi.advanceTimersByTime(nextWeatherChangeAt(Date.now()) - Date.now() + 100); });
    }
    expect(screen.getByTestId("weather")).toHaveTextContent("clear");
    expect(audio.setAmbient).toHaveBeenLastCalledWith(expect.objectContaining({ key: "city:clear" }));
  });

  it("says when the mute button is holding the ambience back", () => {
    stored.set("duodoro-ambient", "true");
    render(<Room />);
    expect(screen.queryByRole("status")).toBeNull();
    act(() => setMuted(true));
    expect(screen.getByRole("status")).toHaveTextContent(/muted/i);
  });

  it("explains, and disables the switch, where the browser cannot synthesise sound", () => {
    audio.supported = false;
    render(<Room />);
    expect(ambientBox()).toBeDisabled();
    expect(screen.getByText(/can.t play ambient sound/i)).toBeInTheDocument();
  });
});
