# Crew voices (milestone 7, audio pass 1)

The Esker Plains voice pack: the crew on the radio. Made with ElevenLabs
`eleven_v4` through the studio's ElevenLabs skill (plan, cast, quote,
generate). **Nothing is generated until Kelbo has seen the quote and said
yes** (CLAUDE.md, Money).

- **Script sheet:** `audio/script.csv`, one row a line: line id, trigger,
  speaker, text, voice, takes, file name, status. Line ids are stable forever
  (`DOG-PUSH-0001`); never renumber a shipped line.
- **Files:** `dog_<character>_<line id>.mp3`, recorded dry. The game adds the
  radio crackle and band-pass, so one clean file serves the radio, the floor
  and the tutorial. Loaded per region, never at first load.
- **Numbers stay on the strip.** The radio strip shows the numbers (pit up
  6.2 bbl, SIDPP 340 psi); the voice says the same call without them, so a
  line never has to be stitched from pieces. Rock calls are one line per rock.
- **Variety.** Lines heard at every connection have six variants; frequent
  calls have two or three. The game picks one at random from the pool (the
  presentation's own random, never the sim's seeded streams).
- **Incidents** (plan v2.1): no cries or injury sounds are recorded. The
  machinery and the radio go quiet for a beat, then the toolpush's stop-work
  call, then what happened in plain words.

## Cast bible

Names checked against the studio catalogue's taken list
(`docs/LONGLIGHT-STUDIO.md`, section 8) and `docs/NAMES.md` on
17 Dec 2026. Voices are picked from the free ElevenLabs library previews;
the alternates are there if a pick doesn't land once heard.

| Role (code) | Name | Character | Voice (alternates) |
| --- | --- | --- | --- |
| Toolpush (`toolpush`, PUSH) | Gord Brandvold | Thirty years on Tallgrass rigs, runs Sundog's single. Dry, steady, never shouts unless it's time to leave the rig; teaches by saying what he'd do. | Vane, rugged and gravelly (A. Michael Smith; Gonge) |
| Mud logger (`mudLogger`, MUD) | Noor Haddad | Sits in the logging shack with the gas trace and the pit totals. Wry, quick, first to see trouble and says so plainly. | Veronika, wry and lively (Allison) |
| Derrickhand (`derrickhand`, DERR) | Shay Lindqvist | Works the monkey board and the mud pumps; feels the bit through the pipe. Easy-going, sparing with words. | Noah, relaxed and natural (Eric) |
| Floorhand (`floorhand`, FLOOR) | Mitch Kowalczyk | Second winter on the floor, runs the tongs and slips at every connection. Keen, a little loud, says sorry fast. | Cole, young and casual (Eric) |
| Company man (`companyMan`, CMAN) | Ray Tobiasson | The operator's rep on site for footage and turnkey jobs. Polite, counts every dollar, writes the report the office reads. | Akh, strong and sharp (Alex, upbeat) |
| Sundog dispatcher (`dispatcher`, DISP) | Bev Szabo | Runs Sundog's office in town: the job board, the crews, the bad-news calls. Warm, organised, keeps it short. | Allison, calm and friendly (Bri) |

Crew are referred to as "they" in every line about someone who got hurt.

## The Esker Plains pack

108 lines, one take each: toolpush 59, mud logger 20, floorhand 15,
derrickhand 4, company man 5, dispatcher 5. Covers every crew radio call the
sim makes today, plus the milestone 6 calls (near miss, stop work,
recordable, lost-time, freeze-ups, shallow water flow, the first-near-miss
safety hint), the company man and the dispatcher. The toolpush's tutorial
tips are a later batch, once their words have settled in play.

Quote (17 Dec 2026, from the connector's free estimates; `eleven_v4`
prices this account at 0.541 credits a character, tags included): about
**3,170 credits** at one take, about 6,330 at two. The account had 56,996
credits left that month, resetting 4 Jan 2027. Kelbo said yes to one take a line.

## Recorded (17 Dec 2026)

- Generated once from the ElevenLabs flow "Doghouse — Esker Plains voice pack
  v1": **3,166.5 credits**, the same as the quote, no failures, no retries.
  Every row in `audio/script.csv` is `generated` with its generation id.
- **Masters** (128 kbps mp3 as delivered) are kept outside the repo, in the
  project's files (`doghouse-voice/esker-v1/`), with a takes list.
