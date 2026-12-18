# Saves

How Flare Stack keeps a tour. Milestone 3 builds this up in steps: the save code
first, then three slots with autosave, then save safety.

## The save code (`FLR1:`, and `DOG1:` from before the rename)

`src/game/save/code.ts`, adapted from Lombard. A save is JSON, packed with
deflate (fflate), written in base64url and followed by a short checksum:

    FLR1:<packed save>.<checksum>

Pasting forgives what chat and notes apps do (spaces, line breaks, curly
quotes, dashes, a lowercase prefix, words around the code). Anything else is
refused with a message from the string table (`save.error.*`). Codes are
decoded on the phone only: never send, log or commit a player's code.

## Where saves live

- **The tour being played**: localStorage `flarestack.tour.v1`, written every
  5 seconds of play, on pause and when the page hides. localStorage finishes
  before a page closes, so this copy is always the newest.
- **Three save slots**: IndexedDB database `flarestack`, store `slots`, keyed
  by slot number (`src/game/save/slots.ts`, a small wrapper with no
  library). The slot being played is written at each connection, each lamp
  change, on pause and on hide. Where IndexedDB won't open, the slots use
  localStorage `flarestack.slot.<n>`; with no storage at all the slots hide.
- **Which slot is being played**: localStorage `flarestack.slots.v1`. A save
  from before slots (0.2.0.0) becomes slot 1's tour.
- Switching slots writes the tour being played into its slot first; if that
  write fails, the switch is refused so nothing is lost. An empty slot starts
  a new tour on the Next well.
- **Two tabs**: when another tab saves the tour (the `storage` event), this
  tab stops saving and its pause card offers "Load the newer save", so an
  older copy never lands on top of a newer one.

## Saves from when the game was called Doghouse

Kelbo renamed the game Flare Stack on 18 Dec 2026 (a Steam name clash), and it
moved from doghouse.longlight.games to flarestack.longlight.games. Browsers keep
saves per address, so `src/game/save/moved.ts` brings them across at boot,
before anything reads a save. It never deletes an old copy.

- **Old names on this address** (once, `flarestack.moved.local`): `doghouse.*`
  keys and the IndexedDB `doghouse` slots are copied to the `flarestack` names
  wherever those are empty.
- **From the old address** (on the live game only, until it answers,
  `flarestack.moved.v1`, five tries at most): a hidden frame opens
  `https://doghouse.longlight.games/move.html`, served by the studio's
  `longlight-moved` Worker (Kelbo.Website `.github/worker/moved.js`). It posts
  the old keys and slots to this address only; the page policy allows that one
  frame. With no tour here yet, everything comes across as it was. Otherwise
  empty keys are filled, old slots go into empty slots, and the old tour being
  played gets a free slot; whatever doesn't fit stays at the old address.
- **Codes**: new save codes start `FLR1:`; `DOG1:` codes, backup files and
  cloud copies still load (the checksum covers whichever prefix the code has).
- **Cloud backup**: the saves Worker's `flarestack` folder keeps its rows under
  `doghouse`, so a cloud code made before the rename finds its copy.

## What a save holds

`SaveData` in `src/game/save/migrations.ts`: the save version, the tour
(`TourState`), the fader positions, the guided tour's progress and **the well
itself**. A loaded tour plays on its own copy of the well
(`useSavedWell` in `src/sim/data.ts`), so retuning a well file never changes a
tour someone is part way through. A new tour goes back to the well file.

## Save versions

The save version is `TOUR_STATE_VERSION` (`src/sim/tour.ts`). Saves from
0.2.0.0 (version 5) onward must always load.

**Any change to the shape of `TourState` or `SaveData`:**

1. bump `TOUR_STATE_VERSION`;
2. add a step to `MIGRATIONS` that turns the old shape into the new one;
3. add a fixture for the new version in `tests/fixtures/saves/` (a real save
   made by that build) and a test that it loads and plays on.

Never edit or regenerate an old fixture: they are what players' saves looked
like.

