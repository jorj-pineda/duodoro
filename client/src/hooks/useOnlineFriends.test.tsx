import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Result = { data: unknown; error: unknown };

function createFakeSupabase() {
  let result: Result = { data: [], error: null };
  const realtimeHandlers: Array<() => void> = [];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const builder: any = {};
  builder.select = () => builder;
  builder.eq = () => builder;
  builder.then = (
    resolve: (value: Result) => unknown,
    reject?: (reason: unknown) => unknown,
  ) => Promise.resolve(result).then(resolve, reject);

  const channel = {
    on: (_event: string, _filter: unknown, handler: () => void) => {
      realtimeHandlers.push(handler);
      return channel;
    },
    subscribe: () => channel,
  };

  return {
    sb: {
      from: () => builder,
      channel: () => channel,
      removeChannel: vi.fn(),
    },
    setResult(next: Result) {
      result = next;
    },
    realtimeHandlers,
  };
}

let fake: ReturnType<typeof createFakeSupabase>;

vi.mock("@/lib/supabase", () => ({ getSupabase: () => fake.sb }));

import { useOnlineFriends } from "./useOnlineFriends";
import type { ConnectionState } from "./useSessionConnection";
import type { DuodoroSocket } from "@/lib/socketContract";

const socketRef: { current: DuodoroSocket | null } = { current: null };

type Respond = (online: string[], unknown?: boolean) => void;

function createFakeSocket() {
  const handlers = new Map<string, ((...args: unknown[]) => void)[]>();
  const emitted: { event: string; payload: unknown; respond?: Respond }[] = [];
  return {
    connected: true,
    emitted,
    emit: vi.fn((event: string, payload?: unknown, respond?: Respond) => {
      emitted.push({ event, payload, respond });
    }),
    on: (event: string, handler: (...args: unknown[]) => void) => {
      handlers.set(event, [...(handlers.get(event) ?? []), handler]);
    },
    off: (event: string, handler: (...args: unknown[]) => void) => {
      handlers.set(event, (handlers.get(event) ?? []).filter((item) => item !== handler));
    },
  } as unknown as DuodoroSocket & {
    emitted: { event: string; payload: unknown; respond?: Respond }[];
  };
}

let socket: ReturnType<typeof createFakeSocket>;

