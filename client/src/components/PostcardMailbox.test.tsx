import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { Profile } from "@/lib/types";
import { expectNoAxeViolations } from "@/test/axe";
const fake = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ getSupabase: () => ({ rpc: fake.rpc }) }));
import PostcardMailbox from "./PostcardMailbox";

const row = (extra = {}) => ({ id: "card", friendship_id: "f", sender_id: "a", recipient_id: "b", stamp: "moon",
  message: "Proud of you!", created_at: "2026-12-17T10:00:00Z", read_at: null, dismissed_at: null, ...extra });
const friends = [{ id: "a", display_name: "Alex" }, { id: "c", display_name: "Casey" }] as Profile[];
const props = { userId: "b", friends, friendsLoaded: true, friendsError: null, onOpenFriends: vi.fn() };
let rpcs: Record<string, (args: Record<string, string>) => unknown>;
beforeEach(() => {
  vi.clearAllMocks();
  rpcs = {
    list_postcards: () => ({ data: [row(), row({ id: "older", sender_id: "c", stamp: "sun", message: "Hi",
      created_at: "2026-12-16T10:00:00Z", read_at: "2026-12-16T11:00:00Z" })], error: null }),
    mark_postcard_read: () => ({ data: [row({ read_at: "2026-12-17T11:00:00Z" })], error: null }),
    dismiss_postcard: () => ({ data: null, error: null }),
    send_postcard: (args) => ({ data: args.p_id, error: null }),
  };
  fake.rpc.mockImplementation(async (name: string, args: Record<string, string>) => rpcs[name](args));
});

async function openMailbox() {
  render(<PostcardMailbox {...props} />);
  const envelope = await screen.findByRole("button", { name: "Postcards, 1 unopened" });
  fireEvent.click(envelope);
  const dialog = screen.getByRole("dialog", { name: "Postcards" });
  await waitFor(() => expect(within(dialog).getByRole("button", { name: "Close" })).toHaveFocus());
  return dialog;
}

it("shows unopened cards on the envelope and keeps them sealed until opened", async () => {
  const dialog = await openMailbox();
  const card = within(dialog).getByRole("article", { name: "Postcard from Alex" });
  expect(within(card).getByText("Sealed. Open it to read.")).toBeVisible();
  expect(within(dialog).queryByText("Proud of you!")).toBeNull();
  expect(within(dialog).getByText("Hi")).toBeVisible();
  fireEvent.click(within(card).getByRole("button", { name: "Open postcard from Alex" }));
  expect(await within(card).findByText("Proud of you!")).toBeVisible();
  await waitFor(() => expect(card).toHaveFocus());
  expect(screen.getByRole("button", { name: "Postcards" })).toBeInTheDocument();
  await expectNoAxeViolations(dialog);
});

it("dismisses a card and keeps focus inside the dialog", async () => {
  const dialog = await openMailbox();
  fireEvent.click(within(dialog).getByRole("button", { name: "Dismiss postcard from Alex" }));
  await waitFor(() => expect(within(dialog).queryByRole("article", { name: "Postcard from Alex" })).toBeNull());
  expect(fake.rpc).toHaveBeenCalledWith("dismiss_postcard", { p_id: "card" });
  await waitFor(() => expect(within(dialog).getByRole("article", { name: "Postcard from Casey" })).toHaveFocus());
  expect(within(dialog).getByRole("status")).toHaveTextContent("Postcard dismissed.");
});

it("shows a load failure with a retry instead of an empty inbox", async () => {
  rpcs.list_postcards = () => ({ data: null, error: { code: "PGRST000" } });
  render(<PostcardMailbox {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Postcards" }));
  const dialog = screen.getByRole("dialog", { name: "Postcards" });
  expect(await within(dialog).findByText(/Couldn't load your postcards/)).toBeVisible();
  expect(within(dialog).queryByText(/No postcards right now/)).toBeNull();
  rpcs.list_postcards = () => ({ data: [], error: null });
  fireEvent.click(within(dialog).getByRole("button", { name: "Retry" }));
  expect(await within(dialog).findByText(/No postcards right now/)).toBeVisible();
});

it("validates before sending and retries an unconfirmed send with the same ID", async () => {
  const dialog = await openMailbox();
  fireEvent.click(within(dialog).getByRole("button", { name: "Write" }));
  const form = within(dialog);
  fireEvent.change(form.getByLabelText("Message"), { target: { value: "   " } });
  fireEvent.click(form.getByRole("button", { name: "Send postcard" }));
  expect(form.getByRole("alert")).toHaveTextContent("Write a short message first.");
  expect(fake.rpc).not.toHaveBeenCalledWith("send_postcard", expect.anything());

  fireEvent.change(form.getByLabelText("To"), { target: { value: "c" } });
  fireEvent.click(form.getByRole("radio", { name: "Sprout" }));
  fireEvent.change(form.getByLabelText("Message"), { target: { value: "  Good luck today!  " } });
  rpcs.send_postcard = () => ({ data: null, error: { message: "Failed to fetch", code: "" } });
  fireEvent.click(form.getByRole("button", { name: "Send postcard" }));
  expect(await form.findByText(/Couldn't confirm your postcard was sent/)).toBeVisible();
  rpcs.send_postcard = (args) => ({ data: args.p_id, error: null });
  fireEvent.click(form.getByRole("button", { name: "Send postcard" }));
  expect(await form.findByText("Postcard sent to Casey.")).toBeVisible();
  const sends = fake.rpc.mock.calls.filter(([name]) => name === "send_postcard").map(([, args]) => args);
  expect(sends).toHaveLength(2);
  expect(sends[0]).toEqual(sends[1]);
  expect(sends[0]).toMatchObject({ p_recipient_id: "c", p_stamp: "sprout", p_message: "Good luck today!" });
  expect(form.getByLabelText("Message")).toHaveValue("");

  fireEvent.change(form.getByLabelText("Message"), { target: { value: "Good luck today!" } });
  fireEvent.click(form.getByRole("button", { name: "Send postcard" }));
  await waitFor(() => expect(fake.rpc.mock.calls.filter(([name]) => name === "send_postcard")).toHaveLength(3));
  expect(fake.rpc.mock.calls.at(-1)![1].p_id).not.toBe(sends[0].p_id);
  await expectNoAxeViolations(dialog);
});

it("keeps a draft while switching views and points friendless users to Friends", async () => {
  const dialog = await openMailbox();
  fireEvent.click(within(dialog).getByRole("button", { name: "Write" }));
  fireEvent.change(within(dialog).getByLabelText("Message"), { target: { value: "Draft" } });
  fireEvent.click(within(dialog).getByRole("button", { name: /^Inbox/ }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Write" }));
  expect(within(dialog).getByLabelText("Message")).toHaveValue("Draft");
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();

  const onOpenFriends = vi.fn();
  render(<PostcardMailbox {...props} userId="z" friends={[]} onOpenFriends={onOpenFriends} />);
  await act(async () => {});
  fireEvent.click(screen.getAllByRole("button", { name: /^Postcards/ }).at(-1)!);
  fireEvent.click(screen.getByRole("button", { name: "Write" }));
  fireEvent.click(screen.getByRole("button", { name: "Find friends" }));
  expect(onOpenFriends).toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
});
