// The rig's paints (src/data/rig/materials.json) are read by both the Blender
// bake and the game, so a slip in one breaks both. These checks keep the file
// sound and every name tools/blender/rig.py paints with present.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import materials from '../../src/data/rig/materials.json';

type Spec = { colour: string; kind: string; texture?: string; tile?: number; snow: number };
const root = join(import.meta.dirname, '..', '..');
const specs = materials.materials as Record<string, Spec>;

describe('rig materials', () => {
  it('gives every material a colour, a kind and a snow amount', () => {
    for (const [name, m] of Object.entries(specs)) {
      expect(m.colour, `${name}.colour`).toMatch(/^#[0-9a-f]{6}$/);
      expect(['baked', 'lamp'], `${name}.kind`).toContain(m.kind);
      expect(m.snow, `${name}.snow`).toBeGreaterThanOrEqual(0);
      expect(m.snow, `${name}.snow`).toBeLessThanOrEqual(1);
    }
  });

  it('points textures at files that exist, with a tile size', () => {
    for (const [name, m] of Object.entries(specs)) {
      if (!m.texture) continue;
      expect(existsSync(join(root, 'tools', 'blender', 'textures', `${m.texture}.jpg`)), `${name} texture`).toBe(true);
      expect(m.tile, `${name}.tile`).toBeGreaterThan(0);
    }
  });

  it('has every material the Blender script paints with', () => {
    const script = readFileSync(join(root, 'tools', 'blender', 'rig.py'), 'utf8');
    // Builder calls take the material name as a quoted argument (keyword
    // arguments such as axis="y" and lookups such as p["y"] are left out).
    const used = new Set<string>();
    for (const call of script.matchAll(/\bb\.(?:box|member|cylinder)\(([^\n]*)/g)) {
      for (const m of call[1]!.matchAll(/(?<![=[])"([a-z]+)"/g)) used.add(m[1]!);
    }
    expect(used.size).toBeGreaterThan(5);
    for (const name of used) expect(Object.keys(specs), `rig.py paints with "${name}"`).toContain(name);
  });
});
