# Flare Stack

A phone-first browser game from Longlight Interactive: you are the driller in the
doghouse, the cabin on the rig floor. Run the brake, rotary, pumps and choke, keep
the mud inside the window, and catch the kick before it catches you.

In development. The test build is live at https://flarestack.longlight.games/
(every merge into `main` updates it; open it on a phone).

## Working on it

You need Node 22 or newer.

```sh
npm install      # once
npm run dev      # play it locally (open the address it prints)
npm run check    # type check, tests, build, size budget, layout and 3D checks, like the PR check
```

The layout check (`npm run layout`, `scripts/layout.mjs`) opens every screen on a
360 x 560 phone, at normal and 200% text, and fails if a label is clipped. It
needs Playwright's Chromium once: `npx playwright install chromium`. Run
`LAYOUT_SHOTS=1 npm run layout` to save a picture of each screen in
`layout-shots/`.

The 3D window check (`npm run render-check`, `scripts/render-check.mjs`)
makes sure the 3D cab window draws, stays under the phone's triangle and
draw-call budget, comes back after the phone takes the graphics away, and
that the Flat choice draws no 3D. `RENDER_SHOTS=1` saves pictures too.

Testing the 3D window on a phone: add `?perf=1` to the address to see the
quality tier, frame rate, draw calls and triangles over the window, and
`?gfx=full`, `?gfx=lite` or `?gfx=flat` to force a tier for that visit.
`?weather=snow` (or `cloud`, `clear`) forces the weather, and
`?scene=blowout` opens a tour a moment before the well blows out, to watch
the blowout scene (it never saves over your own tour).
Players choose on the pause card under Graphics (Auto, Full, Lite, Flat)
and Frame rate (60, or 30 to save battery).

The rig in the 3D window is built and lit by a Blender script; to change
it and rebake, see `docs/RIG.md` (or run **Rig bake** under Actions).

`CLAUDE.md` holds the rules the code keeps; `docs/STATUS.md` says where the
build stands.

## Deploys and releases

- **Deploy** (`.github/workflows/deploy.yml`): every push to `main` runs the
  same checks as the PR check, builds the game and puts it on GitHub Pages.
  If a check fails, the live game keeps the last version that worked.
- **Publish release** (`.github/workflows/publish-release.yml`): when `main`
  has a `VERSION` with no release yet, it makes release `v<VERSION>`. Bump
  `VERSION` in a PR to ship a new version.

© 2026 Kelbo / Longlight Interactive