| Version | Release | What changed |
| --- | --- | --- |
| 5 | 0.2.0.0 | The first save players could keep. |
| 6 | 0.5.0.0 | The tour carries its well plan (`tour.plan`: contract, bit, casing points, par, rate, budget). A version 5 tour gets the well's default plan on the bit it was already running, and keeps the budget its well copy had. |
| 7 | 0.5.0.0 | The tour logs its depth every 15 game minutes and when the well ends (`tour.log`), for the well report's drilling curve. A version 6 tour starts with an empty log, so its report draws only the part played after the update. |
| 8 | 0.6.0.0 | The career: a save holds the career it belongs to (`career`, null for free play). The tour carries the rig's kit (`tour.kit`), the assists (`tour.assists`, `tour.assistedEver`), the gas readout (`gas.shownUnits`, which lags without a gas detector) and the Auto flow check's flag (`flowCheck.thenConnection`). A version 7 tour was free play: it gets the free-play rig's kit (pit sensors and a gas detector), no assists and no career, so it plays on exactly as before. |
| 9 | 0.6.0.0 | The crew and the cold: `tour.crew` (incidents, a crew member down, a lost-time stop, the task under way), `tour.freeze` (ice, steaming), `tour.weather` (today's offset), `tour.water` (water on its way up), `truth.flows` (shallow water sands that flow), `shoe.washedPpg`, `live.airTempF`, and two new random streams, `weather` and `incident`. A version 8 tour starts with a clean crew and dry lines, its new streams start from its seed, and its truth keeps no shallow water flow. |
| 10 | 0.9.0.0 | The string under the brake: `tour.string` (how far the bit sits off bottom, and the weight on it) and the weight indicator in `live` (`hookLoadKlb`, `offBottomKlb`, `bitOffBottomFt`). A version 9 tour that was drilling keeps the fader's weight on bottom; any other is picked up 5 ft off bottom, as the crew leaves it. |
| 11 | 0.8.0.0 | Sour gas on Coldspring Foothills: `tour.h2s` (raw and shown ppm, scavenger left, mixing time left, the crew's breathing air, the 50 ppm stop, the peak) and `sour` on a well's layers. A version 10 tour is on a sweet well, so it starts with no H2S, no scavenger and the crew off air. |
| 12 | 0.9.0.0 | Directional wells: the saved well may carry a planned path (`well.path`: kickoff, build rate, lateral), and `tour.path` holds the bit's inclination and TVD, the surveys, the toolface, the slide under way, the in-zone footage and the directional driller's call; `tour.stalled` (the top drive), the `steer` random stream and the new `live` readings (TVD, inclination, weight at the bit, friction, torque, sliding). A version 11 tour is on a vertical well, so it has no path. |
| 13 | 0.9.0.0 | Pads and the crew's skill: `career.pad` (the template, the pad's seed, how many wells, how many done; null between pads), `career.crew` (stars 1 to 5, clean wells toward the next star) and `tour.crew.stars` (the stars the tour plays: the career's from Toolpush, otherwise 3). A version 12 career is between pads with Sundog's 3-star crew and its tour's crew is 3 stars, which plays exactly as before. |
| 14 | 0.9.0.0 | Salt, heat and the mud system: `tour.salt` (`tightPct`, how far open salt has closed in; `washoutPct`, how much it has washed out in water-based mud), `tour.heat` (the bottom of the hole's temperature, whether the MWD is dark, a drilling break the MWD missed waiting for bottoms-up, and the crew's heat rule) and `plan.mud` (`water` or `oil`; left out means water). A version 13 tour has no salt closing, the bottom at the temperature its TEMP gauge last read, the MWD alive and water-based mud: no earlier well has salt or that heat, so it plays exactly as before. |
| 15 | 0.10.0.0 | The sea offshore (Grey Banks on the jackup): `tour.sea` (the wave heights ahead, a weather wait under way, its seconds so far, the mud brought aboard toward the next crane lift; null on land), the `sea` random stream, and `well.waterDepthFt`. An older tour is on land, so it has no sea; its `sea` stream starts from its seed. |
| 16 | 0.9.1.0 | Stuck pipe: `tour.stuck` (the string held, its kind, where, jar hits, a jar hit or fishing or sidetrack under way; what fishing has cost; times stuck and sidetracks) and the `stuck` random stream. An older tour has never stuck; its `stuck` stream starts from its seed. |

## Save safety

`src/game/save/safety.ts`, adapted from Lombard.

- **Keep my storage:** once a tour reaches `progressSeconds`
  (`src/data/tuning/save.json`, one game hour), the game asks the browser
  once a visit to keep its storage (`navigator.storage.persist()`). Chrome
  and Safari decide quietly; Firefox may ask the player. The Backups group
  says whether the browser promised.
- **Backup file:** "Save a backup file" makes
  `flarestack-backup-YYYY-MM-DD.txt` with one line per slot (`Slot 2: FLR1:...`)
  and hands it to the share sheet (Save to Files on iPhone), or downloads it.
  "Load a backup file" reads one back and, after a hold, puts each tour in its
  slot. A file holding a single bare code goes in the paste box instead.
- **Last backup:** copying a save code or saving a backup file counts.
  It's kept in localStorage `flarestack.backup.v1`.
- **Reminder:** with progress and no backup for `backupReminderDays` (14),
  a quiet amber line shows at the top of the pause card.
