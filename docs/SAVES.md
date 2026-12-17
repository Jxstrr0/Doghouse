# Saves

How Doghouse keeps a tour. Milestone 3 builds this up in steps: the save code
first, then three slots with autosave, then save safety.

## The save code (`DOG1:`)

`src/game/save/code.ts`, adapted from Lombard. A save is JSON, packed with
deflate (fflate), written in base64url and followed by a short checksum:

    DOG1:<packed save>.<checksum>

Pasting forgives what chat and notes apps do (spaces, line breaks, curly
quotes, dashes, a lowercase prefix, words around the code). Anything else is
refused with a message from the string table (`save.error.*`). Codes are
decoded on the phone only: never send, log or commit a player's code.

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
