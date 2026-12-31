import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import AvatarCreator from "./AvatarCreator";

it("shows a username chosen before a failed save instead of claiming it again", () => {
  const onSave = vi.fn();
  const { rerender } = render(<AvatarCreator onSave={onSave} initialDisplayName="River" />);
  fireEvent.change(screen.getByRole("textbox", { name: "Username" }), { target: { value: "river" } });
  fireEvent.click(screen.getByRole("button", { name: "Ready to focus →" }));
  expect(onSave).toHaveBeenLastCalledWith(expect.anything(), "River", "river");

  // The username was claimed, then saving the character failed.
  rerender(<AvatarCreator onSave={onSave} initialDisplayName="River" claimedTag="river#4242" />);
  expect(screen.queryByRole("textbox", { name: "Username" })).not.toBeInTheDocument();
  expect(screen.getByText("@river#4242")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Ready to focus →" }));
  expect(onSave).toHaveBeenLastCalledWith(expect.anything(), "River", undefined);
});
