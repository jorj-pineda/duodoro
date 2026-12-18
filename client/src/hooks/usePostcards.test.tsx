import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
const fake = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ getSupabase: () => ({ rpc: fake.rpc }) }));
import { usePostcards } from "./usePostcards";

const row = (extra = {}) => ({ id: "card", friendship_id: "f", sender_id: "a", recipient_id: "b", stamp: "heart",
  message: "Hi", created_at: "2026-12-17T10:00:00Z", read_at: null, dismissed_at: null, ...extra });
const draft = { id: "draft", recipientId: "a", stamp: "sun" as const, message: "Hello" };
let rpcs: Record<string, (args?: unknown) => unknown>;
beforeEach(() => {
  vi.clearAllMocks();
  rpcs = {
    list_postcards: () => ({ data: [row()], error: null }),
    mark_postcard_read: () => ({ data: [row({ read_at: "2026-12-17T11:00:00Z" })], error: null }),
    dismiss_postcard: () => ({ data: null, error: null }),
    send_postcard: (args) => ({ data: (args as { p_id: string }).p_id, error: null }),
  };
  fake.rpc.mockImplementation(async (name: string, args?: unknown) => rpcs[name](args));
});

it("tells a failed load apart from an empty inbox and keeps the last list on a failed refresh", async () => {
  rpcs.list_postcards = () => ({ data: null, error: { code: "PGRST301" } });
  const { result } = renderHook(() => usePostcards("b"));
  await waitFor(() => expect(result.current.loadError).toBe(true));
  expect(result.current.postcards).toBeNull();
  rpcs.list_postcards = () => ({ data: [], error: null });
  await act(() => result.current.refresh());
  expect(result.current).toMatchObject({ postcards: [], loadError: false, unread: 0 });
  rpcs.list_postcards = () => ({ data: [row()], error: null });
  await act(() => result.current.refresh());
  rpcs.list_postcards = () => { throw new Error("offline"); };
  await act(() => result.current.refresh());
  expect(result.current).toMatchObject({ loadError: true, unread: 1 });
  expect(result.current.postcards).toHaveLength(1);
});

it("rejects a list holding someone else's card", async () => {
  rpcs.list_postcards = () => ({ data: [row(), row({ id: "other", recipient_id: "c" })], error: null });
  const { result } = renderHook(() => usePostcards("b"));
  await waitFor(() => expect(result.current.loadError).toBe(true));
  expect(result.current.postcards).toBeNull();
});

it("opens and dismisses cards, and reports failures without losing the card", async () => {
  const { result } = renderHook(() => usePostcards("b"));
  await waitFor(() => expect(result.current.unread).toBe(1));
  let ok = false;
  await act(async () => { ok = await result.current.open(result.current.postcards![0]); });
  expect(ok).toBe(true);
  expect(result.current.unread).toBe(0);
  expect(fake.rpc).toHaveBeenCalledWith("mark_postcard_read", { p_id: "card" });
  rpcs.dismiss_postcard = () => ({ data: null, error: { code: "08006" } });
  await act(async () => { ok = await result.current.dismiss(result.current.postcards![0]); });
  expect(ok).toBe(false);
  expect(result.current.inboxError).toMatch(/Couldn't dismiss/);
  expect(result.current.postcards).toHaveLength(1);
  rpcs.dismiss_postcard = () => ({ data: null, error: null });
  await act(async () => { ok = await result.current.dismiss(result.current.postcards![0]); });
  expect(ok).toBe(true);
  expect(result.current).toMatchObject({ postcards: [], inboxError: null });
});

it("drops a card that disappeared before it was opened", async () => {
  rpcs.mark_postcard_read = () => ({ data: null, error: { code: "P0002" } });
  const { result } = renderHook(() => usePostcards("b"));
  await waitFor(() => expect(result.current.unread).toBe(1));
  await act(async () => { await result.current.open(result.current.postcards![0]); });
  expect(result.current).toMatchObject({ postcards: [], inboxError: "That postcard is no longer available." });
});

it("confirms a send only when the server returns the draft's ID and explains each refusal", async () => {
  const { result } = renderHook(() => usePostcards("b"));
  await waitFor(() => expect(result.current.postcards).toHaveLength(1));
  let ok = false;
  await act(async () => { ok = await result.current.send(draft); });
  expect(ok).toBe(true);
  expect(fake.rpc).toHaveBeenCalledWith("send_postcard", { p_id: "draft", p_recipient_id: "a", p_stamp: "sun", p_message: "Hello" });
  for (const [response, message] of [
    [{ data: null, error: { code: "PT429" } }, /20 a day, and 5 unopened/],
    [{ data: null, error: { code: "P0002" } }, /friend is unavailable/],
    [{ data: null, error: { code: "" } }, /Couldn't confirm.*won't arrive twice/],
    [{ data: "another", error: null }, /Couldn't confirm/],
  ] as const) {
    rpcs.send_postcard = () => response;
    await act(async () => { ok = await result.current.send(draft); });
    expect(ok).toBe(false);
    expect(result.current.sendError).toMatch(message);
  }
});

it("runs one write at a time and ignores a read that started before it", async () => {
  const { result } = renderHook(() => usePostcards("b"));
  await waitFor(() => expect(result.current.unread).toBe(1));
  let finishRead!: (value: unknown) => void;
  rpcs.list_postcards = () => new Promise(resolve => { finishRead = resolve; });
  let read!: Promise<void>;
  act(() => { read = result.current.refresh(); });
  const card = result.current.postcards![0];
  await act(async () => { await Promise.all([result.current.open(card), result.current.open(card)]); });
  expect(fake.rpc.mock.calls.filter(([name]) => name === "mark_postcard_read")).toHaveLength(1);
  await act(async () => { finishRead({ data: [row()], error: null }); await read; });
  expect(result.current.unread).toBe(0);
});

it("starts empty for a new account and drops the previous account's late responses", async () => {
  let finishRead!: (value: unknown) => void;
  rpcs.list_postcards = () => new Promise(resolve => { finishRead = resolve; });
  const { result, rerender } = renderHook(({ id }) => usePostcards(id), { initialProps: { id: "b" } });
  await waitFor(() => expect(finishRead).toBeTypeOf("function"));
  const lateRead = finishRead;
  rpcs.list_postcards = () => ({ data: [], error: null });
  rerender({ id: "c" });
  expect(result.current.postcards).toBeNull();
  await waitFor(() => expect(result.current.postcards).toEqual([]));
  await act(async () => { lateRead({ data: [row()], error: null }); });
  expect(result.current).toMatchObject({ userId: "c", postcards: [], unread: 0 });
});

it("keeps a previous account's late write result out of the next account", async () => {
  let finishSend!: (value: unknown) => void;
  rpcs.send_postcard = () => new Promise(resolve => { finishSend = resolve; });
  const { result, rerender } = renderHook(({ id }) => usePostcards(id), { initialProps: { id: "b" } });
  await waitFor(() => expect(result.current.postcards).toHaveLength(1));
  let sent!: Promise<boolean>;
  act(() => { sent = result.current.send(draft); });
  await waitFor(() => expect(finishSend).toBeTypeOf("function"));
  rpcs.list_postcards = () => ({ data: [], error: null });
  rerender({ id: "c" });
  await waitFor(() => expect(result.current.postcards).toEqual([]));
  await act(async () => { finishSend({ data: null, error: { code: "PT429" } }); expect(await sent).toBe(false); });
  expect(result.current).toMatchObject({ userId: "c", postcards: [], sendError: null, busy: false });
});
