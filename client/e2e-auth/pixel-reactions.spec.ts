import { randomUUID } from 'node:crypto';
import { test, expect, AUTH_STORAGE_KEY } from './duoFixture';
import { onboard } from './onboard';

test('live reactions stay crisp beside moving avatars and do not replay after reconnect', async ({ duo }) => {
  test.setTimeout(120_000);
  const { a, b, roomCodes } = duo;
  const suffix = randomUUID().slice(0, 8);
  const errors: string[] = [];
  for (const actor of [a, b]) actor.page.on('pageerror', () => errors.push('browser error'));
  await a.page.goto('/');
  await onboard(a.page, 'Reaction Alpha', `ra_${suffix}`);
  await a.page.getByRole('button', { name: 'Focus', exact: true }).click();
  await expect(a.page.getByRole('button', { name: 'Start solo', exact: true })).toBeVisible();
  await a.page.getByRole('button', { name: 'Copy invite link' }).click();
  await expect(a.page.getByText('Invite link copied!')).toBeVisible();
  const invite = await a.page.evaluate(() => navigator.clipboard.readText());
  const room = await a.page.evaluate(() => localStorage.getItem('duodoro:session'));
  if (!room) throw new Error('No reaction test room');
  roomCodes.add(room);
  await b.page.goto('/');
  await b.page.evaluate(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), { key: AUTH_STORAGE_KEY, session: b.session });
  await b.page.reload();
  await onboard(b.page, 'Reaction Beta', `rb_${suffix}`);
  await expect(b.page.getByRole('button', { name: 'Focus', exact: true })).toBeVisible();
  await b.page.goto(invite);
  await expect(a.page.getByRole('button', { name: 'Start session', exact: true })).toBeVisible();
  await a.page.setViewportSize({ width: 1920, height: 960 });
  await expect(a.page.getByText('Invite link copied!')).toHaveCount(0);
  const overflow = () => a.page.locator('.session-hud-scroll').evaluate(el => el.scrollHeight - el.clientHeight);
  await a.page.screenshot({ path: test.info().outputPath('lobby.png') });
  expect(await overflow()).toBeLessThanOrEqual(1);
  await a.page.getByRole('button', { name: 'Flowmodoro', exact: true }).click();
  await a.page.getByRole('button', { name: 'Start session', exact: true }).click();
  await expect(a.page.getByRole('button', { name: 'Take break' })).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(1);
  await expect(a.page.locator('#quiet-help')).toBeHidden();
  await a.page.getByText('Quiet focus mode', { exact: true }).hover();
  await expect(a.page.locator('#quiet-help')).toBeVisible();
  await a.page.getByRole('button', { name: 'Send heart' }).click();
  for (const actor of [a, b]) await expect(actor.page.getByRole('img', { name: 'Reaction Alpha sent a heart reaction' })).toBeVisible();
  await expect(a.page.getByRole('button', { name: 'Send wave' })).toBeDisabled();
  const reaction = a.page.locator('.pixel-reaction-heart');
  const flights = Promise.all([a, b].map(actor => actor.page.locator('.pixel-reaction-heart').evaluate(el => {
    const sprite = el.parentElement!;
    const samples: number[][] = [];
    return new Promise<number[][]>(resolve => {
      function sample() {
        if (!sprite.isConnected) return resolve(samples);
        const m = new DOMMatrix(getComputedStyle(sprite).transform);
        samples.push([m.e, m.f, m.a, m.b, m.c, m.d]);
        requestAnimationFrame(sample);
      }
      sample();
    });
  })));
  await expect(reaction).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await a.page.waitForTimeout(600);
  await a.page.screenshot({ path: test.info().outputPath('midway.png') });
  for (const [index, samples] of (await flights).entries()) {
    expect(samples.length).toBeGreaterThan(2);
    expect(samples.every(([x,y,a,b,c,d]) => Number.isInteger(x) && Number.isInteger(y) &&
      a === 1 && d === 1 && b === 0 && c === 0)).toBe(true);
    expect(Math.min(...samples.map(point => point[1]))).toBeLessThan(-40);
    const [end, height] = samples[samples.length - 1];
    expect(end * (index === 0 ? 1 : -1)).toBeGreaterThan(100);
    expect(height).toBe(0);
  }
  await expect(reaction).toHaveCount(0);
  await expect(a.page.getByRole('button', { name: 'Send wave' })).toBeEnabled();
  for (const viewport of [{ width: 768, height: 800 }, { width: 900, height: 520 }]) {
    await b.page.setViewportSize(viewport);
    await a.page.getByRole('button', { name: 'Send cheer' }).click();
    const star = b.page.locator('.pixel-reaction-cheer');
    await expect(star).toBeVisible();
    await expect.poll(() => star.evaluate(el => el.getBoundingClientRect().left)).toBeLessThan(viewport.width / 2 + 50);
    const tablet = await star.evaluate(el => ({
      top: el.getBoundingClientRect().top,
      panelBottom: document.querySelector('.session-hud-scroll')!.getBoundingClientRect().bottom,
    }));
    await b.page.screenshot({ path: test.info().outputPath(`tablet-cheer-${viewport.height}.png`) });
    expect(tablet.top).toBeGreaterThan(tablet.panelBottom);
    await expect(star).toHaveCount(0);
  }
  await a.page.setViewportSize({ width: 375, height: 667 });
  await b.page.getByRole('button', { name: 'Send wave' }).click();
  const wave = a.page.getByRole('img', { name: 'Reaction Beta sent a wave reaction' });
  await expect(wave).toBeVisible();
  await expect(wave.locator('svg')).toHaveAttribute('width', '20');
  await a.page.screenshot({ path: test.info().outputPath('reaction-wave-phone.png') });
  await a.page.reload();
  await expect(a.page.getByRole('button', { name: 'Take break', exact: true })).toBeVisible();
  await expect(wave).toHaveCount(0);
  await a.page.emulateMedia({ reducedMotion: 'reduce' });
  await a.page.getByRole('button', { name: 'Send cheer' }).click();
  const cheer = a.page.locator('.pixel-reaction-cheer');
  await expect(cheer).toBeVisible();
  expect(await cheer.evaluate(el => getComputedStyle(el).animationName)).toBe('none');
  expect(await cheer.evaluate(el => getComputedStyle(el).transform)).toBe('none');
  await a.page.screenshot({ path: test.info().outputPath('reaction-cheer-reduced-motion.png') });
  await expect(cheer).toHaveCount(0);
  await a.page.getByRole('button', { name: 'Take break', exact: true }).click();
  await expect.poll(() => a.page.title()).toContain(' · Break · ');
  await a.page.setViewportSize({ width: 667, height: 375 });
  await expect(a.page.getByRole('button', { name: 'Send wave' })).toBeEnabled();
  await a.page.getByRole('button', { name: 'Send wave' }).click();
  await expect(a.page.getByRole('img', { name: 'Reaction Alpha sent a wave reaction' })).toBeVisible();
  await a.page.screenshot({ path: test.info().outputPath('reaction-break-landscape.png') });
  await a.page.getByRole('button', { name: 'Leave room' }).click();
  await b.page.getByRole('button', { name: 'Leave room' }).click();
  expect(errors).toEqual([]);
});
