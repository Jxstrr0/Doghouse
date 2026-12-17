// Adapted from Prairie Engine Works (350Chev) src/app/rcard.js (17 Dec 2026)
//
// The well report's share card: the report drawn as a 1080 × 1350 picture
// (a portrait post) the player can send or save. It draws only what the
// report card shows: the well, how it went, the numbers and the kick grades.
// Nothing personal: no save code, no player name, no slot label.
//
// Every colour comes from the CSS variables in src/style.css, read when the
// picture is drawn, so the card matches the game's look.

import { t } from '../data/strings';
import { handOverFile, type FileResult } from '../game/save/safety';
import type { ReportLevel, ReportView } from './report';

export const SHARE_W = 1080;
export const SHARE_H = 1350;
const PAD = 80;

/** A CSS variable from :root, with a fallback for a page without the style sheet. */
function cssVar(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

/** Trims text to fit a width, with an ellipsis (rcard.js phoFit). */
function fit(x: CanvasRenderingContext2D, text: string, max: number): string {
  let s = text;
  while (s.length > 3 && x.measureText(s).width > max) s = `${s.slice(0, -2)}…`;
  return s;
}

/** A rounded rectangle path (CanvasRenderingContext2D.roundRect is too new for some phones). */
function rounded(x: CanvasRenderingContext2D, left: number, top: number, w: number, h: number, r: number): void {
  x.beginPath();
  x.moveTo(left + r, top);
  x.arcTo(left + w, top, left + w, top + h, r);
  x.arcTo(left + w, top + h, left, top + h, r);
  x.arcTo(left, top + h, left, top, r);
  x.arcTo(left, top, left + w, top, r);
  x.closePath();
}

/** Draws the report onto a new 1080 × 1350 canvas. */
export function drawShareCard(view: ReportView): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = SHARE_W;
  c.height = SHARE_H;
  const x = c.getContext('2d');
  if (!x) throw new Error(t('share.failed'));
  const W = SHARE_W;
  const H = SHARE_H;
  const inner = W - PAD * 2;

  const col = {
    sky: cssVar('--sky-top', '#070b12'),
    low: cssVar('--sky-low', '#1a2433'),
    panel: cssVar('--cab-2', '#1c2a3b'),
    line: cssVar('--cab-line', '#2f4157'),
    text: cssVar('--text', '#e8eef5'),
    dim: cssVar('--text-dim', '#9aabbe'),
    derrick: cssVar('--derrick', '#f2c230'),
    sodium: cssVar('--sodium', '#ff9a3c'),
    warn: cssVar('--warn', '#ffb020'),
    danger: cssVar('--danger', '#ff4a3d'),
    warnInk: cssVar('--warn-ink', '#241500'),
    dangerInk: cssVar('--danger-ink', '#2a0503'),
    ground: cssVar('--ground', '#10161e'),
  };
  const font = cssVar('--font', 'system-ui, sans-serif');
  const accent = (level: ReportLevel, normal: string): string =>
    level === 'danger' ? col.danger : level === 'warn' ? col.warn : normal;
  x.textBaseline = 'alphabetic';

  // The night sky, darkest at the top.
  const sky = x.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, col.sky);
  sky.addColorStop(1, col.low);
  x.fillStyle = sky;
  x.fillRect(0, 0, W, H);

  // Kicker and title.
  x.fillStyle = col.dim;
  x.font = `600 34px ${font}`;
  x.fillText(fit(x, view.kicker.toUpperCase(), inner), PAD, 140);
  x.fillStyle = accent(view.level, col.derrick);
  // A long title steps down in size before it is ever cut short.
  let size = 92;
  do {
    x.font = `800 ${size}px ${font}`;
    size -= 4;
  } while (size >= 60 && x.measureText(view.title).width > inner);
  x.fillText(fit(x, view.title, inner), PAD, 238);

  let y = 268;
  if (view.assisted) {
    x.font = `700 30px ${font}`;
    const w = x.measureText(view.assisted).width + 36;
    rounded(x, PAD, y, w, 46, 23);
    x.strokeStyle = col.line;
    x.lineWidth = 2;
    x.stroke();
    x.fillStyle = col.dim;
    x.fillText(view.assisted, PAD + 18, y + 33);
    y += 62;
  } else {
    y += 16;
  }

  // The hero panel: the big number, what it is, and the hours.
  const heroH = 316;
  rounded(x, PAD, y, inner, heroH, 24);
  x.fillStyle = col.panel;
  x.fill();
  x.fillStyle = col.dim;
  x.font = `500 40px ${font}`;
  x.fillText(fit(x, view.hero.label, inner - 72), PAD + 36, y + 68);
  x.fillStyle = accent(view.hero.level, col.text);
  x.font = `800 160px ${font}`;
  x.fillText(fit(x, view.hero.value, inner - 72), PAD + 36, y + 212);
  x.fillStyle = col.dim;
  x.font = `500 40px ${font}`;
  x.fillText(fit(x, view.heroNote, inner - 72), PAD + 36, y + 286);
  y += heroH + 30;

  // Four tiles: depth, rig time, kicks, biggest gain.
  const gap = 30;
  const tileW = (inner - gap) / 2;
  const tileH = 150;
  view.tiles.slice(0, 4).forEach(([label, value], i) => {
    const left = PAD + (i % 2) * (tileW + gap);
    const top = y + Math.floor(i / 2) * (tileH + gap);
    rounded(x, left, top, tileW, tileH, 20);
    x.strokeStyle = col.line;
    x.lineWidth = 2;
    x.stroke();
    x.fillStyle = col.dim;
    x.font = `500 32px ${font}`;
    x.fillText(fit(x, label, tileW - 56), left + 28, top + 52);
    x.fillStyle = col.text;
    x.font = `800 64px ${font}`;
    x.fillText(fit(x, value, tileW - 56), left + 28, top + 122);
  });
  y += tileH * 2 + gap;
  const tilesBottom = y;
  y += 50;

  // The kicks as grade chips, in order; the words carry the grade, the colour backs them up.
  x.font = `800 36px ${font}`;
  let left = PAD;
  for (const k of view.kicks) {
    const w = x.measureText(k.grade).width + 44;
    if (left + w > W - PAD) {
      // Out of room on the one row: say how many more.
      break;
    }
    rounded(x, left, y, w, 60, 30);
    if (k.level === 'ok') {
      x.strokeStyle = col.line;
      x.lineWidth = 2;
      x.stroke();
      x.fillStyle = col.text;
    } else {
      x.fillStyle = k.level === 'danger' ? col.danger : col.warn;
      x.fill();
      x.fillStyle = k.level === 'danger' ? col.dangerInk : col.warnInk;
    }
    x.fillText(k.grade, left + 22, y + 43);
    left += w + 14;
  }
  // A lost well's kick may never have been shut in, so "no kicks" would be wrong there.
  if (view.kicks.length === 0 && view.level !== 'danger') {
    x.fillStyle = col.dim;
    x.font = `500 36px ${font}`;
    x.fillText(t('share.noKicks'), PAD, y + 43);
  }

  // The horizon with the derrick standing on it, under a floodlight glow.
  const horizon = H - 170;
  x.fillStyle = col.ground;
  x.fillRect(0, horizon, W, H - horizon);
  const baseX = W - PAD - 120;
  const glow = x.createRadialGradient(baseX, horizon, 0, baseX, horizon, 320);
  glow.addColorStop(0, col.sodium);
  glow.addColorStop(1, 'transparent');
  x.globalAlpha = 0.18;
  x.fillStyle = glow;
  x.fillRect(baseX - 320, horizon - 320, 640, 640);
  x.globalAlpha = 1;
  drawDerrick(x, baseX, horizon, Math.min(180, horizon - tilesBottom - 40), col.derrick);
  x.strokeStyle = col.line;
  x.lineWidth = 2;
  x.beginPath();
  x.moveTo(0, horizon);
  x.lineTo(W, horizon);
  x.stroke();

  // Footer: the game and the studio.
  x.fillStyle = col.text;
  x.font = `800 34px ${font}`;
  x.fillText(t('share.footer').toUpperCase(), PAD, H - 92);
  x.fillStyle = col.dim;
  x.font = `500 30px ${font}`;
  x.fillText(t('share.site'), PAD, H - 50);
  return c;
}

