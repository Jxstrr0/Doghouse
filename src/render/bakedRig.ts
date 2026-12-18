// The Blender-built rig and lease (tools/blender/rig.py), with its two baked
// lightmaps: day (the sky and a low winter sun) and night (the sodium floods
// and the lease lights). The game mixes them by the hour, so dawn and dusk
// fade from one to the other, and the dim sky light stays on at night.
//
// Adapted from Lombard src/render/bakedShop.ts (17 Dec 2026).
//
// The glb carries geometry and material names only. Every material is
// rebuilt here from src/data/rig/materials.json (the same file the bake
// used), as a MeshBasicMaterial whose light comes from the lightmaps:
//
//   colour    the paint (divided by the detail map's average grey)
//   texture   a grey detail map tiling on uv0
//   light     day map x the sky's colour and strength + night map x floods
//   snow      upward faces turn white in snowy weather (milestone 4 weather)
//
// A lightmap holds light only, divided by its scale to fit 8 bits; three
// divides lightmaps by pi, so the scale goes back in with pi.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import materials from '../data/rig/materials.json';

export interface RigManifest {
  version: number;
  quality: 'preview' | 'full';
  lightmapSize: number;
  dayScale: number;
  nightScale: number;
  inputHash: string;
  files: {
    glb: string;
    lightmaps: Record<'day' | 'night', Partial<Record<'1k' | '2k', string>>>;
    textures: Record<string, string>;
  };
}

export interface BakedRig {
  group: THREE.Group;
  manifest: RigManifest;
  /**
   * The light on every baked surface this frame: `day` tints the day
   * lightmap (the sky's colour times its strength), `night` is the floods
   * (1 on, 0 off), `snow` how white the upward faces are (0 to 1), and
   * `nightTint` colours the night map (white for the floods, orange when the
   * rig burns).
   */
  setLight(day: THREE.Color, night: number, snow: number, nightTint?: THREE.Color): void;
  dispose(): void;
}

type Spec = { colour: string; kind: string; texture?: string; tile?: number; snow: number };

const PACK = 'packs/rig-single/';

