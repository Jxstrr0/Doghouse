// The 3D rig floor seen from the driller's seat: the sky and the prairie,
// the derrick, the rig floor, and the moving parts (top drive, drilling line,
// the pipe and the slips), lit by the sun or by the sodium floods, with the
// weather (cloud, snow), the floor crew and, if the well is lost, the
// blowout scene: the spray, the crew clearing the floor, then the fire.
//
// The static parts (derrick, floor, lease) come from the Blender-built,
// light-baked rig (src/render/bakedRig.ts, tools/blender/rig.py); a plain
// stand-in built here shows if that can't load. The moving parts stay
// code-built: they follow the tour every frame.
//
// Lengths in metres. The well centre is x 0, z 0 on the rig floor (y 0);
// the doghouse and the camera sit toward +z, the V-door and catwalk toward -z.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import tuning from '../data/tuning/render.json';
import { wallClock } from '../sim/clock';
import type { TourState } from '../sim/tour';
import { dayOfYear, skyAt, sunAzimuthDeg, sunElevationDeg, type RGB } from './look';
import { rigPose } from './pose';
import { loadBakedRig, type BakedRig } from './bakedRig';
import { CREW, blowoutLook, blowoutTimes, type BlowoutTimes, type CrewMember } from './blowout';
import { createCrew } from './crew';
import { createBlowoutFx, createSnow } from './effects';
import { weatherAt } from './weather';
import { createCabin, type CabinInput } from './cabin';
import type { Gaze } from './gaze';

const R = tuning.rig;
const C = tuning.colours;
const DEG = Math.PI / 180;

export interface RigScene {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** False until the rig has loaded (the flat drawing shows until then). */
  readonly ready: boolean;
  /** Which static rig is showing: the baked one, or the plain stand-in. */
  readonly rigKind: 'loading' | 'baked' | 'stand-in';
  /** When this blowout scene's end-of-tour card is due (scene seconds), once it has started. */
  readonly cardAt: number | null;
  /**
   * Moves the rig to match the tour. `dt` is real seconds since the last
   * drawn frame; with `still` (reduced motion) the view doesn't tilt.
   * `sceneT` is the blowout scene's clock (seconds since the window first
   * showed the well lost), kept by the stage so a quality change or a lost
   * graphics card doesn't start the scene over; null when not lost.
   */
  update(state: TourState, dt: number, still: boolean, sceneT: number | null): void;
  /**
   * Fits the camera to the window's shape. `clear` is the part of the window
   * not under the chips and tabs, from -1 (bottom) to 1 (top).
   */
  resize(width: number, height: number, clear: { bottom: number; top: number }, pixelRatio: number): void;
  /**
   * The inside of the doghouse for the landscape cab (milestone 9), with the
   * controls to show this frame; null for the portrait window's plain frame.
   */
  setCabin(input: CabinInput | null): void;
  /** Turns the head away from the work and leans in (src/render/gaze.ts); the inside of the doghouse only. */
  setGaze(gaze: Gaze): void;
  /** The view's full angles now, degrees, sitting back (for turning drags and taps into a gaze). */
  readonly fovDeg: { h: number; v: number };
  /** The Longlight Supporter crew kit (looks only): purple hard hats and the pennant on the crown. */
  setSupporter(yes: boolean): void;
  dispose(): void;
}

/** A box-section member from a to b (a leg, a brace), as geometry ready to merge. */
function member(a: THREE.Vector3, b: THREE.Vector3, thick: number): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const g = new THREE.BoxGeometry(thick, len, thick);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const m = new THREE.Matrix4().compose(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(m);
  return g;
}

/** A box placed at a point, as geometry ready to merge. */
function block(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}

