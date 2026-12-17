# Where Doghouse stands

Updated 17 Dec 2026. The plan of record is "Doghouse build plan v2.1" (v2
plus Kelbo's safety and incidents rule): twelve
milestones in four phases, depth first, so Esker Plains reaches release
quality before a second region is built. Each milestone ends with a release
Kelbo can test on his phone.

## Milestone 1: sim core and portrait gauges (in progress)

- [x] Repo scaffold: Vite, TypeScript, three, CLAUDE.md rules, the PR check
- [x] Seeded RNG and `src/sim/well.ts` (hydrostatic, ECD, kick and loss tests),
      with unit tests that reproduce Kick's numbers
- [x] The tour sim behind the screen: drilling, connections, bit wear, kicks
      and losses, gas, a simple shut-in, flow checks, bit trips, TD, the crew
      clock and the alarm lamps
- [x] A plain portrait screen: four gauges, five faders, alarm lamps and the
      radio strip driving the sim, no 3D yet; pause cover, units switch
      (oilfield or metric) and autosave with resume
- [x] Line the sim up with plan v2: standpipe pressure formula (2,705 psi
      test), clock speeds per rig state, the eleven-lamp table, pipe and
      annulus volumes, and the kill sheet and MAASP maths as tested formulas
- [x] GitHub Pages deploy and a phone test link: https://doghouse.longlight.games/
      (every merge into `main` redeploys it)
- [x] Early studio wire-up: DNS line, Pages domain, release workflow,
      catalogue entry (the rest of the wire-up waits for milestone 7)
- [x] Listed for Longlight Supporters (0.1.1.0, Kelbo, 17 Dec 2026): a card
      on the longlight.games Workbench and a game page; anonymous play counts
      (`src/game/analytics.ts`, Play counts switch on the pause card,
      `doghouse.analytics`) and the page policy opened for them and for
      Cloudflare's visit counter. Cloud saves, Supporter perks and the
      Passport stamp wait for milestones 3 and 7, when there is a save.
- [x] Visit counter (0.1.1.1, Kelbo, 17 Dec 2026): Doghouse's own
      Cloudflare Web Analytics site (Frontier Lab's spot was freed for it);
      the beacon tag sits at the end of `index.html`.

## Next milestones (plan v2)

**Foundation**

2. First playable tour: forecast and truth, kicks, flow checks, shut-in,
   both kill methods with the kill sheet, losses, the guided first tour,
   free synth alarms, the layout check and sim invariants.
3. Saves: the `DOG1:` code, tour autosave, three slots, save versions with
   fixtures, save safety.

Check: Kelbo and one newcomer each play a whole tour on their own phones,
and the newcomer catches a kick by their second tour.

**Esker Plains to release quality**

4. Cab window in 3D.
5. Plan and report screens.
6. Career v1 on Esker Plains, with the balance bot.
7. Audio pass 1 and the Supporter slice.

**The wider world**: 8 Coldspring Foothills, 9 full 3D cab, 10 Fireweed
Basin and Ossara Dunes, 11 Grey Banks and Frostbank.

**Release**: 12, version 1.0.

## Open questions (Kelbo's calls)

- Kick's source code or a recording, to copy its exact formulas into the
  tests (and what standpipe pressure read on a connection)
- Big files on assets.longlight.games (plan: yes for music and voice packs,
  needs an OK before milestone 7)
- Tone of disasters (plan: nobody gets hurt on screen; needed by milestone 4)
- Spending audio credits (Esker voice pack at milestone 7, quoted first)
- Name clash for a later Steam listing (a subtitle would help)
