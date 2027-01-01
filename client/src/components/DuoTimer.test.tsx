import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppStep } from "@/lib/sessionTypes";
import { DEFAULT_AVATAR } from "@/lib/avatarData";
import type { Profile } from "@/lib/types";

// The parts of the socket server and the profiles row this screen talks to.
const { ROOM, ROOM_2, server } = vi.hoisted(() => ({
  ROOM: "11111111-1111-4111-8111-111111111111",
  ROOM_2: "22222222-2222-4222-8222-222222222222",
  server: {
    presence: null as string | null,
    presenceClearsLate: false,
    switchAccount: (() => {}) as (id: string) => void,
    joins: [] as string[],
    friendOnline: true,
    friendUnknown: false,
    creates: 0,
    moves: [] as string[],
    losesCreate: false,
    holdsLink: false,
    heldChecks: null as null | (() => void)[],
    handlers: new Map<string, ((...args: unknown[]) => void)[]>(),
  },
}));
const fire = (event: string, payload?: unknown) =>
  (server.handlers.get(event) ?? []).forEach((handler) => handler(payload));

vi.mock("socket.io-client", () => ({
  io: () => ({
    id: "sock-1",
    connected: true,
    auth: {},
    on: (event: string, handler: () => void) =>
      server.handlers.set(event, [...(server.handlers.get(event) ?? []), handler]),
    off: () => {},
    onAnyOutgoing: () => {},
    once: () => {},
    connect: () => {},
    disconnect: () => {},
    io: { on: () => {}, off: () => {} },
    emit: (event: string, payload: { sessionId: string }, answer?: (...reply: unknown[]) => void) => {
      if (event === "get_online_friends") {
        const reply = () => answer?.(server.friendOnline ? ["friend-1"] : [], server.friendUnknown);
        if (server.heldChecks) server.heldChecks.push(reply); else reply();
      }
      if (event === "create_share_invite" && !server.holdsLink) answer?.({ ok: true, token: "t".repeat(43) });
      if (event === "create_session") server.creates++;
      if (event === "leave_session" || event === "create_session") server.moves.push(event);
      if (event === "join_session") server.joins.push(payload.sessionId);
      if (event === "create_session" && !server.losesCreate) {
        const nextRoom = server.presence === ROOM ? ROOM_2 : ROOM;
        server.presence = nextRoom;
        server.handlers.get("session_created")?.forEach((handler) => handler({ sessionId: nextRoom }));
      }
      if (event === "leave_session" && !server.presenceClearsLate) server.presence = null;
    },
  }),
}));
vi.mock("@/lib/supabase", () => ({
  getSupabase: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: "tok" } } }) },
  }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("@/hooks/useAccountPreferenceSync", () => ({ useAccountPreferenceSync: () => {} }));
vi.mock("@/hooks/useAuth", async () => {
  const { useCallback, useState } = await import("react");
  return {
    useAuth: () => {
      const [appStep, setAppStep] = useState<AppStep>("home");
      const [profile, setProfile] = useState({ id: "user-1", username: "jorge", current_session_id: null } as Profile);
      server.switchAccount = (id) => setProfile((current) => ({ ...current, id, current_session_id: null }));
      const refreshProfilePresence = useCallback(async () => {
        const current_session_id = server.presence;
        setProfile((current) => ({ ...current, current_session_id }));
      }, []);
      return { appStep, setAppStep, profile, myAvatar: DEFAULT_AVATAR, displayName: "Jorge", isPremium: false, sb: {}, refreshProfilePresence };
    },
  };
});
vi.mock("./FriendsPanel", () => ({
  default: (props: { onInviteFriend: (id: string) => void }) =>
    ["friend-1", "friend-2"].map((id) => <button key={id} onClick={() => props.onInviteFriend(id)}>{`Invite ${id}`}</button>),
}));
vi.mock("./HomeDashboard", () => ({
  default: (props: { activeSessionId?: string; onRejoinSession: () => void; onNewSession: () => void; onFocus: () => void; onInvite: (id: string) => void }) =>
    props.activeSessionId
      ? <><button onClick={props.onRejoinSession}>Return to session</button><button onClick={props.onNewSession}>New session</button></>
      : <><button onClick={props.onFocus}>Focus</button><button onClick={() => props.onInvite("friend-1")}>Invite</button></>,
}));
vi.mock("./GameScreen", () => ({
  default: (props: { setAppStep: (step: AppStep) => void; onLeave: () => void; shareInviteBusy: boolean }) => (
    <>
      <button disabled={props.shareInviteBusy}>Copy invite link</button>
      <button onClick={() => props.setAppStep("home")}>Return to dashboard</button>
      <button onClick={props.onLeave}>Leave room</button>
    </>
  ),
}));

