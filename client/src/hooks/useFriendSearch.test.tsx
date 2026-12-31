import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("@/lib/supabase", () => ({ getSupabase: () => ({ rpc }) }));

import { useFriendSearch } from "./useFriendSearch";

async function search(query: string) {
  const { result } = renderHook(() => useFriendSearch("me"));
  act(() => result.current.setSearchQuery(query));
  await act(() => result.current.handleSearch());
  return result;
}

describe("useFriendSearch", () => {
  beforeEach(() => rpc.mockReset().mockResolvedValue({ data: [], error: null }));

  it("says so when nobody matches", async () => {
    const result = await search("river#0001");
    expect(result.current.notice).toMatch(/No one found for “river#0001”/);
  });

  it("asks for more letters instead of ignoring a short search", async () => {
    const result = await search("ri");
    expect(rpc).not.toHaveBeenCalled();
    expect(result.current.notice).toMatch(/at least 3/);
  });

  it("finds a tag typed the way the app shows it", async () => {
    await search(" @river#0001 ");
    expect(rpc).toHaveBeenCalledWith("search_profiles", { query: "river#0001" });
  });

  it("does not report a failed search as nobody found", async () => {
    rpc.mockResolvedValue({ data: null, error: new Error("offline") });
    const result = await search("river");
    expect(result.current.error).toMatch(/Search failed/);
    expect(result.current.notice).toBeNull();
  });

  it("drops the notice when someone is found", async () => {
    const result = await search("ri");
    rpc.mockResolvedValue({ data: [{ id: "u2", username: "river" }], error: null });
    act(() => result.current.setSearchQuery("river"));
    await act(() => result.current.handleSearch());
    expect(result.current.notice).toBeNull();
    expect(result.current.searchResults).toHaveLength(1);
  });
});
