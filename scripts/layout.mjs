// Layout check: opens every screen on a 360 x 560 phone, at normal text and at
// 200% text, and fails if any label is clipped (plan v2, "Automated checks").
// The landscape cab (milestone 9) is checked the same way on a phone on its
// side with the browser's bars showing (740 x 300) and on a computer
// (1280 x 720). At normal text it must fit both with no scrolling; with big
// text a phone on its side drops back to the portrait panel, which scrolls.
//
//   npm run layout          after `npm run build`; part of `npm run check`
//   LAYOUT_SHOTS=1 npm run layout   also saves a picture of each screen in
//                                   layout-shots/ (not committed)
//   LAYOUT_ONLY=computer npm run layout   checks one of the VIEWPORTS only
//   LAYOUT_SCENE=lateral npm run layout   checks only the scenes whose name holds that word
//
// "200% text" is the browser's own text size setting doubled (16 px to 32 px),
// the same knob as the text size in Chrome's settings. Our CSS sizes text in
// rem, so everything written follows it.
//
// What counts as clipped:
//   - text cut off by a box that hides its overflow (including "..." endings;
//     a list that scrolls down may cut its last line, since you can scroll),
//   - text running off the side of the screen, or the page scrolling sideways,
//   - two pieces of text drawn on top of each other.
// At normal text the cab screen must also fit 360 x 560 with no scrolling.
// At big text the page may scroll down, but nothing may be cut off or overlap
// (Kelbo, 17 Dec 2026). 150% text is checked too, where the big-text layout
// in style.css takes over.
//
// To check a new screen, add a scene to SCENES below: a name and the taps
// that open it. Mark purely decorative text that is meant to sit under other
// text with data-layout-skip.
//
// The browser: Playwright's Chromium. CI installs it with
// `npx playwright install --with-deps chromium`. On a computer that already has
// a Chromium somewhere else, point LAYOUT_CHROMIUM at it.

import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { preview } from 'vite';

/**
 * The screens to check on. `skip` names scenes that don't apply there (the
 * landscape cab shows every lamp at once, so there is no second lamp page).
 * `landscape` marks the cab's sizes: there the guided tour opens with the
 * toolpush's brake moment, which is tapped away before each scene except the
 * guide card's own (that scene checks the brake moment's card instead).
 */
const VIEWPORTS = [
  { name: 'phone', width: 360, height: 560 },
  { name: 'phone on its side', width: 740, height: 300, landscape: true, skip: ['lamps, page 2'] },
  { name: 'computer', width: 1280, height: 720, landscape: true, skip: ['lamps, page 2'] },
  // The computer cab with a mouse, so the key hints show (src/ui/layout.ts
  // DESK_QUERY). Only at normal text: with bigger text the window is too small
  // in lines for the computer cab, and the plain landscape cab above is checked.
  {
    name: 'computer with a mouse',
    width: 1280,
    height: 720,
    landscape: true,
    mouse: true,
    scales: [1],
    only: ['cab, rig view', 'cab, rig view, metric', 'mid-kill', 'mid-kill, metric', 'section gauges, metric', 'kill sheet open'],
  },
];
const PORT = 4174;
const URL = `http://localhost:${PORT}/`;
const SHOTS = process.env.LAYOUT_SHOTS === '1';

/**
 * Text sizes to try: 1 is the browser default (16 px), 1.5 is where the
 * big-text layout takes over, 2 is 200% text. A size that isn't `strict`
 * only reports its problems (for trying out a new size before it counts).
 */
const TEXT_SIZES = [
  { scale: 1, strict: true },
  { scale: 1.5, strict: true },
  { scale: 2, strict: true },
];

/**
 * Every screen worth checking. `open` gets the Playwright page with a fresh
 * tour loaded and does the taps that bring the screen up. `root` limits the
 * check to the part of the page that is on top (an open card covers the rest).
 * `layer` names a pop-up that is meant to sit over the screen: its text is not
 * compared with the text it covers. `units` picks the units switch first;
 * `well` starts the tour on that well (any but the guided one opens the plan screen).
 * `query` adds to the address: `?scene=` opens a set moment of the guided
 * tour (src/game/scenes.ts), for screens that take minutes of play to reach.
 */
