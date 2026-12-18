// The Supporter crew kit (Kelbo, 18 Dec 2026): looks only. A Supporter's crew
// wears Longlight-coloured hard hats; nothing else about the figures changes.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import tuning from '../../src/data/tuning/render.json';
import { createCrew } from '../../src/render/crew';

/** Every vertex colour in the crew, as hex, figure by figure. */
function colours(group: THREE.Group): string[][] {
  const out: string[][] = [];
  for (const figure of group.children) {
    const seen = new Set<string>();
    figure.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const c = (o.geometry as THREE.BufferGeometry).getAttribute('color');
      const col = new THREE.Color();
      for (let i = 0; i < c.count; i++) seen.add(`#${col.setRGB(c.getX(i), c.getY(i), c.getZ(i)).getHexString()}`);
    });
    out.push([...seen].sort());
  }
  return out;
}

describe('the Supporter crew kit', () => {
  it('paints the hard hats Longlight colours and back, and nothing else', () => {
    const crew = createCrew();
    const everyday = colours(crew.group);
    crew.setSupporter(true);
    const kit = colours(crew.group);
    kit.forEach((figure, i) => {
      expect(figure).toContain(tuning.crew.colours.supporterHat[i]!.toLowerCase());
      // Only the hat colour changed: the coveralls, stripes, skin and boots stay.
      const lost = everyday[i]!.filter((c) => !figure.includes(c));
      expect(lost).toEqual([tuning.crew.colours.hat[i]!.toLowerCase()]);
    });
    crew.setSupporter(false);
    expect(colours(crew.group)).toEqual(everyday);
    crew.dispose();
  });

  it('keeps the Supporter colours to the studio palette', () => {
    // Longlight's own colours (the site's --ll-* variables).
    const LONGLIGHT = ['#7b3fc4', '#b48ce8', '#d97757', '#faf9f5', '#141413'];
    for (const hex of [...tuning.crew.colours.supporterHat, tuning.supporter.flag, tuning.supporter.stripe]) {
      expect(LONGLIGHT).toContain(hex.toLowerCase());
    }
  });
});
