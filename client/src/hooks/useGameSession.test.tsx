import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, render, act, waitFor, screen } from "@testing-library/react";

// ── Fake socket.io ───────────────────────────────────────────────────────────
// Enough of the surface useGameSession touches: per-event listener lists, a
// manager (`io`) with its own listeners, and connect/disconnect that flip state
// and fire the right events.
function createFakeSocket() {
  const handlers = new Map<string, ((...a: unknown[]) => void)[]>();
  const managerHandlers = new Map<string, ((...a: unknown[]) => void)[]>();
  const add = (m: Map<string, ((...a: unknown[]) => void)[]>) =>
    (ev: string, fn: (...a: unknown[]) => void) => {
      m.set(ev, [...(m.get(ev) ?? []), fn]);
    };
  const remove = (m: Map<string, ((...a: unknown[]) => void)[]>) =>
    (ev: string, fn: (...a: unknown[]) => void) => {
      m.set(ev, (m.get(ev) ?? []).filter((f) => f !== fn));
    };

  // Like Socket.IO, hold what is emitted while offline or after a missed
  // heartbeat, and send it just before the next "connect" event.
  const outgoing: ((ev: string) => void)[] = [];
  let buffered: string[] = [];
  const send = (ev: string) => outgoing.forEach((fn) => fn(ev));

  const socket = {
    id: "sock-1",
    connected: false,
    heartbeatExpired: false,
    auth: {} as Record<string, unknown>,
    emitted: [] as {
      ev: string;
      payload: unknown;
      callback?: (...args: unknown[]) => void;
    }[],
    connectCalls: 0,

    on: add(handlers),
    off: remove(handlers),
    once: add(handlers),
    emit(ev: string, payload?: unknown, callback?: (...args: unknown[]) => void) {
      socket.emitted.push({ ev, payload, callback });
      if (socket.connected && !socket.heartbeatExpired) send(ev);
      else buffered.push(ev);
    },
    onAnyOutgoing(fn: (ev: string) => void) {
      outgoing.push(fn);
    },
    disconnect() {
      socket.connected = false;
      socket.fire("disconnect");
    },
    connect() {
      socket.connectCalls++;
      socket.connected = true;
      socket.heartbeatExpired = false;
      const flush = buffered;
      buffered = [];
      flush.forEach(send);
      socket.fire("connect");
    },
    io: {
      on: add(managerHandlers),
      off: remove(managerHandlers),
      fire(ev: string, ...args: unknown[]) {
        (managerHandlers.get(ev) ?? []).forEach((f) => f(...args));
      },
    },

    // test helpers
    fire(ev: string, ...args: unknown[]) {
      (handlers.get(ev) ?? []).forEach((f) => f(...args));
    },
    listeners(ev: string) {
      return handlers.get(ev) ?? [];
    },
    listenerCount(ev: string) {
      return (handlers.get(ev) ?? []).length;
    },
    emittedNames() {
      return socket.emitted.map((e) => e.ev);
    },
  };
  return socket;
}

let fakeSocket: ReturnType<typeof createFakeSocket>;

vi.mock("socket.io-client", () => ({
  io: () => fakeSocket,
  Socket: class {},
}));

vi.mock("@/lib/supabase", () => ({
  getSupabase: () => ({
    auth: {
      getSession: async () => ({
        data: { session: { access_token: "tok" } },
      }),
      refreshSession: async () => ({
        data: { session: { access_token: "tok" } },
      }),
    },
  }),
}));

