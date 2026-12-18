// The inside of the doghouse, around the driller's chair (milestone 9): the
// front glass in its frame, the roof window over it (look up and the derrick
// is there), the annunciator lamps along the top of the glass, the console
// under the sill with its screens, the brake handle under the left hand, the
// rotary joystick under the right, and the radio handset on the left post,
// which lights while someone talks.
//
// It shows in the landscape cab only (src/ui/layout.ts); the portrait window
// keeps its plain frame bars. Everything here is code-built and cheap: one
// merged mesh for the steel, one for the screens, twelve lamps in one
// instanced mesh, and the two levers and the handset. Presentation only:
// the handles mirror the controls, they never send anything to the sim.
//
// Lengths in metres, in the seat's own frame: the driller's eyes at the
// origin, -z straight ahead (toward the well), +y up, +x to the right.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import tuning from '../data/tuning/render.json';

const T = tuning.cabin;
const DEG = Math.PI / 180;

export type CabinLamp = 'off' | 'on' | 'warn' | 'danger';

/** What the cab's controls show this frame. */
export interface CabinInput {
  /** Brake handle lift, 0 (set) to 1 (fully off); with the fader in charge, the WOB fader's position. */
  brake: number;
  /** Rotary joystick, 0 (stopped) to 1 (full speed). */
  rotary: number;
  /** The twelve lamps, in the panel's order. */
  lamps: readonly CabinLamp[];
  /** True while a call is on the radio. */
  talking: boolean;
}

export interface Cabin {
  /** Add to the scene; it follows the seat (position and turn, not tilt). */
  group: THREE.Group;
  /**
   * Moves the handles and lights the lamps. `light` is how bright the sky
   * is, 0 (night) to 1 (full day), so the steel darkens at night while the
   * lamps and screens keep their glow. `t` is a clock in seconds for the
   * flashing lamps (it stands still with reduced motion).
   */
  update(input: CabinInput, light: number, t: number): void;
  dispose(): void;
}

/** A box from (x0, y0, z0) to (x1, y1, z1), as geometry ready to merge. */
function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
}

