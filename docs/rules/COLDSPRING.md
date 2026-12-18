# Coldspring Foothills: rules page

Plan v2.1 asks for each region's signature troubles to be written down as
formulas and tuning rows before they are built. This is Coldspring
Foothills', for milestone 8. The numbers are starting values: the balance
bot (`npm run balance`) settles them against the targets in section 8.

Coldspring Foothills is western Tallgrass deep gas: vertical wells of
10,000 to 16,000 ft in the foothills, drilled on the **triple pad rig**,
which a **Senior driller** runs. Its troubles are **sour gas (H2S)**, **hard
dolomite** and **high pressure** under a forecast that is only good to
±0.5 ppg. Freeze-ups, crew incidents and the CREW lamp work as on Esker
Plains (`docs/rules/ESKER.md`); shallow water flows are rare here.

All game-time durations below are game seconds or minutes. Depths are ft,
pressures psi, mud weights ppg, temperatures °F, H2S in ppm at the shakers.

## 1. The region

| Tuning (`regions.json`, `coldspring`) | Value | Why |
| --- | --- | --- |
| `depthFt` | 10,000 to 16,000 | plan v2, Regions |
| `offsetPpg` | 0.5 | plan v2: Coldspring and Grey Banks ±0.5 |
| `transitionChance` | 0.4 | overthrust country: a flagged zone is real more often than on the plains |
| `tempGradientPer100Ft` | 1.0 | plan v2: a 15,000 ft well is 200 °F at the bottom |
| `climate.monthMeanF` Jan to Dec | 9, 12, 21, 34, 45, 53, 59, 57, 48, 36, 22, 12 | foothills normals: a touch colder in summer than the plains |
| `climate.daySpreadF` | 13 | chinooks: a January day can swing from −30 °F to above freezing |
| `climate.swingF` | 10 | |
| `shallowWater.chance` | 0.1 | the foothills' shallow sands are mostly tight |

## 2. The triple pad rig

The third rig, from Senior driller. A Coldspring well needs it: none of the
region's wells fit the double's 12,000 ft reach with its hook load.

| Tuning (`rigs.json`, `triple`) | Value | Plan v2 |
| --- | --- | --- |
| `maxDepthFt` | 20,000 | 20,000 ft measured |
| `hookLoadKlb` | 750 | 750 klb |
| `pumps` | 3 | 3 pumps |
| `gpm` | 0 to 1,300 | 600 to 1,300 gpm drilling |
| `wobKlb` | 0 to 80 | |
| `rpm` | 0 to 200 | |
| `mudPpg` | 9.0 to 17.0 | room for the deep gas |
| `standFt` | 93 | three joints a stand (Kelbo, 17 Dec 2026) |
| `connectionMinutes` | 3 | top drive, as the double |
| `surfaceHoleIn`, `intermediateHoleIn`, `holeIn` | 17.5, 12.25, 8.75 | plan v2: 17.5 in, then 12.25 in, then 8.75 in |
| `pipeOdIn` / `pipeIdIn` | 5 / 4.276 | 5 in drill pipe |
| `bopPsi` | 10,000 | high pressure: a 10k stack |
| `dayRate` | $32,000 | between the double ($20k) and the heavy rigs |
| `price` | $1,200,000 | traded in like the double: $900k to pay after trading in a bare double (my pick, for the balance bot to check) |

