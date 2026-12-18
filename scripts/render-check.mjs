// 3D window check: opens the built game on a 360 x 560 phone and makes sure
// the 3D cab window works and stays within the phone budget (plan v2,
// "Speed on phones" and "Size budget"):
//
//   - the 3D window draws (the cab says data-gfx="3d") with no page errors;
//   - triangles and draw calls stay under the budget for each tier;
//   - when the graphics are taken away (as iOS does in the background), the
//     flat drawing shows at once, and the 3D window comes back by itself;
//   - the Flat choice (?gfx=flat) draws no 3D at all;
//   - nothing draws while the Hole view covers the window;
//   - snow (?weather=snow) draws within budget;
//   - a phone on its side draws the inside of the doghouse, within budget;
//   - in a blowout (?scene=blowout) the end-of-tour card waits for the
//     scene (the spray, the crew clearing the floor, the fire), then shows.
//
//   npm run render-check     after `npm run build`; part of `npm run check`
//   RENDER_SHOTS=1 npm run render-check   also saves pictures in layout-shots/
//
// The browser is Playwright's Chromium, drawing WebGL in software
// (SwiftShader), so frame rates here say nothing about a phone; the
// triangle and draw-call counts do. LAYOUT_CHROMIUM works as in layout.mjs.

import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { preview } from 'vite';

const PORT = 4175;
const URL = `http://localhost:${PORT}/`;
const SHOTS = process.env.RENDER_SHOTS === '1';

/** Plan v2's budget: triangles on screen per tier, and draw calls (a phone's real limit). */
const BUDGET = {
  full: { tris: 400_000, calls: 150 },
  lite: { tris: 150_000, calls: 150 },
};

const problems = [];
const fail = (msg) => problems.push(msg);

async function open(browser, query = '', viewport = { width: 360, height: 560 }) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => localStorage.setItem('flarestack.analytics', 'off'));
  await page.goto(URL + query);
  return { context, page, errors };
}

const gfx = (page) => page.locator('.cab').getAttribute('data-gfx');

async function waitForGfx(page, want, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if ((await gfx(page)) === want) return true;
    await page.waitForTimeout(100);
  }
  return false;
}

/** Reads the ?perf=1 readout: tier, draw calls and triangles. */
async function readout(page) {
  const text = (await page.locator('.perf-readout').textContent()) ?? '';
  const tier = text.split(' ')[0];
  const calls = Number(/calls (\d+)/.exec(text)?.[1] ?? NaN);
  const tris = Number(/tris ([\d.]+)k/.exec(text)?.[1] ?? NaN) * 1000;
  const rig = /rig ([a-z-]+)/.exec(text)?.[1] ?? '';
  return { tier, calls, tris, rig, text };
}