- **In the game:** `public/packs/voice-esker/`, re-encoded for a radio: mono,
  24 kHz, 48 kbps, tags stripped (`ffmpeg -ac 1 -ar 24000 -b:a 48k
  -map_metadata -1`). 108 files, about 2.35 MB, 381 seconds. Streamed like
  the rig pack, never at first load; a file is fetched the first time its
  line plays.
- **Which line plays:** `src/data/voice/esker.json` maps every sim radio key
  to its pool of lines, plus game events (COST lamp, contract start, job
  board, promotion) that have no radio key. `tests/audio/voice.test.ts` fails
  if a line has no file, script row or credit, if a file isn't used, or if a
  radio call the sim makes has no voice and isn't on the short not-voiced
  list (pit tallies, freeze-up and steam steps, crew changes).
- **Playback** (`src/audio/synth.ts`, `createVoices`): the mic click, then the
  line through a band-pass, a soft clip and a little static, then the
  release hiss. One voice on air; a more urgent call cuts in, otherwise one
  waits its turn and is dropped if it goes stale. The Radio slider sets the
  level and its preview plays a line. Calls with no voice keep the beeps.
- **Credits:** one ledger row per file (`voice-001` to `voice-108`), licence
  ElevenLabs, written into `CREDITS.md`.

## Redoing a line

A redo spends credits, so it needs its own quote and Kelbo's yes first. Keep
the line id, change the text or tags on the flow's node, quote that one line,
generate once on a yes, re-encode it as above under the same file name with
`_t2` added, point `esker.json` and the ledger row at the new file, and keep
the old file until the new one has shipped.

## The Coldspring Foothills pack (milestone 8)

22 lines, one take each, same cast and voices as Esker: toolpush 14, floorhand
4, mud logger 2, derrickhand 2. Script sheet: `audio/script-coldspring.csv`
(line ids carry on from the Esker pack). Agreed with the milestone 8 build
thread on 18 Dec 2026 so the voice matches the radio text:

- the eight sour gas calls (`radio.h2sWarn`, `h2sMasks`, `h2sStop`, `h2sGo`,
  `h2sClear`, `h2sExposure`, `h2sTreat`, `h2sTreated`), the warn, masks and
  stop calls with two variants each;
- `radio.h2sOnAir` (floorhand, the crew is on breathing air) and
  `radio.h2sBriefing` (toolpush, tour start on a sour well; the strip gives
  the depth, the voice doesn't);
- the Senior driller's kill sheet: `radio.killSheetYours`,
  `radio.killSheetWrong` (two variants; the strip names the line) and
  `radio.killSheetRight`;
- two leftovers: `radio.overload` (milestone 9's brake, two variants) and
  `radio.washout`.

Left out on purpose: no company man or dispatch lines (no Coldspring events
for them in milestone 8), no flare or hard dolomite call (nothing in the sim
says one).

- **Quote** (18 Dec 2026, the connector's free estimate on the exact nodes):
  780 credits at one take. Kelbo said yes to one take.
- **Recorded** (18 Dec 2026) from the ElevenLabs flow "Flare Stack — Coldspring
  voice pack v1": **780 credits**, the same as the quote, no failures, no
  retries (the service queued a few for a concurrency limit and finished them
  itself, at no extra cost). Every row of the sheet is `generated` with its
  generation id. The account had 53,049 credits left that month.
- **Masters** (128 kbps mp3) in the project's files,
  `doghouse-voice/coldspring-v1/`, with a takes list.
- **In the game:** `public/packs/voice-coldspring/`, encoded like Esker's (mono,
  24 kHz, 48 kbps). `src/data/voice/coldspring.json` has the same shape as
  `esker.json`; `src/audio/voice.ts` reads both packs (`VOICE_PACKS`), and a
  call is voiced in one pack only. 19 lines are wired: PR 75, then the
  briefing and on-air lines (PR 80), then `radio.killSheetYours`.
- **Kept modest** (Kelbo, 18 Dec 2026: recorded voice only for key callouts,
  danger, tutorial and prep). So `radio.killSheetWrong` and
  `radio.killSheetRight` stay radio text. Their three takes (DOG-PUSH-0070 to
  0072) are paid for and kept with the masters, but are not in the game.
