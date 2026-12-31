import { randomUUID } from "node:crypto";
import { test, expect, AUTH_STORAGE_KEY, requireSuccess } from "./duoFixture";
import { onboard } from "./onboard";

test("inviting an offline friend offers a link and opens a room only when asked", async ({ duo }) => {
  const { a, b, admin, roomCodes } = duo;
  const suffix = randomUUID().slice(0, 8);
  await a.page.goto("/");
  await onboard(a.page, "Offline Alpha", `ofa_${suffix}`);
  await b.page.goto("/");
  await b.page.evaluate(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), { key: AUTH_STORAGE_KEY, session: b.session });
  await b.page.reload();
  await onboard(b.page, "Offline Beta", `ofb_${suffix}`);
  await expect(b.page.getByRole("button", { name: "Focus", exact: true })).toBeVisible();
  requireSuccess((await admin.from("friendships").insert({ requester_id: a.id, addressee_id: b.id, status: "accepted" })).error, "Create friends");
  await a.page.setViewportSize({ width: 390, height: 844 });
  await a.page.reload();
  const panel = a.page.getByRole("dialog", { name: "Friends", exact: true });
  await a.page.getByRole("button", { name: "Open friends", exact: true }).click();
  await expect(panel.getByTitle("Online")).toBeVisible();
  // Leaving the app closes B's only connection, and the server tells A.
  await b.page.goto("about:blank");
  await expect(panel.getByTitle("Offline")).toBeVisible();
  await a.page.keyboard.press("Escape");

  const savedRoom = () => a.page.evaluate(() => localStorage.getItem("duodoro:session"));
  const inviteFromPanel = async () => {
    await a.page.getByRole("button", { name: "Open friends", exact: true }).click();
    await panel.getByRole("button", { name: "Invite", exact: true }).click();
  };
  await inviteFromPanel();
  const offer = a.page.getByRole("dialog", { name: "Your friend may be offline" });
  await expect(offer).toBeVisible();
  await offer.screenshot({ path: test.info().outputPath("offline-invite-phone.png") });
  await offer.getByRole("button", { name: "Not now", exact: true }).click();
  await expect(a.page.getByRole("button", { name: "Focus", exact: true })).toBeVisible();
  expect(await savedRoom()).toBeNull();

  await inviteFromPanel();
  await offer.getByRole("button", { name: "Create link", exact: true }).click();
  await a.page.getByRole("dialog", { name: "Your invite link is ready" }).getByRole("button", { name: "Copy link", exact: true }).click();
  await expect(a.page.getByText("Invite link copied!")).toBeVisible();
  await expect.poll(savedRoom).not.toBeNull();
  roomCodes.add((await savedRoom())!);

  await b.page.goto(await a.page.evaluate(() => navigator.clipboard.readText()));
  await expect(b.page.getByRole("button", { name: "Start session", exact: true })).toBeVisible();
  await expect(a.page.getByRole("button", { name: "Start session", exact: true })).toBeVisible();
});
