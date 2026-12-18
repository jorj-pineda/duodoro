import { describe, expect, it } from "vitest";
import { POSTCARD_STAMPS, STAMP_IDS, normalizePostcardMessage, postcardMessageProblem, readPostcard } from "./postcards";

const row = (extra = {}) => ({
  id: "card", friendship_id: "f", sender_id: "a", recipient_id: "b", stamp: "moon", message: "Hi",
  created_at: "2026-12-17T10:00:00Z", read_at: null, dismissed_at: null, ...extra,
});

describe("postcard stamps", () => {
  it("match the stamps the postcards table accepts, in display order", () => {
    // Pinned with supabase/tests/postcards.sql and the stamp CHECK in
    // 20261217090000_partner_postcards.sql.
    expect(STAMP_IDS).toEqual(["heart", "sprout", "moon", "sun"]);
    for (const id of STAMP_IDS) expect(POSTCARD_STAMPS[id].map.length).toBe(13);
  });
});

describe("readPostcard", () => {
  it("keeps only the fields the inbox shows", () => {
    expect(readPostcard(row(), "b")).toEqual({
      id: "card", sender_id: "a", stamp: "moon", message: "Hi", created_at: "2026-12-17T10:00:00Z", read_at: null,
    });
    expect(readPostcard(row({ read_at: "2026-12-17T11:00:00Z" }), "b")?.read_at).toBe("2026-12-17T11:00:00Z");
  });

  it("rejects rows that do not belong in this user's inbox", () => {
    expect(readPostcard(row(), "a")).toBeNull();
    expect(readPostcard(row({ recipient_id: "c" }), "b")).toBeNull();
    expect(readPostcard(row({ sender_id: "b" }), "b")).toBeNull();
    expect(readPostcard(row({ dismissed_at: "2026-12-17T11:00:00Z", message: null }), "b")).toBeNull();
    expect(readPostcard(row({ stamp: "star" }), "b")).toBeNull();
    expect(readPostcard(row({ stamp: "toString" }), "b")).toBeNull();
    expect(readPostcard(row({ message: "" }), "b")).toBeNull();
    expect(readPostcard(row({ created_at: "soon" }), "b")).toBeNull();
    expect(readPostcard(null, "b")).toBeNull();
  });
});

describe("postcard text", () => {
  it("trims like the database and keeps inner line breaks", () => {
    expect(normalizePostcardMessage("  \r\nProud\tof you!\r\n\nSee you  \n ")).toBe("Proud of you!\n\nSee you");
  });

  it("explains each rule the database enforces", () => {
    expect(postcardMessageProblem("")).toMatch(/Write a short message/);
    expect(postcardMessageProblem("é".repeat(200))).toBeNull();
    expect(postcardMessageProblem("é".repeat(201))).toMatch(/200 characters/);
    expect(postcardMessageProblem("😀".repeat(200))).toBeNull();
    expect(postcardMessageProblem("1\n2\n3\n4\n5\n6")).toBeNull();
    expect(postcardMessageProblem("1\n2\n3\n4\n5\n6\n7")).toMatch(/6 lines/);
    expect(postcardMessageProblem("ring\u0007")).toMatch(/plain text/);
    expect(postcardMessageProblem("abc\u202Edef")).toMatch(/plain text/);
  });
});
