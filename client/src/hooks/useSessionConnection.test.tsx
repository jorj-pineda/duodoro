import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSessionConnection } from "./useSessionConnection";

function createFakeSocket() {
  const handlers = new Map<string, ((...args: unknown[]) => void)[]>();
  const managerHandlers = new Map<string, ((...args: unknown[]) => void)[]>();
  const on = (map: typeof handlers) =>
    (event: string, handler: (...args: unknown[]) => void) => {
      map.set(event, [...(map.get(event) ?? []), handler]);
    };
  const off = (map: typeof handlers) =>
    (event: string, handler: (...args: unknown[]) => void) => {
      map.set(event, (map.get(event) ?? []).filter((item) => item !== handler));
    };
  const socket = {
    id: "socket-1",
    connected: false,
    active: false,
    auth: {} as Record<string, unknown>,
    emitted: [] as { event: string; payload: unknown }[],
    connect: vi.fn(),
    disconnect: vi.fn(() => { socket.connected = false; }),
    emit: vi.fn((event: string, payload?: unknown) => {
      socket.emitted.push({ event, payload });
    }),
    on: on(handlers),
    off: off(handlers),
    io: {
      on: on(managerHandlers),
      off: off(managerHandlers),
    },
    fire(event: string, ...args: unknown[]) {
      if (event === "connect") socket.connected = true;
      if (event === "connect_error" || event === "disconnect") socket.connected = false;
      for (const handler of handlers.get(event) ?? []) handler(...args);
    },
  };
  return socket;
}

let socket: ReturnType<typeof createFakeSocket>;
const getSession = vi.fn();
const refreshSession = vi.fn();
const { io } = vi.hoisted(() => ({ io: vi.fn() }));

vi.mock("socket.io-client", () => ({ io }));
vi.mock("@/lib/supabase", () => ({
  getSupabase: () => ({ auth: { getSession, refreshSession } }),
}));

const options = () => ({
  userId: "user-1",
  getResumeSnapshot: () => null,
  registerSocketHandlers: vi.fn(),
});