/** A simple lattice derrick, `h` tall, standing on (cx, ground). */
function drawDerrick(x: CanvasRenderingContext2D, cx: number, ground: number, h: number, colour: string): void {
  const base = h * 0.42;
  const top = h * 0.1;
  const legX = (f: number, side: -1 | 1): number => cx + side * (base / 2 - ((base - top) / 2) * f);
  x.strokeStyle = colour;
  x.lineWidth = 5;
  x.lineCap = 'round';
  x.beginPath();
  for (const side of [-1, 1] as const) {
    x.moveTo(legX(0, side), ground);
    x.lineTo(legX(1, side), ground - h);
  }
  // Girts and braces, five bays.
  const bays = 5;
  for (let i = 0; i <= bays; i++) {
    const f = i / bays;
    x.moveTo(legX(f, -1), ground - h * f);
    x.lineTo(legX(f, 1), ground - h * f);
    if (i < bays) {
      const g = (i + 1) / bays;
      x.moveTo(legX(f, i % 2 ? 1 : -1), ground - h * f);
      x.lineTo(legX(g, i % 2 ? -1 : 1), ground - h * g);
    }
  }
  // The crown block on top.
  x.moveTo(cx - top, ground - h - 10);
  x.lineTo(cx + top, ground - h - 10);
  x.stroke();
}

/** Draws the card and hands it to the player: the share sheet, else a download. */
export async function shareReport(view: ReportView, fileName: string): Promise<FileResult> {
  // The game's own font must be in before the canvas uses it.
  await document.fonts?.ready;
  const canvas = drawShareCard(view);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return 'failed';
  return handOverFile(blob, fileName);
}
