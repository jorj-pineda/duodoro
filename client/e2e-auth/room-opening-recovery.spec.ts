import { randomUUID } from "node:crypto";
import { test, expect, AUTH_STORAGE_KEY } from "./duoFixture";
import { onboard } from "./onboard";

test("Focus still opens a room when the connection drops before the server hears it", async ({ duo }) => {
  const { a, roomCodes } = duo;
  let upgraded = false;
  let dropped = 0;
  await a.page.routeWebSocket((url) => url.port === "3301" && url.pathname === "/socket.io/", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => {
      if (message === "5") upgraded = true;
      if (dropped === 0 && typeof message === "string" && message.includes('"create_session"')) {
        dropped++;
        void server.close();
        void socket.close({ code: 1012, reason: "Local test connection interruption" });
        return;
      }
      server.send(message);
    });
  });
  await a.page.goto("/");
  await onboard(a.page, "Opening Alpha", `opa_${randomUUID().slice(0, 8)}`);
  // Until the upgrade, Socket.IO sends over polling, which this test cannot drop.
  await expect.poll(() => upgraded).toBe(true);
  await a.page.getByRole("button", { name: "Focus", exact: true }).click();

  const start = a.page.getByRole("button", { name: "Start solo", exact: true });
  await expect(start).toBeVisible({ timeout: 20_000 });
  expect(dropped).toBe(1);
  const savedRoom = () => a.page.evaluate(() => localStorage.getItem("duodoro:session"));
  await expect.poll(savedRoom).not.toBeNull();
  roomCodes.add((await savedRoom())!);
  await start.click();
  await expect(a.page.getByRole("status", { name: "Session phase: focus" })).toBeVisible();
});

test("an invite link still opens the room when the connection drops before the server hears it", async ({ duo }) => {
  const { a, b, roomCodes } = duo;
  await a.page.goto("/");
  await onboard(a.page, "Link Alpha", `lka_${randomUUID().slice(0, 8)}`);
  await a.page.getByRole("button", { name: "Focus", exact: true }).click();
  await a.page.getByRole("button", { name: "Copy invite link" }).click();
  await expect(a.page.getByText("Invite link copied!")).toBeVisible();
  const roomId = await a.page.evaluate(() => localStorage.getItem("duodoro:session"));
  if (!roomId) throw new Error("A did not receive a server room ID.");
  roomCodes.add(roomId);
  const inviteUrl = await a.page.evaluate(() => navigator.clipboard.readText());

  // The link is sent as soon as the page connects. Stay on polling, so that it
  // always goes the same way; the test above covers WebSocket.
  const isSocket = (url: URL) => url.port === "3301" && url.pathname === "/socket.io/";
  await b.page.routeWebSocket(isSocket, (socket) => socket.close());
  let linkJoins = 0;
  await b.page.route(isSocket, async (route) => {
    if (route.request().postData()?.includes('"shareToken"') && ++linkJoins === 1) {
      await route.abort("connectionreset");
      return;
    }
    await route.continue();
  });
  await b.page.goto(inviteUrl);
  await expect.poll(() => b.page.evaluate(() => !!sessionStorage.getItem("duodoro:pending-share-invite"))).toBe(true);
  await b.page.evaluate(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), { key: AUTH_STORAGE_KEY, session: b.session });
  await b.page.reload();
  await onboard(b.page, "Link Beta", `lkb_${randomUUID().slice(0, 8)}`);

  await expect(b.page.getByRole("button", { name: "Start session", exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(a.page.getByRole("button", { name: "Start session", exact: true })).toBeVisible();
  expect(linkJoins).toBe(2);
});