vi.mock("@/lib/sounds", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/sounds")>()), playSound: vi.fn() }));
import { playSound } from "@/lib/sounds";
vi.mock("@/lib/focusNotifications", () => ({ notifyFocusComplete: vi.fn().mockResolvedValue(undefined) }));
import { notifyFocusComplete } from "@/lib/focusNotifications";

import { writeSavedRoom } from "@/lib/savedRoom";
import { useGameSession } from "./useGameSession";
import { useGameTitle } from "./useGameTitle";
import { useSessionClock } from "./useSessionClock";
import GameScreen from "@/components/GameScreen";
import { DEFAULT_AVATAR } from "@/lib/avatarData";
import { SITE_TITLE } from "@/lib/site";
import type { Profile } from "@/lib/types";
import type { BreakExtensionState } from "@/lib/sessionTypes";

const profile: Profile = {
  id: "user-1",
  username: "jorge",
  discriminator: "0001",
  username_changed: false,
  display_name: "Jorge",
  display_name_changed_at: null,
  avatar_config: null,
  is_premium: false,
  current_room: null,
  current_session_id: null,
  current_world_id: null,
  updated_at: "2026-08-12T00:00:00Z",
};

// The room as GameScreen sees it: server state plus the live clock reading.
function useGameWithClock(current: Profile | null) {
  const game = useGameSession(current);
  return { ...game, ...useSessionClock(game.clock) };
}

const setVisibility = (state: "visible" | "hidden") => {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
};

type Game = ReturnType<typeof useGameSession>;

/** Sends an invite and answers the server's online check with `online`. */
async function invite(result: { current: ReturnType<typeof useGameSession> }, online: string[], unknown?: boolean) {
  let outcome: string | undefined;
  await act(async () => {
    const sending = result.current.sendInvite("friend-1", DEFAULT_AVATAR);
    const asked = fakeSocket.emitted.at(-1);
    expect(asked).toMatchObject({ ev: "get_online_friends", payload: { friendIds: ["friend-1"] } });
    asked!.callback!(online, unknown);
    outcome = await sending;
  });
  return outcome;
}

describe("useGameSession connection lifecycle", () => {
  beforeEach(() => {
    vi.mocked(playSound).mockClear();
    vi.mocked(notifyFocusComplete).mockClear();
    fakeSocket = createFakeSocket();
    setVisibility("visible");
    sessionStorage.clear();
    localStorage.clear();
  });
  afterEach(() => vi.restoreAllMocks());

  it("clears a companion heart when its owner changes pets, while preserving avatar reactions", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("sync_state")).toBe(1));
    act(() => fakeSocket.connect());
    act(() => fakeSocket.fire("sync_state", { sessionId: "pet-room", mode: "flow", phase: "waiting", phaseStartTime: null, focusDuration: 7200, breakDuration: 60, players: {} }));
    act(() => fakeSocket.fire("room_reaction", { id: "pet-heart", sessionId: "pet-room", playerId: "sock-1", reaction: "heart", target: "companion", pet: "cat" }));
    act(() => fakeSocket.fire("room_reaction", { id: "avatar-wave", sessionId: "pet-room", playerId: "partner", reaction: "wave" }));
    expect(result.current.reactions).toHaveLength(2);
    act(() => fakeSocket.fire("pet_changed", { playerId: "sock-1", pet: "dog", petStage: "grown" }));
    expect(result.current.reactions.map(reaction => reaction.id)).toEqual(["avatar-wave"]);
    act(() => fakeSocket.fire("pet_changed", { playerId: "sock-1", pet: "cat", petStage: "grown" }));
    expect(result.current.reactions.map(reaction => reaction.id)).toEqual(["avatar-wave"]);
    act(() => result.current.setMyPet("cat"));
    act(() => fakeSocket.fire("room_reaction", { id: "new-pet-heart", sessionId: "pet-room", playerId: "sock-1", reaction: "heart", target: "companion", pet: "cat" }));
    act(() => result.current.setMyPet("dog"));
    expect(result.current.reactions.map(reaction => reaction.id)).toEqual(["avatar-wave"]);
  });

  it("rejects malformed companion targets without rendering a heart or consuming a valid event ID", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("sync_state")).toBe(1));
    act(() => fakeSocket.connect());
    act(() => fakeSocket.fire("sync_state", { sessionId: "pet-room", mode: "flow", phase: "waiting", phaseStartTime: null, focusDuration: 7200, breakDuration: 60, players: {} }));
    const heart = { id: "heart", sessionId: "pet-room", playerId: "sock-1", reaction: "heart", target: "companion", pet: "cat" };
    for (const fields of [{ reaction: "wave" }, { pet: "snake" }, { target: "partner" }]) {
      act(() => fakeSocket.fire("room_reaction", { ...heart, ...fields }));
      expect(result.current.reactions).toHaveLength(0);
    }
    act(() => fakeSocket.fire("room_reaction", heart));
    expect(result.current.reactions).toHaveLength(1);
  });

  it.each(["pomodoro", "flow"])("updates only the current %s break from confirmed consent and restores it on sync", async mode => {
    const { result } = renderHook(() => useGameWithClock(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("sync_state")).toBe(1));
    act(() => fakeSocket.connect());
    const start = Date.now() - 10000;
    const state: BreakExtensionState = { eligibleUserIds: [profile.id, "partner"], status: "available", requesterId: null, proposalId: null, extraSeconds: 0 };
    const snapshot = { sessionId: "break-room", mode, phase: "break", phaseStartTime: start, focusDuration: 1500, breakDuration: 60, players: {}, breakExtension: state };
    act(() => fakeSocket.fire("sync_state", snapshot));
    expect(result.current.timeLeft).toBeCloseTo(50, 0);
    const accepted: BreakExtensionState = { ...state, status: "accepted", requesterId: profile.id, proposalId: "00000000-0000-4000-8000-000000000001", extraSeconds: 120 };
    act(() => fakeSocket.fire("break_extension_changed", { sessionId: "other-room", phaseStartTime: start, state: accepted }));
    act(() => fakeSocket.fire("break_extension_changed", { sessionId: "break-room", phaseStartTime: start - 1, state: accepted }));
    expect(result.current.breakExtension?.status).toBe("available");
    act(() => fakeSocket.fire("break_extension_changed", { sessionId: "break-room", phaseStartTime: start, state: { ...accepted, extraSeconds: 999 } }));
    expect(result.current.timeLeft).toBeCloseTo(50, 0);
    act(() => fakeSocket.fire("break_extension_changed", { sessionId: "break-room", phaseStartTime: start, state: accepted }));
    expect(result.current.timeLeft).toBeCloseTo(170, 0);
    expect(result.current.phaseProgress).toBeCloseTo(10 / 180, 2);
    expect(result.current.phaseStartTime).toBe(start);
    expect(playSound).not.toHaveBeenCalledWith("break-finished");
    act(() => fakeSocket.fire("sync_state", { ...snapshot, breakExtension: accepted }));
    expect(result.current.timeLeft).toBeCloseTo(170, 0);
    act(() => fakeSocket.fire("phase_change", { ...snapshot, phase: "ready", phaseStartTime: null, breakExtension: null }));
    expect(result.current.breakExtension).toBeNull();
    act(() => result.current.goAgain());
    expect(fakeSocket.emitted.findLast(event => event.ev === "start_session")?.payload).toMatchObject({ breakDuration: 60 });
  });

  it("scopes break votes to the server phase and rejects acknowledgements after that phase changes", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("sync_state")).toBe(1));
    act(() => fakeSocket.connect());
    const start = Date.now();
    const snapshot = { sessionId: "break-room", mode: "flow", phase: "break", phaseStartTime: start, focusDuration: 7200, breakDuration: 60, players: {} };
    act(() => fakeSocket.fire("sync_state", snapshot));
    let request!: Promise<string | null>;
    act(() => { request = result.current.requestBreakExtension("00000000-0000-4000-8000-000000000001", false); });
    const sent = fakeSocket.emitted.findLast(event => event.ev === "respond_break_extension")!;
    expect(sent.payload).toMatchObject({ phaseStartTime: start, accept: false, sessionId: "break-room" });
    act(() => fakeSocket.fire("phase_change", { ...snapshot, phase: "returning" }));
    await act(async () => { sent.callback?.({ ok: true }); expect(await request).toContain("ended or changed"); });
  });

  it("refreshes an unconfirmed break request instead of assuming the break was extended", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("sync_state")).toBe(1));
    act(() => fakeSocket.connect());
    act(() => fakeSocket.fire("sync_state", { sessionId: "break-room", mode: "flow", phase: "break", phaseStartTime: Date.now(), focusDuration: 7200, breakDuration: 60, players: {} }));
    vi.useFakeTimers();
    try {
      let request!: Promise<string | null>;
      act(() => { request = result.current.requestBreakExtension(); });
      expect(fakeSocket.emitted.findLast(event => event.ev === "request_break_extension")?.payload).toMatchObject({ sessionId: "break-room" });
      await act(async () => { await vi.advanceTimersByTimeAsync(5001); expect(await request).toContain("Couldn't confirm"); });
      expect(fakeSocket.emittedNames()).toContain("request_sync");
      expect(result.current.breakExtension).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it("confirms names before persisting, filters other-room changes, and preserves names during growth", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("sync_state")).toBe(1));
    act(() => fakeSocket.connect());
    act(() => fakeSocket.fire("sync_state", { sessionId: "names-room", mode: "flow", phase: "waiting", phaseStartTime: null, focusDuration: 7200, breakDuration: 60,
      players: { "sock-1": { userId: profile.id, avatar: {}, pet: "cat", petName: "Mochi" }, partner: { userId: "other", avatar: {}, pet: "dog", petName: "Buddy" } } }));
    act(() => result.current.setMyPet("cat"));
    let request!: Promise<string | null>;
    act(() => { request = result.current.setMyPetName("Luna"); });
    const emission = fakeSocket.emitted.findLast(event => event.ev === "set_pet_name")!;
    expect(result.current.myPetName).toBe("Mochi");
    act(() => emission.callback!({ ok: false, message: "Try again" })); expect(await request).toBe("Try again");
    expect(result.current.myPetName).toBe("Mochi");
    act(() => { request = result.current.setMyPetName("Luna"); });
    act(() => fakeSocket.emitted.findLast(event => event.ev === "set_pet_name")!.callback!({ ok: true, name: "Luna" }));
    expect(await request).toBeNull(); expect(result.current.myPetName).toBe("Luna");
    act(() => fakeSocket.fire("companion_name_changed", { sessionId: "elsewhere", playerId: "partner", petName: "Sunny" }));
    expect(result.current.partnerPetName).toBe("Buddy");
    act(() => fakeSocket.fire("companion_name_changed", { sessionId: "names-room", playerId: "partner", petName: "Sunny" }));
    act(() => fakeSocket.fire("pet_changed", { playerId: "partner", pet: "dog", petStage: "full" }));
    expect(result.current.partnerPetName).toBe("Sunny");
    vi.useFakeTimers();
    act(() => { request = result.current.setMyPetName("Late name"); });
    const late = fakeSocket.emitted.findLast(event => event.ev === "set_pet_name")!;
    act(() => vi.advanceTimersByTime(5000));
    expect(await request).toMatch(/confirm/);
    act(() => late.callback!({ ok: true, name: "Late name" }));
    expect(result.current.myPetName).toBe("Luna");
    vi.useRealTimers();
    act(() => result.current.leaveSession());
  });

  it("shows only server-confirmed accessories and resends the saved choice when rejoining", async () => {
    const avatar = { skinColor: "#e0ac69", hairStyle: "bob", hairColor: "#222222", eyeStyle: "normal", outfitColor: "#3355aa" } as const;
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("sync_state")).toBe(1));
    act(() => fakeSocket.connect());
    act(() => result.current.createSession(avatar));
    expect(fakeSocket.emitted.findLast(event => event.ev === "create_session")?.payload).toMatchObject({ petAccessory: null });
    act(() => fakeSocket.fire("sync_state", { sessionId: "wear-room", mode: "flow", phase: "waiting", phaseStartTime: null, focusDuration: 7200, breakDuration: 60, companionFocusSeconds: 54000,
      players: { "sock-1": { userId: profile.id, avatar, pet: "cat", petAccessory: null }, partner: { userId: "other", avatar, pet: "dog", petAccessory: "top-hat" } } }));
    expect(result.current.partnerPetAccessory).toBeNull();

    let request!: Promise<string | null>;
    act(() => { request = result.current.setMyPetAccessory("crown"); });
    act(() => fakeSocket.emitted.findLast(event => event.ev === "set_pet_accessory")!.callback!({ ok: false, message: "Keep focusing to unlock that accessory." }));
    expect(await request).toBe("Keep focusing to unlock that accessory.");
    expect(localStorage.getItem(`duodoro:companion-accessory:${profile.id}`)).toBeNull();
    act(() => { request = result.current.setMyPetAccessory("crown"); });
    expect(fakeSocket.emitted.findLast(event => event.ev === "set_pet_accessory")?.payload).toEqual({ sessionId: "wear-room", accessory: "crown" });
    act(() => fakeSocket.emitted.findLast(event => event.ev === "set_pet_accessory")!.callback!({ ok: true, accessory: "crown" }));
    expect(await request).toBeNull();
    expect(result.current.myPetAccessory).toBeNull();
    act(() => fakeSocket.fire("pet_accessory_changed", { sessionId: "wear-room", playerId: "sock-1", petAccessory: "crown" }));
    expect(result.current.myPetAccessory).toBe("crown");

    act(() => fakeSocket.fire("pet_accessory_changed", { sessionId: "elsewhere", playerId: "partner", petAccessory: "bow" }));
    act(() => fakeSocket.fire("pet_accessory_changed", { sessionId: "wear-room", playerId: "partner", petAccessory: "top-hat" }));
    expect(result.current.partnerPetAccessory).toBeNull();
    act(() => fakeSocket.fire("pet_accessory_changed", { sessionId: "wear-room", playerId: "partner", petAccessory: "bow" }));
    act(() => fakeSocket.fire("pet_changed", { playerId: "partner", pet: "dog", petStage: "full" }));
    expect(result.current.partnerPetAccessory).toBe("bow");

    fakeSocket.emitted.length = 0;
    act(() => fakeSocket.disconnect());
    act(() => fakeSocket.connect());
    await waitFor(() => expect(fakeSocket.emitted.find(event => event.ev === "join_session")?.payload).toMatchObject({ sessionId: "wear-room", petAccessory: "crown" }));
  });

  it("expires live reactions, ignores duplicates and other rooms, and clears on background or snapshots", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("sync_state")).toBe(1));
    const snapshot = { sessionId: "room-1", mode: "flow", phase: "waiting", phaseStartTime: null, focusDuration: 7200, breakDuration: 60, players: {} };
    act(() => fakeSocket.fire("sync_state", snapshot));
    vi.useFakeTimers();
    const reaction = { id: "one", sessionId: "room-1", playerId: "sock-1", reaction: "heart" };
    act(() => fakeSocket.fire("room_reaction", { ...reaction, sessionId: "elsewhere" }));
    expect(result.current.reactions).toEqual([]);
    act(() => fakeSocket.fire("room_reaction", reaction));
    expect(result.current.reactions).toHaveLength(1);
    act(() => vi.advanceTimersByTime(2800));
    expect(result.current.reactions).toEqual([]);
    act(() => fakeSocket.fire("room_reaction", reaction));
    expect(result.current.reactions).toEqual([]);
    act(() => fakeSocket.fire("room_reaction", { ...reaction, id: "two" }));
    act(() => { setVisibility("hidden"); document.dispatchEvent(new Event("visibilitychange")); });
    expect(result.current.reactions).toEqual([]);
    act(() => fakeSocket.fire("room_reaction", { ...reaction, id: "three" }));
    expect(result.current.reactions).toEqual([]);
    setVisibility("visible");
    act(() => fakeSocket.fire("room_reaction", { ...reaction, id: "four" }));
    act(() => fakeSocket.fire("sync_state", snapshot));
    expect(result.current.reactions).toEqual([]);
    vi.useRealTimers();
  });

  it("restores intentions, filters other-room events, and waits for confirmed mutation replies", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("sync_state")).toBe(1));
    act(() => fakeSocket.connect());
    const intentions = { current: {}, next: { [profile.id]: "Write chapter" } };
    act(() => fakeSocket.fire("sync_state", { sessionId: "room-1", mode: "flow", phase: "waiting", phaseStartTime: null, focusDuration: 7200, breakDuration: 60, players: {}, intentions }));
    expect(result.current.intentions).toEqual(intentions);
    act(() => fakeSocket.fire("intentions_changed", { sessionId: "other-room", intentions: { current: {}, next: {} }, recap: null }));
    expect(result.current.intentions).toEqual(intentions);
    let request!: Promise<string | null>;
    act(() => { request = result.current.setIntention("New plan"); });
    const emission = fakeSocket.emitted.findLast((event) => event.ev === "set_intention")!;
    expect(emission.payload).toEqual({ sessionId: "room-1", text: "New plan" });
    expect(result.current.intentions).toEqual(intentions);
    act(() => emission.callback!({ ok: false, message: "Focus has started." }));
    expect(await request).toBe("Focus has started.");
    act(() => fakeSocket.fire("intentions_changed", { sessionId: "room-1", intentions: { current: {}, next: { [profile.id]: "Confirmed" } }, recap: null }));
    expect(result.current.intentions.next[profile.id]).toBe("Confirmed");
    act(() => result.current.leaveSession());
    expect(result.current.intentions).toEqual({ current: {}, next: {} });
    expect(await result.current.setIntention("Outside room")).toMatch(/Reconnect/);
  });

  it("restores private companion progress without celebrating snapshots or duplicate saves", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("sync_state")).toBe(1));
    act(() => {
      fakeSocket.fire("sync_state", { sessionId: "room-1", mode: "flow", phase: "break", phaseStartTime: Date.now(), focusDuration: 7200, breakDuration: 98, players: {}, companionFocusSeconds: 10799 });
    });
    expect(result.current.companionFocusSeconds).toBe(10799);
    expect(result.current.companionGrewTo).toBeNull();
    act(() => fakeSocket.fire("companion_progress", { sessionId: "other-room", focusSeconds: 54000, grewTo: "full" }));
    expect(result.current.companionFocusSeconds).toBe(10799);
    act(() => fakeSocket.fire("companion_progress", { sessionId: "room-1", focusSeconds: 10800, grewTo: "grown" }));
    expect(result.current.companionGrewTo).toBe("grown");
    act(() => fakeSocket.fire("companion_progress", { sessionId: "room-1", focusSeconds: 10800, grewTo: null }));
    expect(result.current.companionGrewTo).toBe("grown");
    act(() => result.current.dismissCompanionGrowth());
    expect(result.current.companionGrewTo).toBeNull();
    act(() => fakeSocket.fire("companion_progress", { sessionId: "room-1", focusSeconds: null, grewTo: null }));
    expect(result.current.companionFocusSeconds).toBeNull();
    act(() => result.current.retryCompanionProgress());
    expect(fakeSocket.emittedNames()).toContain("request_companion_progress");
    act(() => result.current.leaveSession());
    expect(result.current.companionFocusSeconds).toBeNull();
  });

  it("accepts save confirmation arriving immediately after the first room snapshot", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("sync_state")).toBe(1));
    const recap = { round: 1, mode: "flow", focusSeconds: 492, saveState: "saving" };
    act(() => {
      fakeSocket.fire("sync_state", { sessionId: "room-1", mode: "flow", phase: "break", phaseStartTime: Date.now(), focusDuration: 7200, breakDuration: 98, players: {}, completedRounds: 1, roundRecap: recap });
      fakeSocket.fire("round_recap", { sessionId: "room-1", recap: { ...recap, saveState: "saved" } });
    });
    expect(result.current.roundRecap?.saveState).toBe("saved");
  });

  it("restores recaps from snapshots, accepts only matching save updates and clears on repeat/leave", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("sync_state")).toBe(1));
    const recap = { round: 1, mode: "flow", focusSeconds: 492, saveState: "pending" };
    const payload = { sessionId: "room-1", mode: "flow", phase: "break", phaseStartTime: Date.now(), focusDuration: 7200, breakDuration: 98, players: {}, completedRounds: 1, roundRecap: recap };
    act(() => fakeSocket.fire("sync_state", payload));
    expect(result.current.roundRecap).toEqual(recap);
    act(() => fakeSocket.fire("round_recap", { sessionId: "other", recap: { ...recap, saveState: "saved" } }));
    expect(result.current.roundRecap?.saveState).toBe("pending");
    act(() => fakeSocket.fire("round_recap", { sessionId: "room-1", recap: { ...recap, round: 2, saveState: "saved" } }));
    expect(result.current.roundRecap?.saveState).toBe("pending");
    act(() => fakeSocket.fire("round_recap", { sessionId: "room-1", recap: { ...recap, saveState: "saved" } }));
    expect(result.current.roundRecap?.saveState).toBe("saved");
    act(() => fakeSocket.fire("phase_change", { ...payload, phase: "focus", roundRecap: null }));
    expect(result.current.roundRecap).toBeNull();
    act(() => fakeSocket.fire("round_recap", { sessionId: "room-1", recap }));
    expect(result.current.roundRecap).toBeNull();
    act(() => fakeSocket.fire("sync_state", payload));
    act(() => result.current.leaveSession());
    expect(result.current.roundRecap).toBeNull();
  });

  it("retains the verified partner identity from a live join for goal attribution", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("player_joined")).toBe(1));
    act(() => fakeSocket.fire("player_joined", {
      playerId: "partner-socket", userId: "partner-account", displayName: "Alex",
      avatar: profile.avatar_config, pet: null,
    }));
    expect(result.current.partnerUserId).toBe("partner-account");
    expect(result.current.partnerName).toBe("Alex");
  });

  it.each(["pomodoro", "flow"])("notifies once per live %s completion, avoiding snapshots, duplicates and stops", async (mode) => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("sync_state")).toBe(1));
    const payload = { sessionId: "room-1", mode, phase: "focus", phaseStartTime: Date.now(), focusDuration: 1500, breakDuration: 300, players: {} };
    act(() => fakeSocket.fire("sync_state", payload));
    act(() => fakeSocket.fire("phase_change", { ...payload, phase: "celebration" }));
    act(() => fakeSocket.fire("phase_change", { ...payload, phase: "celebration" }));
    expect(notifyFocusComplete).toHaveBeenCalledOnce();

    act(() => fakeSocket.fire("sync_state", { ...payload, phase: "break" }));
    act(() => fakeSocket.fire("phase_change", { ...payload, phase: "returning" }));
    act(() => fakeSocket.fire("phase_change", { ...payload, phase: "ready" }));
    act(() => result.current.goAgain());
    act(() => fakeSocket.fire("phase_change", payload));
    act(() => fakeSocket.fire("phase_change", { ...payload, phase: "celebration" }));
    expect(notifyFocusComplete).toHaveBeenCalledTimes(2);

    act(() => fakeSocket.fire("phase_change", payload));
    act(() => fakeSocket.fire("sync_state", { ...payload, phase: "celebration" }));
    act(() => fakeSocket.fire("phase_change", { ...payload, phase: "celebration" }));
    expect(notifyFocusComplete).toHaveBeenCalledTimes(2);
    act(() => fakeSocket.fire("sync_state", payload));
    act(() => fakeSocket.fire("phase_change", { ...payload, phase: "waiting" }));
    expect(notifyFocusComplete).toHaveBeenCalledTimes(2);
  });

  it.each(["leave", "sign-out", "unmount"])("invalidates pending notification delivery on %s", async (action) => {
    const { result, rerender, unmount } = renderHook((current: Profile | null) => useGameSession(current), { initialProps: profile as Profile | null });
    await waitFor(() => expect(fakeSocket.listenerCount("sync_state")).toBe(1));
    const payload = { sessionId: "room-1", phase: "focus", phaseStartTime: Date.now(), focusDuration: 1500, breakDuration: 300, players: {} };
    act(() => fakeSocket.fire("sync_state", payload));
    act(() => fakeSocket.fire("phase_change", { ...payload, phase: "celebration" }));
    const isCurrent = vi.mocked(notifyFocusComplete).mock.calls[0][0];
    expect(isCurrent()).toBe(true);
    if (action === "leave") act(() => result.current.leaveSession());
    if (action === "sign-out") rerender(null);
    if (action === "unmount") unmount();
    expect(isCurrent()).toBe(false);
  });

  it("keeps the title aligned with live phases, Go again, reconnect snapshots and tab return", async () => {
    vi.useFakeTimers();
    const { result, unmount } = renderHook(() => {
      const game = useGameWithClock(profile);
      useGameTitle(true, game);
      return game;
    });
    try {
      await act(async () => {});
      expect(fakeSocket.listenerCount("sync_state")).toBe(1);
      const start = 1_800_000_000_000;
      vi.setSystemTime(start);
      const snapshot = {
        sessionId: "room-1", mode: "pomodoro", phase: "focus",
        phaseStartTime: start, focusDuration: 1500, breakDuration: 300, players: {},
      };
      act(() => fakeSocket.fire("sync_state", snapshot));
      expect(document.title).toBe("25:00 · Focus · Duodoro");
      act(() => vi.advanceTimersByTime(1000));
      expect(document.title).toBe("24:59 · Focus · Duodoro");

      // Jump the clock without running intervals, like a throttled/sleeping tab.
      setVisibility("hidden");
      act(() => { document.dispatchEvent(new Event("visibilitychange")); });
      vi.setSystemTime(start + 90_000);
      setVisibility("visible");
      act(() => { document.dispatchEvent(new Event("visibilitychange")); });
      expect(result.current.timeLeft).toBe(1410);
      expect(document.title).toBe("23:30 · Focus · Duodoro");
      vi.setSystemTime(start + 120_000);
      act(() => { window.dispatchEvent(new Event("focus")); });
      expect(document.title).toBe("23:00 · Focus · Duodoro");

      act(() => fakeSocket.fire("phase_change", { ...snapshot, phase: "celebration" }));
      expect(document.title).toBe("Celebration · Duodoro");
      act(() => fakeSocket.fire("phase_change", { ...snapshot, phase: "break", phaseStartTime: Date.now() }));
      act(() => vi.advanceTimersByTime(1000));
      expect(document.title).toBe("04:59 · Break · Duodoro");
      act(() => fakeSocket.fire("phase_change", { ...snapshot, phase: "returning" }));
      expect(document.title).toBe("Returning · Duodoro");
      act(() => fakeSocket.fire("phase_change", { ...snapshot, phase: "ready", phaseStartTime: null }));
      expect(document.title).toBe("Ready · Go again · Duodoro");
      act(() => result.current.goAgain());
      act(() => fakeSocket.fire("phase_change", { ...snapshot, phaseStartTime: Date.now() }));
      expect(document.title).toBe("25:00 · Focus · Duodoro");

      // Reconnection can change both the mode and phase baseline before a tick.
      vi.setSystemTime(start + 600_000);
      act(() => fakeSocket.fire("sync_state", { ...snapshot, mode: "flow", phaseStartTime: Date.now() - 492_000 }));
      expect(result.current.flowElapsed).toBe(492);
      expect(document.title).toBe("08:12 · Flow · Duodoro");
      unmount();
      expect(document.title).toBe(SITE_TITLE);
    } finally {
      unmount();
      vi.useRealTimers();
    }
  });

  it.each([
    ["pomodoro", "2:39", -1],
    ["flow", "0:00", 1],
  ])("keeps the app root still through %s focus while the room shows every second", async (mode, first, step) => {
    vi.useFakeTimers();
    let rootRenders = 0;
    const noop = () => {};
    function Root() {
      rootRenders++;
      const game = useGameSession(profile);
      return <GameScreen game={game} profile={profile} myAvatar={DEFAULT_AVATAR} isPremium={false} displayName="Jorge"
        quietFocus={false} friendsOpen={false} notesOpen={false} statsOpen={false} profileMenuOpen={false}
        setFriendsOpen={noop} setNotesOpen={noop} setStatsOpen={noop} setProfileMenuOpen={noop} setShortcutsOpen={noop}
        setPremiumOpen={noop} setAppStep={noop} hasIntentionDraft={false} goalDraft={null} setGoalDraft={noop}
        setIntentionEditing={noop} shareInviteBusy={false} onShareInvite={noop} onWrapUp={noop} onLeave={noop} onSignOut={async () => {}} />;
    }
    const { unmount } = render(<Root />);
    const shown = () => ({
      hud: screen.getByRole("timer").getAttribute("aria-label")?.split(" ").at(-1),
      title: document.title,
      icon: document.querySelector("link[data-duodoro-timer]")?.getAttribute("href"),
    });
    const watch = async (ms: number) => {
      const seen = [shown()];
      for (let elapsed = 0; elapsed < ms; elapsed += 100) {
        await act(async () => { await vi.advanceTimersByTimeAsync(100); });
        if (shown().hud !== seen.at(-1)!.hud) seen.push(shown());
      }
      return seen;
    };
    const seconds = (time = "") => Number(time.split(":")[0]) * 60 + Number(time.split(":")[1]);
    try {
      await act(async () => {});
      act(() => fakeSocket.connect());
      const room = { sessionId: "room-1", mode, phase: "waiting", phaseStartTime: null, focusDuration: 160, breakDuration: 300, players: {} };
      act(() => fakeSocket.fire("sync_state", room));
      let renders = rootRenders;
      for (let elapsed = 0; elapsed < 3000; elapsed += 100) await act(async () => { await vi.advanceTimersByTimeAsync(100); });
      expect(rootRenders).toBe(renders);

      // This client heard about the round 300 ms after it began.
      act(() => fakeSocket.fire("phase_change", { ...room, phase: "focus", phaseStartTime: Date.now() - 300 }));
      renders = rootRenders;
      const seen = await watch(10_000);
      expect(rootRenders).toBe(renders);
      expect(seen[0].hud).toBe(first);
      expect(seen.slice(1).map((value, i) => seconds(value.hud) - seconds(seen[i].hud))).toEqual(Array(10).fill(step));
      for (const { hud, title } of seen) expect(title.startsWith(`${hud?.padStart(5, "0")} · `)).toBe(true);
      // A 160 s round fills one of the icon's 16 steps every 10 s.
      if (mode === "pomodoro") expect(seen[0].icon).not.toBe(seen.at(-1)!.icon);

      // A throttled background tab catches up as soon as it returns.
      setVisibility("hidden");
      act(() => { document.dispatchEvent(new Event("visibilitychange")); });
      vi.setSystemTime(Date.now() + 90_000);
      setVisibility("visible");
      act(() => { document.dispatchEvent(new Event("visibilitychange")); });
      expect(seconds(shown().hud)).toBe(seconds(seen.at(-1)!.hud) + 90 * step);
    } finally {
      unmount();
      vi.useRealTimers();
    }
  });

  // The socket is created after an await inside connectSocket(), so any effect
  // that reads socketRef.current on mount sees null. Handlers registered that
  // way are silently never attached.
  it("reads a closed-tab resume id from localStorage", () => {
    writeSavedRoom("3f2504e0-4f89-41d3-9a0c-0305e82c3301", profile.id);
    sessionStorage.clear();
    const { result } = renderHook(() => useGameSession(profile));
    expect(result.current.resumeSessionId).toBe(
      "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
    );
  });

  it("refuses to resume a stored id that is not a session id", () => {
    // A value that is not a UUID cannot name a live session — they are keyed by
    // the UUID the server generated — so resuming it only produces a doomed
    // join and a "Session not found" toast for something that was never a
    // session. It is dropped, and cleared so the next read is cheap.
    localStorage.setItem("duodoro:session", "kept-room");
    const { result } = renderHook(() => useGameSession(profile));
    expect(result.current.resumeSessionId).toBeNull();
    expect(localStorage.getItem("duodoro:session")).toBeNull();
    expect(sessionStorage.getItem("duodoro:session")).toBeNull();
  });

  it("keeps a valid sessionStorage id when localStorage has none", () => {
    writeSavedRoom("3f2504e0-4f89-41d3-9a0c-0305e82c3301", profile.id);
    localStorage.clear();
    const { result } = renderHook(() => useGameSession(profile));
    expect(result.current.resumeSessionId).toBe(
      "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
    );
  });

  it("registers presence after the socket exists, not on the first mount", async () => {
    renderHook(() => useGameSession(profile));
    expect(fakeSocket.emittedNames()).not.toContain("register_user");

    await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
    act(() => fakeSocket.connect());

    await waitFor(() => expect(fakeSocket.emittedNames()).toContain("register_user"));
  });

  it("wires tab-wake and reconnect handlers to the socket once it exists", async () => {
    renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
    expect(fakeSocket.listenerCount("disconnect")).toBeGreaterThan(0);
  });

  it("asks the server to resync when the tab becomes visible mid-session", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));

    // Get into a session: connect, then let the server confirm one.
    act(() => fakeSocket.connect());
    act(() => fakeSocket.fire("session_created", { sessionId: "sess-1" }));
    await waitFor(() => expect(result.current.sessionId).toBe("sess-1"));

    fakeSocket.emitted.length = 0;
    act(() => document.dispatchEvent(new Event("visibilitychange")));

    await waitFor(() =>
      expect(fakeSocket.emittedNames()).toContain("request_sync"),
    );
  });

  it("clears the old room when the server ends it for a restart", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
    act(() => fakeSocket.connect());
    act(() => fakeSocket.fire("session_created", { sessionId: "sess-1" }));
    await waitFor(() => expect(result.current.sessionId).toBe("sess-1"));

    act(() => fakeSocket.fire("session_error", {
      message: "Room ended during a server restart. Check History for your focus time.",
    }));

    expect(result.current.sessionId).toBe("");
    expect(result.current.sessionStarted).toBe(false);
    expect(result.current.sessionError?.message).toContain("Room ended");
    expect(localStorage.getItem("duodoro:session")).toBeNull();
  });

  describe("when the account changes", () => {
    const nextProfile: Profile = { ...profile, id: "user-2", username: "alex", display_name: "Alex" };
    const renderAccount = async () => {
      const view = renderHook(({ current }) => useGameSession(current), {
        initialProps: { current: profile as Profile | null },
      });
      await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
      act(() => fakeSocket.connect());
      return view;
    };

    it("does not save a room that is confirmed after signing out", async () => {
      const { rerender } = await renderAccount();
      const [confirmRoom] = fakeSocket.listeners("session_created");
      rerender({ current: null });
      act(() => confirmRoom({ sessionId: "late-room" }));
      expect(localStorage.getItem("duodoro:session")).toBeNull();
      expect(sessionStorage.getItem("duodoro:session")).toBeNull();
    });

    it("does not put the next account back in a room the last one was switching from", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { result, rerender } = await renderAccount();
      act(() => fakeSocket.fire("session_created", { sessionId: "first-room" }));
      act(() => result.current.joinSession("second-room", DEFAULT_AVATAR));

      rerender({ current: nextProfile });
      act(() => fakeSocket.fire("session_created", { sessionId: "next-room" }));
      act(() => fakeSocket.fire("session_error", { message: "Session not found" }));
      expect(result.current.sessionId).toBe("");
    });

    it("does not send an invite the last account was waiting to send", async () => {
      const { result, rerender } = await renderAccount();
      await invite(result, ["friend-1"]);

      rerender({ current: nextProfile });
      act(() => fakeSocket.fire("session_created", { sessionId: "next-room" }));
      expect(fakeSocket.emittedNames()).not.toContain("send_invite");
    });
  });

  describe("inviting a friend", () => {
    async function connected() {
      const view = renderHook(() => useGameSession(profile));
      await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
      act(() => fakeSocket.connect());
      return view;
    }

    it("opens no room for a friend who is offline", async () => {
      const { result } = await connected();
      expect(await invite(result, [])).toBe("offline");
      expect(fakeSocket.emittedNames()).not.toContain("create_session");
      expect(fakeSocket.emittedNames()).not.toContain("send_invite");
      expect(result.current.inviteSentName).toBeNull();
    });

    it("does not call a friend offline when the server could not check", async () => {
      const { result } = await connected();
      expect(await invite(result, [], true)).toBe("unavailable");
      expect(fakeSocket.emittedNames()).not.toContain("create_session");
      expect(result.current.inviteSentName).toBeNull();
    });

    it("opens a room for a friend who is online, then invites them to it", async () => {
      const { result } = await connected();
      expect(await invite(result, ["friend-1"])).toBe("sent");
      act(() => fakeSocket.fire("session_created", { sessionId: "room-1" }));
      expect(fakeSocket.emitted.find(({ ev }) => ev === "send_invite")).toMatchObject({
        payload: { targetUserId: "friend-1", sessionId: "room-1" },
      });
    });

    it("invites once when the button is tapped twice", async () => {
      const { result } = await connected();
      const first = result.current.sendInvite("friend-1", DEFAULT_AVATAR);
      expect(await result.current.sendInvite("friend-1", DEFAULT_AVATAR)).toBe("ignored");
      act(() => fakeSocket.emitted.at(-1)!.callback!(["friend-1"]));
      await act(async () => { await first; });
      expect(fakeSocket.emittedNames().filter((name) => name === "create_session")).toHaveLength(1);
    });

    it("invites two friends to the same room without waiting between them", async () => {
      const { result } = await connected();
      act(() => fakeSocket.fire("session_created", { sessionId: "room-1" }));
      const both = [result.current.sendInvite("friend-1", DEFAULT_AVATAR), result.current.sendInvite("friend-2", DEFAULT_AVATAR)];
      const asked = fakeSocket.emitted.filter(({ ev }) => ev === "get_online_friends");
      await act(async () => {
        asked.forEach(({ callback }) => callback!(["friend-1", "friend-2"]));
        await Promise.all(both);
      });
      expect(fakeSocket.emitted.filter(({ ev }) => ev === "send_invite").map(({ payload }) => (payload as { targetUserId: string }).targetUserId))
        .toEqual(["friend-1", "friend-2"]);
    });

    it("says so when the server cannot be asked", async () => {
      const { result } = await connected();
      act(() => fakeSocket.disconnect());
      expect(await result.current.sendInvite("friend-1", DEFAULT_AVATAR)).toBe("unavailable");
    });

    it.each([
      ["left the room", (game: Game) => game.leaveSession()],
      ["started another room", (game: Game) => game.createSession(DEFAULT_AVATAR)],
      ["joined another room", (game: Game) => game.joinSession("room-2", DEFAULT_AVATAR)],
    ])("drops an invite when the user %s before the answer", async (_, move) => {
      const { result } = await connected();
      act(() => fakeSocket.fire("session_created", { sessionId: "room-1" }));
      const sending = result.current.sendInvite("friend-1", DEFAULT_AVATAR);
      const { callback } = fakeSocket.emitted.at(-1)!;
      act(() => move(result.current));
      const before = fakeSocket.emitted.length;
      await act(async () => { callback!(["friend-1"]); await sending; });
      expect(await sending).toBe("ignored");
      expect(fakeSocket.emitted.slice(before).map(({ ev }) => ev)).not.toEqual(expect.arrayContaining(["create_session"]));
      expect(fakeSocket.emittedNames()).not.toContain("send_invite");
    });

    it("does not send an invite whose room was refused to a later room", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { result } = await connected();
      await invite(result, ["friend-1"]);
      act(() => fakeSocket.fire("session_error", { message: "Too many requests, slow down", refused: "create_session" }));
      act(() => result.current.createSession(DEFAULT_AVATAR));
      act(() => fakeSocket.fire("session_created", { sessionId: "room-2" }));
      expect(fakeSocket.emittedNames()).not.toContain("send_invite");
    });

    it("drops an invite whose account changed before the answer", async () => {
      const { result, rerender } = renderHook(({ current }) => useGameSession(current), { initialProps: { current: profile } });
      await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
      act(() => fakeSocket.connect());
      const sending = result.current.sendInvite("friend-1", DEFAULT_AVATAR);
      const { callback } = fakeSocket.emitted.at(-1)!;
      rerender({ current: { ...profile, id: "someone-else" } });
      callback!(["friend-1"]);
      expect(await sending).toBe("ignored");
      expect(fakeSocket.emittedNames()).not.toContain("create_session");
    });
  });

  it("shows delayed focus history until the server confirms replay", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("focus_save_status")).toBe(1));

    act(() => fakeSocket.fire("focus_save_status", { state: "pending" }));
    expect(result.current.focusSaveStatus).toBe("pending");

    act(() => fakeSocket.fire("focus_save_status", { state: "clear" }));
    expect(result.current.focusSaveStatus).toBe("clear");
  });

  it("repeats the server's completed round settings from a ready room", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("sync_state")).toBe(1));
    act(() => fakeSocket.fire("sync_state", {
      sessionId: "room-1",
      mode: "pomodoro",
      phase: "ready",
      completedRounds: 2,
      phaseStartTime: null,
      focusDuration: 50 * 60,
      breakDuration: 10 * 60,
      players: {},
    }));

    expect(result.current.sessionStarted).toBe(false);
    expect(result.current.completedRounds).toBe(2);
    act(() => result.current.goAgain());
    expect(fakeSocket.emitted.at(-1)).toMatchObject({
      ev: "start_session",
      payload: {
        sessionId: "room-1",
        focusDuration: 50 * 60,
        breakDuration: 10 * 60,
        mode: "pomodoro",
      },
    });
  });

  it("syncs completed rounds without adding duplicates and clears them on leave", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("phase_change")).toBe(1));
    const change = { mode: "pomodoro", phase: "celebration", phaseStartTime: 1,
      focusDuration: 1500, breakDuration: 300, completedRounds: 1 };
    act(() => { fakeSocket.fire("phase_change", change); fakeSocket.fire("phase_change", change); });
    expect(result.current.completedRounds).toBe(1);
    act(() => result.current.leaveSession());
    expect(result.current.completedRounds).toBe(0);
  });

  it.each(["pomodoro", "flow"])("chimes once per live break completion in %s mode", async (mode) => {
    renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("phase_change")).toBe(1));
    const payload = { mode, phase: "break", phaseStartTime: 1, focusDuration: 1500, breakDuration: 300, players: {} };
    act(() => fakeSocket.fire("sync_state", payload));
    vi.mocked(playSound).mockClear();
    act(() => {
      fakeSocket.fire("phase_change", { ...payload, phase: "returning" });
      fakeSocket.fire("phase_change", { ...payload, phase: "returning" });
    });
    expect(vi.mocked(playSound).mock.calls.filter(([name]) => name === "break-finished")).toHaveLength(1);
    act(() => fakeSocket.fire("phase_change", { ...payload, phase: "break", phaseStartTime: 2 }));
    act(() => fakeSocket.fire("phase_change", { ...payload, phase: "returning", phaseStartTime: 3 }));
    expect(vi.mocked(playSound).mock.calls.filter(([name]) => name === "break-finished")).toHaveLength(2);
  });

  it("does not chime for snapshots, stopping, or leaving during a break", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("sync_state")).toBe(1));
    const payload = { mode: "pomodoro", phase: "break", phaseStartTime: 1, focusDuration: 1500, breakDuration: 300, players: {} };
    act(() => fakeSocket.fire("sync_state", payload));
    act(() => fakeSocket.fire("sync_state", { ...payload, phase: "returning" }));
    act(() => fakeSocket.fire("phase_change", { ...payload, phase: "returning" }));
    act(() => fakeSocket.fire("phase_change", payload));
    act(() => fakeSocket.fire("phase_change", { ...payload, phase: "waiting" }));
    act(() => fakeSocket.fire("sync_state", payload));
    act(() => result.current.leaveSession());
    expect(vi.mocked(playSound).mock.calls.filter(([name]) => name === "break-finished")).toHaveLength(0);
  });

  // The core bug: after reconnect_failed nothing ever called socket.connect()
  // again, so a tab backgrounded past the retry budget was stranded even
  // though the server still held the slot.
  it("reconnects when the tab returns after the retry budget is exhausted", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));

    act(() => fakeSocket.connect());
    act(() => fakeSocket.fire("session_created", { sessionId: "sess-1" }));
    await waitFor(() => expect(result.current.sessionId).toBe("sess-1"));

    // Drop, then exhaust socket.io's automatic retries.
    act(() => fakeSocket.disconnect());
    act(() => fakeSocket.io.fire("reconnect_failed"));
    await waitFor(() => expect(result.current.connectionState).toBe("offline"));

    const before = fakeSocket.connectCalls;
    act(() => document.dispatchEvent(new Event("visibilitychange")));

    await waitFor(() =>
      expect(fakeSocket.connectCalls).toBeGreaterThan(before),
    );
  });

  it("reconnects when the browser reports the network is back", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));

    act(() => fakeSocket.connect());
    act(() => fakeSocket.fire("session_created", { sessionId: "sess-1" }));
    await waitFor(() => expect(result.current.sessionId).toBe("sess-1"));

    act(() => fakeSocket.disconnect());
    act(() => fakeSocket.io.fire("reconnect_failed"));
    await waitFor(() => expect(result.current.connectionState).toBe("offline"));

    const before = fakeSocket.connectCalls;
    act(() => window.dispatchEvent(new Event("online")));

    await waitFor(() => expect(fakeSocket.connectCalls).toBeGreaterThan(before));
  });

  // Manual reconnects don't emit the manager's "reconnect" event, so rejoin
  // must hang off plain "connect" or the player silently isn't in the session.
  it("rejoins the session on a manual reconnect, not just an automatic one", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));

    act(() => fakeSocket.connect());
    act(() =>
      fakeSocket.fire("sync_state", {
        mode: "pomodoro",
        phase: "waiting",
        focusDuration: 1500,
        breakDuration: 300,
        phaseStartTime: null,
        world: "forest",
        players: {},
        playerCount: 1,
        sessionId: "sess-1",
      }),
    );
    await waitFor(() => expect(result.current.sessionId).toBe("sess-1"));

    // joinSession caches the avatar/name the rejoin needs
    act(() =>
      result.current.joinSession("sess-1", {
        skinColor: "#e0ac69",
        hairStyle: "bob",
        hairColor: "#222222",
        eyeStyle: "normal",
        outfitColor: "#3355aa",
      }),
    );

    act(() => fakeSocket.disconnect());
    fakeSocket.emitted.length = 0;
    act(() => fakeSocket.connect());

    await waitFor(() =>
      expect(fakeSocket.emittedNames()).toContain("join_session"),
    );
  });

  describe("when the connection drops while a room is opening", () => {
    async function opening() {
      const { result } = renderHook(() => useGameSession(profile));
      await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
      act(() => fakeSocket.connect());
      act(() => result.current.createSession(DEFAULT_AVATAR));
      return result;
    }
    const creates = () => fakeSocket.emitted.filter(({ ev }) => ev === "create_session");
    const drop = () => {
      act(() => fakeSocket.disconnect());
      act(() => fakeSocket.connect());
    };

    it("asks for the room again", async () => {
      await opening();
      drop();
      expect(creates()).toHaveLength(2);
      expect(creates()[1].payload).toEqual(creates()[0].payload);
    });

    it("asks again after every drop until the room opens", async () => {
      await opening();
      drop();
      drop();
      expect(creates()).toHaveLength(3);
      act(() => fakeSocket.fire("session_created", { sessionId: "room-1" }));
      drop();
      expect(creates()).toHaveLength(3);
    });

    it.each([
      ["left", (game: Game) => game.leaveSession()],
      ["joined another room", (game: Game) => game.joinSession("room-2", DEFAULT_AVATAR)],
      ["opened an invite link", (game: Game) => game.joinShareInvite("token", DEFAULT_AVATAR)],
    ])("does not ask again once the user has %s", async (_, move) => {
      const result = await opening();
      act(() => move(result.current));
      drop();
      expect(creates()).toHaveLength(1);
    });

    it("does not ask again after the server refused", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      await opening();
      act(() => fakeSocket.fire("session_error", { message: "Too many requests, slow down", refused: "create_session" }));
      drop();
      expect(creates()).toHaveLength(1);
    });

    // Socket.IO delivers a request made while offline by itself.
    it("does not repeat a request made while already disconnected", async () => {
      const { result } = renderHook(() => useGameSession(profile));
      await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
      act(() => fakeSocket.connect());
      act(() => fakeSocket.disconnect());
      act(() => result.current.createSession(DEFAULT_AVATAR));
      act(() => fakeSocket.connect());
      expect(creates()).toHaveLength(1);
      // Delivered now, so a second drop can lose it.
      drop();
      expect(creates()).toHaveLength(2);
    });

    // A waking tab still looks connected, but Socket.IO already holds the request.
    it("does not repeat a request held back by a missed heartbeat", async () => {
      const { result } = renderHook(() => useGameSession(profile));
      await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
      act(() => fakeSocket.connect());
      fakeSocket.heartbeatExpired = true;
      act(() => result.current.createSession(DEFAULT_AVATAR));
      drop();
      expect(creates()).toHaveLength(1);
    });
  });

  describe("when creating a new room from an existing one", () => {
    async function inRoom() {
      const { result } = renderHook(() => useGameSession(profile));
      await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
      act(() => fakeSocket.connect());
      act(() => fakeSocket.fire("session_created", { sessionId: "room-1" }));
      await waitFor(() => expect(result.current.sessionId).toBe("room-1"));
      fakeSocket.emitted.length = 0;
      return result;
    }

    it("restores the current room and resyncs when the new room is refused", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const result = await inRoom();

      act(() => result.current.createSession(DEFAULT_AVATAR));
      expect(result.current.sessionId).toBe("");
      expect(fakeSocket.emittedNames()).not.toContain("leave_session");

      act(() => fakeSocket.fire("session_error", { message: "Too many requests, slow down", refused: "create_session" }));

      expect(result.current.sessionId).toBe("room-1");
      expect(fakeSocket.emittedNames()).toContain("request_sync");
    });

    it("keeps the rollback target if a sync for the old room arrives before refusal", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const result = await inRoom();

      act(() => result.current.createSession(DEFAULT_AVATAR));
      act(() => fakeSocket.fire("sync_state", {
        sessionId: "room-1",
        mode: "pomodoro",
        phase: "focus",
        phaseStartTime: Date.now(),
        focusDuration: 1500,
        breakDuration: 300,
        players: {},
      }));
      expect(result.current.sessionId).toBe("");

      act(() => fakeSocket.fire("session_error", { message: "Server is busy. Try again shortly.", refused: "create_session" }));

      expect(result.current.sessionId).toBe("room-1");
      expect(fakeSocket.emittedNames()).toContain("request_sync");
    });

    it("offers the old room to resume if the connection dropped before the new room was refused", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const result = await inRoom();

      act(() => result.current.createSession(DEFAULT_AVATAR));
      act(() => fakeSocket.disconnect());
      act(() => fakeSocket.connect());
      expect(fakeSocket.emittedNames()).not.toContain("join_session");
      expect(fakeSocket.emitted.filter(({ ev }) => ev === "create_session")).toHaveLength(2);

      act(() => fakeSocket.fire("session_error", { message: "Too many requests, slow down", refused: "create_session" }));

      expect(result.current.sessionId).toBe("");
      expect(result.current.resumeSessionId).toBe("room-1");
      expect(fakeSocket.emittedNames()).not.toContain("request_sync");
    });

    it("ignores a second create while the first is in flight and still restores the old room on refusal", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const result = await inRoom();

      act(() => result.current.createSession(DEFAULT_AVATAR));
      act(() => result.current.createSession(DEFAULT_AVATAR));
      expect(fakeSocket.emitted.filter(({ ev }) => ev === "create_session")).toHaveLength(1);

      act(() => fakeSocket.fire("session_error", { message: "Too many requests, slow down", refused: "create_session" }));

      expect(result.current.sessionId).toBe("room-1");
      expect(fakeSocket.emittedNames()).toContain("request_sync");
    });

    it("does not clear an already-open room if a late create refusal arrives", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const result = await inRoom();

      act(() => result.current.createSession(DEFAULT_AVATAR));
      act(() => fakeSocket.fire("session_created", { sessionId: "room-2" }));
      expect(result.current.sessionId).toBe("room-2");

      act(() => fakeSocket.fire("session_error", { message: "Too many requests, slow down", refused: "create_session" }));

      expect(result.current.sessionId).toBe("room-2");
    });

    it("does not restore the old room if a server restart ends it while creating a new room", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const result = await inRoom();

      act(() => result.current.createSession(DEFAULT_AVATAR));
      act(() => fakeSocket.fire("session_error", {
        message: "Room ended during a server restart. Check History for your focus time.",
      }));

      expect(result.current.sessionId).toBe("");
      expect(result.current.resumeSessionId).toBeNull();
      expect(localStorage.getItem("duodoro:session")).toBeNull();
      expect(fakeSocket.emittedNames()).not.toContain("request_sync");
    });
  });

  describe("when the connection drops while an invite link is opening", () => {
    async function connected() {
      const { result } = renderHook(() => useGameSession(profile));
      await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
      act(() => fakeSocket.connect());
      return result;
    }
    const roomArrives = () =>
      act(() => fakeSocket.fire("sync_state", { sessionId: "room-1", mode: "pomodoro", phase: "waiting", phaseStartTime: null, focusDuration: 1500, breakDuration: 300, players: {} }));
    async function openingLink() {
      const result = await connected();
      act(() => result.current.joinShareInvite("link-token", DEFAULT_AVATAR));
      return result;
    }
    const linkJoins = () =>
      fakeSocket.emitted.filter(
        ({ ev, payload }) => ev === "join_session" && (payload as { shareToken?: string }).shareToken,
      );
    const drop = () => {
      act(() => fakeSocket.disconnect());
      act(() => fakeSocket.connect());
    };

    it("opens the link again after every drop until the room arrives", async () => {
      await openingLink();
      drop();
      drop();
      expect(linkJoins()).toHaveLength(3);
      expect(linkJoins()[2].payload).toEqual(linkJoins()[0].payload);
      roomArrives();
      drop();
      expect(linkJoins()).toHaveLength(3);
    });

    it.each([
      ["left", (game: Game) => game.leaveSession()],
      ["joined another room", (game: Game) => game.joinSession("room-2", DEFAULT_AVATAR)],
      ["started a room", (game: Game) => game.createSession(DEFAULT_AVATAR)],
    ])("does not open it again once the user has %s", async (_, move) => {
      const result = await openingLink();
      act(() => move(result.current));
      drop();
      expect(linkJoins()).toHaveLength(1);
    });

    it("does not open it again after the server refused", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      await openingLink();
      act(() => fakeSocket.fire("session_error", { message: "Session not found", refused: "join_session" }));
      drop();
      expect(linkJoins()).toHaveLength(1);
    });

    // Socket.IO delivers a request made while offline by itself.
    it("does not repeat a link opened while already disconnected", async () => {
      const result = await connected();
      act(() => fakeSocket.disconnect());
      act(() => result.current.joinShareInvite("link-token", DEFAULT_AVATAR));
      act(() => fakeSocket.connect());
      expect(linkJoins()).toHaveLength(1);
      drop();
      expect(linkJoins()).toHaveLength(2);
    });

    // The rejoin already sends this socket back to its room, and the server
    // refuses a second room change while one is running.
    it("returns to the current room instead when there is one", async () => {
      const result = await connected();
      roomArrives();
      act(() => result.current.joinShareInvite("link-token", DEFAULT_AVATAR));
      drop();
      expect(linkJoins()).toHaveLength(1);
      expect(fakeSocket.emitted).toContainEqual({
        ev: "join_session",
        payload: expect.objectContaining({ sessionId: "room-1" }),
      });
    });
  });

  // The banner's action used to be a full page reload — the only recovery
  // available when nothing could re-open the socket.
  it("exposes a reconnect() the connection banner can call", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));

    act(() => fakeSocket.connect());
    act(() => fakeSocket.disconnect());
    act(() => fakeSocket.io.fire("reconnect_failed"));
    await waitFor(() => expect(result.current.connectionState).toBe("offline"));

    const before = fakeSocket.connectCalls;
    act(() => result.current.reconnect());
    await waitFor(() => expect(fakeSocket.connectCalls).toBeGreaterThan(before));
  });

  it("clears an optimistic room id when the room is full", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
    act(() => fakeSocket.connect());

    act(() =>
      result.current.joinSession("full-room", {
        skinColor: "#e0ac69",
        hairStyle: "bob",
        hairColor: "#222222",
        eyeStyle: "normal",
        outfitColor: "#3355aa",
      }),
    );
    expect(result.current.sessionId).toBe("full-room");

    act(() => fakeSocket.fire("session_error", { message: "Session is full" }));

    await waitFor(() => expect(result.current.sessionId).toBe(""));
    expect(result.current.sessionError?.message).toBe("Session is full");
    expect(result.current.playerCount).toBe(0);
  });

  it("lets go of a room it could not join because the server is busy", async () => {
    const message = "Server is busy. Try again shortly.";
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
    act(() => fakeSocket.connect());
    act(() => result.current.joinSession("friend-room", DEFAULT_AVATAR));

    act(() => fakeSocket.fire("session_error", { message, refused: "join_session" }));

    expect(result.current.sessionId).toBe("");
    expect(result.current.sessionError?.message).toBe(message);
    // It was never this user's room, so there is nothing to return to.
    expect(result.current.resumeSessionId).toBeNull();
    expect(localStorage.getItem("duodoro:session")).toBeNull();
  });

  it("keeps a pending join, and the way back, when another request is refused", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
    act(() => fakeSocket.connect());
    const sync = (sessionId: string) => act(() => fakeSocket.fire("sync_state", { sessionId, mode: "flow", phase: "waiting", phaseStartTime: null, focusDuration: 7200, breakDuration: 60, players: {} }));
    sync("room-a");
    act(() => result.current.joinSession("room-b", DEFAULT_AVATAR));

    // Joining also sends set_pet, which an overloaded server can refuse alone.
    act(() => fakeSocket.fire("session_error", { message: "Server is busy. Try again shortly." }));
    expect(result.current.sessionId).toBe("room-b");

    act(() => fakeSocket.fire("session_error", { message: "Server is busy. Try again shortly.", refused: "join_session" }));
    expect(result.current.sessionId).toBe("room-a");
  });

  it("still reports a refused join when the same error for another request was being handled", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
    act(() => fakeSocket.connect());
    act(() => result.current.joinSession("room", DEFAULT_AVATAR));
    const message = "Server is busy. Try again shortly.";
    act(() => fakeSocket.fire("session_error", { message }));
    const first = result.current.sessionError!;

    act(() => fakeSocket.fire("session_error", { message, refused: "join_session" }));
    act(() => result.current.clearSessionError(first));

    expect(result.current.sessionId).toBe("");
    expect(result.current.sessionError?.message).toBe(message);
  });

  it("keeps nothing to return to when a refusal arrives after the user left", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
    act(() => fakeSocket.connect());
    act(() => result.current.joinSession("room", DEFAULT_AVATAR));
    act(() => {
      result.current.leaveSession();
      fakeSocket.fire("session_error", { message: "Server is busy. Try again shortly.", refused: "join_session" });
    });

    expect(result.current.resumeSessionId).toBeNull();
  });

  describe("when leaving while a room is still opening", () => {
    async function connected() {
      const { result } = renderHook(() => useGameSession(profile));
      await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
      act(() => fakeSocket.connect());
      return result;
    }

    it("ignores late session_created and sync_state and drops a pending invite", async () => {
      const result = await connected();
      await invite(result, ["friend-1"]);
      expect(result.current.inviteSentName).toBe("friend-1");

      act(() => result.current.leaveSession());
      expect(result.current.inviteSentName).toBeNull();

      act(() => {
        fakeSocket.fire("session_created", { sessionId: "room-1" });
        fakeSocket.fire("sync_state", {
          sessionId: "room-1",
          mode: "pomodoro",
          phase: "waiting",
          phaseStartTime: null,
          focusDuration: 1500,
          breakDuration: 300,
          players: { "sock-1": { userId: profile.id, avatar: DEFAULT_AVATAR, displayName: "Jorge", pet: null } },
        });
      });

      expect(result.current.sessionId).toBe("");
      expect(result.current.playerCount).toBe(0);
      expect(localStorage.getItem("duodoro:session")).toBeNull();
      expect(fakeSocket.emittedNames()).not.toContain("send_invite");
    });

    it("ignores late sync_state after leaving an in-flight join", async () => {
      const result = await connected();
      act(() => result.current.joinShareInvite("link-token", DEFAULT_AVATAR));
      act(() => result.current.leaveSession());

      act(() => {
        fakeSocket.fire("sync_state", {
          sessionId: "room-1",
          mode: "pomodoro",
          phase: "waiting",
          phaseStartTime: null,
          focusDuration: 1500,
          breakDuration: 300,
          players: { "sock-1": { userId: profile.id, avatar: DEFAULT_AVATAR, displayName: "Jorge", pet: null } },
        });
      });

      expect(result.current.sessionId).toBe("");
      expect(result.current.playerCount).toBe(0);
      expect(localStorage.getItem("duodoro:session")).toBeNull();
    });

    it("accepts a new room again once the user starts one after leaving", async () => {
      const result = await connected();
      act(() => result.current.createSession(DEFAULT_AVATAR));
      act(() => result.current.leaveSession());
      act(() => fakeSocket.fire("session_created", { sessionId: "room-1" }));
      expect(result.current.sessionId).toBe("");

      act(() => result.current.createSession(DEFAULT_AVATAR));
      act(() => fakeSocket.fire("session_created", { sessionId: "room-2" }));
      expect(result.current.sessionId).toBe("room-2");
    });

    it("ignores late session_created when the user switched to joining another room", async () => {
      const result = await connected();
      await invite(result, ["friend-1"]);
      act(() => result.current.joinSession("room-2", DEFAULT_AVATAR));

      act(() => fakeSocket.fire("session_created", { sessionId: "room-1" }));

      expect(result.current.sessionId).toBe("room-2");
      expect(fakeSocket.emittedNames()).not.toContain("send_invite");
    });

    it("ignores late session_created and sync_state from an abandoned create after starting another room", async () => {
      const result = await connected();
      await invite(result, ["friend-1"]);
      const firstRequestId = (fakeSocket.emitted.findLast(({ ev }) => ev === "create_session")?.payload as { requestId?: number })?.requestId;
      expect(firstRequestId).toEqual(expect.any(Number));

      act(() => result.current.leaveSession());
      await act(async () => {
        const sending = result.current.sendInvite("friend-2", DEFAULT_AVATAR);
        fakeSocket.emitted.at(-1)!.callback!(["friend-2"]);
        await sending;
      });
      const secondRequestId = (fakeSocket.emitted.findLast(({ ev }) => ev === "create_session")?.payload as { requestId?: number })?.requestId;
      expect(secondRequestId).toBeGreaterThan(firstRequestId!);

      act(() => {
        fakeSocket.fire("session_created", { sessionId: "abandoned-room", requestId: firstRequestId });
        fakeSocket.fire("sync_state", {
          sessionId: "abandoned-room",
          requestId: firstRequestId,
          mode: "pomodoro",
          phase: "waiting",
          phaseStartTime: null,
          focusDuration: 1500,
          breakDuration: 300,
          players: {},
        });
      });

      expect(result.current.sessionId).toBe("");
      expect(fakeSocket.emittedNames()).not.toContain("send_invite");

      act(() => fakeSocket.fire("session_created", { sessionId: "new-room", requestId: secondRequestId }));
      expect(result.current.sessionId).toBe("new-room");
      expect(fakeSocket.emitted.find(({ ev }) => ev === "send_invite")).toMatchObject({
        payload: { targetUserId: "friend-2", sessionId: "new-room" },
      });
    });
  });

  it("offers the room again when a busy server refuses the rejoin after a reconnect", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
    act(() => fakeSocket.connect());
    act(() => result.current.joinSession("room", DEFAULT_AVATAR));
    act(() => fakeSocket.fire("sync_state", { sessionId: "room", mode: "flow", phase: "waiting", phaseStartTime: null, focusDuration: 7200, breakDuration: 60, players: {} }));
    act(() => fakeSocket.disconnect());
    act(() => fakeSocket.connect());

    act(() => fakeSocket.fire("session_error", { message: "Server is busy. Try again shortly.", refused: "join_session" }));

    expect(result.current.sessionId).toBe("");
    expect(result.current.resumeSessionId).toBe("room");
  });

  it("restores the current room when switching to a full one is rejected", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
    act(() => fakeSocket.connect());
    act(() =>
      fakeSocket.fire("sync_state", {
        mode: "pomodoro",
        phase: "waiting",
        focusDuration: 1500,
        breakDuration: 300,
        phaseStartTime: null,
        world: "forest",
        players: {},
        playerCount: 1,
        sessionId: "current-room",
      }),
    );
    await waitFor(() => expect(result.current.sessionId).toBe("current-room"));

    act(() =>
      result.current.joinSession("full-room", {
        skinColor: "#e0ac69",
        hairStyle: "bob",
        hairColor: "#222222",
        eyeStyle: "normal",
        outfitColor: "#3355aa",
      }),
    );
    // A visibility-triggered sync from the current room can arrive while the
    // attempted join is still awaiting authorization.
    act(() =>
      fakeSocket.fire("sync_state", {
        mode: "pomodoro",
        phase: "waiting",
        focusDuration: 1500,
        breakDuration: 300,
        phaseStartTime: null,
        world: "forest",
        players: {},
        playerCount: 1,
        sessionId: "current-room",
      }),
    );
    act(() => fakeSocket.fire("session_error", { message: "Session is full" }));

    await waitFor(() => expect(result.current.sessionId).toBe("current-room"));
    expect(sessionStorage.getItem("duodoro:session")).toBe("current-room");
    expect(localStorage.getItem("duodoro:session")).toBe("current-room");
    expect(fakeSocket.emittedNames()).toContain("request_sync");
  });

  it("joins with an opaque share token without treating it as a room id", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
    act(() => fakeSocket.connect());

    act(() =>
      result.current.joinShareInvite("A".repeat(43), {
        skinColor: "#e0ac69",
        hairStyle: "bob",
        hairColor: "#222222",
        eyeStyle: "normal",
        outfitColor: "#3355aa",
      }),
    );

    const join = fakeSocket.emitted.find((entry) => entry.ev === "join_session");
    expect(join?.payload).toMatchObject({ shareToken: "A".repeat(43) });
    expect(join?.payload).not.toHaveProperty("sessionId");
    expect(result.current.sessionId).toBe("");
  });

  it("requests a share token for the current server-confirmed room", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
    act(() => fakeSocket.connect());
    act(() => fakeSocket.fire("session_created", { sessionId: "sess-1" }));
    await waitFor(() => expect(result.current.sessionId).toBe("sess-1"));

    let tokenPromise!: Promise<string | null>;
    act(() => {
      tokenPromise = result.current.createShareInvite();
    });
    const request = fakeSocket.emitted.find(
      (entry) => entry.ev === "create_share_invite",
    );
    expect(request?.payload).toEqual({ sessionId: "sess-1" });
    act(() => request?.callback?.({ ok: true, token: "A".repeat(43) }));
    await expect(tokenPromise).resolves.toBe("A".repeat(43));
  });
});