describe("useSessionConnection", () => {
  beforeEach(() => {
    socket = createFakeSocket();
    io.mockReset().mockImplementation(() => socket);
    getSession.mockReset().mockResolvedValue({
      data: { session: { access_token: "initial-token" } },
    });
    refreshSession.mockReset().mockResolvedValue({
      data: { session: { access_token: "fresh-token" } },
    });
  });

  it("reconnects explicitly after the server rejects an expired token", async () => {
    const config = options();
    const { result } = renderHook(() => useSessionConnection(config));
    await waitFor(() => expect(config.registerSocketHandlers).toHaveBeenCalled());

    await act(async () => {
      socket.fire("connect_error", new Error("Invalid or expired token"));
    });

    await waitFor(() => expect(refreshSession).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(socket.auth).toEqual({ token: "fresh-token", page: expect.any(String) }));
    expect(socket.connect).toHaveBeenCalledTimes(1);
    act(() => socket.fire("connect"));
    expect(result.current.connectionState).toBe("connected");
    expect(getSession).toHaveBeenCalledTimes(1);
  });

  it("stops automatic recovery after a second authentication rejection", async () => {
    const config = options();
    const { result } = renderHook(() => useSessionConnection(config));
    await waitFor(() => expect(config.registerSocketHandlers).toHaveBeenCalled());

    await act(async () => {
      socket.fire("connect_error", new Error("Invalid or expired token"));
    });
    expect(socket.connect).toHaveBeenCalledTimes(1);

    act(() => socket.fire("connect_error", new Error("Invalid or expired token")));
    expect(result.current.connectionState).toBe("offline");
    expect(refreshSession).toHaveBeenCalledTimes(1);

    await act(async () => result.current.reconnect());
    expect(refreshSession).toHaveBeenCalledTimes(2);
    expect(socket.connect).toHaveBeenCalledTimes(2);
  });

  it("refreshes and reconnects after authentication expiry without treating abuse disconnects as expiry", async () => {
    const config = options();
    const { result } = renderHook(() => useSessionConnection(config));
    await waitFor(() => expect(config.registerSocketHandlers).toHaveBeenCalled());
    act(() => socket.fire("connect"));
    await act(async () => {
      socket.fire("authentication_expired");
      socket.fire("disconnect", "io server disconnect");
    });
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(socket.auth).toEqual({ token: "fresh-token", page: expect.any(String) });
    expect(socket.connect).toHaveBeenCalledTimes(1);
    act(() => socket.fire("connect"));
    expect(result.current.connectionState).toBe("connected");
    act(() => socket.fire("disconnect", "io server disconnect"));
    expect(result.current.connectionState).toBe("offline");
    expect(refreshSession).toHaveBeenCalledTimes(1);
  });

  it("offers Retry when expiry recovery cannot refresh the session", async () => {
    refreshSession.mockResolvedValueOnce({ data: { session: null }, error: new Error("Unavailable") });
    const config = options();
    const { result } = renderHook(() => useSessionConnection(config));
    await waitFor(() => expect(config.registerSocketHandlers).toHaveBeenCalled());
    act(() => socket.fire("connect"));
    await act(async () => {
      socket.fire("authentication_expired");
      socket.fire("disconnect", "io server disconnect");
    });
    expect(result.current.connectionState).toBe("offline");
    expect(socket.connect).not.toHaveBeenCalled();
    await act(async () => result.current.reconnect());
    expect(socket.auth).toEqual({ token: "fresh-token", page: expect.any(String) });
    expect(socket.connect).toHaveBeenCalledTimes(1);
  });

  it("shows Retry when the token refresh fails, then recovers on Retry", async () => {
    refreshSession
      .mockResolvedValueOnce({ data: { session: null }, error: new Error("Unavailable") })
      .mockResolvedValueOnce({
        data: { session: { access_token: "recovered-token" } },
        error: null,
      });
    const config = options();
    const { result } = renderHook(() => useSessionConnection(config));
    await waitFor(() => expect(config.registerSocketHandlers).toHaveBeenCalled());

    await act(async () => {
      socket.fire("connect_error", new Error("Authentication required"));
    });
    expect(result.current.connectionState).toBe("offline");
    expect(socket.connect).not.toHaveBeenCalled();

    await act(async () => result.current.reconnect());
    expect(socket.auth).toEqual({ token: "recovered-token", page: expect.any(String) });
    expect(socket.connect).toHaveBeenCalledTimes(1);
  });

  it("shows Retry when refresh throws", async () => {
    refreshSession.mockRejectedValueOnce(new Error("Network down"));
    const config = options();
    const { result } = renderHook(() => useSessionConnection(config));
    await waitFor(() => expect(config.registerSocketHandlers).toHaveBeenCalled());

    await act(async () => {
      socket.fire("connect_error", new Error("Invalid or expired token"));
    });
    expect(result.current.connectionState).toBe("offline");
    expect(socket.connect).not.toHaveBeenCalled();
  });

  it("does not reconnect after unmount while refresh is pending", async () => {
    let finishRefresh!: (value: unknown) => void;
    refreshSession.mockReturnValueOnce(new Promise((resolve) => {
      finishRefresh = resolve;
    }));
    const config = options();
    const hook = renderHook(() => useSessionConnection(config));
    await waitFor(() => expect(config.registerSocketHandlers).toHaveBeenCalled());

    act(() => socket.fire("connect_error", new Error("Invalid or expired token")));
    hook.unmount();
    await act(async () => {
      finishRefresh({ data: { session: { access_token: "late-token" } }, error: null });
    });

    expect(socket.connect).not.toHaveBeenCalled();
    expect(socket.disconnect).toHaveBeenCalledTimes(1);
  });

  it("coalesces a manual Retry while token refresh is in flight", async () => {
    let finishRefresh!: (value: unknown) => void;
    refreshSession.mockReturnValueOnce(new Promise((resolve) => {
      finishRefresh = resolve;
    }));
    const config = options();
    const { result } = renderHook(() => useSessionConnection(config));
    await waitFor(() => expect(config.registerSocketHandlers).toHaveBeenCalled());

    act(() => socket.fire("connect_error", new Error("Invalid or expired token")));
    act(() => result.current.reconnect());
    expect(refreshSession).toHaveBeenCalledTimes(1);

    await act(async () => {
      finishRefresh({ data: { session: { access_token: "fresh-token" } }, error: null });
    });
    expect(socket.connect).toHaveBeenCalledTimes(1);
  });

  it("shows manual recovery after a server disconnect instead of promising automatic retries", async () => {
    const config = options();
    const { result } = renderHook(() => useSessionConnection(config));
    await waitFor(() => expect(config.registerSocketHandlers).toHaveBeenCalled());
    act(() => socket.fire("connect"));
    act(() => socket.fire("disconnect", "io server disconnect"));
    expect(result.current.connectionState).toBe("offline");
    expect(refreshSession).not.toHaveBeenCalled();
    expect(socket.connect).not.toHaveBeenCalled();
    await act(async () => result.current.reconnect());
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(socket.connect).toHaveBeenCalledTimes(1);
  });

  it("opens no socket while signed out, then connects with the signed-in session", async () => {
    const config = options();
    const hook = renderHook((userId: string | null) => useSessionConnection({ ...config, userId }), {
      initialProps: null as string | null,
    });
    await act(async () => {});
    expect(io).not.toHaveBeenCalled();
    expect(getSession).not.toHaveBeenCalled();
    expect(hook.result.current.socketRef.current).toBeNull();

    hook.rerender("user-1");
    await waitFor(() => expect(config.registerSocketHandlers).toHaveBeenCalledWith(socket));
    expect(io).toHaveBeenCalledTimes(1);
    expect(io.mock.calls[0][1]).toMatchObject({ auth: { token: "initial-token", page: expect.any(String) } });
  });

  it("closes the socket on sign-out and gives the next account its own connection", async () => {
    const config = options();
    const hook = renderHook((userId: string | null) => useSessionConnection({ ...config, userId }), {
      initialProps: "user-1" as string | null,
    });
    await waitFor(() => expect(config.registerSocketHandlers).toHaveBeenCalledWith(socket));
    act(() => socket.fire("connect"));
    expect(hook.result.current.connectionState).toBe("connected");
    const first = socket;
    first.disconnect.mockImplementation(() => first.fire("disconnect", "io client disconnect"));

    hook.rerender(null);
    expect(first.disconnect).toHaveBeenCalledTimes(1);
    expect(hook.result.current.socketRef.current).toBeNull();
    expect(hook.result.current.myId).toBe("");
    expect(hook.result.current.connectionState).toBe("connecting");
    await act(async () => hook.result.current.reconnect());
    expect(refreshSession).not.toHaveBeenCalled();
    expect(first.connect).not.toHaveBeenCalled();

    socket = createFakeSocket();
    getSession.mockResolvedValue({ data: { session: { access_token: "second-token" } } });
    hook.rerender("user-2");
    await waitFor(() => expect(config.registerSocketHandlers).toHaveBeenCalledWith(socket));
    expect(io).toHaveBeenCalledTimes(2);
    expect(io.mock.calls[1][1]).toMatchObject({ auth: { token: "second-token" } });
    expect(hook.result.current.connectionState).toBe("connecting");
  });

  it("offers Retry when the connection cannot start, then opens one socket on Retry", async () => {
    getSession.mockRejectedValueOnce(new Error("Network down"));
    const config = options();
    const { result } = renderHook(() => useSessionConnection(config));
    await waitFor(() => expect(result.current.connectionState).toBe("offline"));
    expect(io).not.toHaveBeenCalled();

    act(() => {
      result.current.reconnect();
      result.current.reconnect();
    });
    expect(result.current.connectionState).toBe("connecting");
    await waitFor(() => expect(config.registerSocketHandlers).toHaveBeenCalledWith(socket));
    expect(io).toHaveBeenCalledTimes(1);
    expect(io.mock.calls[0][1]).toMatchObject({ auth: { token: "initial-token", page: expect.any(String) } });
  });

  it("disconnects its one socket when the consumer unmounts", async () => {
    const config = options();
    const hook = renderHook(() => useSessionConnection(config));
    await waitFor(() => expect(config.registerSocketHandlers).toHaveBeenCalledWith(socket));

    hook.unmount();

    expect(socket.disconnect).toHaveBeenCalledTimes(1);
  });
});
