import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import PetPicker from "./PetPicker";
import { PET_OPTIONS } from "@/lib/types";

describe("PetPicker", () => {
  it("draws the pets instead of emoji, and a lock instead of 🔒", () => {
    // A/B — against the previous commit this contains 🐱🐶🐉🐰 and 🔒.
    const { container: locked } = render(
      <PetPicker
        selected={null}
        onSelect={vi.fn()}
        isPremium={false}
        onPremiumClick={vi.fn()}
      />,
    );
    expect(locked.textContent).not.toMatch(/🐱|🐶|🐉|🐰|🔒|✕/);
    for (const { label } of PET_OPTIONS) {
      const choice = screen.getByRole("button", { name: label + " (unlock companions)" });
      expect(choice.querySelectorAll("svg")).toHaveLength(2); // Sprite and lock
    }

    const { container: open } = render(
      <PetPicker
        selected="cat"
        onSelect={vi.fn()}
        isPremium
        onPremiumClick={vi.fn()}
      />,
    );
    expect(open.textContent).not.toMatch(/🐱|🐶|🐉|🐰|🔒|✕/);
    expect(screen.getByTitle("Cat")).toBeInTheDocument();
    // Grown pet sprites, one per option, plus CloseIcon for "no pet".
    expect(open.querySelectorAll("svg").length).toBe(PET_OPTIONS.length + 1);
  });
});
