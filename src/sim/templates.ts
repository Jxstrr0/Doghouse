// Well templates (plan v2, Well content pipeline): each region holds about
// eight hand-made templates, and a seed varies each one so no two wells
// match. generateWell turns a template and a seed into an ordinary well
// (WellSpec) the tour runs on; the save keeps that generated well, so a
// later change to a template never changes a well in progress.
//
// What a seed varies, within the template's `vary` block:
//   - every depth scales by one factor (1 ± depthPct), so the well keeps its
//     shape: shoe, layers, TD and the flagged transition zone together;
//   - each inner layer boundary moves a little more (± boundaryFt);
//   - each layer's forecast pore and fracture pressure (± ppg);
//   - the month (from `months`), the day, and the lease location;
//   - a sour or hard layer's value, from its (low, high) range.
// Casing points are written as "above layer n" and land casingClearFt
// above that layer's top, wherever the seed put it.
//
// Pure: no DOM, no clock, no Math.random. The draws come from their own
// stream (`<template>:<seed>:template`), apart from the tour's streams.

import tuning from '../data/tuning/wells.json';
import esker01 from '../data/templates/esker/esker-01.json';
import esker02 from '../data/templates/esker/esker-02.json';
import esker03 from '../data/templates/esker/esker-03.json';
import esker04 from '../data/templates/esker/esker-04.json';
import esker05 from '../data/templates/esker/esker-05.json';
import esker06 from '../data/templates/esker/esker-06.json';
import esker07 from '../data/templates/esker/esker-07.json';
import esker08 from '../data/templates/esker/esker-08.json';
import coldspring01 from '../data/templates/coldspring/coldspring-01.json';
import coldspring02 from '../data/templates/coldspring/coldspring-02.json';
import coldspring03 from '../data/templates/coldspring/coldspring-03.json';
import coldspring04 from '../data/templates/coldspring/coldspring-04.json';
import coldspring05 from '../data/templates/coldspring/coldspring-05.json';
import coldspring06 from '../data/templates/coldspring/coldspring-06.json';
import coldspring07 from '../data/templates/coldspring/coldspring-07.json';
import coldspring08 from '../data/templates/coldspring/coldspring-08.json';
import type { WellLayer, WellSpec } from './data';
import { Rng } from './rng';

/**
 * A template's layer: a well layer, except that a sour or hard layer gives
 * a range (low, high) that each seed draws its value from.
 */
export interface TemplateLayer extends Omit<WellLayer, 'sour' | 'hard'> {
  sour?: [number, number];
  hard?: [number, number];
}

export interface WellTemplate extends Omit<WellSpec, 'casingPoints' | 'start' | 'template' | 'lease' | 'layers'> {
  layers: TemplateLayer[];
  /** What the well is like and why, for whoever tunes it. */
  about: string;
  /** Casing goes casingClearFt above the top of each of these layers (indices into `layers`). */
  casingAboveLayer: number[];
  vary: {
    /** All depths scale by one factor from 1 - depthPct to 1 + depthPct. */
    depthPct: number;
    /** Each inner layer boundary moves up to this much more, ft. */
    boundaryFt: number;
    /** Each layer's forecast pore and fracture pressure moves up to this much, ppg. */
    ppg: number;
    /** The months the well may start in. */
    months: number[];
  };
  start: { minute: number };
  /** What the career needs before the job board offers this well. */
  needs: { reputation: number };
}

/** Every template, by region. */
export const TEMPLATES: Record<string, readonly WellTemplate[]> = {
  esker: [esker01, esker02, esker03, esker04, esker05, esker06, esker07, esker08] as WellTemplate[],
  coldspring: [
    coldspring01,
    coldspring02,
    coldspring03,
    coldspring04,
    coldspring05,
    coldspring06,
    coldspring07,
    coldspring08,
  ] as WellTemplate[],
};

/** One template by id. */
export function templateById(id: string): WellTemplate | undefined {
  for (const list of Object.values(TEMPLATES)) {
    const found = list.find((t) => t.id === id);
    if (found) return found;
  }
  return undefined;
}

const round = (x: number, step: number): number => Math.round(x / step) * step;
const pad2 = (n: number): string => String(n).padStart(2, '0');

/** A well from a template and a seed. The same pair always gives the same well. */
export function generateWell(template: WellTemplate, seed: string): WellSpec {
  const t = tuning.generate;
  const v = template.vary;
  const rng = Rng.fromSeed(`${template.id}:${seed}:template`);
  const scale = 1 + rng.range(-v.depthPct, v.depthPct);
  const at = (ft: number): number => round(ft * scale, t.depthStepFt);

  // Layer boundaries: scaled, then nudged, never closer than minLayerFt.
  const src = template.layers;
  const tops: number[] = [0];
  for (let i = 1; i < src.length; i++) {
    const nudged = at((src[i] as TemplateLayer).topFt) + round(rng.range(-v.boundaryFt, v.boundaryFt), t.depthStepFt);
    const nextScaled = i + 1 < src.length ? at((src[i + 1] as TemplateLayer).topFt) : at((src[i] as TemplateLayer).baseFt);
    const lo = (tops[i - 1] as number) + t.minLayerFt;
    const hi = nextScaled - t.minLayerFt;
    tops.push(Math.min(hi, Math.max(lo, nudged)));
  }
  const lastBase = at((src[src.length - 1] as TemplateLayer).baseFt);
  const layers: WellLayer[] = src.map((layer, i) => {
    const { sour: _sour, hard: _hard, ...plain } = layer;
    const out: WellLayer = {
      ...plain,
      topFt: tops[i] as number,
      baseFt: i + 1 < src.length ? (tops[i + 1] as number) : lastBase,
      porePpg: round(layer.porePpg + rng.range(-v.ppg, v.ppg), 0.01),
      fracPpg: round(layer.fracPpg + rng.range(-v.ppg, v.ppg), 0.01),
    };
    return out;
  });

  const month = rng.pick(v.months);
  const day = rng.int(1, 28);
  const lease = `${pad2(rng.int(1, 16))}-${pad2(rng.int(1, 36))}`;
  // Sour and hard layers (Coldspring): drawn last, so templates without them
  // keep the wells they always made.
  src.forEach((layer, i) => {
    const out = layers[i] as WellLayer;
    if (layer.sour) out.sour = round(rng.range(layer.sour[0], layer.sour[1]), 0.05);
    if (layer.hard) out.hard = round(rng.range(layer.hard[0], layer.hard[1]), 0.05);
  });
  const shoeFt = at(template.shoeFt);
  const casingPoints = template.casingAboveLayer.map((i) =>
    round((layers[i] as WellLayer).topFt - t.casingClearFt, t.depthStepFt),
  );
  const { about: _about, casingAboveLayer: _above, vary: _vary, needs: _needs, ...spec } = template;
  return {
    ...spec,
    id: `${template.id}~${seed}`,
    template: template.id,
    lease,
    tdFt: at(template.tdFt),
    shoeFt,
    startDepthFt: shoeFt,
    casingPoints,
    ...(template.possibleTransition
      ? { possibleTransition: { topFt: at(template.possibleTransition.topFt), baseFt: at(template.possibleTransition.baseFt) } }
      : {}),
    start: { month, day, minute: template.start.minute },
    layers,
  };
}
