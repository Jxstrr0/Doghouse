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
credits left that month, resetting 4 Jan 2027. Status `quoted` in the sheet
until Kelbo says yes; then the same lines are built as one flow, priced again
on the flow before anything runs, and generated.
