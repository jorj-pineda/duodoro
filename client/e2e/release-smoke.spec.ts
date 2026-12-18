import { expect, test, type Page } from "@playwright/test";

function collectBrowserErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`page: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  return errors;
}

async function openLanding(page: Page) {
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(
    page.getByRole("heading", { name: "Focus together" }),
  ).toBeVisible();
}

test("production landing surface is usable and crawler-ready", async ({
  page,
  request,
}) => {
  const browserErrors = collectBrowserErrors(page);
  const serverHealth = await request.get("http://127.0.0.1:3001/health");
  expect(serverHealth.ok()).toBe(true);
  await expect(serverHealth.json()).resolves.toEqual({ ok: true });
  const serverReadiness = await request.get("http://127.0.0.1:3001/ready");
  expect(serverReadiness.ok()).toBe(true);
  await expect(serverReadiness.json()).resolves.toEqual({
    ok: true,
    mode: "development",
    dependencies: { database: "disabled" },
  });
  await openLanding(page);

  await expect(page).toHaveTitle("Duodoro");
  await expect(page.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveAttribute("href", "/tab-heart.svg");
  await expect(
    page.getByRole("button", { name: "Continue with Google" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Continue with Discord" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Terms" })).toHaveAttribute(
    "href",
    "/terms",
  );
  await expect(
    page.getByRole("link", { name: "Privacy Policy" }),
  ).toHaveAttribute("href", "/privacy");

  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
    "content",
    "https://duodoro.live",
  );
  const ogImage = await page
    .locator('meta[property="og:image"]')
    .getAttribute("content");
  expect(ogImage).toMatch(/^https:\/\/duodoro\.live\//);
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
    "content",
    "summary_large_image",
  );

  expect(
    await page.locator(
      "[data-nextjs-dialog], .vite-error-overlay, #webpack-dev-server-client-overlay",
    ).count(),
  ).toBe(0);
  expect(browserErrors).toEqual([]);
});

test("public legal documents are inspectable before sign-in", async ({ page }) => {
  const browserErrors = collectBrowserErrors(page);

  await page.goto("/terms", { waitUntil: "networkidle" });
  await expect(
    page.getByRole("heading", { name: "Terms of Service" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Companion access and email" }),
  ).toBeVisible();
  await expect(page.getByText("Effective August 27, 2026")).toBeVisible();
  await expect(page.getByRole("link", { name: /jorgepineda0310/ })).toBeVisible();

  await page.goto("/privacy", { waitUntil: "networkidle" });
  await expect(
    page.getByRole("heading", { name: "Privacy Policy" }),
  ).toBeVisible();
  await expect(page.getByText(/permanently remove your sign-in/)).toBeVisible();
  await expect(page.getByText(/Marketing email is optional/)).toBeVisible();
  await expect(page.getByText(/keep companion access/)).toBeVisible();
  await expect(page.getByText(/A postcard can be read only by the friend you send it to/)).toBeVisible();
  expect(browserErrors).toEqual([]);
});

for (const [name, viewport] of [
  ["phone portrait", { width: 390, height: 844 }],
  ["phone landscape", { width: 844, height: 390 }],
] as const) {
  test(`${name} keeps the sign-in path inside the viewport`, async ({ page }) => {
    const browserErrors = collectBrowserErrors(page);
    await page.setViewportSize(viewport);
    await openLanding(page);

    const layout = await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth);

    for (const label of ["Continue with Google", "Continue with Discord"]) {
      const box = await page.getByRole("button", { name: label }).boundingBox();
      expect(box, `${label} should have a rendered box`).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
    }

    expect(browserErrors).toEqual([]);
  });
}

test("landing world previews wrap on a small phone and keep both characters in front", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openLanding(page);
  const preview = page.getByRole("figure");
  const next = preview.getByRole("button", { name: "Next world preview" });
  await preview.getByRole("button", { name: "Previous world preview" }).click();
  await expect(preview).toContainText("Grocery");
  for (const name of ["Forest", "Space", "Beach", "City", "Mountain", "Library", "Café", "Grocery"]) {
    await next.click();
    await expect(preview).toContainText(name);
    await expect(next).toBeInViewport({ ratio: 1 });
    // A visible SVG can still sit entirely behind the scenery. Hit-test the
    // centre of each character rather than checking its bounding box alone.
    const pair = preview.locator("svg.pixel-idle");
    await expect(pair).toHaveCount(2);
    for (const character of await pair.all()) {
      await expect.poll(() => character.evaluate((svg) => {
        const box = svg.getBoundingClientRect();
        return svg.contains(document.elementFromPoint(
          box.left + box.width / 2, box.top + box.height / 2,
        ));
      })).toBe(true);
    }
  }
});

test("world previews rotate until the visitor takes control", async ({ page }) => {
  await page.clock.install();
  await openLanding(page);
  const preview = page.getByRole("figure");
  await expect(preview).toContainText("Forest");
  await page.clock.fastForward(6100);
  await expect(preview).toContainText("Space", { timeout: 1500 });
  await preview.getByRole("button", { name: "Next world preview" }).click();
  await page.clock.fastForward(6100);
  await expect(preview).toContainText("Beach");
  await preview.getByRole("button", { name: "Resume world previews" }).click();
  await page.clock.fastForward(6100);
  await expect(preview).toContainText("City");
  await preview.getByRole("button", { name: "Pause world previews" }).click();
  await page.clock.fastForward(6100);
  await expect(preview).toContainText("City");
});

test("landing rotation follows motion preference changes without reloading", async ({ page }) => {
  await page.clock.install();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await openLanding(page);
  const preview = page.getByRole("figure");
  const pause = preview.getByRole("button", { name: "Pause world previews" });
  await expect(pause).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(pause).toBeHidden({ timeout: 2000 });
  await page.clock.fastForward(6100);
  await expect(preview).toContainText("Forest");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(pause).toBeVisible();
  await page.clock.fastForward(6100);
  await expect(preview).toContainText("Space");
});