describe("useOnlineFriends read integrity", () => {
  beforeEach(() => {
    fake = createFakeSupabase();
    socket = createFakeSocket();
    socketRef.current = null;
  });

  it("surfaces a failed presence read instead of reporting nobody online", async () => {
    fake.setResult({ data: null, error: new Error("offline") });
    const { result } = renderHook(() =>
      useOnlineFriends("me", socketRef),
    );

    await waitFor(() => expect(result.current.error).not.toBeNull());

    expect(result.current.loaded).toBe(false);
    expect(result.current.friends).toEqual([]);
  });

  it("distinguishes a successful empty friend list", async () => {
    const { result } = renderHook(() =>
      useOnlineFriends("me", socketRef),
    );

    await waitFor(() => expect(result.current.loaded).toBe(true));

    expect(result.current.error).toBeNull();
    expect(result.current.friends).toEqual([]);
  });

  it("recovers from an outage when realtime prompts another read", async () => {
    fake.setResult({ data: null, error: new Error("offline") });
    const { result } = renderHook(() =>
      useOnlineFriends("me", socketRef),
    );
    await waitFor(() => expect(result.current.error).not.toBeNull());

    fake.setResult({ data: [], error: null });
    await act(async () => {
      await fake.realtimeHandlers[0]();
    });

    expect(result.current.loaded).toBe(true);
    expect(result.current.error).toBeNull();
  });

  it("asks who is online only after the socket exists", async () => {
    fake.setResult({
      data: [
        {
          requester_id: "me",
          addressee_id: "friend-1",
          requester: { id: "me" },
          addressee: { id: "friend-1" },
        },
      ],
      error: null,
    });

    const { rerender, result } = renderHook(
      ({ state }: { state: ConnectionState }) =>
        useOnlineFriends("me", socketRef, state),
      { initialProps: { state: "connecting" as ConnectionState } },
    );

    await waitFor(() => expect(result.current.friends).toHaveLength(1));
    expect(socket.emitted).toEqual([]);

    socketRef.current = socket;
    rerender({ state: "connected" });

    await waitFor(() =>
      expect(socket.emitted.some((entry) => entry.event === "get_online_friends")).toBe(true),
    );
  });

  describe("when the server could not check who is online", () => {
    const checks = () => socket.emitted.filter(({ event }) => event === "get_online_friends");
    const answer = (...reply: Parameters<Respond>) => act(() => checks().at(-1)!.respond!(...reply));

    async function checked() {
      fake.setResult({
        data: [{ requester_id: "me", addressee_id: "friend-1", requester: { id: "me" }, addressee: { id: "friend-1" } }],
        error: null,
      });
      socketRef.current = socket;
      vi.useFakeTimers();
      const view = renderHook(
        ({ state }: { state: ConnectionState }) => useOnlineFriends("me", socketRef, state),
        { initialProps: { state: "connected" as ConnectionState } },
      );
      await act(async () => {});
      expect(checks()).toHaveLength(1);
      return view;
    }
    afterEach(() => { vi.useRealTimers(); });

    it("keeps showing a friend it knew was online", async () => {
      const { result, rerender } = await checked();
      answer(["friend-1"]);
      rerender({ state: "reconnecting" });
      rerender({ state: "connected" });
      answer([], true);
      expect([...result.current.onlineFriendIds]).toEqual(["friend-1"]);
      act(() => vi.advanceTimersByTime(15_000));
      answer([]);
      expect([...result.current.onlineFriendIds]).toEqual([]);
    });

    it("asks again by itself until it gets an answer", async () => {
      const { result } = await checked();
      answer([], true);
      act(() => vi.advanceTimersByTime(15_000));
      expect(checks()).toHaveLength(2);
      answer(["friend-1"]);
      expect([...result.current.onlineFriendIds]).toEqual(["friend-1"]);
      act(() => vi.advanceTimersByTime(60_000));
      expect(checks()).toHaveLength(2);
    });

    it("asks again when no answer comes, and still accepts a late one", async () => {
      const { result } = await checked();
      act(() => vi.advanceTimersByTime(15_000));
      expect(checks()).toHaveLength(2);
      act(() => checks()[0].respond!(["friend-1"]));
      expect([...result.current.onlineFriendIds]).toEqual(["friend-1"]);
      act(() => vi.advanceTimersByTime(60_000));
      expect(checks()).toHaveLength(2);
    });

    // Socket.IO would hold them all and send them at once. Reconnecting asks anyway.
    it("does not pile up checks while disconnected", async () => {
      await checked();
      socket.connected = false;
      act(() => vi.advanceTimersByTime(60_000));
      expect(checks()).toHaveLength(1);
    });

    it("asks once after a reconnect, however often the friend list reloaded before it", async () => {
      const { rerender } = await checked();
      act(() => checks()[0].respond!([]));
      socket.connected = false;
      rerender({ state: "reconnecting" });
      for (let reload = 0; reload < 3; reload++) await act(async () => { await fake.realtimeHandlers[0](); });
      expect(checks()).toHaveLength(1);
      socket.connected = true;
      rerender({ state: "connected" });
      expect(checks()).toHaveLength(2);
    });

    // Checks share a budget with invites, so a lasting failure must not spend it.
    it("asks less and less often while the server keeps failing", async () => {
      await checked();
      const waits = [15, 30, 60, 120, 240, 300, 300];
      waits.forEach((seconds, index) => {
        answer([], true);
        act(() => vi.advanceTimersByTime(seconds * 1000 - 1));
        expect(checks()).toHaveLength(index + 1);
        act(() => vi.advanceTimersByTime(1));
        expect(checks()).toHaveLength(index + 2);
      });
    });

    it("ignores an old answer that arrives after a newer one", async () => {
      const { result, rerender } = await checked();
      rerender({ state: "reconnecting" });
      const [older, newer] = checks();
      act(() => newer.respond!(["friend-1"]));
      act(() => older.respond!([]));
      expect([...result.current.onlineFriendIds]).toEqual(["friend-1"]);
    });

    it.each(["before", "after"])("stops asking when the list closes %s the answer", async (when) => {
      const { unmount } = await checked();
      if (when === "before") unmount();
      answer([], true);
      unmount();
      act(() => vi.advanceTimersByTime(60_000));
      expect(checks()).toHaveLength(1);
    });
  });
});