export async function loadBakedRig(renderer: THREE.WebGLRenderer, small: boolean): Promise<BakedRig> {
  const res = await fetch(`${PACK}rig.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`no rig pack (${res.status})`);
  const manifest = (await res.json()) as RigManifest;
  // The bake's input hash busts the browser cache when a new bake lands.
  const v = `?v=${manifest.inputHash}`;
  const pick = (m: Partial<Record<'1k' | '2k', string>>): string => (small ? (m['1k'] ?? m['2k']) : (m['2k'] ?? m['1k'])) ?? '';

  // Plain glb (quantized) and JPEG files: the browser reads them with no
  // extra decoders (see scripts/rig-pack.mjs).
  const gltfLoader = new GLTFLoader();
  const images = new THREE.TextureLoader();
  const owned: { dispose(): void }[] = [];
  {
    const textureNames = Object.keys(manifest.files.textures);
    const [gltf, day, night, ...surfaces] = await Promise.all([
      gltfLoader.loadAsync(`${PACK}${manifest.files.glb}${v}`),
      images.loadAsync(`${PACK}${pick(manifest.files.lightmaps.day)}${v}`),
      images.loadAsync(`${PACK}${pick(manifest.files.lightmaps.night)}${v}`),
      ...textureNames.map((n) => images.loadAsync(`${PACK}${manifest.files.textures[n]}${v}`)),
    ]);
    for (const lm of [day, night]) {
      lm.channel = 1;
      lm.flipY = false;
      lm.colorSpace = THREE.SRGBColorSpace;
      owned.push(lm);
    }
    const detail = new Map<string, THREE.Texture>();
    textureNames.forEach((n, i) => {
      const t = surfaces[i]!;
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      detail.set(n, t);
      owned.push(t);
    });

    // Uniforms shared by every baked material, so one update relights the lot.
    const shared = {
      uDay: { value: new THREE.Color(1, 1, 1) },
      uNight: { value: 0 },
      uNightTint: { value: new THREE.Color(1, 1, 1) },
      uNightMap: { value: night },
      uSnow: { value: 0 },
      uSnowColour: { value: new THREE.Color('#eef3f8') },
    };
    const grey = new THREE.Color().setScalar(materials.textureGrey).convertSRGBToLinear().r;
    const specs = materials.materials as Record<string, Spec>;
    const made = new Map<string, THREE.Material>();
    const lampMaterials: THREE.MeshBasicMaterial[] = [];

    const build = (name: string): THREE.Material => {
      const spec = specs[name];
      if (!spec) return new THREE.MeshBasicMaterial({ color: 0xff00ff });
      if (spec.kind === 'lamp') {
        const m = new THREE.MeshBasicMaterial({ name, color: new THREE.Color(spec.colour), fog: false });
        m.userData.on = new THREE.Color(spec.colour);
        lampMaterials.push(m);
        return m;
      }
      const map = spec.texture ? detail.get(spec.texture) : undefined;
      const colour = new THREE.Color(spec.colour);
      if (map) colour.multiplyScalar(1 / grey);
      const m = new THREE.MeshBasicMaterial({
        name,
        color: colour,
        lightMap: day,
        lightMapIntensity: Math.PI * manifest.dayScale,
        ...(map ? { map } : {}),
      });
      const snowable = { value: spec.snow };
      const nightScale = manifest.nightScale / manifest.dayScale;
      m.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, shared, { uSnowable: snowable });
        shader.vertexShader = shader.vertexShader
          .replace('void main() {', 'varying float vUp;\nvoid main() {')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvUp = normalize( mat3( modelMatrix ) * normal ).y;');
        shader.fragmentShader = shader.fragmentShader
          .replace(
            'void main() {',
            'uniform vec3 uDay;\nuniform float uNight;\nuniform vec3 uNightTint;\nuniform sampler2D uNightMap;\nuniform float uSnow;\nuniform float uSnowable;\nuniform vec3 uSnowColour;\nvarying float vUp;\nvoid main() {',
          )
          // Snow settles on faces that look up.
          .replace(
            '#include <color_fragment>',
            '#include <color_fragment>\n\tdiffuseColor.rgb = mix( diffuseColor.rgb, uSnowColour, uSnow * uSnowable * smoothstep( 0.55, 0.85, vUp ) );',
          )
          // Day light tinted by the sky, plus the floods.
          .replace(
            'vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );\n\t\treflectedLight.indirectDiffuse += lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI;',
            `vec3 lmDay = texture2D( lightMap, vLightMapUv ).rgb * uDay;
\t\tvec3 lmNight = texture2D( uNightMap, vLightMapUv ).rgb * uNightTint * uNight * ${nightScale.toFixed(4)};
\t\treflectedLight.indirectDiffuse += ( lmDay + lmNight ) * lightMapIntensity * RECIPROCAL_PI;`,
          );
      };
      m.customProgramCacheKey = () => 'flarestack-baked';
      return m;
    };

    const group = gltf.scene;
    group.name = 'baked-rig';
    group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const src = mesh.material as THREE.Material;
      let mat = made.get(src.name);
      if (!mat) {
        mat = build(src.name);
        made.set(src.name, mat);
        owned.push(mat);
      }
      src.dispose();
      mesh.material = mat;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      owned.push(mesh.geometry);
    });
    group.updateMatrixWorld(true);

    return {
      group,
      manifest,
      setLight(day, night, snow, nightTint) {
        shared.uDay.value.copy(day);
        if (nightTint) shared.uNightTint.value.copy(nightTint);
        else shared.uNightTint.value.setRGB(1, 1, 1);
        shared.uNight.value = night;
        shared.uSnow.value = snow;
        // The lenses glow with the floods on and go dark with them off.
        for (const m of lampMaterials) m.color.copy(m.userData.on as THREE.Color).multiplyScalar(0.12 + 0.88 * Math.min(1, night));
      },
      dispose: () => {
        for (const d of owned) d.dispose();
      },
    };
  }
}
