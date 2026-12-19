import { render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Profile } from "@/lib/types";

type Channel = { topic: string; handlers: { table: string; handler: () => void }[]; removed: boolean; on: (...args: unknown[]) => Channel; subscribe: () => Channel };

// Records what reaches Supabase. Like realtime-js, a topic maps to one shared
// channel until that channel is removed.
function createBackend() {
  const requests: string[] = [];
  const channels = new Map<string, Channel>();
  const result = { data: [], error: null };
  const query = (): unknown => new Proxy(() => {}, {
    get: (_target, prop) => prop === "then"
      ? (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve)
      : () => query(),
  });
  const sb = {
    auth: { getUser: async () => { requests.push("auth.getUser"); return { data: { user: null } }; } },
    from: (table: string) => { requests.push(`from:${table}`); return query(); },
    rpc: (name: string) => { requests.push(`rpc:${name}`); return Promise.resolve(result); },
    channel: (topic: string) => {
      const existing = channels.get(topic);
      if (existing) return existing;
      const channel: Channel = {
        topic, handlers: [], removed: false,
        on: (_event, filter, handler) => { channel.handlers.push({ table: (filter as { table: string }).table, handler: handler as () => void }); return channel; },
        subscribe: () => channel,
      };
      channels.set(topic, channel);
      return channel;
    },
    removeChannel: async (channel: Channel) => { channel.removed = true; channels.delete(channel.topic); },
  };
  return {
    sb,
    requests,
    liveTopics: () => [...channels.keys()],
    change: (prefix: string, table: string) => [...channels.values()]
      .filter((channel) => channel.topic.startsWith(prefix))
      .forEach((channel) => channel.handlers.filter((binding) => binding.table === table).forEach((binding) => binding.handler())),
  };
}

let backend: ReturnType<typeof createBackend>;
vi.mock("@/lib/supabase", () => ({ getSupabase: () => backend.sb }));

import FriendsPanel from "./FriendsPanel";
import StatsPanel from "./StatsPanel";
import StatsScreen from "./StatsScreen";
import StickyNote from "./StickyNote";
import PremiumModal from "./PremiumModal";
import { useOnlineFriends } from "@/hooks/useOnlineFriends";

const me: Profile = {
  id: "me", username: "me", discriminator: "0001", username_changed: false, display_name: "Me",
  display_name_changed_at: null, avatar_config: null, is_premium: false, current_room: null,
  current_session_id: null, current_world_id: null, updated_at: "2026-12-01T00:00:00Z",
};
const socketRef = { current: null };

function Friends({ open }: { open: boolean }) {
  return <FriendsPanel open={open} onClose={() => {}} myProfile={me} socketRef={socketRef} onJoinSession={() => {}} onInviteFriend={() => {}} />;
}

// Home keeps its own online-friends subscription beside the Friends panel.
function Home({ panelOpen }: { panelOpen: boolean }) {
  useOnlineFriends(me.id, socketRef);
  return <Friends open={panelOpen} />;
}

describe("closed overlays", () => {
  beforeEach(() => { backend = createBackend(); });

  it("make no requests and hold no subscriptions while closed", async () => {
    render(<>
      <Friends open={false} />
      <StatsPanel open={false} onClose={() => {}} onViewFullStats={() => {}} userId="me" />
      <StatsScreen open={false} onClose={() => {}} userId="me" />
      <StickyNote open={false} onClose={() => {}} userId="me" roomCode="room-1" partnerUserId={null} />
      <PremiumModal open={false} onClose={() => {}} isPremium={false} onClaimed={() => {}} />
    </>);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(backend.requests).toEqual([]);
    expect(backend.liveTopics()).toEqual([]);
  });

  it("loads friends when the panel opens and releases its subscriptions after it closes", async () => {
    const view = render(<Friends open={false} />);
    view.rerender(<Friends open />);
    await waitFor(() => expect(backend.requests).toContain("rpc:get_friend_requests"));
    expect(backend.liveTopics()).not.toEqual([]);
    view.rerender(<Friends open={false} />);
    await waitFor(() => expect(backend.liveTopics()).toEqual([]));
  });

  it("keeps Home's live friend presence after the Friends panel closes", async () => {
    const view = render(<Home panelOpen={false} />);
    await waitFor(() => expect(backend.requests).toEqual(["from:friendships"]));
    view.rerender(<Home panelOpen />);
    await waitFor(() => expect(backend.requests).toContain("rpc:get_friend_requests"));
    view.rerender(<Home panelOpen={false} />);
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());

    const before = backend.requests.filter((request) => request === "from:friendships").length;
    backend.change("online-friends-rt", "friendships");
    await waitFor(() => expect(backend.requests.filter((request) => request === "from:friendships")).toHaveLength(before + 1));
  });
});
