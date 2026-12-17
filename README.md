# Doghouse

A phone-first browser game from Longlight Interactive: you are the driller in the
doghouse, the cabin on the rig floor. Run the brake, rotary, pumps and choke, keep
the mud inside the window, and catch the kick before it catches you.

In development. The test build is live at https://doghouse.longlight.games/
(every merge into `main` updates it; open it on a phone).

## Working on it

You need Node 22 or newer.

```sh
npm install      # once
npm run dev      # play it locally (open the address it prints)
npm run check    # type check, tests, build and size budget, like the PR check
```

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