import { writeSavedRoom } from "@/lib/savedRoom";
import DuoTimer from "./DuoTimer";

const click = async (name: string) => {
  fireEvent.click(await screen.findByRole("button", { name }));
  // Let Home's presence read land.
  await act(async () => {});
};

async function openConnectedHome() {
  render(<DuoTimer />);
  await waitFor(() => expect(server.handlers.has("connect")).toBe(true));
  act(() => fire("connect"));
}

describe("DuoTimer room navigation", () => {
  beforeEach(() => {
    server.presence = null;
    server.presenceClearsLate = false;
    server.joins = [];
    server.friendOnline = true;
    server.friendUnknown = false;
    server.creates = 0;
    server.moves = [];
    server.losesCreate = false;
    server.holdsLink = false;
    server.heldChecks = null;
    server.handlers.clear();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("stays on Home every time the user returns to the dashboard", async () => {
    await openConnectedHome();
    await click("Focus");
    for (let visit = 1; visit <= 3; visit++) {
      await click("Return to dashboard");
      expect(screen.queryByRole("button", { name: "Return to session" }), `visit ${visit}`).toBeInTheDocument();
      await click("Return to session");
    }
    expect(server.joins).toEqual([]);
  });

  it("opens the room when it invites a friend who is online", async () => {
    await openConnectedHome();
    await click("Invite");
    expect(await screen.findByRole("button", { name: "Leave room" })).toBeInTheDocument();
  });

  it("asks to try again, without calling the friend offline, when the server could not check", async () => {
    server.friendOnline = false;
    server.friendUnknown = true;
    await openConnectedHome();
    await click("Invite");
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't send the invite. Try again in a moment.");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(server.creates).toBe(0);
  });

  it("offers a link for an offline friend and opens a room only when it is wanted", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    server.friendOnline = false;
    await openConnectedHome();
    await click("Invite");
    expect(await screen.findByRole("dialog", { name: "Your friend may be offline" })).toBeInTheDocument();
    await click("Not now");
    expect(server.creates).toBe(0);
    expect(screen.getByRole("button", { name: "Focus" })).toBeInTheDocument();

    await click("Invite");
    await click("Create link");
    expect(await screen.findByRole("dialog", { name: "Your invite link is ready" })).toBeInTheDocument();
    expect(server.creates).toBe(1);
    await click("Copy link");
    expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/\/join\/t{43}$/));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Leave room" })).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("opens the room as Focus does and drops the link if the user leaves first", async () => {
    server.friendOnline = false;
    server.losesCreate = true;
    await openConnectedHome();
    await click("Invite");
    await click("Create link");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await click("Leave room");
    server.losesCreate = false;
    await click("Focus");
    expect(await screen.findByRole("button", { name: "Leave room" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  // Each new link replaces the last one, so a second request would break the first.
  it("holds the room's own link button while the offered link is made", async () => {
    server.friendOnline = false;
    server.holdsLink = true;
    await openConnectedHome();
    await click("Invite");
    await click("Create link");
    expect(await screen.findByRole("button", { name: "Copy invite link" })).toBeDisabled();
  });

  it("keeps a ready link when a second friend turns out to be offline", async () => {
    server.friendOnline = false;
    await openConnectedHome();
    await click("Focus");
    server.heldChecks = [];
    await click("Invite friend-1");
    await click("Invite friend-2");
    await act(async () => server.heldChecks![0]());
    await click("Create link");
    await screen.findByRole("button", { name: "Copy link" });
    await act(async () => server.heldChecks![1]());
    expect(screen.getByRole("button", { name: "Copy link" })).toBeInTheDocument();
  });

  it("offers no link from a room that is already full", async () => {
    server.friendOnline = false;
    await openConnectedHome();
    await click("Focus");
    act(() => fire("sync_state", {
      sessionId: ROOM, mode: "pomodoro", phase: "waiting", completedRounds: 0, phaseStartTime: null,
      focusDuration: 1500, breakDuration: 300,
      players: { "sock-1": { avatar: DEFAULT_AVATAR, displayName: "Jorge" }, "sock-2": { avatar: DEFAULT_AVATAR, displayName: "Alex" } },
    }));
    await click("Invite friend-1");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent("Your room is full");
  });

  it("takes a ready link away when its room is gone", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    server.friendOnline = false;
    await openConnectedHome();
    await click("Invite");
    await click("Create link");
    await screen.findByRole("button", { name: "Copy link" });
    server.presence = null;
    act(() => fire("session_error", { message: "Session not found" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("makes a new link instead of copying one that has expired", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    const now = vi.spyOn(Date, "now");
    try {
      server.friendOnline = false;
      await openConnectedHome();
      await click("Invite");
      await click("Create link");
      await screen.findByRole("button", { name: "Copy link" });
      now.mockReturnValue(performance.timeOrigin + performance.now() + 15 * 60_000);
      await click("Copy link");
      expect(writeText).not.toHaveBeenCalled();
      await click("Copy link");
      expect(writeText).toHaveBeenCalledOnce();
    } finally { now.mockRestore(); vi.unstubAllGlobals(); }
  });

  it("holds an incoming invite until the link dialog closes", async () => {
    server.friendOnline = false;
    await openConnectedHome();
    await click("Invite");
    await screen.findByRole("dialog");
    act(() => fire("session_invite", { sessionId: ROOM, worldId: "forest", fromName: "Alex", fromUserId: "user-2" }));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    await click("Not now");
    expect(await screen.findByRole("dialog", { name: /Alex invited you/ })).toBeInTheDocument();
  });

  it("does not rejoin a room the user left after visiting Home", async () => {
    await openConnectedHome();
    await click("Focus");
    await click("Return to dashboard");
    await click("Return to session");
    server.joins = [];
    await click("Leave room");
    expect(await screen.findByRole("button", { name: "Focus" })).toBeInTheDocument();
    expect(server.joins).toEqual([]);
  });

  it("stays on plain Focus if a room confirms after Leave during setup", async () => {
    server.losesCreate = true;
    await openConnectedHome();
    await click("Focus");
    await click("Leave room");
    await act(async () => {
      fire("session_created", { sessionId: ROOM });
      fire("sync_state", {
        sessionId: ROOM,
        mode: "pomodoro",
        phase: "waiting",
        phaseStartTime: null,
        focusDuration: 1500,
        breakDuration: 300,
        players: {},
      });
    });
    expect(screen.getByRole("button", { name: "Focus" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Return to session" })).not.toBeInTheDocument();
  });

  it("stays out of a room left during setup even while the profile still names it", async () => {
    server.losesCreate = true;
    server.presenceClearsLate = true;
    await openConnectedHome();
    await click("Focus");
    // The server wrote presence before leave_session arrived, while session_created is still on the wire.
    server.presence = ROOM;
    await click("Leave room");
    await act(async () => {
      fire("session_created", { sessionId: ROOM });
      fire("sync_state", {
        sessionId: ROOM,
        mode: "pomodoro",
        phase: "waiting",
        phaseStartTime: null,
        focusDuration: 1500,
        breakDuration: 300,
        players: {},
      });
    });
    expect(server.joins).toEqual([]);
    expect(screen.getByRole("button", { name: "Focus" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Return to session" })).not.toBeInTheDocument();
  });

  it("leaves the current room for a new one from New session", async () => {
    await openConnectedHome();
    await click("Focus");
    await click("Return to dashboard");
    server.moves = [];
    await click("New session");
    expect(await screen.findByRole("button", { name: "Leave room" })).toBeInTheDocument();
    expect(server.joins).toEqual([]);
    expect(server.moves).toEqual(["create_session"]);
  });

  it("keeps the current room when the server refuses New session", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await openConnectedHome();
    await click("Focus");
    await click("Return to dashboard");
    server.moves = [];
    server.losesCreate = true;
    await click("New session");
    await act(async () => fire("session_error", { message: "Too many requests, slow down", refused: "create_session" }));
    expect(server.moves).toEqual(["create_session"]);
    expect(screen.getByRole("alert")).toHaveTextContent("Too many requests, slow down");
    expect(screen.getByRole("button", { name: "Leave room" })).toBeInTheDocument();
  });

  it("keeps the held room available on Home when the server refuses New session", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    server.presence = ROOM;
    writeSavedRoom(ROOM, "user-1");
    await openConnectedHome();
    await screen.findByRole("button", { name: "Return to dashboard" });
    await act(async () => fire("session_error", { message: "Server is busy. Try again shortly.", refused: "join_session" }));
    server.joins = [];
    server.moves = [];
    server.losesCreate = true;
    await click("New session");
    await act(async () => fire("session_error", { message: "Too many requests, slow down", refused: "create_session" }));
    expect(server.moves).toEqual(["create_session"]);
    expect(screen.getByRole("alert")).toHaveTextContent("Too many requests, slow down");
    expect(screen.getByRole("button", { name: "Return to session" })).toBeInTheDocument();
    expect(server.joins).toEqual([]);
  });

  it("opens a new room instead of the held one, and does not go back to it later", async () => {
    server.presence = ROOM;
    writeSavedRoom(ROOM, "user-1");
    await openConnectedHome();
    await screen.findByRole("button", { name: "Return to dashboard" });
    await act(async () => fire("session_error", { message: "Server is busy. Try again shortly.", refused: "join_session" }));
    server.joins = [];
    await click("New session");
    expect(server.creates).toBe(1);
    await click("Leave room");
    expect(await screen.findByRole("button", { name: "Focus" })).toBeInTheDocument();
    expect(server.joins).toEqual([]);
  });

  it("resumes the held room once after a reload", async () => {
    server.presence = ROOM;
    writeSavedRoom(ROOM, "user-1");
    await openConnectedHome();
    expect(await screen.findByRole("button", { name: "Return to dashboard" })).toBeInTheDocument();
    expect(server.joins).toEqual([ROOM]);
  });

  it("stays out of a room the user left while the profile still names it", async () => {
    server.presenceClearsLate = true;
    await openConnectedHome();
    await click("Focus");
    await click("Leave room");
    await click("Focus");
    expect(await screen.findByRole("button", { name: "Return to dashboard" })).toBeInTheDocument();
    expect(server.joins).toEqual([]);
  });

  it("stays on Home when a server restart ends the room", async () => {
    await openConnectedHome();
    await click("Focus");
    await click("Return to dashboard");
    await screen.findByRole("button", { name: "Return to session" });
    await act(async () => fire("session_error", { message: "Room ended during a server restart. Check History for your focus time." }));
    expect(screen.getByRole("button", { name: "Focus" })).toBeInTheDocument();
    expect(server.joins).toEqual([]);
  });

  it("tries a room known only from the profile once, and gives up when it is refused", async () => {
    server.presence = ROOM;
    await openConnectedHome();
    expect(await screen.findByRole("button", { name: "Return to dashboard" })).toBeInTheDocument();
    await act(async () => fire("session_error", { message: "Session not found" }));
    expect(await screen.findByRole("button", { name: "Focus" })).toBeInTheDocument();
    expect(server.joins).toEqual([ROOM]);
  });

  it("resumes a room for the next account even if the last one left it", async () => {
    await openConnectedHome();
    await click("Focus");
    await click("Leave room");
    await screen.findByRole("button", { name: "Focus" });
    server.presence = ROOM;
    await act(async () => server.switchAccount("user-2"));
    act(() => fire("connect"));
    expect(await screen.findByRole("button", { name: "Return to dashboard" })).toBeInTheDocument();
    expect(server.joins).toEqual([ROOM]);
  });

  it("offers the held room again, without retrying by itself, when the server is too busy to resume it", async () => {
    server.presence = ROOM;
    writeSavedRoom(ROOM, "user-1");
    await openConnectedHome();
    await screen.findByRole("button", { name: "Return to dashboard" });
    await act(async () => fire("session_error", { message: "Server is busy. Try again shortly.", refused: "join_session" }));
    expect(screen.getByRole("button", { name: "Return to session" })).toBeInTheDocument();
    expect(server.joins).toEqual([ROOM]);

    await click("Return to session");
    expect(screen.getByRole("button", { name: "Return to dashboard" })).toBeInTheDocument();
    expect(server.joins).toEqual([ROOM, ROOM]);
  });

  it("does not carry a room the server was too busy to resume over to the next account", async () => {
    server.presence = ROOM;
    writeSavedRoom(ROOM, "user-1");
    await openConnectedHome();
    await screen.findByRole("button", { name: "Return to dashboard" });
    await act(async () => fire("session_error", { message: "Server is busy. Try again shortly.", refused: "join_session" }));
    server.presence = null;
    await act(async () => server.switchAccount("user-2"));
    act(() => fire("connect"));
    expect(await screen.findByRole("button", { name: "Focus" })).toBeInTheDocument();
    expect(server.joins).toEqual([ROOM]);
  });

  it("does not take the next account into the room the last one was in", async () => {
    await openConnectedHome();
    await click("Focus");
    await screen.findByRole("button", { name: "Return to dashboard" });
    await click("Return to dashboard");
    // Another tab signs out and in again. It cannot clear this tab's copy.
    localStorage.clear();
    server.presence = null;
    await act(async () => server.switchAccount("user-2"));
    act(() => fire("connect"));
    expect(await screen.findByRole("button", { name: "Focus" })).toBeInTheDocument();
    expect(server.joins).toEqual([]);
  });

  it.each([
    ["Invite link is invalid or expired", "This invite link has expired."],
    ["Session is full", "Session is full"],
  ])("returns to the user's own room, and says why, when an invite link fails: %s", async (message, shown) => {
    // The profile does not know the room, so only the saved copy can help.
    writeSavedRoom(ROOM, "user-1");
    sessionStorage.setItem("duodoro:pending-share-invite", "A".repeat(43));
    await openConnectedHome();
    await waitFor(() => expect(server.joins).toEqual([undefined]));
    await act(async () => fire("session_error", { message, refused: "join_session" }));
    expect(await screen.findByRole("button", { name: "Return to dashboard" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(shown);
    expect(server.joins).toEqual([undefined, ROOM]);
    expect(localStorage.getItem("duodoro:session")).toBe(ROOM);
  });

  it("gives a second error its full time on screen", async () => {
    const dead = "This room has ended. Start a new session; check History for saved focus.";
    writeSavedRoom(ROOM, "user-1");
    sessionStorage.setItem("duodoro:pending-share-invite", "A".repeat(43));
    await openConnectedHome();
    await waitFor(() => expect(server.joins).toEqual([undefined]));
    vi.useFakeTimers();
    try {
      await act(async () => fire("session_error", { message: "Invite link is invalid or expired", refused: "join_session" }));
      await act(async () => vi.advanceTimersByTime(3000));
      // On a slow connection, the user's own room turns out to be gone too.
      await act(async () => fire("session_error", { message: "Session not found", refused: "join_session" }));
      await act(async () => vi.advanceTimersByTime(3000));
      expect(screen.getByText(dead)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
    await waitFor(() => expect(screen.getByRole("button", { name: "Focus" })).toBeInTheDocument());
  });
});