The autodriller comes with the rig (plan v2: "top drive, autodriller, 3
pumps"): a triple starts with it on, so it can't be bought for one. The
hook-load model (`hookload.json`) uses its default row until the triple gets
its own collars and block.

The hole sizes are new: the single and double drill one surface hole and
one main hole; the triple drills a **third size**, 12.25 in from the
surface shoe to the intermediate casing, then 8.75 in below it. The
annulus volume, the bottoms-up time and the kill sheet's annulus capacity
all follow the section the bit is in.

## 3. Sour gas (H2S)

Some gas-bearing layers are **sour** (`sour` on the layer: how much H2S its
gas carries, as ppm at the shakers per gas unit). Once the bit has opened a
sour layer below the last casing shoe, every gas unit at the shakers
carries the sourest open layer's H2S: the background gas, connection gas
and kick gas alike. Casing over the zone shuts it off. (As built in
`src/sim/h2s.ts`; the gas model doesn't track which layer each unit came
from, and in a sour field the gas is sour through the whole open hole.)

```
H2S_raw   = gas units at the shakers × sourPpmPerUnit[sourest open layer]
H2S_shown = H2S_raw × (1 − scavengerEfficiency)   while the mud holds scavenger
          = H2S_raw                               otherwise
```

The sensor at the shakers reads live on every rig: a sour well can't be
drilled without one, so it isn't an upgrade. Its gauge is on the third
gauge page and reads 0 on a sweet well.

A template marks a layer sour with a range (`sour: [low, high]` ppm per
unit); `generateWell` draws the layer's value, and the truth offset leaves
it alone. With 5 to 20 units of background gas and a sour layer at 1 ppm a
unit, an open sour zone reads 5 to 20 ppm: the lamp flickers amber. A kick
from it, 200 units or more at the shakers, reads in the hundreds.

| H2S at the shakers | What happens (plan v2 lamp table) |
| --- | --- |
| 10 ppm (`alarms.json` `h2s.warnPpm`) | H2S lamp amber; the mud logger calls it. Slows the clock. |
| 15 ppm (`dangerPpm`) | H2S lamp red; the crew goes to breathing air (**masks**), the toolpush on the radio. |
| 50 ppm (`stopPpm`) | **Drilling stops** until scavenger is in the mud: the bit can't make hole (weight on bit does nothing) while the crew is on air at the shakers. The pumps keep circulating, which is what gets the gas out. |

**Masks.** It takes the crew `maskUpMinutes` (2) to get on air after the
15 ppm call. On air, connections take `maskConnectionFactor` (1.5) times as
long and every crew task's incident chance is `maskIncidentFactor` (1.5)
times higher (heavy gear, hard to hear). They come off when the reading has
been under 10 ppm for `maskClearMinutes` (15).

**Exposure.** If the reading passes `exposurePpm` (100) before the crew is on
air, that is an **H2S exposure**: a recordable incident on the safety record
(a hand off the floor until the crew change, as any recordable) with its own
cause, −10 reputation in place of the recordable's −3 (plan v2;
`economy.json` `h2sExposure`), and the incident card says what happened.
Everyone else goes on air at once, so one spike is one exposure. The early warnings (the GAS lamp, the 10 ppm amber) are there
to give the crew time.

**Scavenger.** "Treat mud" (the casing button turns into it while the lamp
is lit and the mud holds none) is a crew task: it rolls for an incident as
mixing mud does, takes `treatMinutes` (20) of mixing and costs
`scavengerDollarsPerBbl` ($6) for every bbl in the pits (`pitsBbl`, 400)
and the hole. The mud then holds `scavengerPpmHours` (4,000 ppm-hours) of
scavenger, used up at the raw H2S rate:

```
capacity −= H2S_raw × dt_hours        (while the pumps are on)
```