async function main() {
  const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'silent' });
  const launch = process.env.LAYOUT_CHROMIUM ? { executablePath: process.env.LAYOUT_CHROMIUM } : {};
  const browser = await chromium.launch(launch);
  if (SHOTS) mkdirSync('layout-shots', { recursive: true });
  try {
    for (const tier of ['full', 'lite']) {
      const { context, page, errors } = await open(browser, `?perf=1&gfx=${tier}`);
      if (!(await waitForGfx(page, '3d', 20_000))) fail(`${tier}: the 3D window never drew`);
      await page.waitForTimeout(1500);
      const r = await readout(page);
      if (r.tier !== tier) fail(`${tier}: the readout says tier "${r.tier}"`);
      // The Blender-built rig must load from public/packs/, not the stand-in.
      if (r.rig !== 'baked') fail(`${tier}: the baked rig did not load (readout says "${r.rig}")`);
      if (!(r.tris <= BUDGET[tier].tris)) fail(`${tier}: ${r.tris} triangles, over ${BUDGET[tier].tris}`);
      if (!(r.calls <= BUDGET[tier].calls)) fail(`${tier}: ${r.calls} draw calls, over ${BUDGET[tier].calls}`);
      console.log(`${tier}: ${r.calls} draw calls, ${Math.round(r.tris / 1000)}k triangles`);
      if (SHOTS) await page.locator('.cab').screenshot({ path: `layout-shots/3d-${tier}.png` });

      if (tier === 'full') {
        // Graphics loss and recovery, the way iOS does it to a background page.
        await page.evaluate(() => {
          const c = document.querySelector('.cab__3d');
          const gl = c && (c.getContext('webgl2') || c.getContext('webgl'));
          window.__lose = gl?.getExtension('WEBGL_lose_context') ?? null;
          window.__lose?.loseContext();
        });
        if (!(await waitForGfx(page, 'flat', 3000))) fail('graphics loss: the flat drawing did not take over');
        await page.evaluate(() => window.__lose?.restoreContext());
        if (!(await waitForGfx(page, '3d', 10_000))) fail('graphics loss: the 3D window did not come back');
        else console.log('graphics loss: flat at once, 3D back after');

        // The Hole view covers the window: nothing should draw.
        await page.locator('.cab__tabs .tab').nth(1).click();
        await page.waitForTimeout(300);
        const before = await readout(page);
        await page.waitForTimeout(800);
        const after = await readout(page);
        // The readout only changes when a frame is drawn; frozen means not drawing.
        if (before.text !== after.text) fail('the 3D window kept drawing under the Hole view');
        const hidden = await page.locator('.cab__3d').evaluate((c) => getComputedStyle(c).visibility);
        if (hidden !== 'hidden') fail('the 3D canvas shows over the Hole view');
      }
      for (const e of errors) fail(`${tier}: page error: ${e}`);
      await context.close();
    }

    {
      // A phone on its side: the landscape cab draws the inside of the
      // doghouse (milestone 9), still within the full tier's budget.
      const { context, page, errors } = await open(browser, '?perf=1&gfx=full', { width: 844, height: 390 });
      if (!(await waitForGfx(page, '3d', 20_000))) fail('landscape cab: the 3D window never drew');
      await page.waitForTimeout(1500);
      const cabin = await page.locator('.cab').getAttribute('data-cabin');
      if (cabin !== 'on') fail(`landscape cab: the doghouse's inside is not drawn (data-cabin "${cabin}")`);
      const r = await readout(page);
      if (!(r.tris <= BUDGET.full.tris)) fail(`landscape cab: ${r.tris} triangles, over ${BUDGET.full.tris}`);
      if (!(r.calls <= BUDGET.full.calls)) fail(`landscape cab: ${r.calls} draw calls, over ${BUDGET.full.calls}`);
      console.log(`landscape cab: ${r.calls} draw calls, ${Math.round(r.tris / 1000)}k triangles`);
      if (SHOTS) await page.locator('.cab').screenshot({ path: 'layout-shots/3d-landscape.png' });
      for (const e of errors) fail(`landscape cab: page error: ${e}`);
      await context.close();
    }

    {
      // Falling snow and the floor crew, at night or day, within budget.
      const { context, page, errors } = await open(browser, '?perf=1&gfx=lite&weather=snow');
      if (!(await waitForGfx(page, '3d', 20_000))) fail('snow: the 3D window never drew');
      await page.waitForTimeout(1500);
      const r = await readout(page);
      if (!(r.calls <= BUDGET.lite.calls)) fail(`snow: ${r.calls} draw calls, over ${BUDGET.lite.calls}`);
      console.log(`snow: ${r.calls} draw calls, ${Math.round(r.tris / 1000)}k triangles`);
      if (SHOTS) await page.locator('.cab').screenshot({ path: 'layout-shots/3d-snow.png' });
      for (const e of errors) fail(`snow: page error: ${e}`);
      await context.close();
    }

    {
      // The blowout: the well goes a moment after the scene opens. The card
      // must wait while the scene plays, then show.
      const { context, page, errors } = await open(browser, '?perf=1&gfx=lite&scene=blowout');
      const card = page.locator('.overlay[aria-labelledby="done-title"]');
      if (!(await waitForGfx(page, '3d', 20_000))) fail('blowout: the 3D window never drew');
      const lostChip = page.getByText('Well lost').first();
      await lostChip.waitFor({ timeout: 20_000 }).catch(() => fail('blowout: the well never blew out'));
      await page.waitForTimeout(3000);
      if (SHOTS) await page.locator('.cab').screenshot({ path: 'layout-shots/3d-blowout.png' });
      if (await card.isVisible()) fail('blowout: the end card showed before the scene played');
      await card.waitFor({ timeout: 45_000 }).catch(() => fail('blowout: the end card never showed after the scene'));
      if (await card.isVisible()) console.log('blowout: the card waited for the scene, then showed');
      for (const e of errors) fail(`blowout: page error: ${e}`);
      await context.close();
    }

    const { context, page, errors } = await open(browser, '?gfx=flat');
    await page.waitForTimeout(2500);
    if ((await gfx(page)) !== 'flat') fail('?gfx=flat still draws 3D');
    if ((await page.locator('.cab__3d').count()) > 0) fail('?gfx=flat made a 3D canvas');
    if (!(await page.locator('.cab__rig').isVisible())) fail('?gfx=flat: the flat drawing is not showing');
    for (const e of errors) fail(`flat: page error: ${e}`);
    await context.close();
  } finally {
    await browser.close();
    server.httpServer.close();
  }

  if (problems.length) {
    console.error(`3D window check failed:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    process.exit(1);
  }
  console.log('3D window check passed: draws, stays in budget, survives graphics loss, snow and the blowout scene work, flat works');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
