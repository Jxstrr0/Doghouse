# Region music: the plan

Plan v2.1 puts region music in milestone 11: instrumental tracks made with
ElevenLabs music, "quiet under the machinery; never during well control or
a stop-work", with a Music slider beside Alarms, Radio and Machinery. This
note is the plan for it, written before any credits are spent. Nothing here
is generated until Kelbo says yes to a written quote (CLAUDE.md, Money).

## The tracks

Seven pieces of about two minutes and three short stingers (plan v2.1's estimate: 7 tracks and 3 stingers).

| File | Plays | Feel |
| --- | --- | --- |
| `menu` | start screen, career screen, rig shop | Sundog's theme: warm, steady, a little lonely |
| `esker` | Esker Plains wells | open prairie, slide guitar and a low drone |
| `coldspring` | Coldspring Foothills | foothills cold, darker, a pulse under it |
| `fireweed` | Fireweed Basin | northern bush, long notes, patient |
| `ossara` | Ossara Dunes | dry heat, sparse percussion, a long horizon |
| `greybanks` | Grey Banks | grey swell, low strings, the sea's weight |
| `frostbank` | Frostbank | polar night, glassy and still |
| `sting-td` | a well handed over | a short lift |
| `sting-promotion` | a promotion | a bigger lift |
| `sting-lost` | a lost well, on the report after the scene | low, short, no drama |

No vocals, no lyrics. Each region's prompt names the same small band
(guitar, bass, a drone or pad, light percussion) so the career sounds like
one game.

## When it plays

Kelbo's rule (18 Dec 2026): keep recorded audio modest and never saturate
the game. The rig sounds stay in front; music is the quietest layer and
mostly silence.

- **Once, never looped.** Each piece plays through once and ends.
- **Off the rig floor** (start screen, career, job board, rig shop, plan
  screen, well report): a piece starts on arriving (the region's on its
  screens, the menu's elsewhere), then nothing until `gapMenuSeconds`
  (5 minutes) after it ended.
- **In the cab, rarely**: only once the well has been calm for
  `calmSeconds` (3 minutes) and `gapCabSeconds` (15 minutes) have passed
  since the last piece ended, `cabDuckDb` (−18 dB) under the slider's level.
- **Never during well control or a stop-work**: the music fades out over
  2 s when any lamp turns amber or red, at a shut-in, through a kill or a
  flow check, at a stop-work call or an incident, and in the blowout scene.
  That piece is over; the next waits for the calm and the gap again.
- **Quiet by default**: the Music slider starts at `defaultVolume` (0.35).
- Stingers play once, over the report's opening.

Starting values in `src/data/tuning/music.json`; the rules are
`src/audio/music.ts`.

## Files and loading

- Made at 44.1 kHz, kept as masters in the project's files; shipped as mono
  or joint-stereo MP3 at 96 kbps (about 1.4 MB a track).
- They live on the studio's assets host, in Flare Stack's folder
  (`https://assets.longlight.games/flarestack/music/<name>-v1.mp3`; Kelbo
  OK'd the host for this game on 18 Dec 2026, and the page policy already
  allows that folder). Files go in Jxstrr0/longlight-assets `files/flarestack/`,
  never deleted, a new name for any change, each with its credits row.
- Streamed one at a time, only when a piece starts, never at load: one
  `<audio>` element plays it through Web Audio (a fade, then the Music
  slider's group), so a two-minute piece is never held decoded in memory.
  The host's CORS lets the game's address read them. The service worker
  only handles the game's own address, so the browser's cache keeps them and
  offline play is simply quiet. The player is `src/audio/musicplayer.ts`; the
  first tap that starts the sound also plays a tenth of a second of silence on
  the element, which phones need before it may play later on its own.
- Where the player is, for the rules: the career screen is the menu; the plan
  screen and the report are the well's region; the rest (the blowout scene
  included) is the cab. The stinger plays as the report opens: Lost after a
  blowout, Promotion when that well earned one, otherwise Handed over. A
  save that loads already finished gets none. The tutorial and lesson wells
  start in the cab, so a new player hears no music for the first quarter
  hour.
- Each file gets a row in `credits/ledger.json` before it is used: ElevenLabs
  paid-plan music, with the licence basis (Eleven Music terms: commercial use
  allowed for an indie game earning under US$500,000 a year at a studio under
  US$1,000,000, terms of 9 Oct 2026, as plan v2.1 notes; checked again
  before generating).

## Cost

Quoted at 12,803 credits for all ten, one take each (18 Dec 2026, the
ElevenLabs estimate call); Kelbo said yes on a card the same day. The run
charged about 6,980 credits (974 for each 2-minute piece, 49 to 65 for a
stinger). ElevenLabs flow: "Flare Stack — region music v1". That yes is used
up: any redo or new piece needs a new quote and a yes.
