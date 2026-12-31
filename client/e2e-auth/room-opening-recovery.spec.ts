import { randomUUID } from "node:crypto";
import { test, expect } from "./duoFixture";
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
