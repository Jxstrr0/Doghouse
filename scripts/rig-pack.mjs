// Packs the Blender rig bake (tools/blender/rig.py) for the game:
//
//   tools/blender/out/rig_raw.glb    -> public/packs/rig-single/rig.glb (quantized meshes)
//   tools/blender/out/day.png        -> day-2k.jpg and day-1k.jpg
//   tools/blender/out/night.png      -> night-2k.jpg and night-1k.jpg
//   tools/blender/textures/*.jpg     -> copied as they are (512 px detail maps)
//   tools/blender/out/rig_bake.json  -> rig.json, the manifest the game reads
//
// Plan v2 named Draco and KTX2 here. Both need decoders that build code at
// run time, which the page security policy (vite.config.ts) rightly blocks,
// so this pack uses formats the browser reads by itself: meshes quantized
// to 14-bit positions (KHR_mesh_quantization, which three.js reads natively)
// and JPEG lightmaps (smooth light compresses very well). The whole pack
// stays far inside the plan's 8 MB.
//
// Phones load the 1k lightmaps and desktops the 2k ones (plan v2: 1k
// textures on phones, 2k on desktop). A preview bake is 1k only.
//
//   node scripts/rig-pack.mjs [--in tools/blender/out] [--out public/packs/rig-single]

import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, quantize } from '@gltf-transform/functions';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const inDir = opt('--in', 'tools/blender/out');
const outDir = opt('--out', 'public/packs/rig-single');
const texDir = 'tools/blender/textures';
/** JPEG quality for the lightmaps: smooth light needs little to look clean. */
const LIGHTMAP_QUALITY = 90;

function readPng(buffer) {
  const png = PNG.sync.read(buffer);
  return { data: new Uint8Array(png.data), width: png.width, height: png.height };
}

/** Halves an RGBA image (2 x 2 box average). */
function half(img) {
  const w = img.width >> 1;
  const h = img.height >> 1;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 4; c++) {
        const at = (yy, xx) => img.data[(yy * img.width + xx) * 4 + c];
        out[(y * w + x) * 4 + c] = (at(2 * y, 2 * x) + at(2 * y, 2 * x + 1) + at(2 * y + 1, 2 * x) + at(2 * y + 1, 2 * x + 1) + 2) >> 2;
      }
    }
  }
  return { data: out, width: w, height: h };
}

async function packGlb() {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read(path.join(inDir, 'rig_raw.glb'));
  // uv0 tiles past 0..1 on purpose and stays unquantized; no need to say so each time.
  doc.setLogger(new Logger(Logger.Verbosity.ERROR));
  await doc.transform(
    // Materials look the same to glTF (the game paints them by name), so
    // keep each name or they would all merge into one.
    dedup({ keepUniqueNames: true }),
    // No glTF texture points at uv0 or uv1 (the game adds the textures), so keep them.
    prune({ keepExtras: true, keepAttributes: true }),
    // 14-bit texture coordinates keep lightmap islands crisp at 2048 px.
    quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 14 }),
  );
  const file = path.join(outDir, 'rig.glb');
  await io.write(file, doc);
  return file;
}

async function main() {
  const bake = JSON.parse(await readFile(path.join(inDir, 'rig_bake.json'), 'utf8'));
  if (!bake.baked) throw new Error('rig_bake.json says the lightmaps were not baked (a --no-bake run?)');
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  const written = [await packGlb()];

  const lightmaps = {};
  for (const name of ['day', 'night']) {
    const full = readPng(await readFile(path.join(inDir, `${name}.png`)));
    const sizes = full.width >= 2048 ? { '2k': full, '1k': half(full) } : { '1k': full };
    lightmaps[name] = {};
    for (const [label, img] of Object.entries(sizes)) {
      const file = path.join(outDir, `${name}-${label}.jpg`);
      await writeFile(file, jpeg.encode(img, LIGHTMAP_QUALITY).data);
      lightmaps[name][label] = path.basename(file);
      written.push(file);
    }
  }

  const textures = {};
  for (const name of (await readdir(texDir)).filter((f) => f.endsWith('.jpg')).sort()) {
    const file = path.join(outDir, name);
    await copyFile(path.join(texDir, name), file);
    textures[name.replace(/\.jpg$/, '')] = name;
    written.push(file);
  }

  const manifest = {
    ...bake,
    commit: process.env.GITHUB_SHA?.slice(0, 7) ?? null,
    files: { glb: 'rig.glb', lightmaps, textures },
  };
  await writeFile(path.join(outDir, 'rig.json'), JSON.stringify(manifest, null, 2) + '\n');
  let total = 0;
  for (const f of written) {
    const kb = (await stat(f)).size / 1024;
    total += kb;
    console.log(`[pack] ${f}: ${kb.toFixed(0)} KB`);
  }
  console.log(`[pack] total ${(total / 1024).toFixed(2)} MB`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
