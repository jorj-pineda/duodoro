import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import InviteLinkDialog from "./InviteLinkDialog";

it("is a labelled modal that closes with Escape", async () => {
  const onClose = vi.fn();
  const { container } = render(<InviteLinkDialog link={{ step: "offer" }} onCreate={vi.fn()} onCopy={vi.fn()} onClose={onClose} />);
  expect(screen.getByRole("dialog", { name: "Your friend may be offline" })).toBeInTheDocument();
  await expectNoAxeViolations(container);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(onClose).toHaveBeenCalledOnce();
});
