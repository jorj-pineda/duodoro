import { expect, it, vi } from "vitest";
import { signOut } from "./supabase";

const logout = vi.hoisted(() => vi.fn());
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { signOut: logout } }),
}));

it("reports a failed logout even when the SDK resolves the request", async () => {
  logout.mockResolvedValueOnce({ error: new Error("offline") });
  await expect(signOut()).rejects.toThrow("offline");
});

it("accepts a confirmed logout", async () => {
  logout.mockResolvedValueOnce({ error: null });
  await expect(signOut()).resolves.toBeUndefined();
});
