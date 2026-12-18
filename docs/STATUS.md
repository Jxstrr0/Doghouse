# Where Flare Stack stands

Updated 18 Dec 2026. The game was called Doghouse until 18 Dec 2026 (Kelbo
renamed it for a Steam name clash; entries below keep the names of their day).
The plan of record is "Doghouse build plan v2.1" (v2
plus Kelbo's safety and incidents rule): twelve
milestones in four phases, depth first, so Esker Plains reaches release
quality before a second region is built. Each milestone ends with a release
Kelbo can test on his phone.

## Milestone 1: sim core and portrait gauges (done, 0.1.1.1)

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
- [x] GitHub Pages deploy and a phone test link: https://flarestack.longlight.games/ (was
      doghouse.longlight.games, which now forwards here)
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

## Milestone 2: first playable tour (done, 0.2.0.0)

- [x] The fluid column (`src/sim/column.ts`): mud, kick fluids and slugs
      moving round the hole, driving the pit, kicks, losses and a
      closed-well shut-in, with sim invariants tested every step
- [x] Forecast and truth: the well file is the forecast, the true rock is
      drawn per seed (Esker Plains ±0.2 ppg, a possible transition zone)
- [x] Intermediate casing on the practice well and leak-off tests, poor
      cement, a shoe that can break down
