# Region music: the plan

Plan v2.1 puts region music in milestone 11: instrumental tracks made with
ElevenLabs music, "quiet under the machinery; never during well control or
a stop-work", with a Music slider beside Alarms, Radio and Machinery. This
note is the plan for it, written before any credits are spent. Nothing here
is generated until Kelbo says yes to a written quote (CLAUDE.md, Money).

## The tracks

Seven tracks of about two minutes, each made to loop, and three short
stingers (plan v2.1's estimate: 7 tracks and 3 stingers).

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

- **Off the rig floor** (start screen, career, job board, rig shop, plan
  screen, well report): the region's track (the menu track off a region's
  screens) at the Music slider's level.
- **In the cab**: the region's track `cabDuckDb` (−18 dB) under its level,
  under the machinery, only while the well is calm.
- **Never during well control or a stop-work**: the music fades out over
  2 s when any lamp turns amber or red, at a shut-in, through a kill or a
  flow check, at a stop-work call or an incident, and in the blowout scene.
  It comes back over 8 s after `calmSeconds` (120 real seconds) with every
  lamp dark.
- Stingers play once, over the report's opening, then the track fades in.

Starting values in `src/data/tuning/audio.json` `music`.

## Files and loading

- Made at 44.1 kHz, kept as masters in the project's files; shipped as mono
  or joint-stereo MP3 at 96 kbps (about 1.4 MB a track).
- They live on the studio's assets host, in Flare Stack's folder
  (`https://assets.longlight.games/flarestack/music/<name>-v1.mp3`; Kelbo
  OK'd the host for this game on 18 Dec 2026, and the page policy already
  allows that folder). Files go in Jxstrr0/longlight-assets `files/flarestack/`,
  never deleted, a new name for any change, each with its credits row.
- Loaded per region when a well in it is first opened, never all at start;
  the service worker keeps the ones played (as the voice packs).
- Each file gets a row in `credits/ledger.json` before it is used: ElevenLabs
  paid-plan music, with the licence basis (Eleven Music terms: commercial use
  allowed for an indie game earning under US$500,000 a year at a studio under
  US$1,000,000, terms of 9 Oct 2026, as plan v2.1 notes; checked again
  before generating).

## Cost

Plan v2.1's estimate (17 Dec 2026): about 12,500 credits for seven 2-minute
tracks and about 700 for three stingers. A fresh quote from the ElevenLabs
estimate calls (free) goes to Kelbo on a card first, with the account's
credits left; one yes covers one batch. Music can be made region by region
instead if he'd rather spread it out.
