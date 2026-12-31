import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import HomeDashboard from "@/components/HomeDashboard";
import { useStickyNotes } from "@/hooks/useStickyNotes";
import { useAccountPreferenceSync } from "@/hooks/useAccountPreferenceSync";
import type { Profile } from "@/lib/types";

// Counts what Supabase receives while a screen sits visible and idle. Channels
// report `realtime` once subscribed; "none" models a channel that never joins.
const fake = vi.hoisted(() => ({ requests: [] as string[], realtime: "SUBSCRIBED" as string | null }));
vi.mock("@/lib/supabase", () => {
  const query = (request: string) => {
    const builder: object = new Proxy({}, {
      get: (_, key) => {
        if (key !== "then") return () => builder;
        fake.requests.push(request);
        const result = Promise.resolve({ data: [], error: null });
        return result.then.bind(result);
      },
    });
    return builder;
  };
  const client = {
    rpc: (name: string) => query(`rpc:${name}`),
    from: (table: string) => query(`from:${table}`),
    channel: () => {
      const channel = {
        on: () => channel,
        subscribe: (callback?: (status: string) => void) => {
          const status = fake.realtime;
          if (status) queueMicrotask(() => callback?.(status));
          return channel;
        },
      };
      return channel;
    },
    removeChannel: async () => "ok",
    auth: { getSession: async () => ({ data: { session: { user: { id: "user-1" }, access_token: "token" } }, error: null }) },
  };
  return { getSupabase: () => client };
});

const profile: Profile = {
  id: "user-1", username: "jorge", discriminator: "0001", username_changed: false,
  display_name: "Jorge", display_name_changed_at: null, avatar_config: null, is_premium: false,
  current_room: null, current_session_id: null, current_world_id: null, updated_at: "2026-08-12T00:00:00Z",
};
const noop = () => {};
const home = <HomeDashboard profile={profile} socketRef={{ current: null }} connectionState="connected"
  onFocus={noop} onNewSession={noop} onOpenPremium={noop} onRejoinSession={noop} onJoinSession={noop} onInvite={noop}
  onEditAvatar={noop} onChangeUsername={noop} onChangeDisplayName={noop} onSignOut={noop}
  onAccountDeleted={noop} onOpenFriends={noop} onOpenStats={noop} />;

const FIVE_MINUTES = 5 * 60_000;
const settle = () => act(() => vi.advanceTimersByTimeAsync(0));

/** Requests sent during five idle, visible minutes, by name. */
async function idleFiveMinutes() {
  await settle();
  const before = fake.requests.length;
  await act(() => vi.advanceTimersByTimeAsync(FIVE_MINUTES));
  const counts: Record<string, number> = {};
  for (const request of fake.requests.slice(before)) counts[request] = (counts[request] ?? 0) + 1;
  return counts;
}

beforeEach(() => {
  fake.requests.length = 0;
  fake.realtime = "SUBSCRIBED";
  localStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 7, 12, 9, 7, 30));
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function openHome() {
  render(home);
  await settle();
  for (const name of ["Together", "Progress"]) {
    fireEvent.click(screen.getByRole("button", { name }));
    await settle();
  }
}

describe("idle Home with Today, Together and Progress open", () => {
  it("only reconciles slowly while Realtime is subscribed", async () => {
    await openHome();
    expect(await idleFiveMinutes()).toEqual({
      "from:tasks": 5,
      "from:account_preferences": 10,
      "rpc:list_postcards": 2,
      "from:focus_dates": 2,
      "rpc:get_shared_daily_goals": 2,
      "rpc:get_duo_streaks": 2,
    });
  });

  it("keeps the fast fallback while Realtime has not joined", async () => {
    fake.realtime = null;
    await openHome();
    const counts = await idleFiveMinutes();
    expect(counts["from:tasks"]).toBe(60);
    expect(counts["rpc:get_shared_daily_goals"]).toBe(10);
  });
});

describe("open shared goals board", () => {
  async function openBoard() {
    const hook = renderHook(() => useStickyNotes(true, "user-1", "room-1"));
    await settle();
    await act(async () => hook.result.current.setTab("shared"));
    return idleFiveMinutes();
  }

  it("only reconciles slowly while Realtime is subscribed", async () => {
    expect(await openBoard()).toEqual({ "from:tasks": 5 });
  });

  it("keeps the five-second fallback while Realtime has not joined", async () => {
    fake.realtime = null;
    expect(await openBoard()).toEqual({ "from:tasks": 60 });
  });
});

describe("account preferences during an active focus", () => {
  it("sends no background reads while focus pauses polling", async () => {
    renderHook(() => useAccountPreferenceSync("user-1", { pausePolling: true }));
    expect(await idleFiveMinutes()).toEqual({});
  });
});