- [x] The kill sheet (KMW, ICP, FCP, strokes, MAASP; plan v2's worked
      example in the tests), slow pump rates, and both kill methods (wait and
      weight, driller's), with the toolpush coaching the choke
- [x] The Kill tab and full kill sheet, the SPP target band, kick grades on
      the end card, half-percent choke steps
- [x] The guided first tour: a short well where the toolpush stops the clock
      at the first connection, drilling break, flow, kill sheet and dead well;
      a Next well choice on the pause card; trapped pressure called as such
- [x] Free synth sound: alarms, radio click and machinery hum, with Alarms,
      Radio and Machinery sliders on the pause card
- [x] The layout check in the PR check: every screen at 360 × 560, nothing
      clipped at 100%, 150% and 200% text, with the big-text layout; test
      scenes (`?scene=kill`, `killSheet`, `done`) for screens deep in a tour
- [x] The CREW lamp, dark until milestone 6

## Milestone 3: saves (done, 0.3.0.0)

How saves work is in `docs/SAVES.md`.

- [x] The `DOG1:` save code (deflate, base64url, checksum; adapted from
      Lombard): Copy save code, paste and hold to load, forgiving pastes and
      plain error messages
- [x] Save versions with migrations from 0.2.0.0's save, and fixtures in
      `tests/fixtures/saves/`; a save carries its own copy of the well
- [x] Three save slots in IndexedDB (`doghouse`), written at each
      connection, lamp change, pause and hide; the tour being played still
      autosaves to localStorage every 5 seconds; a 0.2.0.0 save becomes
      slot 1; a two-tab guard
- [x] Save safety: backup files (`doghouse-backup-YYYY-MM-DD.txt`, share
      sheet or download) and loading them back, asking the browser to keep
      storage, last backup shown, a reminder after 14 days

## Milestone 4: cab window in 3D (done, 0.4.0.0)

How the 3D rig is built and lit is in `docs/RIG.md`.

- [x] The 3D window behind the cab chips: camera from the driller's seat
      following the top drive, the moving parts (top drive, block, drilling
      line, pipe, slips) driven by the tour
- [x] Quality tiers (Auto, Full, Lite, Flat) and a 30 fps setting on the
      pause card, Auto stepping down under 45 fps; `?perf=1` readout
- [x] The no-3D tier (the flat drawing) and graphics-loss recovery
- [x] The scripted Blender rig and lease (`tools/blender/rig.py`) with baked
      day and night light, packed for the web without extra decoders (the
      page policy stays strict); the Rig bake workflow rebuilds it
- [x] Night, dawn, day and dusk from the real sun at 52 degrees north;
      cloud, falling snow and snow on the ground from the tour's seed
- [x] The floor crew: two floorhands who work each connection, and the
      motorhand
- [x] The blowout scene: the spray, the crew clearing the floor, then the
      fire once everyone is out (tested), the end card waiting for it;
      `?scene=blowout` to watch it
- [x] Phone budget in the PR check: under 50 draw calls and 6k triangles on
      every tier, particle sizes capped, rig pack 0.8 MB on phones
- [x] Frame rate on a real phone: about 60 fps on Kelbo's iPhone in the
      blowout scene, the heaviest one (18 Dec 2026), well over the 30 fps goal
- [ ] Frame rate on a 2021 mid-range Android (the plan's target phone), if
      one turns up

## Milestone 5: plan and report (done, 0.5.0.0)

How the money works is in `docs/ECONOMY.md`.

- [x] The economy sheet (`src/data/tuning/economy.json`): rig time, par,
      daywork, footage and turnkey, starting money, reputation
- [x] The plan rides on the tour (save version 6): contract, bit, casing
      points, par time, rate and budget; par walked foot by foot with the
      sim's own drilling formula
- [x] Kick tolerance for each casing section, from the forecast
- [x] The plan screen before spud: presets, the mud window with the
      forecast's possible error and the possible transition zone, a casing
      marker to drag, bit and contract cards, par time, budget,
      consumables, fee and estimated profit; the guided first tour skips it
- [x] What a well pays (`settle`), for a well handed over, lost or unfinished
- [x] The end-of-well report: profit, the money rows, reputation and why,
      graded kicks, and the drilling curve against par (save version 7 keeps
      the drilling log)
- [x] The share card: the report as a picture to send or save
- [ ] Mud system choice on the plan screen (oil-based mud's gas in solution
      isn't in the sim yet)

Made in Canada (0.5.0.1, Kelbo, 17 Dec 2026): the pause card's studio line
reads "A Longlight Interactive game, made in Canada" with the studio's maple
leaf (`mapleLeaf` in `src/ui/screen.ts`, the same SVG as longlight.games and
the other games). When the start screen comes, the line moves to its foot.

## Milestone 6: career v1 and safety on Esker Plains (done, 0.6.0.0)

How the career works is in `docs/CAREER.md`; the wells in `docs/WELLS.md`;
Esker's rules, targets and what was built in `docs/rules/ESKER.md`.

- [x] Well templates: the schema, a checker (`npm run wells`) and eight Esker
      wells, each drawn fresh from a seed; the double rig
- [x] Rig upgrades (PVT, gas detector, iron roughneck, heated floor, extra
      pump, shakers, autodriller), new or second-hand, and what each changes
- [x] Career rules: ranks (relief driller and driller for now), promotion,
      reputation gates on the job board, the bank line, the upgrade and rig
      shop (save version 8 carries the kit, the assists and the career)
- [x] Freeze-ups, shallow water flows and crew incidents: near misses,
      recordables and lost-time incidents rolled per crew task on their own
      seeded stream, the stop-work call and the CREW lamp (save version 9)
- [x] The safety record on the plan screen, the well report and the share
      card, and the incident report card
- [x] Tutorial wells: a dirty hole, a tired bit and losing mud, with tips
      from the toolpush that fade as you learn
- [x] Assists (slower kicks, early calls, a kill coach) on the pause card;
      an assisted well is marked on its report
- [x] The career screen, the job board and the rig shop
- [x] The balance bot: four drivers over 1,000 wells and whole careers
      (`npm run balance`, report in `docs/BALANCE.md`). Its first run moved
      daywork overtime to rig cost and added rig repairs after a blowout
- [x] Targets the bot missed, weighed by Kelbo (18 Dec 2026): greedy crews'
      incidents at 2.8x careful and the beginner's warning sign on 99% of
      wells are fine; kick speed waits for the newcomer playtest; the senior
      bar waits for rank; a lost-time incident stays at -15 reputation. A new
      career now starts with $15k (was $250k) and the extra mud pump costs
      $110k (was $250k)
- [ ] Water from a shallow flow barely changes the mud weight (the hopper
      puts it back): the radio and the washed-out shoe carry it for now

## Milestone 7: sound and the studio (done, 0.7.0.0)

How the sound works is in `docs/SOUND.md`; the voices in `docs/VOICES.md`.

- [x] Crew voices on the radio: the Esker Plains voice pack, recorded with
      ElevenLabs after Kelbo's yes on the quote
- [x] Recorded machinery: diesel, mud pump, rotary, slips and a pipe clank
      (Freesound CC0), laid under the synth alarms
- [x] Offline play: a service worker keeps the game on the phone, a "New
      version ready" bar when an update lands (never on a first visit), and
      a home-screen icon
- [x] Cloud backup: every save slot kept online under a cloud code, restored
      by typing the code on another phone (on since 0.7.0.1, once the saves
      Worker with Doghouse in it was uploaded with Kelbo's yes)
- [x] Longlight Passport stamp from the career, the Supporter check and the
      Support Longlight link (no perks yet: Kelbo picks them)
- [x] The site's side: Doghouse in the saves and account Workers' lists, and
      in the Passport registry (Kelbo.Website PRs 603 and 604). Play counts,
      Web Analytics and the Workbench listing came in 0.1.1
- [x] The saves and account Workers uploaded to Cloudflare with Doghouse in
      them (17 December 2026), and cloud backup switched on

## Milestone 8: Coldspring Foothills (done, 0.8.0.0)

The region's rules are in `docs/rules/COLDSPRING.md`, written first as the
plan asks. The work, in the order it lands:

- [x] Rules page: sour gas, hard dolomite, high pressure, the triple, Senior
      driller, the bot's targets
- [x] Region and triple pad rig data, a third hole size, Senior driller
      playable
- [x] Sour gas (H2S) in the sim: the H2S lamp, masks, the 50 ppm stop,
      scavenger, exposure incidents (save version 11)
- [x] Eight Coldspring well templates, through the template checker (with
      a worst-seed casing section check), sour and hard rock drawn per seed;
      found on the way: KICK stayed lit after a kill (pit totals now zero
      when the well opens up dead) and a red DRAG held the casing job on
      the played clock (DRAG and HOLE rest while running casing)
- [x] The kill sheet the player fills in, from Senior driller (kill mud,
      ICP, FCP and strokes to the bit; the pumps wait until it checks out;
      Kill coach fills it in again)
- [x] H2S siren (synth) and the radio calls as text, plus the crew-on-air
      call and a sour-well briefing; Kelbo said yes to the voice quote and
      the Coldspring voice pack is recorded
- [x] Balance bot run on Coldspring against the targets
      (`docs/BALANCE-COLDSPRING.md`): Coldspring pays half the markup
      (`markupScale`); a shut-in with kick fluid but no pressure gets a kill
      sheet
- [x] Release 0.8.0.0 (18 Dec 2026). It also carries the milestone 10 and
      11 work merged by then (directional and Fireweed wells, pads, region
      music, the crew card); those milestones keep their own releases.

## Milestone 9: full 3D cab with the brake (done, 0.7.1.0)

How the landscape cab works is in `docs/CAB.md`; the hook-load model in
`docs/SIM.md`. Kelbo's call (18 Dec 2026): in the landscape cab the brake
handle drives weight on bit, a setting switches back to the WOB fader, and a
rig with the autodriller holds the weight for you. Portrait keeps the fader.

- [x] Hook load in the sim: string weight in mud, the block, drag, the brake
      letting the block down and the string's stretch turning that into
      weight on bit (save version 10, PR 60)
- [x] Landscape and desktop layout: the weight indicator and brake handle
      under the left hand, the window and gauges in front, the lamp panel,
      faders and buttons under the right hand; the "Weight in the cab"
      setting; the toolpush teaches the brake on the first tour
- [x] The cab in 3D: the chair's view, the brake handle, the joystick, the
      screens, the annunciator and the radio handset; drag to look around,
      tap to lean in
- [x] Keyboard map and gamepad
- [x] Release 0.7.1.0 (18 Dec 2026), the first release named Flare Stack.
      Milestone 9 finished before milestone 8, so it takes a 0.7 number and
      Coldspring Foothills keeps 0.8.0.0. Coldspring's code already on main
      stays out of play until its wells land.

## Milestone 10: Fireweed Basin and Ossara Dunes (done, 0.9.0.0)

The rules pages come first: `docs/rules/FIREWEED.md` and
`docs/rules/OSSARA.md`. Kelbo's call (18 Dec 2026): on horizontal wells
the directional driller calls the slides on the radio and the player
slides (rotary at zero, a Toolface switch) and keeps the bit in the zone.

- [x] Rules pages for Fireweed Basin (horizontals and pads) and Ossara
      Dunes (with Toolpush and crew skill)
- [x] Directional wells in the sim: the well path, TVD and MD, kicks in
      the lateral, torque and drag, hole cleaning by inclination (save
      version 12)
- [x] Sliding and the directional driller: the Toolface switch, the
      section gauge, the DD's calls, in-zone %, the "DD slides for you"
      assist
- [x] Fireweed Basin region and its eight horizontal templates; the plan
      screen, par and the Hole view by true vertical depth
- [x] Pads and walking the triple (save version 13, with the crew's stars)
- [x] Toolpush, crew skill and the Crew card
- [x] Oil-based mud on the plan screen (Kelbo, 18 Dec 2026), salt creep
      and washout, heat and the MWD going dark (save version 14)
- [x] The heavy desert rig and the high-temperature MWD
- [x] Ossara Dunes region and its eight templates
- [ ] The full balance bot run on Fireweed and Ossara (a first probe is in
      `docs/rules/OSSARA.md`): left for after the pause (Kelbo, 18 Dec 2026)
- [x] Release 0.9.0.0 (18 Dec 2026). It also carries the milestone 11 work
      merged by then (the jackup and Grey Banks, save version 15) and the
      new bar gauges; those keep their own releases.

## Milestone 11: Grey Banks and Frostbank (in progress)

The rules pages come first: `docs/rules/GREYBANKS.md` (the jackup, the
semi-submersible and Rig manager) and `docs/rules/FROSTBANK.md` (the Arctic
winter rig); the region music is planned in `docs/MUSIC.md`. Much of it
builds on milestone 10 (Toolpush, crew skill, the heavy rig, pads), so it
lands after those.

- [x] Rules pages for Grey Banks and Frostbank, and the music plan
- [x] The sea on the jackup: wave height per 6-hour block, the three-day
      outlook on the plan screen, casing points that wait on weather, who
      pays for them, crane lifts, the wait to jack up (save version 15)
- [x] Grey Banks on the jackup: the rig ($9M, $150k a day, from Toolpush)
      and five shelf wells for Skarholt Offshore
- [ ] The jackup and the semi-submersible: heave and the heave compensator,
      the riser and subsea BOP, gas in the riser and the Divert button, the
      choke line's friction on the kill sheet, riser margin and the
      emergency disconnect, shallow gas
- [ ] The Arctic winter rig: the ice-road season clock, permafrost and the
      mud chiller, gas hydrates and the Glycol button, cold-gelled mud
      (Frostbank is built by the Coldspring thread after 0.8.0.0)
- [ ] Rig manager: turnkey, the fleet of up to three rigs, off-screen wells
      and call-outs (its own save version)
- [ ] The semi-submersible's Grey Banks wells, the balance bot on Grey Banks
- [ ] The 3D window offshore and in the Arctic
- [x] Region music and the Music slider: ten pieces recorded (Kelbo's yes,
      about 6,900 credits), on the assets host, played once then quiet and
      rarely in the cab (docs/MUSIC.md)
- [ ] Release 0.10.0.0

## Between milestones: 0.9.1.0 (18 Dec 2026)

Kelbo's calls on the two missed Coldspring targets, and stuck pipe brought
forward from the backlog (Kelbo, 18 Dec 2026).

- [x] Coldspring pace: a 13,000 ft well now has a median of 26 real
      minutes (was 41). The greedy driver's 0.9 H2S exposures were accepted.
      See `docs/BALANCE-COLDSPRING.md`
- [x] Stuck pipe: differential, pack-off and tight salt; jar it, fish it or
      sidetrack (save version 16, `docs/SIM.md`)
- [x] Release 0.9.1.0

## Next milestones (plan v2)

**Foundation check:** Kelbo and one newcomer each play a whole tour on their own phones,
and the newcomer catches a kick by their second tour.

**Release**: 12, version 1.0.

## Decided since the plan

- Big files may go on assets.longlight.games, in `flarestack/` (Kelbo,
  18 Dec 2026). The page policy allows that folder; the voice packs still
  ship inside the game, and the region music streams from it (milestone 11).

## Open questions (Kelbo's calls)

- Kick's source code or a recording, to copy its exact formulas into the
  tests (and what standpipe pressure read on a connection)
- Name clash for a later Steam listing (a subtitle would help)