While some is left, `scavengerEfficiency` (0.9) of the H2S is caught. A
drilling stop lifts once the mud holds scavenger and the shown reading is
under 50 ppm. (Weighting up doesn't dilute the scavenger in this build.)

**Flare.** Gas circulated out of a shut-in kick goes through the choke and
the mud-gas separator to the flare, not across the shakers: during a kill
the reading is `throughChokeShare` (0.2) of what it would be.

## 4. Hard dolomite

The rock table already has dolomite (450 ft/hr with a new PDC at 40 klb and
180 rpm, tricone factor 1.0, wear 1.8 per 100 ft). Coldspring's deep
dolomite is harder: a template gives the layer a `hard` range (drawn per
seed, 1.3 to 1.8), a factor on both the rate and the wear. At 1.5 a PDC
drills 300 ft/hr and wears 2.7% per 100 ft: a 1,500 ft dolomite eats 40% of
a bit. A tricone drills at the same rate there but feels only half of the
extra wear (`hardTriconeWearShare` 0.5 in drilling.json: at 1.5 it wears
1.25 times its normal rate, not 1.5), so the bit choice on the plan screen
matters: a PDC is faster above, a tricone lasts through it. PDC bit bounce
on hard rock (milestone 5) applies as it does now.

## 5. High pressure

Coldspring's deep gas sits at 12.6 to 14.5 ppg forecast pore pressure,
under 16 to 18 ppg fracture, with a possible transition zone flagged on the
plan in most wells. The ±0.5 ppg truth band and the transition (up to
1.5 ppg more) make the forecast less trustworthy than on Esker, and the 10k
BOP is what lets the kill hold.

As built (balance probe, 18 Dec 2026): the first templates set the
intermediate casing in ordinary shale and a careful driver lost five of
eight wells, every time because the kill mud broke that shoe. So the well
checker now proves each section against the worst seed (`sectionCheck`,
`docs/WELLS.md`), and every template seats its intermediate casing in a
300 ft tight anhydrite (17 to 17.9 ppg fracture) above the transition.

## 6. Senior driller## 6. Senior driller

Rank 3, from the existing line in `career.json` (5 wells as a driller and
reputation 40, counted since the last promotion; a lost-time incident
starts the count again). `playableRanks` gains `senior`. A Senior driller:

- may own the triple (trade-in as now), and takes footage and daywork;
- sees Coldspring wells on the job board (they need reputation 40 and up);
- **fills in the kill sheet** (plan v2: "filled in automatically at Relief
  driller and Driller ... filled in by the player from Senior driller"). The
  sheet shows the inputs (SIDPP, SICP, pit gain, slow-rate pressure, mud
  weight, depth, the string and annulus capacities) and the player types or
  steps the kill mud weight, ICP, FCP and strokes to the bit. A wrong line
  is marked, with the formula, before the kill starts; the assist "Kill
  coach" fills it in again.

  As built: the open sheet shows what to work from (SIDPP, SICP, mud
  weight, depth, the slow rate, string and annulus volumes, pump output,
  kick size, MAASP) and four boxes in the player's units. "Check the sheet"
  marks each line Right, or Not right with its formula, and the toolpush
  answers on the radio. A line passes within a small slip (kill mud from
  just under the worked weight to 0.1 ppg over the mixed weight; pressures
  and strokes within 2%, at least 15 psi or 10 strokes: `well.json`
  `kill.sheetCheck`). The pumps stay off until it checks out. After a
  failed kill the toolpush's "new kill sheet" call still names the kill
  mud; the other three lines stay the player's. No save change.

Moving from Esker to Coldspring is a rig move like any other; the board
offers both regions' wells to a Senior driller.

## 7. Voices and sound

The H2S calls (mud logger at 10 ppm, toolpush at 15 and 50, the crew on air)
and an H2S siren. The siren is a synth cue (free). The voice lines go on a
script sheet with an ElevenLabs quote for Kelbo's yes before anything is
generated; until then the radio shows the words with the radio crackle, as
it does for any line without a recording.

As built: when the H2S lamp goes red, the siren wails (a filtered sawtooth
sweeping 480 to 1,100 Hz, three rises and falls; audio.json `siren`)
instead of the horn; the horn still sounds if another lamp goes red with
it. While H2S is the only red lamp, the quiet reminder every 12 seconds is
one siren cycle. The floorhand says the crew is on air
(`radio.h2sOnAir`) once the masks are on, and on a sour well the toolpush's
morning briefing names the sour zone (`radio.h2sBriefing`). Kelbo said yes
to the voice quote on 18 Dec 2026; the recorded lines are wired by the
voice thread.

## 8. Targets for the balance bot

| Target | Value |
| --- | --- |
| Careful driver | finishes every Coldspring template over 50 seeds with no blowout and no H2S exposure |
| Greedy driver | at least one H2S exposure in 20 sour wells (the warnings are real); 0.9 accepted (Kelbo, 18 Dec 2026) |
| H2S | a careful driver treats the mud before the first 50 ppm stop on at least 4 of 5 sour wells |
| Kicks | still 10 bbl in 30 to 90 real seconds from the first sign (left until the newcomer playtest, Kelbo, 18 Dec 2026) |
| Money | a Coldspring well pays two to four Esker wells' profit; the triple pays back in 5 to 8 Coldspring wells |
| Reputation | Senior driller by about well 8 for a careful player (as now) |
| Time | a 13,000 ft well plays in 25 to 40 real minutes for a careful driver, aiming nearer 25 (Kelbo, 18 Dec 2026) |

To get there (18 Dec 2026): quiet drilling runs twice as fast in Coldspring
(regions.json `quietDrillingScale`, back to the played clock on any warning
sign or crew call), one kill circulation takes at most 4 real minutes there
(`killCirculationMaxRealMinutes`), and the shut-in reading waits up to 20
game minutes (drilling.json `shutIn.maxSettleMinutes`) so a deep kill is done
in one circulation instead of two or three.

## 9. Save

Sour gas is save version 11 (version 10 is milestone 9's hook load): the
layer's `sour` value travels in the saved well, and `tour.h2s` holds the
raw and shown ppm, the scavenger left, the mixing time left, the crew's air
and when it went on, the stop and the tour's peak. A version 10 save is on a
sweet well, so it loads with no H2S, no scavenger and the crew off air. The
triple's hole sizes and Senior driller needed no save change; a hard
dolomite factor, if templates get one, travels in the saved well too.