const SCENES = [
  { name: 'cab, rig view', open: async () => {} },
  { name: 'cab, rig view, metric', units: 'metric', open: async () => {} },
  { name: 'cab, hole view', open: async (page) => page.click('.tab >> nth=1') },
  { name: 'cab, hole view, metric', units: 'metric', open: async (page) => page.click('.tab >> nth=1') },
  { name: 'cab, kill tab', open: async (page) => page.click('.tab >> nth=2') },
  // A fresh profile starts on the guided first tour; the toolpush stops the
  // clock at the first connection, a few seconds in.
  { name: 'guide card', open: async (page) => page.waitForSelector('.guide:not([hidden])', { timeout: 20000 }) },
  {
    name: 'guide card, metric',
    units: 'metric',
    open: async (page) => page.waitForSelector('.guide:not([hidden])', { timeout: 20000 }),
  },
  { name: 'mid-kill', query: '?scene=kill', open: async () => {} },
  { name: 'mid-kill, metric', query: '?scene=kill', units: 'metric', open: async () => {} },
  {
    name: 'kill sheet open',
    query: '?scene=killSheet',
    layer: '.kill-sheet',
    open: async (page) => page.click('.cab__killview'),
  },
  {
    name: 'senior kill sheet open',
    query: '?scene=seniorSheet',
    layer: '.kill-sheet',
    open: async (page) => page.click('.cab__killview'),
  },
  {
    // Every line wrong: the longest the player's working gets (each mark carries its formula).
    name: 'senior kill sheet, marked, metric',
    query: '?scene=seniorSheet',
    units: 'metric',
    layer: '.kill-sheet',
    open: async (page) => {
      await page.click('.cab__killview');
      for (const line of ['kmw', 'icp', 'fcp', 'toBit']) await page.fill(`#kill-form-${line}`, '1');
      await page.click('.kill-form__check');
    },
  },
  { name: 'end of well', query: '?scene=done', root: '.overlay:not(.overlay--cover)', open: async () => {} },
  { name: 'incident card', query: '?scene=incident', root: '[role="alertdialog"]', open: async () => {} },
  { name: 'stuck pipe', query: '?scene=stuck', open: async () => {} },
  {
    // The career screen with a fresh career's job board, from the pause card.
    name: 'career screen',
    root: '.career',
    open: async (page) => {
      await page.click('.icon-button');
      await page.click('.overlay--cover button:has-text("Career")');
      await page.click('.career button:has-text("Start a career")');
    },
  },
  { name: 'gauges, page 2', open: async (page) => gaugePage(page, 1) },
  { name: 'gauges, page 3', open: async (page) => gaugePage(page, 2) },
  // The section page shows only on a directional well (a Fireweed horizontal, mid-slide).
  { name: 'section gauges, sliding', query: '?scene=lateral', open: async (page) => gaugePage(page, 3) },
  { name: 'section gauges, metric', query: '?scene=lateral', units: 'metric', open: async (page) => gaugePage(page, 3) },
  { name: 'lateral, hole view', query: '?scene=lateral', open: async (page) => page.click('.tab >> nth=1') },
  // Grey Banks: the plan screen's sea lines, and the cab waiting on weather at a casing point.
  { name: 'offshore plan', query: '?scene=seaPlan', root: '.plan', open: async () => {} },
  { name: 'offshore plan, metric', query: '?scene=seaPlan', units: 'metric', root: '.plan', open: async () => {} },
  { name: 'weather wait', query: '?scene=weather', open: async () => {} },
  {
    name: 'lamps, page 2',
    open: async (page) => {
      await page.$eval('.lamps', (lamps) => lamps.scrollTo({ left: lamps.scrollWidth, behavior: 'instant' }));
    },
  },
  { name: 'radio log open', layer: '.radio-log', open: async (page) => page.click('.radio') },
  { name: 'pause card', root: '.overlay--cover:not([hidden])', open: async (page) => page.click('.icon-button') },
  // The plan screen opens a new tour on any well but the guided one.
  { name: 'plan screen', well: 'practice', root: '.plan', open: async () => {} },
  { name: 'plan screen, metric', well: 'practice', units: 'metric', root: '.plan', open: async () => {} },
  {
    name: 'plan screen, no casing',
    well: 'practice',
    root: '.plan',
    open: async (page) => page.locator('.plan button', { hasText: 'No casing' }).click(),
  },
];

async function gaugePage(page, index) {
  await page.$eval(
    '.gauges__pager',
    (pager, i) => pager.scrollTo({ left: i * pager.clientWidth, behavior: 'instant' }),
    index,
  );
}

/**
 * Runs inside the page: finds every piece of visible text under `rootSelector`
 * and returns the problems as plain strings.
 */
