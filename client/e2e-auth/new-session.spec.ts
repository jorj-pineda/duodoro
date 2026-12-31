import { randomUUID } from "node:crypto";
import { test, expect } from "./duoFixture";
import { onboard } from "./onboard";

test("New session leaves the current room and opens another", async ({ duo }) => {
  const { a, roomCodes } = duo;
  const savedRoom = () => a.page.evaluate(() => localStorage.getItem("duodoro:session"));
  const button = (name: string) => a.page.getByRole("button", { name, exact: true });
  await a.page.goto("/");
  await onboard(a.page, "Session Alpha", `nsa_${randomUUID().slice(0, 8)}`);
  await button("Focus").click();
  await button("Start solo").click();
  await expect(a.page.getByRole("status", { name: "Session phase: focus" })).toBeVisible();
  const first = await savedRoom();
  if (!first) throw new Error("Focus did not create a room.");
  roomCodes.add(first);

  await button("Return to dashboard").click();
  await button("New session").click();
  await expect(button("Start solo")).toBeVisible();
  await expect.poll(async () => { const room = await savedRoom(); return room !== null && room !== first; }).toBe(true);
  roomCodes.add((await savedRoom())!);

  // The old room is gone, so Home offers only the new one, then none.
  await a.page.getByRole("button", { name: /Leave room/ }).click();
  await expect(button("Focus")).toBeVisible();
  await expect(button("Return to session")).toHaveCount(0);
});
