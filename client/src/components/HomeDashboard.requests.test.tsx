import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import HomeDashboard from "./HomeDashboard";
import { useStats } from "@/lib/useStats";
import type { Profile } from "@/lib/types";

// Real data hooks against a fake client that records what Supabase receives.
const { requests, channels } = vi.hoisted(() => ({ requests: [] as string[], channels: [] as string[] }));
vi.mock("@/lib/supabase", () => {
  const query = (table: string) => {
    let single = false;
    const builder: object = new Proxy({}, {
      get: (_, key) => {
        if (key !== "then") return () => { if (key === "maybeSingle") single = true; return builder; };
        requests.push(`from:${table}`);
        const result = Promise.resolve({ data: single ? null : [], error: null });
        return result.then.bind(result);
      },
    });
    return builder;
  };
  const client = {
    rpc: async (name: string) => { requests.push(`rpc:${name}`); return { data: [], error: null }; },
    from: query,
    channel: (name: string) => {
      channels.push(name);
      const subscription = { on: () => subscription, subscribe: () => subscription };
      return subscription;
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

function StatsScreenStandIn() {
  const { fetchStats } = useStats(profile.id);
  useEffect(() => { void fetchStats(); }, [fetchStats]);
  return null;
}

const settle = () => act(() => vi.advanceTimersByTimeAsync(0));
const count = (request: string) => requests.filter(name => name === request).length;
const STATS = ["rpc:get_focus_stats", "rpc:get_duo_stats", "rpc:get_recent_sessions", "rpc:get_daily_focus"];
const statsRpcs = () => requests.filter(name => STATS.includes(name)).length;
const TOGETHER = ["from:focus_dates", "rpc:get_shared_daily_goals"];
const PROGRESS = ["rpc:get_duo_streaks", "rpc:get_weekly_duo_recap"];
const TODAY = ["from:account_preferences", "from:tasks", "from:weekly_focus_plans", "rpc:list_postcards", ...STATS];

// A minute away with the page hidden, then one return: visibilitychange, then focus.
async function awayAndBack() {
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  fireEvent(document, new Event("visibilitychange"));
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  visibility.mockReturnValue("visible");
  const before = requests.length;
  fireEvent(document, new Event("visibilitychange"));
  fireEvent(window, new Event("focus"));
  await settle();
  return requests.slice(before).sort();
}

async function openPanel(name: string) {
  const before = requests.length;
  fireEvent.click(screen.getByRole("button", { name }));
  await settle();
  return requests.slice(before).sort();
}

beforeEach(() => {
  requests.length = 0;
  channels.length = 0;
  localStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 7, 12, 9, 7, 30));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Home tab return", () => {
  it("sends each Today read once for the visibilitychange and focus of one return", async () => {
    render(home);
    await settle();
    expect(await awayAndBack()).toEqual([...TODAY].sort());
    expect(await awayAndBack()).toEqual([...TODAY].sort());
  });

  it("sends each read of all three opened panels once per return", async () => {
    render(home);
    await settle();
    await openPanel("Together");
    await openPanel("Progress");
    const all = [...TODAY, ...TOGETHER, ...PROGRESS].sort();
    expect(await awayAndBack()).toEqual(all);
    expect(await awayAndBack()).toEqual(all);
  });
});

describe("Home stats refresh", () => {
  it("refreshes stats when the local day rolls over", async () => {
    vi.setSystemTime(new Date(2026, 7, 12, 23, 59, 59, 500));
    render(home);
    await settle();
    expect(statsRpcs()).toBe(4);

    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(statsRpcs()).toBe(8);
  });

  it("refreshes stats on return from a round even while another screen keeps them cached", async () => {
    const { rerender } = render(<StatsScreenStandIn />);
    await settle();
    expect(statsRpcs()).toBe(4);

    rerender(<><StatsScreenStandIn />{home}</>);
    await settle();
    expect(statsRpcs()).toBe(8);
  });
});

describe("Home panel requests", () => {
  it("reads Together and Progress data only once each panel is opened", async () => {
    render(home);
    await settle();
    for (const request of [...TOGETHER, ...PROGRESS]) expect(requests).not.toContain(request);
    expect(channels).not.toContain("shared-daily-goals:user-1");

    expect(await openPanel("Together")).toEqual(TOGETHER);
    expect(channels).toContain("shared-daily-goals:user-1");
    expect(await openPanel("Progress")).toEqual(PROGRESS);

    // Opened panels stay mounted, so coming back does not reload them.
    expect(await openPanel("Today")).toEqual([]);
    expect(await openPanel("Together")).toEqual([]);
    for (const request of [...TOGETHER, ...PROGRESS]) expect(count(request)).toBe(1);
  });
});
