import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../src/lib/database.types";
import { test, expect, AUTH_STORAGE_KEY, requireSuccess } from "./duoFixture";
import { localEnvironment } from "./localEnvironment";
import { onboard } from "./onboard";

const clientOptions = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const mailbox = (page: Page) => page.getByRole("button", { name: /^Postcards/ });
const dialogOf = (page: Page) => page.getByRole("dialog", { name: "Postcards" });

async function signOut(page: Page) {
  await page.getByRole("button", { name: "Open account menu", exact: true }).click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("button", { name: "Continue with Google", exact: true })).toBeVisible();
}

async function expectPhoneLayout(page: Page, control: ReturnType<Page["getByRole"]>) {
  await control.scrollIntoViewIfNeeded();
  expect(await control.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test("postcards reach only the chosen friend, survive sign-in and leave with the friendship", async ({ duo }) => {
  test.setTimeout(240_000);
  const { a, b, admin } = duo;
  const local = localEnvironment();
  const suffix = randomUUID().slice(0, 8);
  const extraUsers: string[] = [];

  // A fresh password sign-in, as a returning user would get after signing out.
  async function signIn(page: Page, id: string) {
    const password = randomUUID();
    requireSuccess((await admin.auth.admin.updateUserById(id, { password })).error, "Set disposable password");
    const user = await admin.auth.admin.getUserById(id);
    requireSuccess(user.error, "Read disposable user");
    const client = createClient<Database>(local.url, local.anonKey, clientOptions);
    const signedIn = await client.auth.signInWithPassword({ email: user.data.user!.email!, password });
    requireSuccess(signedIn.error, "Sign in disposable user");
    await page.evaluate(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)),
      { key: AUTH_STORAGE_KEY, session: signedIn.data.session });
    await page.reload();
    return client;
  }

  try {
    await a.page.goto("/"); await onboard(a.page, "Card Alpha", `pca_${suffix}`);
    await b.page.goto("/");
    await b.page.evaluate(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), { key: AUTH_STORAGE_KEY, session: b.session });
    await b.page.reload(); await onboard(b.page, "Card Beta", `pcb_${suffix}`);

    // Clients never reach the table, and a stranger cannot send.
    expect((await a.client.from("postcards").select("id")).error?.code).toBe("42501");
    const stranger = await a.client.rpc("send_postcard", { p_id: randomUUID(), p_recipient_id: b.id, p_stamp: "heart", p_message: "Hi" });
    expect(stranger.error?.code).toBe("P0002");
    requireSuccess((await admin.from("friendships").insert({ requester_id: a.id, addressee_id: b.id, status: "accepted" })).error,
      "Create postcard fixture friends");
    await a.page.reload();

    await expect(mailbox(a.page)).toHaveAccessibleName("Postcards");
    await mailbox(a.page).click();
    const dialogA = dialogOf(a.page);
    await expect(dialogA.getByText(/No postcards right now/)).toBeVisible();
    await dialogA.getByRole("button", { name: "Write", exact: true }).click();
    await expect(dialogA.getByLabel("To")).toHaveValue(b.id);
    await dialogA.getByText("Moon", { exact: true }).click();
    await expect(dialogA.getByRole("radio", { name: "Moon" })).toBeChecked();
    await dialogA.getByLabel("Message").fill("  Proud of you today.\nSee you at 7!  ");
    await a.page.screenshot({ path: test.info().outputPath("postcards-compose-desktop.png") });

    // The database commits, then the sender loses the acknowledgement.
    const sendEndpoint = "**/rest/v1/rpc/send_postcard";
    await a.page.route(sendEndpoint, async route => {
      const response = await route.fetch(); expect(response.ok()).toBe(true);
      await route.fulfill({ status: 503, contentType: "application/json", body: '{"message":"Unavailable"}' });
    });
    const send = dialogA.getByRole("button", { name: "Send postcard" });
    await send.click();
    await expect(dialogA.getByText(/Couldn't confirm your postcard was sent/)).toBeVisible();
    await expect(dialogA.getByText(/Postcard sent/)).toHaveCount(0);
    await a.page.unroute(sendEndpoint);
    await send.click();
    await expect(dialogA.getByText("Postcard sent to Card Beta.")).toBeVisible();
    const stored = await admin.from("postcards").select("*").eq("sender_id", a.id);
    requireSuccess(stored.error, "Read sent postcards");
    expect(stored.data).toHaveLength(1);
    expect(stored.data![0]).toMatchObject({ recipient_id: b.id, stamp: "moon", message: "Proud of you today.\nSee you at 7!", read_at: null });
    const cardId = stored.data![0].id;
    expect((await a.client.rpc("list_postcards")).data).toEqual([]);

    // The recipient sees an unopened count and a sealed card.
    await b.page.reload();
    await expect(mailbox(b.page)).toHaveAccessibleName("Postcards, 1 unopened");
    await mailbox(b.page).click();
    const dialogB = dialogOf(b.page);
    const card = dialogB.getByRole("article", { name: "Postcard from Card Alpha" });
    await expect(card.getByText("Sealed. Open it to read.")).toBeVisible();
    await expect(dialogB.getByText(/Proud of you/)).toHaveCount(0);
    await b.page.screenshot({ path: test.info().outputPath("postcards-inbox-sealed-desktop.png") });
    await card.getByRole("button", { name: "Open postcard from Card Alpha" }).click();
    await expect(card.getByText(/Proud of you today\./)).toBeVisible();
    await b.page.screenshot({ path: test.info().outputPath("postcards-inbox-open-desktop.png") });
    expect((await new AxeBuilder({ page: b.page }).include('[role="dialog"]')
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()).violations).toEqual([]);
    await b.page.keyboard.press("Escape");
    await expect(dialogB).toHaveCount(0);
    await expect(mailbox(b.page)).toHaveAccessibleName("Postcards");

    // Read state and the card persist across sign-out and a new sign-in.
    await signOut(b.page);
    await signIn(b.page, b.id);
    await mailbox(b.page).click();
    await expect(dialogOf(b.page).getByText(/Proud of you today\./)).toBeVisible();
    await b.page.keyboard.press("Escape");

    // Another account in the same tab starts empty and cannot reach the card.
    await signOut(b.page);
    const created = await admin.auth.admin.createUser({ email: `duodoro-browser-${suffix}-c@example.com`, password: randomUUID(), email_confirm: true });
    requireSuccess(created.error, "Create third disposable user");
    extraUsers.push(created.data.user!.id);
    const c = await signIn(b.page, created.data.user!.id);
    await onboard(b.page, "Card Gamma", `pcc_${suffix}`);
    await expect(mailbox(b.page)).toHaveAccessibleName("Postcards");
    await mailbox(b.page).click();
    await expect(dialogOf(b.page).getByText(/No postcards right now/)).toBeVisible();
    await expect(dialogOf(b.page).getByText(/Proud of you/)).toHaveCount(0);
    expect((await c.rpc("mark_postcard_read", { p_id: cardId })).error?.code).toBe("P0002");
    requireSuccess((await c.rpc("dismiss_postcard", { p_id: cardId })).error, "Outsider dismiss");
    await b.page.keyboard.press("Escape");
    await signOut(b.page);

    // On a phone, the recipient dismisses the card and its text is erased.
    const bClient = await signIn(b.page, b.id);
    await b.page.setViewportSize({ width: 375, height: 667 });
    await mailbox(b.page).click();
    const phoneInbox = dialogOf(b.page);
    const dismiss = phoneInbox.getByRole("button", { name: "Dismiss postcard from Card Alpha" });
    await expect(phoneInbox.getByText(/Proud of you today\./)).toBeVisible();
    await expectPhoneLayout(b.page, dismiss);
    await b.page.screenshot({ path: test.info().outputPath("postcards-inbox-phone.png") });
    await dismiss.click();
    await expect(phoneInbox.getByText(/No postcards right now/)).toBeVisible();
    const erased = await admin.from("postcards").select("message, dismissed_at").eq("id", cardId).single();
    requireSuccess(erased.error, "Read dismissed postcard");
    expect(erased.data).toMatchObject({ message: null });
    expect(erased.data!.dismissed_at).not.toBeNull();

    await a.page.setViewportSize({ width: 375, height: 667 });
    await dialogA.getByText("Sun", { exact: true }).click();
    await dialogA.getByLabel("Message").fill("Good luck at the exam!");
    await expectPhoneLayout(a.page, send);
    await a.page.screenshot({ path: test.info().outputPath("postcards-compose-phone.png") });
    await send.click();
    await expect(dialogA.getByText("Postcard sent to Card Beta.")).toBeVisible();

    // Unfriending removes every card between the pair, dismissed ones included.
    const removed = await bClient.from("friendships").delete().or(`requester_id.eq.${a.id},addressee_id.eq.${a.id}`).select("id");
    requireSuccess(removed.error, "Unfriend");
    expect(removed.data).toHaveLength(1);
    const left = await admin.from("postcards").select("id").or(`sender_id.eq.${a.id},recipient_id.eq.${a.id}`);
    requireSuccess(left.error, "Read remaining postcards");
    expect(left.data).toEqual([]);
  } finally {
    for (const id of extraUsers) requireSuccess((await admin.auth.admin.deleteUser(id)).error, "Delete third disposable user");
  }
});
