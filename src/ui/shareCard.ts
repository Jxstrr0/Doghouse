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
import { isSupporter } from '../game/supporter';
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

/**
 * Draws the report onto a new 1080 × 1350 canvas. `supporter` adds the
 * Longlight Supporter badge to the chip row (Kelbo, 18 Dec 2026: looks only).
 */
export function drawShareCard(view: ReportView, supporter = false): HTMLCanvasElement {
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
    llPurple: cssVar('--ll-purple', '#7b3fc4'),
    llIvory: cssVar('--ll-ivory', '#faf9f5'),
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

  // A row of small chips: the crew's safety this tour, and Assisted when an
  // assist was on. An incident fills its chip amber or red; the words say it.
  let y = 268;
  x.font = `700 30px ${font}`;
  let chipX = PAD;
  const chip = (text: string, level: ReportLevel): void => {
    const w = Math.min(x.measureText(text).width + 36, W - PAD - chipX);
    if (w < 80) return;
    rounded(x, chipX, y, w, 46, 23);
    if (level === 'ok') {
      x.strokeStyle = col.line;
      x.lineWidth = 2;
      x.stroke();
      x.fillStyle = col.dim;
    } else {
      x.fillStyle = level === 'danger' ? col.danger : col.warn;
      x.fill();
      x.fillStyle = level === 'danger' ? col.dangerInk : col.warnInk;
    }
    x.fillText(fit(x, text, w - 36), chipX + 18, y + 33);
    chipX += w + 14;
  };
  chip(view.safety.chip, view.safety.level);
  if (view.inZone) chip(view.inZone.chip, view.inZone.level);
  if (view.assisted) chip(view.assisted, 'ok');
  if (supporter) {
    // The Supporter badge: Longlight purple with ivory words, the studio's colours.
    const text = t('share.supporter');
    const w = Math.min(x.measureText(text).width + 36, W - PAD - chipX);
    if (w >= 80) {
      rounded(x, chipX, y, w, 46, 23);
      x.fillStyle = col.llPurple;
      x.fill();
      x.fillStyle = col.llIvory;
      x.fillText(fit(x, text, w - 36), chipX + 18, y + 33);
      chipX += w + 14;
    }
  }
  y += 62;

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

  // The drilling curve, when the tour has a log: you against par.
  if (view.curve) {
    drawCurve(x, view.curve, PAD, y, inner, 250, col, font);
    y += 250 + 30;
  }

  // Four tiles: depth, rig time, kicks, biggest gain. One row under a curve, two rows without one.
  const gap = view.curve ? 20 : 30;
  const perRow = view.curve ? 4 : 2;
  const tileW = (inner - gap * (perRow - 1)) / perRow;
  const tileH = view.curve ? 120 : 150;
  const small = view.curve !== null;
  view.tiles.slice(0, 4).forEach(([label, value], i) => {
    const left = PAD + (i % perRow) * (tileW + gap);
    const top = y + Math.floor(i / perRow) * (tileH + gap);
    rounded(x, left, top, tileW, tileH, 20);
    x.strokeStyle = col.line;
    x.lineWidth = 2;
    x.stroke();
    x.fillStyle = col.dim;
    x.font = `500 ${small ? 26 : 32}px ${font}`;
    x.fillText(fit(x, label, tileW - 44), left + 22, top + (small ? 42 : 52));
    x.fillStyle = col.text;
    x.font = `800 ${small ? 46 : 64}px ${font}`;
    x.fillText(fit(x, value, tileW - 44), left + 22, top + (small ? 98 : 122));
  });
  y += Math.ceil(4 / perRow) * (tileH + gap) - gap;
  const tilesBottom = y;
  y += small ? 36 : 50;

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
  const derrickH = Math.min(180, horizon - tilesBottom - 40);
  if (derrickH >= 60) drawDerrick(x, baseX, horizon, derrickH, col.derrick);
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

/** The curve panel: a title, the key, you (solid) and par (dashed), depth growing downward. */
function drawCurve(
  x: CanvasRenderingContext2D,
  curve: NonNullable<ReportView['curve']>,
  left: number,
  top: number,
  w: number,
  h: number,
  col: Record<'panel' | 'line' | 'text' | 'dim' | 'derrick', string>,
  font: string,
): void {
  rounded(x, left, top, w, h, 24);
  x.fillStyle = col.panel;
  x.fill();
  const inset = 30;
  x.fillStyle = col.dim;
  x.font = `600 26px ${font}`;
  x.fillText(curve.title.toUpperCase(), left + inset, top + 44);

  // The key, right-aligned on the title's line.
  x.font = `600 26px ${font}`;
  const parW = x.measureText(curve.parLabel).width;
  const youW = x.measureText(curve.youLabel).width;
  let kx = left + w - inset - parW;
  x.fillText(curve.parLabel, kx, top + 44);
  kx -= 40;
  x.strokeStyle = col.dim;
  x.lineWidth = 3;
  x.setLineDash([8, 7]);
  x.beginPath();
  x.moveTo(kx, top + 35);
  x.lineTo(kx + 30, top + 35);
  x.stroke();
  x.setLineDash([]);
  kx -= 24 + youW;
  x.fillStyle = col.dim;
  x.fillText(curve.youLabel, kx, top + 44);
  kx -= 40;
  x.strokeStyle = col.derrick;
  x.lineWidth = 5;
  x.beginPath();
  x.moveTo(kx, top + 35);
  x.lineTo(kx + 30, top + 35);
  x.stroke();

  // The plot: start depth at the top, TD at the bottom, time across.
  const px = left + inset;
  const py = top + 76;
  const pw = w - inset * 2;
  const ph = h - 76 - 52;
  x.strokeStyle = col.line;
  x.lineWidth = 2;
  x.beginPath();
  x.moveTo(px, py);
  x.lineTo(px, py + ph);
  x.lineTo(px + pw, py + ph);
  x.stroke();
  const line = (pts: [number, number][], colour: string, width: number, dash: number[]): void => {
    x.strokeStyle = colour;
    x.lineWidth = width;
    x.lineJoin = 'round';
    x.setLineDash(dash);
    x.beginPath();
    pts.forEach(([u, v], i) => (i === 0 ? x.moveTo(px + u * pw, py + v * ph) : x.lineTo(px + u * pw, py + v * ph)));
    x.stroke();
    x.setLineDash([]);
  };
  line(curve.par, col.dim, 3, [10, 8]);
  line(curve.you, col.derrick, 6, []);
  x.fillStyle = col.dim;
  x.font = `500 24px ${font}`;
  x.fillText(curve.bottomLabel, px, py + ph + 34);
  const hw = x.measureText(curve.hoursLabel).width;
  x.fillText(curve.hoursLabel, px + pw - hw, py + ph + 34);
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
  const canvas = drawShareCard(view, isSupporter());
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return 'failed';
  return handOverFile(blob, fileName);
}