/** The four-leg derrick: legs, girts and cross-braces (the V-door side is open low down). */
function derrickGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const half = (y: number): number => R.mastBaseHalf + (R.mastTopHalf - R.mastBaseHalf) * (y / R.mastHeight);
  const corner = (i: number, y: number): THREE.Vector3 => {
    const sx = i === 0 || i === 3 ? -1 : 1;
    const sz = i < 2 ? 1 : -1;
    return new THREE.Vector3(sx * half(y), y, sz * half(y));
  };
  for (let i = 0; i < 4; i++) parts.push(member(corner(i, 0), corner(i, R.mastHeight), 0.32));
  const levels = Math.floor(R.mastHeight / R.mastPanel);
  for (let k = 1; k <= levels; k++) {
    const y0 = (k - 1) * R.mastPanel;
    const y1 = Math.min(R.mastHeight, k * R.mastPanel);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      // Faces: 0-1 front (toward the doghouse), 1-2 right, 2-3 back (V-door), 3-0 left.
      parts.push(member(corner(i, y1), corner(j, y1), 0.14));
      const front = i === 0;
      const vDoor = i === 2 && y1 <= 7;
      if (front || vDoor) continue;
      parts.push(member(corner(i, y0), corner(j, y1), 0.1));
      parts.push(member(corner(j, y0), corner(i, y1), 0.1));
    }
  }
  // Crown block and its frame at the top.
  parts.push(block(R.mastTopHalf * 2 + 0.6, 0.6, R.mastTopHalf * 2 + 0.6, 0, R.mastHeight + 0.3, 0));
  // The top drive's guide rail, behind the well centre.
  parts.push(block(0.18, R.mastHeight - 3, 0.18, 0, (R.mastHeight - 3) / 2 + 2, -0.75));
  return mergeGeometries(parts.map((g) => g.toNonIndexed()));
}

/** A soft round glow for the floodlights (a small texture made once, in code). */
function glowTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = (y + 0.5) / size - 0.5;
      const d = Math.min(1, Math.sqrt(dx * dx + dy * dy) * 2);
      const a = Math.pow(1 - d, 2.2);
      const i = (y * size + x) * 4;
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = Math.round(a * 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.needsUpdate = true;
  return tex;
}

/** A small repeatable random number source, so the stars sit in the same place every visit. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const SKY_VERTEX = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww; // always at the far plane
  }
`;

// The sky: ground colour below the horizon, horizon colour fading up to the
// top colour, and a warm glow around the sun when it is low.
const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  uniform vec3 uSunDir;
  uniform vec3 uSunColour;
  uniform float uSun;
  varying vec3 vDir;
  void main() {
    float h = vDir.y;
    vec3 c = mix(uHorizon, uTop, smoothstep(0.0, 0.55, h));
    c = mix(c, uGround, smoothstep(0.0, -0.04, h));
    float glow = pow(max(dot(vDir, uSunDir), 0.0), 24.0) * uSun * 0.5;
    c += uSunColour * glow * smoothstep(-0.05, 0.02, h);
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Builds the scene. `small` picks the 1k lightmaps (phones) over the 2k ones.
 */
