import { describe, it, expect, vi } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import PetAccessoryPicker from "./PetAccessoryPicker";

describe("PetAccessoryPicker", () => {
  it("offers earned accessories and explains locked milestones without sending them", () => {
    const onSelect = vi.fn(async () => null);
    render(<PetAccessoryPicker worn={null} focusSeconds={10800} onSelect={onSelect} />);
    const group = screen.getByRole("group", { name: "Companion accessory" });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "No accessory" })).toHaveAttribute("aria-pressed", "true");
    const crown = screen.getByRole("button", { name: "Crown, unlocks at 15 h saved focus" });
    expect(crown).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(crown);
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Crown unlocks at 15 h of saved solo or duo focus.");
    crown.focus();
    expect(crown).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Bow" }));
    expect(onSelect).toHaveBeenCalledWith("bow");
  });

  it("shows the server's choice as pressed, reports refusals and keeps locks when progress is unknown", async () => {
    let finish!: (message: string | null) => void;
    const onSelect = vi.fn(() => new Promise<string | null>((resolve) => { finish = resolve; }));
    render(<PetAccessoryPicker worn="sprout" focusSeconds={null} onSelect={onSelect} />);
    expect(screen.getByRole("button", { name: "Sprout" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Bow, unlocks at 3 h saved focus" })).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(screen.getByRole("button", { name: "Bow, unlocks at 3 h saved focus" }));
    expect(screen.getByRole("status")).toHaveTextContent("Saved focus is unavailable");
    fireEvent.click(screen.getByRole("button", { name: "No accessory" }));
    fireEvent.click(screen.getByRole("button", { name: "No accessory" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    await act(async () => finish("Reconnect before changing accessories."));
    expect(screen.getByRole("status")).toHaveTextContent("Reconnect before changing accessories.");
  });
});
