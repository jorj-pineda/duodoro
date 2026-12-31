import { randomUUID } from "node:crypto";
import { test, expect, AUTH_STORAGE_KEY, requireSuccess } from "./duoFixture";
import { onboard } from "./onboard";

test("a new user's copied tag finds them, and a friend can be invited without hovering", async ({ duo }) => {
  const { a, b } = duo;
  const suffix = randomUUID().slice(0, 8);

  // The first character save is lost, so onboarding has to be submitted twice.
  let lost = false;
  await a.page.route("**/rest/v1/profiles*", (route) => {
    if (lost || route.request().method() !== "PATCH") return route.continue();
    lost = true;
    return route.abort();
  });
  await a.page.goto("/");
  await onboard(a.page, "Friend Alpha", `fra_${suffix}`);
  await expect(a.page.getByText("Couldn't save your character. Please try again.")).toBeVisible();
  await a.page.getByRole("button", { name: "Ready to focus →" }).click();
  await a.page.getByRole("button", { name: "Open friends", exact: true }).click();
  const aPanel = a.page.getByRole("dialog", { name: "Friends", exact: true });
  await aPanel.getByTitle("Copy tag to clipboard").click();
  const tag = await a.page.evaluate(() => navigator.clipboard.readText());
  const saved = await a.client.from("profiles").select("username,discriminator").eq("id", a.id).single();
  requireSuccess(saved.error, "Read the saved tag");
  expect(tag).toBe(`fra_${suffix}#${saved.data!.discriminator}`);

  await b.page.goto("/");
  await b.page.evaluate(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), { key: AUTH_STORAGE_KEY, session: b.session });
  await b.page.reload();
  await onboard(b.page, "Friend Beta", `frb_${suffix}`);
  await b.page.getByRole("button", { name: "Open friends", exact: true }).click();
  const bPanel = b.page.getByRole("dialog", { name: "Friends", exact: true });
  await bPanel.getByRole("tab", { name: "find", exact: true }).click();
  const search = bPanel.getByRole("textbox", { name: "Search for friends" });
  await search.fill(`nobody_${suffix}`);
  await search.press("Enter");
  await expect(bPanel.getByText(/^No one found for/)).toBeVisible();
  await search.fill(`@${tag}`);
  await search.press("Enter");
  await expect(bPanel.getByText("Friend Alpha", { exact: true })).toBeVisible();
  await expect(bPanel.getByText(/^No one found for/)).toHaveCount(0);
  await bPanel.getByRole("button", { name: "+ Add", exact: true }).click();
  await expect(bPanel.getByText("Sent ✓")).toBeVisible();

  // Reopening reads the request, without depending on a live update.
  await a.page.keyboard.press("Escape");
  await a.page.getByRole("button", { name: "Open friends", exact: true }).click();
  await aPanel.getByRole("tab", { name: /requests/i }).click();
  await aPanel.getByRole("button", { name: "Accept", exact: true }).click();
  await aPanel.getByRole("tab", { name: "friends", exact: true }).click();
  const invite = aPanel.getByRole("button", { name: "Invite", exact: true });
  // Move the pointer off the row: phones have none.
  await aPanel.getByRole("heading", { name: "Friends", exact: true }).hover();
  await expect(invite).toHaveCSS("opacity", "1");
  expect((await invite.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});
