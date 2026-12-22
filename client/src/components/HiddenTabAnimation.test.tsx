import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PixelCharacter from "./PixelCharacter";
import PetCharacter from "./PetCharacter";
import LandingPage from "./LandingPage";
import { DEFAULT_AVATAR, WORLDS } from "@/lib/avatarData";

// A hidden tab shows nothing, so its sprite and carousel timers only cost
// wakeups. Each one has to stop on hide and pick up again on show.

let hidden: boolean;
beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0);
  hidden = false;
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => (hidden ? "hidden" : "visible"));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

const tick = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const setHidden = (value: boolean) => act(() => {
  hidden = value;
  document.dispatchEvent(new Event("visibilitychange"));
});

/** Every distinct frame drawn over `ms`, sampled every `step`. */
function framesOver(container: HTMLElement, ms: number, step: number) {
  const frames = new Set<string>();
  for (let t = 0; t < ms; t += step) {
    tick(step);
    frames.add(container.innerHTML);
  }
  return frames.size;
}

describe("sprites in a hidden tab", () => {
  it("stop walking and blinking while hidden, and walk again when shown", () => {
    const { container } = render(
      <>
        <PixelCharacter {...DEFAULT_AVATAR} anim="walk" />
        <PetCharacter type="cat" anim="walk" />
      </>,
    );
    expect(framesOver(container, 1000, 10)).toBeGreaterThan(2);

    setHidden(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(framesOver(container, 60_000, 10)).toBe(1);

    setHidden(false);
    expect(framesOver(container, 1000, 10)).toBeGreaterThan(2);
  });

  it("opens the eyes of a character hidden mid-blink", () => {
    const { container } = render(<PixelCharacter {...DEFAULT_AVATAR} />);
    const open = container.innerHTML;
    tick(4000);
    expect(container.innerHTML).not.toBe(open);

    setHidden(true);
    setHidden(false);
    expect(container.innerHTML).toBe(open);
    tick(3999);
    expect(container.innerHTML).toBe(open);
    tick(1);
    expect(container.innerHTML).not.toBe(open);
  });
});

describe("landing world previews in a hidden tab", () => {
  it("hold their place while hidden and carry on when shown", () => {
    render(<LandingPage />);
    const shown = (index: number) => screen.getByText(WORLDS[index].label, { selector: "figcaption span" });
    expect(shown(0)).toBeInTheDocument();

    setHidden(true);
    tick(60_000);
    expect(shown(0)).toBeInTheDocument();

    setHidden(false);
    tick(6000);
    expect(shown(1)).toBeInTheDocument();
  });
});
