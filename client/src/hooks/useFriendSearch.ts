import { useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import type { ProfileSearchResult } from "@/lib/types";

export function useFriendSearch(myProfileId: string) {
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<ProfileSearchResult[]>([]);
  const [sentRequests, setSentRequests] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Why a search that did not fail shows nobody.
  const [notice, setNotice] = useState<string | null>(null);
  const latestSearch = useRef(0);
  const sb = getSupabase();

  // Goes through the search_profiles RPC rather than selecting from profiles
  // directly: the table's read policy is scoped to people you actually know,
  // and the RPC returns public identity fields only — never presence. It also
  // owns the tag-vs-partial split, wildcard escaping and the caller exclusion.
  const handleSearch = async () => {
    // The app shows tags as @name#0000, so accept them typed that way.
    const query = searchQuery.trim().replace(/^@/, "");
    if (!query) return;
    const search = ++latestSearch.current;
    setError(null);
    setNotice(null);
    if (query.length < 3) {
      setSearchResults([]);
      setLoading(false);
      setNotice("Type at least 3 characters.");
      return;
    }
    setLoading(true);

    const { data, error: err } = await sb.rpc("search_profiles", { query });
    // Enter can start a second search before the first one answers.
    if (search !== latestSearch.current) return;

    // Without this, a failed query is indistinguishable from "no such user"
    if (err) setError("Search failed. Check your connection.");
    else if (!data?.length) {
      setNotice(`No one found for “${query}”. Check the tag with your friend. It’s at the bottom of their Friends panel.`);
    }
    setSearchResults(data ?? []);
    setLoading(false);
  };

  const sendRequest = async (targetId: string) => {
    setError(null);
    const { error: err } = await sb
      .from("friendships")
      .insert({ requester_id: myProfileId, addressee_id: targetId });
    if (err) {
      // 23505 = friendships_pair_unique. Very common: they already sent *you*
      // a request, so the pair already exists in the other direction.
      setError(
        err.code === "23505"
          ? "You already have a request or friendship with this person — check the Requests tab."
          : "Couldn't send that request. Try again.",
      );
      return;
    }
    setSentRequests((prev) => new Set([...prev, targetId]));
  };

  return {
    searchQuery,
    setSearchQuery,
    searchResults,
    loading,
    handleSearch,
    sentRequests,
    sendRequest,
    error,
    notice,
    clearError: () => setError(null),
  };
}