function findProblems({ rootSelector, layerSelector, mustFit }) {
  const problems = [];
  const root = document.querySelector(rootSelector);
  if (!root) return [`nothing matches ${rootSelector}`];
  const layer = layerSelector ? document.querySelector(layerSelector) : null;
  if (layerSelector && !layer) return [`nothing matches ${layerSelector}`];
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;

  const name = (node) => {
    const id = node.id ? `#${node.id}` : '';
    const cls = typeof node.className === 'string' && node.className ? `.${node.className.trim().split(/\s+/)[0]}` : '';
    return `${node.tagName.toLowerCase()}${id}${cls}`;
  };
  const shown = (node) => {
    for (let n = node; n && n !== document.documentElement; n = n.parentElement) {
      if (n.hasAttribute('data-layout-skip') || n.hidden) return false;
      const s = getComputedStyle(n);
      if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return false;
      if (s.clipPath && s.clipPath !== 'none') return false; // screen-reader-only text
    }
    return true;
  };
  const hidesOverflow = (s) => s.overflowX !== 'visible' || s.overflowY !== 'visible';
  const scrolls = (s) => /auto|scroll/.test(s.overflowX) || /auto|scroll/.test(s.overflowY);
  const inside = (r, box) => r.left >= box.left - 1 && r.right <= box.right + 1 && r.top >= box.top - 1 && r.bottom <= box.bottom + 1;
  const outside = (r, box) => r.right <= box.left || r.left >= box.right || r.bottom <= box.top || r.top >= box.bottom;

  // Every element that holds text of its own, with one box per line of text.
  const texts = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent.trim()) continue;
    const owner = node.parentElement;
    if (!owner || !shown(owner)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    // A line's box is its line height: with tight line spacing the font's
    // own box pokes a little above and below it, which is not clipping.
    const ownStyle = getComputedStyle(owner);
    const fontPx = parseFloat(ownStyle.fontSize);
    const linePx = ownStyle.lineHeight === 'normal' ? fontPx * 1.2 : parseFloat(ownStyle.lineHeight);
    const lines = [...range.getClientRects()]
      .filter((r) => r.width > 0.5 && r.height > 0.5)
      .map((r) => {
        const trim = Math.max(0, (r.height - linePx) / 2);
        return { left: r.left, right: r.right, top: r.top + trim, bottom: r.bottom - trim };
      });
    if (lines.length) texts.push({ owner, lines, text: node.textContent.trim().slice(0, 40) });
  }

  const onScreen = [];
  for (const item of texts) {
    const { owner, lines, text } = item;
    const where = `"${text}" (${name(owner)})`;
    let offPage = false; // on a pager page that is scrolled out of view: fine
    let clipped = false;

    // "..." endings and other text cut short inside its own box.
    const own = getComputedStyle(owner);
    if (hidesOverflow(own) && !scrolls(own)) {
      if (owner.scrollWidth > owner.clientWidth + 1 || owner.scrollHeight > owner.clientHeight + 1) {
        const size = `${owner.scrollWidth}x${owner.scrollHeight} in ${owner.clientWidth}x${owner.clientHeight} px`;
        problems.push(`${where} is cut off by its own box (${size})`);
        clipped = true;
      }
    }

    // Boxes further up that hide what spills out of them.
    for (let n = owner; n && n !== document.body && !clipped && !offPage; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (!hidesOverflow(s)) continue;
      const box = n.getBoundingClientRect();
      for (const line of lines) {
        if (inside(line, box)) continue;
        const scrollsDown = /auto|scroll/.test(s.overflowY) && n.scrollHeight > n.clientHeight;
        const sideways = lines.some((l) => l.left < box.left - 1 || l.right > box.right + 1);
        if (scrolls(s) && lines.every((l) => outside(l, box))) {
          offPage = true; // the whole piece is out of view on a scroller: you can swipe to it
        } else if (scrollsDown && !sideways) {
          offPage = true; // part way down a list that scrolls: scroll to read the rest
        } else if (n !== owner || !scrolls(s)) {
          problems.push(`${where} is cut off by ${name(n)}`);
          clipped = true;
        }
        break;
      }
    }
    if (offPage || clipped) continue;

    // The edges of the screen.
    if (lines.some((l) => l.left < -1 || l.right > vw + 1)) {
      problems.push(`${where} runs off the side of the screen`);
      continue;
    }
    if (mustFit && lines.some((l) => l.bottom > vh + 1)) {
      problems.push(`${where} is below the bottom of the screen`);
      continue;
    }
    onScreen.push(item);
  }

  // Text drawn over other text (owners nested in each other don't count).
  for (let i = 0; i < onScreen.length; i++) {
    for (let j = i + 1; j < onScreen.length; j++) {
      const a = onScreen[i];
      const b = onScreen[j];
      if (a.owner === b.owner || a.owner.contains(b.owner) || b.owner.contains(a.owner)) continue;
      if (layer && layer.contains(a.owner) !== layer.contains(b.owner)) continue; // a pop-up over the screen
      const hit = a.lines.some((la) =>
        b.lines.some((lb) => {
          const w = Math.min(la.right, lb.right) - Math.max(la.left, lb.left);
          const h = Math.min(la.bottom, lb.bottom) - Math.max(la.top, lb.top);
          return w > 2 && h > 2;
        }),
      );
      if (hit) problems.push(`"${a.text}" (${name(a.owner)}) overlaps "${b.text}" (${name(b.owner)})`);
    }
  }

  // Sideways scrolling, and at normal text, any scrolling at all.
  const doc = document.documentElement;
  if (doc.scrollWidth > vw + 1) problems.push(`the page scrolls sideways (${doc.scrollWidth} px wide)`);
  if (mustFit && doc.scrollHeight > vh + 1) problems.push(`the page scrolls down (${doc.scrollHeight} px tall)`);
  return problems;
}