describe("useGameSession pet stage", () => {
  beforeEach(() => {
    fakeSocket = createFakeSocket();
    sessionStorage.clear();
    localStorage.clear();
  });

  const sync = (players: Record<string, unknown>) => ({
    mode: "pomodoro" as const,
    phase: "waiting" as const,
    focusDuration: 1500,
    breakDuration: 300,
    phaseStartTime: null,
    world: "forest",
    players,
    playerCount: Object.keys(players).length,
    sessionId: "sess-1",
  });

  it("takes own petStage from sync_state", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
    act(() => fakeSocket.connect());
    act(() =>
      fakeSocket.fire(
        "sync_state",
        sync({
          "sock-1": {
            avatar: {},
            displayName: "Me",
            pet: "cat",
            petStage: "full",
          },
        }),
      ),
    );
    await waitFor(() => expect(result.current.myPetStage).toBe("full"));
  });

  it("updates own stage when the server emits pet_changed for this socket", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
    act(() => fakeSocket.connect());
    act(() =>
      fakeSocket.fire("pet_changed", {
        playerId: "sock-1",
        pet: "cat",
        petStage: "grown",
      }),
    );
    await waitFor(() => expect(result.current.myPetStage).toBe("grown"));
  });

  it("reads the partner's stage off their slot", async () => {
    const { result } = renderHook(() => useGameSession(profile));
    await waitFor(() => expect(fakeSocket.listenerCount("connect")).toBeGreaterThan(0));
    act(() => fakeSocket.connect());
    act(() =>
      fakeSocket.fire(
        "sync_state",
        sync({
          "sock-1": { avatar: {}, displayName: "Me", pet: "cat", petStage: "young" },
          "sock-2": { avatar: {}, displayName: "Them", pet: "dog", petStage: "full" },
        }),
      ),
    );
    await waitFor(() => expect(result.current.partnerPet).toBe("dog"));
    expect(result.current.partnerPetStage).toBe("full");
  });
});