export function createRigScene(renderer: THREE.WebGLRenderer, small: boolean): RigScene {
  const scene = new THREE.Scene();
  const owned: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(x: T): T => {
    owned.push(x);
    return x;
  };
  const colour = (hexText: string): THREE.Color => new THREE.Color(hexText);
  const lambert = (hexText: string): THREE.MeshLambertMaterial => own(new THREE.MeshLambertMaterial({ color: colour(hexText) }));

  // --- Camera: the driller's seat --------------------------------------------
  const cam = tuning.camera;
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 900);
  camera.position.set(cam.x, cam.y, cam.z);
  // Horizontal distance from the seat to the well centre, and the view's tilt (radians, up).
  const reach = Math.hypot(cam.x - cam.lookX, cam.z);
  const yaw = Math.atan2(cam.x - cam.lookX, cam.z);
  let pitch = 0;
  let pitchKnown = false;
  let clearBand = { bottom: -1, top: 1 };
  /** A point `f` of the way up the clear band, as -1 (bottom) to 1 (top) of the view. */
  const inBand = (f: number): number => clearBand.bottom + (clearBand.top - clearBand.bottom) * f;
  /** Tilt that puts a point `height` m above the floor at `at` (-1 bottom to 1 top) of the view. */
  // The view's height in degrees sitting back; leaning in (the gaze's zoom) narrows camera.fov.
  let baseFov = camera.fov;
  const pitchFor = (height: number, at: number): number =>
    Math.atan2(height - cam.y, reach) - Math.atan(at * Math.tan((baseFov / 2) * DEG));
  // Where the driller has turned to look, in the doghouse (degrees, and the zoom).
  let gazeYaw = 0;
  let gazePitch = 0;
  let gazeZoom = 1;
  function aim(): void {
    camera.rotation.set(pitch + gazePitch * DEG, yaw + gazeYaw * DEG, 0, 'YXZ');
  }
  /** The camera's height of view for the gaze's zoom. */
  function fitZoom(): void {
    const fov = 2 * Math.atan(Math.tan((baseFov / 2) * DEG) / gazeZoom) / DEG;
    if (Math.abs(fov - camera.fov) > 1e-6) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  // --- Sky, stars, prairie ----------------------------------------------------
  const skyUniforms = {
    uTop: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uGround: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColour: { value: new THREE.Color() },
    uSun: { value: 0 },
  };
  const sky = new THREE.Mesh(
    own(new THREE.SphereGeometry(500, 32, 16)),
    own(new THREE.ShaderMaterial({ uniforms: skyUniforms, vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT, side: THREE.BackSide, depthWrite: false })),
  );
  sky.renderOrder = -2;
  sky.frustumCulled = false;
  scene.add(sky);

  const rand = seeded(20261217);
  const starPositions: number[] = [];
  for (let i = 0; i < 700; i++) {
    // Even over the upper sky, a little above the horizon.
    const y = 0.06 + rand() * 0.94;
    const a = rand() * Math.PI * 2;
    const rr = Math.sqrt(1 - y * y);
    starPositions.push(Math.cos(a) * rr * 450, y * 450, Math.sin(a) * rr * 450);
  }
  const starGeometry = own(new THREE.BufferGeometry());
  starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
  const starMaterial = own(new THREE.PointsMaterial({ color: 0xdfe8ff, size: 1.6, sizeAttenuation: false, transparent: true, depthWrite: false, fog: false }));
  const stars = new THREE.Points(starGeometry, starMaterial);
  stars.renderOrder = -1;
  scene.add(stars);

  const groundMaterial = lambert('#10161e');
  const ground = new THREE.Mesh(own(new THREE.PlaneGeometry(1600, 1600)), groundMaterial);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -R.floorHeight - 0.3; // just under the lease pad
  scene.add(ground);
  scene.fog = new THREE.Fog(0x141d2a, 60, 420);

  // --- Lights -----------------------------------------------------------------
  const hemi = new THREE.HemisphereLight(0xffffff, 0x202020, 0.5);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 0);
  scene.add(sun, sun.target);
  const floods: THREE.PointLight[] = [];
  const glow = own(glowTexture());
  const glowMaterial = own(
    new THREE.SpriteMaterial({ map: glow, color: colour(tuning.floods.colour), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }),
  );
  const lampMaterial = own(new THREE.MeshBasicMaterial({ color: colour(C.flood), fog: false }));
  const lampGeometry = own(new THREE.BoxGeometry(0.5, 0.35, 0.3));
  const lampGroup = new THREE.Group();
  const lampBoxes: THREE.Mesh[] = [];
  for (const p of tuning.floods.lights) {
    const light = new THREE.PointLight(colour(tuning.floods.colour), tuning.floods.intensity, tuning.floods.range, 2);
    light.position.set(p.x, p.y, p.z);
    floods.push(light);
    scene.add(light);
    const lamp = new THREE.Mesh(lampGeometry, lampMaterial);
    lamp.position.set(p.x, p.y, p.z);
    lampBoxes.push(lamp);
    const halo = new THREE.Sprite(glowMaterial);
    halo.position.set(p.x, p.y, p.z);
    halo.scale.setScalar(5);
    lampGroup.add(halo);
  }
  scene.add(lampGroup);

  // --- Static rig ----------------------------------------------------------------
  // The Blender-built rig with its baked light (src/render/bakedRig.ts). If it
  // can't load (offline before it was ever cached, a broken pack), a plain
  // stand-in built here takes its place, so the window still shows a rig.
  let baked: BakedRig | null = null;
  let ready = false;
  let rigKind: 'loading' | 'baked' | 'stand-in' = 'loading';
  let disposed = false;
  function buildStandIn(): void {
    const standIn = new THREE.Group();
    const derrick = new THREE.Mesh(own(derrickGeometry()), lambert(C.derrick));
    standIn.add(derrick);

    const floorParts: THREE.BufferGeometry[] = [
      // The rig floor, with a gap at the V-door where the catwalk comes up.
      block(R.floorHalf * 2, 0.3, R.floorHalf * 2, 0, -0.15, 0),
      // Substructure boxes under the floor.
      block(1.2, R.floorHeight, R.floorHalf * 2, -R.floorHalf + 0.6, -R.floorHeight / 2, 0),
      block(1.2, R.floorHeight, R.floorHalf * 2, R.floorHalf - 0.6, -R.floorHeight / 2, 0),
      // Handrails along the open sides.
      block(0.06, 1.1, R.floorHalf * 2, R.floorHalf - 0.05, 0.55, 0),
      block(R.floorHalf * 2, 0.06, 0.06, 0, 1.1, -R.floorHalf + 0.05),
    ];
    // The catwalk ramp from the V-door down to the pipe racks.
    const ramp = new THREE.BoxGeometry(1.4, 0.2, 13);
    ramp.rotateX(Math.atan2(R.floorHeight, 12));
    ramp.translate(0, -R.floorHeight / 2, -R.floorHalf - 6);
    floorParts.push(ramp, block(1.6, 0.8, 12, 0, -R.floorHeight + 0.4, -R.floorHalf - 18));
    const floor = new THREE.Mesh(own(mergeGeometries(floorParts.map((g) => g.toNonIndexed()))), lambert(C.floor));
    standIn.add(floor);

    // The drawworks: a blue housing on the floor to the right.
    const drawworks = new THREE.Mesh(own(new THREE.BoxGeometry(1.6, 1.5, 2.6)), lambert(C.drawworks));
    drawworks.position.set(4.0, 0.75, 1.2);
    standIn.add(drawworks);

    // Pipe on the racks past the catwalk: one instanced cylinder.
    const rackPipe = own(new THREE.CylinderGeometry(0.06, 0.06, 9.4, 8));
    rackPipe.rotateX(Math.PI / 2);
    const racks = new THREE.InstancedMesh(rackPipe, lambert(C.pipe), 30);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 30; i++) {
      const row = Math.floor(i / 10);
      const col = i % 10;
      m.makeTranslation(-3.2 + col * 0.15 + (col >= 5 ? 5.0 : 0), -R.floorHeight + 0.95 + row * 0.12, -R.floorHalf - 18);
      racks.setMatrixAt(i, m);
    }
    standIn.add(racks);
    scene.add(standIn);
    lampGroup.add(...lampBoxes);
  }
  loadBakedRig(renderer, small).then(
    (rig) => {
      // The window may have closed (graphics lost, Flat chosen) while it loaded.
      if (disposed) return rig.dispose();
      baked = rig;
      scene.add(rig.group);
      rigKind = 'baked';
      ready = true;
    },
    (err: unknown) => {
      if (disposed) return;
      console.warn('Flare Stack: the baked rig did not load; showing the stand-in.', err);
      buildStandIn();
      rigKind = 'stand-in';
      ready = true;
    },
  );

  // --- The doghouse window frame, in front of the camera ----------------------
  const frame = new THREE.Group();
  const frameMaterial = own(new THREE.MeshBasicMaterial({ color: colour(C.frame), fog: false }));
  const frameBar = (w: number, h: number, x: number, y: number): void => {
    const bar = new THREE.Mesh(own(new THREE.PlaneGeometry(w, h)), frameMaterial);
    bar.position.set(x, y, -0.5);
    frame.add(bar);
  };
  // Sill along the bottom, a mullion left of centre, a header along the top.
  frameBar(4, 0.03, 0, -0.27);
  frameBar(0.009, 2, -0.17, 0);
  frameBar(4, 0.016, 0, 0.3);
  camera.add(frame);
  scene.add(camera);

  // --- The inside of the doghouse (landscape cab only) ---------------------------
  // It sits at the seat and turns with it, but doesn't tilt with the view:
  // look up after the block and the derrick shows through the roof window.
  const cabin = createCabin();
  cabin.group.position.set(cam.x, cam.y, cam.z);
  cabin.group.rotation.set(0, yaw, 0);
  cabin.group.visible = false;
  scene.add(cabin.group);
  own(cabin);
  /** How bright the sky is for the cab's steel, 0 night to 1 day (set in light()). */
  let skyLight = 1;

  // --- Moving parts: top drive, block, drilling line, pipe, slips -------------
  const hoist = new THREE.Group();
  const topDrive = new THREE.Mesh(own(new THREE.BoxGeometry(0.9, R.topDriveLength, 0.75)), lambert(C.topDrive));
  topDrive.position.y = R.topDriveLength / 2 + 0.35;
  const motor = new THREE.Mesh(own(new THREE.BoxGeometry(0.55, 0.8, 0.95)), lambert(C.steel));
  motor.position.y = R.topDriveLength - 0.2;
  const travellingBlock = new THREE.Mesh(own(new THREE.BoxGeometry(0.75, R.blockLength, 0.5)), lambert(C.derrick));
  travellingBlock.position.y = R.topDriveLength + R.blockLength / 2 + 0.45;
  // The quill and saver sub turn with the pipe.
  const spin = new THREE.Group();
  const quill = new THREE.Mesh(own(new THREE.CylinderGeometry(0.09, 0.09, 0.45, 10)), lambert(C.toolJoint));
  quill.position.y = 0.22;
  const mark = new THREE.Mesh(own(new THREE.BoxGeometry(0.05, 0.4, 0.05)), lambert(C.derrick));
  mark.position.set(0.1, 0.22, 0);
  spin.add(quill, mark);
  hoist.add(topDrive, motor, travellingBlock, spin);
  scene.add(hoist);

  // Drilling line: four falls from the crown down to the block.
  const lineMaterial = lambert(C.steel);
  const lineGeometry = own(new THREE.CylinderGeometry(0.02, 0.02, 1, 4));
  lineGeometry.translate(0, 0.5, 0);
  const lines: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const line = new THREE.Mesh(lineGeometry, lineMaterial);
    line.position.x = -0.24 + i * 0.16;
    lines.push(line);
    scene.add(line);
  }

  // The drill pipe from the rotary table up to the quill, with a painted
  // stripe so you can see it turn.
  const pipeGroup = new THREE.Group();
  const pipeGeometry = own(new THREE.CylinderGeometry(0.057, 0.057, 1, 10));
  pipeGeometry.translate(0, 0.5, 0);
  const pipe = new THREE.Mesh(pipeGeometry, lambert(C.pipe));
  const stripe = new THREE.Mesh(own(new THREE.BoxGeometry(0.03, 1, 0.03).translate(0.05, 0.5, 0)), lambert(C.toolJoint));
  const toolJoint = new THREE.Mesh(own(new THREE.CylinderGeometry(0.08, 0.08, 0.5, 10)), lambert(C.toolJoint));
  pipeGroup.add(pipe, stripe, toolJoint);
  scene.add(pipeGroup);

  // Rotary table and slips.
  const table = new THREE.Mesh(own(new THREE.CylinderGeometry(0.75, 0.75, 0.12, 24)), lambert(C.steel));
  table.position.y = 0.06;
  scene.add(table);
  const slips = new THREE.Mesh(own(new THREE.CylinderGeometry(0.2, 0.14, 0.45, 12)), lambert(C.toolJoint));
  slips.position.y = 0.3;
  scene.add(slips);

  // --- Crew, weather and the blowout ----------------------------------------------
  const crew = createCrew();
  scene.add(crew.group);
  const snow = createSnow(small);
  scene.add(snow.points);
  const fx = createBlowoutFx(small);
  scene.add(fx.group);
  owned.push(crew, snow, fx);

  // --- The Supporter pennant on the derrick (render.json supporter) ----------
  // A short staff clamped to the front left leg, in the driller's view, with
  // a Longlight purple pennant and an ivory stripe streaming out to the left:
  // one vertex-coloured mesh, hidden unless the player is a Supporter.
  const S = tuning.supporter;
  const pennant = new THREE.Group();
  // The derrick narrows from mastBaseHalf at the floor to mastTopHalf at the crown.
  const legHalf = R.mastBaseHalf - ((R.mastBaseHalf - R.mastTopHalf) * S.heightM) / R.mastHeight;
  pennant.position.set(-legHalf - 0.08, S.heightM, legHalf);
  pennant.rotation.y = Math.PI; // the flag is drawn along +x; this sends it out to the left
  // The flag: a triangle from the staff out to the tip, and a thin ivory
  // stripe along its middle; drawn from both sides.
  const flagShape = (h: number, len: number, hex: string, z: number): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, h / 2, z, 0, -h / 2, z, len, 0, z], 3));
    const c = colour(hex);
    g.setAttribute('color', new THREE.Float32BufferAttribute([c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b], 3));
    g.computeVertexNormals();
    return g;
  };
  // The staff, painted the same way so staff and flag are one draw call.
  const staffGeometry = new THREE.BoxGeometry(0.06, S.staffM, 0.06).translate(0, S.staffM / 2, 0).toNonIndexed();
  staffGeometry.deleteAttribute('uv'); // the flag has none, and merged parts must match
  const staffColour = colour(S.staff);
  staffGeometry.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: staffGeometry.getAttribute('position').count }, () => [staffColour.r, staffColour.g, staffColour.b]).flat(), 3));
  // The stripe sits a hair off each face, so it shows from both sides.
  const flagStripe = (z: number): THREE.BufferGeometry => flagShape(S.flagHighM * 0.22, S.flagM * 0.8, S.stripe, z);
  const flagGeometry = own(mergeGeometries([flagShape(S.flagHighM, S.flagM, S.flag, 0), flagStripe(0.01), flagStripe(-0.01)]));
  flagGeometry.translate(0, S.staffM - S.flagHighM / 2, 0);
  // The flag turns about the staff, so it and the staff are separate pieces
  // of one mesh: the staff's vertices sit on the turning axis and barely move.
  const pennantGeometry = own(mergeGeometries([staffGeometry, flagGeometry]));
  staffGeometry.dispose();
  // Lit like the snow: by the sky, and the floods at night (set each frame),
  // since the floods' lamps don't reach this high on the leg.
  const flagMaterial = own(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const flag = new THREE.Mesh(pennantGeometry, flagMaterial);
  pennant.add(flag);
  pennant.visible = false;
  scene.add(pennant);
  // ?weather=clear, cloud or snow forces the weather, for testing.
  const weatherPin = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('weather');
  const W = tuning.weather;
  const overcast = colour(W.overcast);
  const snowColour = colour(W.snowColour);
  const fireColour = colour(tuning.blowout.fireColour);
  const floodLight = colour(tuning.floods.colour).multiplyScalar(0.45);

  // --- Each frame ---------------------------------------------------------------
  let realClock = 0;
  let spinAngle = 0;
  const sunDir = new THREE.Vector3();
  const bakedDay = new THREE.Color();
  const nightTint = new THREE.Color();
  const lit = new THREE.Color();
  const forward = new THREE.Vector3();
  const setColour = (c: THREE.Color, rgb: RGB): THREE.Color => c.setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace);
  const mixRGB = (a: RGB, b: THREE.Color, t: number): RGB => {
    const c = new THREE.Color().setRGB(a[0], a[1], a[2], THREE.SRGBColorSpace).lerp(b, t);
    const out = c.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
    return [out.r, out.g, out.b];
  };
  const luma = (c: RGB): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

  // The blowout: the crew's escape from where they stood when the window
  // first saw the well lost, and the scene's times from that.
  let lost: { crew: CrewMember[]; times: BlowoutTimes } | null = null;
  let fire = 0;
  /** The clock flames flicker by; it stands still with reduced motion. */
  let flickerClock = 0;

  function light(state: TourState): void {
    const clock = wallClock(state);
    const hour = clock.hour + clock.minute / 60;
    const n = dayOfYear(clock.month, clock.day);
    const elev = sunElevationDeg(n, hour);
    const look = skyAt(elev);
    skyLight = Math.min(1, look.hemi / tuning.cabin.dayHemi);
    const w = weatherAt(state.seed, clock.month, clock.day, hour, weatherPin);
    // Cloud greys the sky toward an overcast as bright as the sky was, and
    // hides the sun and stars.
    if (w.cloud > 0) {
      const grey = overcast.clone().multiplyScalar(Math.min(1.2, luma(look.horizon) * 1.25 + 0.02));
      look.top = mixRGB(look.top, grey, w.cloud * 0.85);
      look.horizon = mixRGB(look.horizon, grey, w.cloud * 0.7);
      look.hemiColour = mixRGB(look.hemiColour, overcast, w.cloud * 0.5);
      look.sun *= 1 - w.cloud * 0.9;
      look.stars *= 1 - w.cloud;
    }
    // Snow on the ground, lit by the sky (and the floods at night).
    if (w.cover > 0) {
      const white = snowColour.clone().multiplyScalar(Math.min(1, 0.05 + look.hemi * 1.1 + (look.floods ? 0.08 : 0)));
      look.ground = mixRGB(look.ground, white, w.cover * 0.85);
    }
    setColour(skyUniforms.uTop.value, look.top);
    setColour(skyUniforms.uHorizon.value, look.horizon);
    setColour(skyUniforms.uGround.value, look.ground);
    setColour(skyUniforms.uSunColour.value, look.sunColour);
    skyUniforms.uSun.value = look.sun;
    // Bearing from north toward east; the rig faces north (-z), east is +x.
    const az = sunAzimuthDeg(hour) * DEG;
    const el = elev * DEG;
    sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
    skyUniforms.uSunDir.value.copy(sunDir);
    sun.position.copy(sunDir).multiplyScalar(60);
    sun.intensity = look.sun;
    setColour(sun.color, look.sunColour);
    hemi.intensity = look.hemi;
    setColour(hemi.color, look.hemiColour);
    setColour(hemi.groundColor, look.ground);
    setColour(groundMaterial.color, look.ground);
    if (scene.fog instanceof THREE.Fog) {
      setColour(scene.fog.color, look.horizon);
      // Falling snow closes the view in.
      scene.fog.near = 60 - 50 * w.snowfall;
      scene.fog.far = 420 - 300 * w.snowfall;
    }
    starMaterial.opacity = look.stars;
    stars.visible = look.stars > 0.01;
    for (const f of floods) f.visible = look.floods;
    lampGroup.visible = look.floods;
    // The baked rig: the day map tinted by the sky, the night map by the
    // floods, turning orange and stronger while the rig burns.
    bakedDay.copy(hemi.color).multiplyScalar(look.hemi);
    const floodsOn = look.floods ? 1 : 0;
    const flicker = fire * (1.6 + 0.25 * Math.sin(flickerClock * 13) + 0.15 * Math.sin(flickerClock * 31.7));
    nightTint.setRGB(1, 1, 1).lerp(fireColour, Math.min(1, fire));
    baked?.setLight(bakedDay, Math.max(floodsOn, flicker), w.cover, nightTint);
    // What lights a snowflake or the spray: the sky, plus the floods at night.
    lit.copy(hemi.color).multiplyScalar(look.hemi * 1.6);
    if (look.floods) lit.add(floodLight);
    snow.points.visible = w.snowfall > 0.01;
    snow.uniforms.uAmount!.value = w.snowfall;
    // Flakes catch the light brightly (they are lit from every side).
    (snow.uniforms.uColour!.value as THREE.Color).copy(snowColour).multiply(lit).multiplyScalar(1.8);
    if (pennant.visible) flagMaterial.color.copy(lit).multiplyScalar(S.litGain);
  }

  function update(state: TourState, dt: number, still: boolean, sceneClock: number | null): void {
    realClock += dt;
    // The blowout scene (the sim has stopped; the scene runs on its own clock).
    if (state.lost && sceneClock !== null && !lost) {
      // A scene already under way (after a quality change) starts from the
      // crew's usual spots; a new one from where they stand now.
      const at = sceneClock > 0.5 ? CREW.map((m) => m.at) : crew.positions();
      const escape = CREW.map((m, i) => ({ ...m, at: at[i]! }));
      lost = { crew: escape, times: blowoutTimes(state.lost.reason, escape) };
    } else if (!state.lost) lost = null;
    const sceneT = sceneClock ?? 0;
    const blow = lost && state.lost ? blowoutLook(state.lost.reason, sceneT, lost.crew) : null;
    fire = blow?.fire ?? 0;
    flickerClock = still ? 1.7 : realClock;

    light(state);
    const pose = rigPose(state, realClock);
    const q = pose.quillM;
    hoist.position.y = q;
    const blockTop = q + R.topDriveLength + R.blockLength + 0.45;
    for (const line of lines) {
      line.position.y = blockTop;
      line.scale.y = Math.max(0.01, R.mastHeight - blockTop);
    }
    // The pipe: from the table to the quill while drilling; while the new
    // joint hangs, the same; with the slips set and no joint yet, only the
    // stump stands in the table.
    const pipeTop = pose.slips && !pose.newJoint ? R.stickUp : q;
    pipeGroup.scale.y = 1;
    pipe.scale.y = pipeTop;
    stripe.scale.y = pipeTop;
    toolJoint.position.y = pipeTop - 0.25;
    slips.visible = pose.slips;

    // The crew works the connection, or clears the rig.
    crew.update(dt, realClock, pose.slips, lost ? { crew: lost.crew, t: sceneT } : null, still);
    // The pennant streams off the crown with a slow flutter (still with reduced motion).
    if (pennant.visible) flag.rotation.y = still ? 0 : Math.sin(realClock * Math.PI * 2 * S.waveHz) * S.waveM;
    // Reduced motion: the particles and the flicker hold still.
    fx.group.visible = !!blow;
    if (blow && state.lost) fx.update(flickerClock, blow.spray, blow.fire, blow.smoke, lit, state.lost.reason === 'bop');
    snow.uniforms.uTime!.value = still ? 0 : realClock;
    camera.getWorldDirection(forward);
    (snow.uniforms.uCentre!.value as THREE.Vector3).copy(camera.position).addScaledVector(forward, W.flakes.radius * 0.6);

    // The driller's eyes follow the top drive up and down the derrick.
    // Seated in the 3D doghouse the driller looks straighter out of the
    // glass, and up through the roof window as the block climbs.
    const aimAt = cabin.group.visible ? tuning.cabin.aim : cam;
    const low = pitchFor(0, inBand(aimAt.tableAt));
    const high = pitchFor(pose.topM + R.topDriveLength + R.blockLength, inBand(aimAt.blockAt));
    const f = still ? 0.5 : Math.min(1, Math.max(0, (q - R.stickUp) / Math.max(1, pose.topM - R.stickUp)));
    // In a blowout the view tilts up a little to take in the spray, with the
    // floor and the crew clearing it still in sight.
    const want = blow ? low + (high - low) * tuning.blowout.lookUp : low + (high - low) * f;
    pitch = pitchKnown ? pitch + (want - pitch) * Math.min(1, dt * cam.followPerSecond) : want;
    pitchKnown = true;
    aim();
    spinAngle += (pose.rpm / 60) * Math.PI * 2 * dt;
    pipeGroup.rotation.y = spinAngle;
    spin.rotation.y = spinAngle;
  }

  function resize(width: number, height: number, clear: { bottom: number; top: number }, pixelRatio: number): void {
    clearBand = clear.top - clear.bottom > 0.2 ? clear : { bottom: -1, top: 1 };
    const aspect = width / Math.max(1, height);
    camera.aspect = aspect;
    // Keep the width of view; let the height follow the window's shape, within limits.
    const hf = (cam.hfovDeg / 2) * DEG;
    const vf = 2 * Math.atan(Math.tan(hf) / aspect) / DEG;
    baseFov = Math.min(cam.vfovMaxDeg, Math.max(cam.vfovMinDeg, vf));
    camera.fov = baseFov;
    camera.updateProjectionMatrix();
    // Particle sizes: drawing-buffer pixels per metre at 1 m away.
    const pxPerM = (height * pixelRatio) / (2 * Math.tan((camera.fov / 2) * DEG));
    snow.uniforms.uScale!.value = pxPerM;
    fx.setScale(pxPerM);
    // The frame bars sit on the window's edges whatever its shape.
    const halfH = Math.tan((camera.fov / 2) * DEG) * 0.5;
    const halfW = halfH * aspect;
    const [sill, mullion, header] = frame.children as THREE.Mesh[];
    sill!.position.y = -halfH + 0.02;
    header!.position.y = halfH - 0.01;
    mullion!.position.x = -halfW * 0.38;
    mullion!.scale.y = halfH;
  }

  return {
    scene,
    camera,
    get ready() {
      return ready;
    },
    get rigKind() {
      return rigKind;
    },
    get cardAt() {
      return lost?.times.cardAt ?? null;
    },
    update,
    resize,
    get fovDeg() {
      const v = baseFov;
      const h = 2 * Math.atan(Math.tan((v / 2) * DEG) * camera.aspect) / DEG;
      return { h, v };
    },
    setGaze(gaze) {
      // Only seated in the doghouse; the portrait window keeps looking at the work.
      const on = cabin.group.visible;
      gazeYaw = on ? gaze.yawDeg : 0;
      gazePitch = on ? gaze.pitchDeg : 0;
      gazeZoom = on ? gaze.zoom : 1;
      fitZoom();
      aim();
    },
    setCabin(input) {
      cabin.group.visible = input !== null;
      frame.visible = input === null;
      if (input) cabin.update(input, skyLight, flickerClock);
    },
    setSupporter(yes) {
      crew.setSupporter(yes);
      pennant.visible = yes;
    },
    dispose() {
      disposed = true;
      for (const o of owned) o.dispose();
      baked?.dispose();
    },
  };
}