async function main() {
  const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'silent' });
  const launch = process.env.LAYOUT_CHROMIUM ? { executablePath: process.env.LAYOUT_CHROMIUM } : {};
  const browser = await chromium.launch(launch);
  if (SHOTS) mkdirSync('layout-shots', { recursive: true });
  let failures = 0;
  let reported = 0;
  try {
    const only = process.env.LAYOUT_ONLY;
    for (const viewport of VIEWPORTS.filter((v) => !only || v.name === only)) for (const { scale, strict } of TEXT_SIZES) {
      if (viewport.scales && !viewport.scales.includes(scale)) continue;
      for (const scene of SCENES) {
        if (viewport.skip?.includes(scene.name)) continue;
        if (viewport.only && !viewport.only.includes(scene.name)) continue;
        // LAYOUT_SCENE=section checks only the scenes whose name holds that word.
        if (process.env.LAYOUT_SCENE && !scene.name.includes(process.env.LAYOUT_SCENE)) continue;
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
          deviceScaleFactor: SHOTS ? 2 : 1,
          hasTouch: !viewport.mouse,
          isMobile: !viewport.mouse,
          reducedMotion: 'reduce',
        });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        // The browser's default text size: 16 px, or 32 px for 200% text.
        const cdp = await context.newCDPSession(page);
        await cdp.send('Page.setFontSizes', { fontSizes: { standard: Math.round(16 * scale), fixed: Math.round(13 * scale) } });
        // Each scene gets a new, empty browser profile, so a fresh tour loads.
        // Play counts off, and the chosen units.
        await page.addInitScript((settings) => {
          localStorage.setItem('flarestack.analytics', 'off');
          if (Object.keys(settings).length) localStorage.setItem('flarestack.settings.v1', JSON.stringify(settings));
        }, { ...(scene.units ? { units: scene.units } : {}), ...(scene.well ? { well: scene.well } : {}) });
        await page.goto(URL + (scene.query ?? ''));
        await page.waitForSelector('.screen');
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(400); // a few frames, so every readout has its words
        if (viewport.landscape && !scene.name.startsWith('guide card')) {
          const brakeMoment = page.locator('.guide:not([hidden])');
          if (await brakeMoment.count()) await brakeMoment.click();
        }
        await scene.open(page);
        await page.waitForTimeout(250);
        const problems = await page.evaluate(findProblems, {
          rootSelector: scene.root ?? '.screen',
          layerSelector: scene.layer ?? null,
          mustFit: scale === 1 && !scene.root,
        });
        problems.push(...errors.map((e) => `page error: ${e}`));
        const label = `${viewport.name}: ${scene.name}, ${scale * 100}% text`;
        if (SHOTS) {
          const file = `layout-shots/${label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`;
          await page.screenshot({ path: file, fullPage: true });
        }
        if (problems.length && !strict) {
          reported += problems.length;
          console.log(`! ${label} (report only)`);
          for (const p of [...new Set(problems)]) console.log(`    ${p}`);
        } else if (problems.length) {
          failures += problems.length;
          console.log(`✗ ${label}`);
          for (const p of [...new Set(problems)]) console.log(`    ${p}`);
        } else {
          console.log(`✓ ${label}`);
        }
        await context.close();
      }
    }
  } finally {
    await browser.close();
    server.httpServer.close();
  }
  if (failures) {
    console.log(`\nLayout check failed: ${failures} problem(s). Set LAYOUT_SHOTS=1 to save pictures.`);
    process.exit(1);
  }
  const note = reported ? ` (${reported} report-only problem(s) at sizes not checked strictly yet)` : '';
  const sizes = [...new Set(VIEWPORTS.map((v) => `${v.width} x ${v.height}`))].join(', ');
  console.log(`\nLayout check passed: nothing clipped at ${sizes}, at 100%, 150% and 200% text${note}.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
