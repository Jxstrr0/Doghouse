# Notes for Claude

Flare Stack is a phone-first browser game from Longlight Interactive: you are the
driller in the doghouse (the cabin on the rig floor), running the brake, rotary,
pumps and choke through a career of wells, and catching the kick before it
catches you. It is the full rebuild of Kick (v2.2.6), Kelbo's prototype.
Kelbo sees it as a potential flagship: **quality over speed** (Kelbo,
17 Dec 2026). It was called Doghouse until 18 Dec 2026, when Kelbo renamed it
(a Steam name clash); the repo was Jxstrr0/Doghouse and the address
doghouse.longlight.games, which now forwards here. "The doghouse" is still the
driller's cabin in the game.

- **Plan:** "Doghouse build plan v2.1" (17 Dec 2026), the plan of record,
  kept outside the repo. It is v2 with Kelbo's safety and incidents rule
  folded in, and replaces v2, the first plan and its audit wherever they
  differ ("plan v2" in code comments means this plan). `docs/STATUS.md` says
  where the build stands and which milestone is next.
- **Studio catalogue:** `docs/LONGLIGHT-STUDIO.md`, a drop-in copy of the
  master at `.github/LONGLIGHT-STUDIO.md` in Jxstrr0/Kelbo.Website (update the
  master first, then recopy). Read it before naming anything, picking a
  storage key or building a system another game already has (section 10, the
  reuse map). This CLAUDE.md wins over it inside this repo.
- **Live:** GitHub Pages; merging into `main` is the deploy.

## Working on this repo

- **Branch, PR, merge on green.** Small PRs Kelbo can read on a phone, each
  with a plain-language summary and how to test it on a phone. Claude may
  squash-merge its own PRs once the **PR check** is green (Kelbo,
  17 Dec 2026). Never merge someone else's PR on a green check alone. Ask
  Kelbo when unsure.
- Run `npm run check` before pushing: type check, tests, build and the
  first-load size budget, the same steps as the PR check.
- Kelbo is a beginner-plus coder, mostly on his phone. Explain changes in
  plain language, keep code readable, comment anything non-obvious.
- **Canadian spelling** in everything players or Kelbo read (colour, metre,
  centre, licence as a noun). Oilfield units stay oilfield units: ft, ppg,
  psi, bbl, gpm, klb, °F.
- **Use the name Kelbo only.** Never a real name, initials or email anywhere in
  the repo, commits or PRs. Everything here is public, forever.
- Commits: `Jxstrr0 <322161611+Jxstrr0@users.noreply.github.com>`.

## Money

Kelbo pays for anything that isn't free. Commits, PRs, merges, Actions and
Pages on this public repo are free.

- **Never spend ElevenLabs credits** without a written quote and Kelbo's yes
  in the conversation. Follow the studio's ElevenLabs skill (plan, cast,
  quote, generate). One yes covers one batch.
- No paid services, sign-ups or purchases without asking first.

## Rules the code keeps

- **The sim is pure.** `src/sim/` has no DOM, no three.js, no `Math.random`, no
  `Date.now` and no `performance.now`. Randomness comes only from the seeded
  RNG (`src/sim/rng.ts`), one named stream per system, so the same seed always
  plays the same well. A test scans `src/sim/` and fails on any of these.
- **Every tuning number lives in `src/data/tuning/*.json`**, never inline in the
  sim. Real oilfield formulas stay where players can check them; each formula
  in the sim has a comment saying what it is and a unit test.
- **Screens only read the sim.** UI and rendering read the sim's state and send
  it inputs (fader positions, buttons); they never change sim state directly.
- **All player-facing text goes in the string table** (`src/data/strings/`),
  with a test that fails on hard-coded UI text.
- **Credits:** every outside file (model, texture, sky, sound, font, voice,
  music) gets a row in `credits/ledger.json` before it enters the repo. Then
  run `npm run credits` to rewrite `CREDITS.md`. The tests fail if a file
  under `public/assets/` has no row, a CC BY row has no author, or
  `CREDITS.md` is stale. Allowed: CC0, CC BY, OFL, MIT, Apache, ElevenLabs
  paid-plan files. Never NC, ND, SA, "personal use only", ripped game assets,
  or real company logos. Mixamo animations only with Kelbo's OK: Adobe's terms
  bar sharing the raw files and this repo is public, so prefer Quaternius
  (CC0) or Microsoft Rocketbox (MIT).
