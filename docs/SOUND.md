# Sound

How the game's sound is put together. The crew's voices have their own page,
`docs/VOICES.md`.

- **Pure cues, live sound.** `src/audio/cues.ts` reads the sim and decides
  what should be heard (a lamp going red, a new radio call, a connection
  starting, the hum's pitch and level). `src/audio/synth.ts` makes the noise
  with Web Audio. Every number is in `src/data/tuning/audio.json`.
- **Four sliders** on the pause card: Alarms, Radio, Machinery and Music (milestone 11; music starts at 35%, docs/MUSIC.md).

## Recorded machinery (milestone 7)

Five Freesound CC0 recordings in `public/packs/machinery/`, about 160 kB in
all, fetched once sound starts (never the first load). Credits are in
`credits/ledger.json` and `CREDITS.md`.

| File | From | Plays as |
| --- | --- | --- |
| `engine.mp3` | a large diesel generator | the rig's diesel, faster with the load |
| `pump.mp3` | a pump with a steady stroke | the mud pump, sped up or slowed to the sim's strokes a minute |
| `rotary.mp3` | a drill rig's electric motor whine | the rotary, faster with rpm |
| `slips.mp3` | an air release on an oil rig | slips set and pulled at each connection |
| `clank.mp3` | a metal pipe set down on concrete | the stand stabbed into the box |

- **Loops** are cut so they repeat cleanly: a crossfaded loop of 6 s (the
  pump: exactly 30 of its strokes), with 0.1 s of the same loop before and
  after it in the file. The game loops the middle, so a phone's mp3 decoder
  adding a little delay can't put a click in the loop. Encoded mono, 32 kHz,
  64 kbps.
- **Levels** were matched (A-weighted) to the synth layers they replace, so
  the mix sounds about as before. Tune by ear in `machinery.recorded`.
- **The synth stays as the fallback.** It plays until the recordings load,
  and for good if they can't; once they take over, its oscillators stop.
- **Someone hurt** (a recordable or lost-time call): the machinery drops
  away, the radio waits a beat, then the toolpush makes the call; the rig
  comes back after a few seconds (`incident` in the tuning). No cries or
  injury sounds, ever.
- **Changing a file:** give it a new name (`engine-v2.mp3`) so phones that
  kept the old one offline fetch the new one, add its ledger row, run
  `npm run credits`, and update `MACHINERY_FILES` and `loopSeconds`.