/** The console screens' picture: dark glass with a few gauge rings and bars, drawn once. */
function screenTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#0a1622';
    g.fillRect(0, 0, 256, 96);
    g.lineWidth = 5;
    for (let i = 0; i < 3; i++) {
      const x = 36 + i * 64;
      g.strokeStyle = '#1f3a52';
      g.beginPath();
      g.arc(x, 50, 24, 0.75 * Math.PI, 2.25 * Math.PI);
      g.stroke();
      g.strokeStyle = i === 1 ? '#f2c230' : '#8fd0ff';
      g.beginPath();
      g.arc(x, 50, 24, 0.75 * Math.PI, (0.75 + 0.6 + i * 0.25) * Math.PI);
      g.stroke();
    }
    for (let i = 0; i < 4; i++) {
      g.fillStyle = '#1f3a52';
      g.fillRect(212, 14 + i * 18, 34, 8);
      g.fillStyle = '#8fd0ff';
      g.fillRect(212, 14 + i * 18, 10 + i * 6, 8);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCabin(): Cabin {
  const owned: { dispose(): void }[] = [];
  const own = <X extends { dispose(): void }>(x: X): X => {
    owned.push(x);
    return x;
  };
  const group = new THREE.Group();
  group.name = 'cabin';

  const g = T.glass; // the front glass opening
  const z = g.z;
  const wall = T.wallThick;

  // --- The steel: posts, sill, header, mullion, ceiling round the roof window,
  // side walls, the console and the chair's armrests. One mesh.
  const r = T.roofWindow;
  const ceilingY = T.ceilingY;
  const back = T.backZ;
  const steel = mergeGeometries([
    // Front wall round the glass.
    box(-T.halfWidth, T.floorY, z - wall, g.left, ceilingY, z), // left post and wall
    box(g.right, T.floorY, z - wall, T.halfWidth, ceilingY, z), // right post and wall
    box(g.left, T.floorY, z - wall, g.right, g.bottom, z), // below the sill
    box(g.left, g.top, z - wall, g.right, ceilingY, z), // above the header
    box(g.mullionX - 0.02, g.bottom, z - wall * 0.6, g.mullionX + 0.02, g.top, z), // mullion
    box(g.left, g.bottom - 0.03, z, g.right, g.bottom, z + 0.1), // sill ledge
    // Ceiling, with the roof window's opening.
    box(-T.halfWidth, ceilingY, z - wall, r.left, ceilingY + wall, back),
    box(r.right, ceilingY, z - wall, T.halfWidth, ceilingY + wall, back),
    box(r.left, ceilingY, z - wall, r.right, ceilingY + wall, r.front),
    box(r.left, ceilingY, r.back, r.right, ceilingY + wall, back),
    // Side walls.
    box(-T.halfWidth - wall, T.floorY, z - wall, -T.halfWidth, ceilingY + wall, back),
    box(T.halfWidth, T.floorY, z - wall, T.halfWidth + wall, ceilingY + wall, back),
    // The console under the sill, and the armrests either side of the chair.
    box(T.console.left, T.floorY, T.console.front, T.console.right, T.console.top, T.console.back),
    box(-T.armrest.x - 0.06, T.floorY, T.armrest.front, -T.armrest.x + 0.06, T.armrest.y, T.armrest.back),
    box(T.armrest.x - 0.06, T.floorY, T.armrest.front, T.armrest.x + 0.06, T.armrest.y, T.armrest.back),
  ]);
  const steelColour = new THREE.Color(T.colours.steel);
  const steelMaterial = own(new THREE.MeshBasicMaterial({ color: steelColour.clone(), fog: false }));
  group.add(new THREE.Mesh(own(steel), steelMaterial));

  // --- The console screens: two panes on the console's face, drawn once.
  const screenMaterial = own(new THREE.MeshBasicMaterial({ map: own(screenTexture()), fog: false, toneMapped: false }));
  const pane = (x: number): THREE.BufferGeometry => {
    const p = new THREE.PlaneGeometry(T.screens.width, T.screens.height);
    p.rotateX(-T.screens.tiltDeg * DEG);
    p.translate(x, T.screens.y, T.screens.z);
    return p;
  };
  const screens = new THREE.Mesh(own(mergeGeometries(T.screens.x.map(pane))), screenMaterial);
  group.add(screens);

  // --- The annunciator: twelve lamps along the top of the glass.
  const lampCount = T.annunciator.count;
  const lampMaterial = own(new THREE.MeshBasicMaterial({ fog: false, toneMapped: false }));
  const lamps = new THREE.InstancedMesh(own(new THREE.BoxGeometry(T.annunciator.size, T.annunciator.size * 0.6, 0.01)), lampMaterial, lampCount);
  const place = new THREE.Matrix4();
  for (let i = 0; i < lampCount; i++) {
    const x = T.annunciator.left + ((T.annunciator.right - T.annunciator.left) * (i + 0.5)) / lampCount;
    place.makeTranslation(x, T.annunciator.y, z + 0.02);
    lamps.setMatrixAt(i, place);
    lamps.setColorAt(i, new THREE.Color(T.colours.lampOff));
  }
  group.add(lamps);

  // --- The brake handle: a lever on the left armrest, swinging up off the brake.
  const leverMaterial = own(new THREE.MeshBasicMaterial({ color: new THREE.Color(T.colours.brake), fog: false, toneMapped: false }));
  const brakePivot = new THREE.Group();
  brakePivot.position.set(-T.armrest.x, T.armrest.y, T.brake.z);
  const brakeLever = new THREE.Mesh(own(box(-0.015, 0, -0.015, 0.015, T.brake.length, 0.015)), leverMaterial);
  const brakeGrip = new THREE.Mesh(own(box(-0.03, T.brake.length - 0.02, -0.03, 0.03, T.brake.length + 0.05, 0.03)), leverMaterial);
  brakePivot.add(brakeLever, brakeGrip);
  group.add(brakePivot);

  // --- The rotary joystick on the right armrest, leaning forward with speed.
  const stickMaterial = own(new THREE.MeshBasicMaterial({ color: new THREE.Color(T.colours.stick), fog: false }));
  const stickPivot = new THREE.Group();
  stickPivot.position.set(T.armrest.x, T.armrest.y, T.joystick.z);
  stickPivot.add(new THREE.Mesh(own(box(-0.012, 0, -0.012, 0.012, T.joystick.length, 0.012)), stickMaterial));
  stickPivot.add(new THREE.Mesh(own(new THREE.SphereGeometry(0.03, 10, 6).translate(0, T.joystick.length, 0)), stickMaterial));
  group.add(stickPivot);

  // --- The radio handset on the left post, with a light that comes on with a call.
  const handset = new THREE.Mesh(own(box(-0.035, -0.09, 0, 0.035, 0.09, 0.05)), stickMaterial);
  handset.position.set(T.handset.x, T.handset.y, z + 0.005);
  const radioLightMaterial = own(new THREE.MeshBasicMaterial({ color: new THREE.Color(T.colours.lampOff), fog: false, toneMapped: false }));
  const radioLight = new THREE.Mesh(own(new THREE.BoxGeometry(0.03, 0.02, 0.01)), radioLightMaterial);
  radioLight.position.set(T.handset.x, T.handset.y + 0.12, z + 0.01);
  group.add(handset, radioLight);

  // The cab sits close to the eye: draw it last, over the rig, and keep it
  // out of the snow and fog.
  group.traverse((o) => {
    o.renderOrder = 2;
    o.frustumCulled = false;
  });

  const colours: Record<CabinLamp, THREE.Color> = {
    off: new THREE.Color(T.colours.lampOff),
    on: new THREE.Color(T.colours.lampOn),
    warn: new THREE.Color(T.colours.lampWarn),
    danger: new THREE.Color(T.colours.lampDanger),
  };
  const radioOn = new THREE.Color(T.colours.radio);
  const shown: CabinLamp[] = [];
  let shownFlash = false;

  return {
    group,
    update(input, light, t) {
      // The steel by daylight, never quite black: the instrument glow.
      const k = T.nightLight + (1 - T.nightLight) * Math.min(1, Math.max(0, light));
      steelMaterial.color.copy(steelColour).multiplyScalar(k);
      leverMaterial.color.set(T.colours.brake).multiplyScalar(0.5 + 0.5 * k);
      stickMaterial.color.set(T.colours.stick).multiplyScalar(0.5 + 0.5 * k);

      // The brake swings from its set position back and down to fully off, up and forward.
      const b = Math.min(1, Math.max(0, input.brake));
      brakePivot.rotation.x = (T.brake.setDeg + (T.brake.offDeg - T.brake.setDeg) * b) * DEG;
      stickPivot.rotation.x = -T.joystick.maxDeg * Math.min(1, Math.max(0, input.rotary)) * DEG;

      // Lamps: amber and red flash, as on the panel (src/style.css).
      const flash = Math.floor(t * 2) % 2 === 0;
      let changed = flash !== shownFlash;
      for (let i = 0; i < lampCount; i++) {
        const level = input.lamps[i] ?? 'off';
        if (shown[i] !== level) changed = true;
        shown[i] = level;
      }
      if (changed) {
        shownFlash = flash;
        for (let i = 0; i < lampCount; i++) {
          const level = shown[i] ?? 'off';
          const dark = (level === 'warn' || level === 'danger') && !flash;
          lamps.setColorAt(i, dark ? colours.off : colours[level]);
        }
        if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
      }
      radioLightMaterial.color.copy(input.talking ? radioOn : colours.off);
    },
    dispose() {
      for (const o of owned) o.dispose();
      lamps.dispose();
    },
  };
}
