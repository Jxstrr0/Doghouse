# The 3D rig and its baked light

The cab window (milestone 4) shows the rig floor, derrick and lease in 3D.
The parts that never move are built by a Blender script and lit ahead of
time ("baked"), so a phone draws them with almost no lighting maths. The
parts that move (top drive, travelling block, drilling line, pipe, slips)
are built in code in `src/render/rig.ts` and follow the tour every frame.

## How a bake happens

1. `tools/blender/rig.py` builds the rig from numbers in
   `src/data/tuning/render.json` (floor height, mast height and so on) and
   the paints in `src/data/rig/materials.json`.
2. It bakes two lightmaps: **day** (the sky and a low winter sun) and
   **night** (the sodium floods, the light tower and the lease lights).
3. `scripts/rig-pack.mjs` shrinks them for the web: a quantized glb (no
   extra decoders), JPEG lightmaps at 2048 and 1024 px, and the detail
   textures. It writes `public/packs/rig-single/` with `rig.json`, which
   lists the files and the bake's input hash (the browser cache key).

On a computer with Blender 4.5:

```
npm run rig:bake -- --quality full --out tools/blender/out
npm run rig:pack
```

Or on GitHub: Actions, **Rig bake**, Run workflow. It runs the same steps
and hands back the pack as the run's artifact ("rig-pack"); unzip it over
`public/packs/rig-single/` on a branch and open a PR. It never writes to
the repo.

## In the game

`src/render/bakedRig.ts` loads the pack after the first frame and rebuilds
every material from `materials.json`, so the bake and the game always agree
on colours. Each frame the light is:

- day map x the sky's colour and strength (dark at night, pink at dawn),
- plus night map x the floods (on when the sun is below 4 degrees),
- with snow whitening upward faces in snowy weather.

Phones and the Lite tier load the 1024 px lightmaps; Full on a computer
loads 2048 px. If the pack can't load, a plain stand-in rig shows instead
(the `?perf=1` readout says `rig stand-in`, and the 3D window check fails).

## Weather, crew and the blowout

These are built in code, not baked, because they change while you watch.

- **Weather** (`src/render/weather.ts`): cloud, falling snow and snow on the
  ground, drawn from a hash of the tour's seed and the date, so the same
  tour always has the same weather. Presentation only: it never changes the
  well. Chances by month are in the `weather` block of `render.json`.
  `?weather=snow`, `cloud` or `clear` forces a look.
- **Crew** (`src/render/crew.ts`): two floorhands and the motorhand, simple
  figures in coveralls and hard hats. The floorhands step in to the rotary
  table for each connection.
- **Supporter crew kit** (Kelbo, 18 Dec 2026; looks only): when the phone
  knows the player is a Longlight Supporter, the crew's hard hats turn
  Longlight lilac (the motorhand's purple), and a purple pennant with an
  ivory stripe flies from the derrick's front left leg, low enough to stay
  in the driller's view. One extra draw call. Colours and sizes are in the
  `supporter` block of `render.json`. To see it without an account, set
  `flarestack.supporter` to `{"yes":true,"at":<now in ms>}` in the browser's
  storage on a local copy.
- **Blowout** (`src/render/blowout.ts`, `effects.ts`; Kelbo, 17 Dec 2026):
  the spray comes up through the table (or from the BOP below the floor),
  the crew runs for the V-door and the stairs, and the fire starts only once
  the last hand is off the rig. The fire's start is worked out from the
  crew's own routes, so no tuning change can light it early, and
  `tests/render/blowout.test.ts` holds that rule. Nobody is ever shown hurt.
  An underground blowout clears the rig with no spray or fire. The
  end-of-tour card waits for the scene while the 3D window shows it.
  `?scene=blowout` opens a tour just before the well goes.

## Why no Draco or KTX2

Those compressed formats need a decoder that builds code at run time, which
the page's security policy blocks (it would need `unsafe-eval`). Quantized
glb and JPEG load with nothing extra and keep the policy strict. The pack
is about 1 to 3 MB and streams after the first frame, outside the 6 MB
first-load budget (`npm run size` checks it against its own 8 MB budget).

## Changing the rig

- Moving parts: `src/render/rig.ts` and `src/render/pose.ts`.
- Sizes: `src/data/tuning/render.json` (both the bake and the game read it;
  rebake after changing the `rig` block).
- Paint: `src/data/rig/materials.json` (a colour change shows at once;
  the light it bounces catches up at the next bake).
- Textures: `tools/blender/textures/`, made from CC0 ambientCG photos by
  `tools/blender/prepare_textures.py`; each has a row in
  `credits/ledger.json`, and the credits test checks the pack's copies.