- **Copy, don't link.** Code adapted from another Longlight game is copied in
  with a header line `// Adapted from <Repo> <path> (<date>)`. Never import
  across repos or hotlink another game's files.
- **Static, phone first.** Portrait at 360 px wide with the largest system text
  size must fit. Tap targets 44 px or bigger. Colour is never the only signal
  (lamps also flash, the radio speaks). Visible focus, `prefers-reduced-motion`
  respected.
- **One accent per meaning:** white normal, amber warning, red danger. Every
  colour is a CSS variable in `src/style.css`.
- **Page security policy:** `vite.config.ts` writes it into the built page.
  Any outside address the game talks to must be added there, and only with
  Kelbo's OK. Allowed so far: the studio's assets host, this game's folder
  only (`https://assets.longlight.games/flarestack/`, Kelbo, 18 Dec 2026; files
  go in Jxstrr0/longlight-assets `files/flarestack/`, never deleted, a new name
  per change, each with its credits row). The region music streams from it (`music/`, milestone 11).

## Names, storage and versions

- Storage: localStorage `flarestack.*`, IndexedDB `flarestack`, caches
  `flarestack-` (Kelbo renamed the game from Doghouse on 18 Dec 2026). Never
  touch anything outside that prefix; never `localStorage.clear()`. The one
  exception is the game's own old names: `src/game/save/moved.ts` reads
  `doghouse.*` and IndexedDB `doghouse` to bring Doghouse saves across
  (`docs/SAVES.md`), and the service worker clears old `doghouse-` caches.
- Save code `FLR1:` (Lombard's deflate, base64url and checksum format);
  Doghouse's `DOG1:` codes still load. Backup file
  `flarestack-backup-YYYY-MM-DD.txt`. Players' save codes are their own data:
  decode locally, never send or commit them.
- Game code for audio and line ids: `DOG` (for example `DOG-PUSH-0001`).
- Version: four numbers in `VERSION` (Major.Minor.Patch.Build), starting
  `0.1.0.0`. `package.json` keeps a three-number version players never see.
- Fictional names for people, companies, places and brands, kept in the
  string table and data files, never in code. The contractor is Sundog
  Drilling Ltd., a contractor in Tallgrass, the invented province where the
  career starts (Esker Plains, Coldspring Foothills and Fireweed Basin are
  all in Tallgrass). Operators: Gullwing Petroleum, Red Coulee Resources,
  Copperline Gas, Skarholt Offshore and Ossara National Oil; the desert
  region is Ossara Dunes (Kelbo, 17 Dec 2026). The plan's Tessal, Halvard
  and Hollin names are retired (too close to names in other Longlight
  games). Check the catalogue's taken list before adding a name.
- **Units:** the sim works in oilfield units only (ft, ppg, psi, bbl, gpm,
  klb, °F). A metric switch in settings (m, kg/m³, kPa, m³) is display only:
  all conversion and number formatting lives in one module, never in the sim
  or scattered through screens (Kelbo, 17 Dec 2026).

## Where things live

| Folder | What |
| --- | --- |
| `src/sim/` | Pure, seeded well model: clock, well (pressure, ECD), rock, kick, bit, hole, mud, money, rng |
| `src/data/` | `tuning/*.json`, later `regions/`, `wells/`, `rigs.json`, `upgrades.json`, `strings/` |
| `src/game/` | Career, contracts, plan screen logic, save code, save safety |
| `src/render/` | 3D cab, rig floor, crew, weather, sky, quality tiers (from milestone 4) |
| `src/ui/` | Panel, gauges, annunciator, radio strip, plan cards, kill sheet |
| `src/audio/` | Cues from state changes, machinery layers, radio filter |
| `scripts/` | Plain Node: credits, size check, later model packing and the balance bot |
| `tests/` | Vitest: sim formulas, credits, UI strings, save codes |
| `credits/` | The attribution ledger |
| `docs/` | `STATUS.md` and notes on how systems work |
