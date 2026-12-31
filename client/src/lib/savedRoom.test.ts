import { beforeEach, expect, it } from "vitest";
import { readSavedRoom, writeSavedRoom } from "./savedRoom";

const ROOM = "11111111-1111-4111-8111-111111111111";
const OTHER_ROOM = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

it("gives a saved room back only to the account that saved it", () => {
  writeSavedRoom(ROOM, "user-1");
  expect(readSavedRoom("user-1")).toBe(ROOM);
  expect(readSavedRoom("user-2")).toBeNull();
});

it("does not credit an account with a room that a tab on an older version saved", () => {
  writeSavedRoom(ROOM, "user-1");
  sessionStorage.clear();
  localStorage.setItem("duodoro:session", OTHER_ROOM);
  expect(readSavedRoom("user-1")).toBeNull();
});
