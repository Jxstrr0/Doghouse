# Ossara Dunes: rules page

Plan v2.1 asks for each region's signature troubles to be written down as
formulas and tuning rows before they are built. This is Ossara Dunes', for
milestone 10, with the **Toolpush** rank and **crew skill** that open it.
The numbers are starting values: the balance bot (`npm run balance`)
settles them against the targets in section 9.

Ossara Dunes is the career's first job abroad: deep vertical wells of
15,000 to 20,000 ft in a desert salt basin for Ossara National Oil, on the
**heavy desert rig**, which a **Toolpush** runs. The troubles are **salt
creep**, **heat** (bottomhole 250 °F and up) and a **narrow window** under
the salt. Crew incidents and the CREW lamp work as on Esker Plains
(`docs/rules/ESKER.md`); there are no freeze-ups, and the summer heat is
hard on the crew instead.

All game-time durations below are game seconds or minutes. Depths are ft,
pressures psi, mud weights ppg, temperatures °F.

## 1. The region

| Tuning (`regions.json`, `ossara`) | Value | Why |
| --- | --- | --- |
| `depthFt` | 15,000 to 20,000 | plan v2, Regions |
| `offsetPpg` | 0.6 | plan v2: Ossara Dunes ±0.6 |
| `transitionChance` | 0.5 | pressure under the salt is the region's surprise |
| `tempGradientPer100Ft` | 1.2, a template may vary it 1.1 to 1.4 | plan v2: a 20,000 ft well is 290 °F; at 1.4 it is 330 °F |
| `climate.monthMeanF` Jan to Dec | 58, 62, 70, 80, 90, 95, 97, 96, 91, 82, 70, 61 | inland desert |
| `climate.daySpreadF` | 5 | the weather barely changes from day to day |
| `climate.swingF` | 16 | but the desert night is cold and the afternoon hot |
| `shallowWater.chance` | 0 | |

The operator is Ossara National Oil (`docs/NAMES.md`). Ossara wells need
the heavy desert rig, so a Toolpush, and reputation 60 and up.

## 2. The heavy desert rig

The fourth rig, from Toolpush (plan v2: "heavy and offshore rigs").

| Tuning (`rigs.json`, `heavy`) | Value | Plan v2 |
| --- | --- | --- |
| `maxDepthFt` | 25,000 | 25,000 ft |
| `hookLoadKlb` | 1,000 | 1,000 klb |
| `pumps` | 4 | 4 pumps |
| `gpm` | 0 to 1,600 | 700 to 1,600 gpm drilling |
| `wobKlb` | 0 to 100 | |
| `rpm` | 0 to 180 | |
| `mudPpg` | 9.0 to 19.0 | room for the salt and what's under it |
| `standFt` | 93 | ~93 ft |
| `connectionMinutes` | 3 | top drive |
| `surfaceHoleIn`, `intermediateHoleIn`, `holeIn` | 17.5, 12.25, 8.5 | |
| `pipeOdIn` / `pipeIdIn` | 5.5 / 4.778 | heavier pipe for the depth |
| `bopPsi` | 15,000 | 15k BOP |
| `torqueLimitKftLb` | 50 | |
| `dayRate` | $48,000 | |
| `price` | $2,600,000 | traded in like the triple |
| `comesWith` | `autodriller` | top drive and autodriller, as the triple |

It gets its own `hookload.json` row (heavier collars and block), as the
triple did. Its 3D look reuses the triple's until the rig art is redone.

## 3. Salt

Ossara templates carry a thick salt (2,000 to 4,000 ft, the rock table's
`salt`) between the surface casing and the intermediate casing, which is
set just under its base. Salt does two things.

**It creeps.** Salt flows like very stiff putty and closes in on the hole
unless the mud holds it back, faster the hotter it is:

```
holdPpg   = saltHoldPpg + saltHoldPpgPerF × (T_salt − 200)        (14.5 ppg at 200 °F, +0.02 ppg per °F)
creep     = creepPctPerHourPerPpg × max(0, holdPpg − MW)           (2% an hour for each ppg short)
tightPct += creep × hours                                         (whenever the salt is open)
tightPct −= reamPctPerHour × hours                                (20% an hour while rotating at 60 rpm or more with the pumps on)
```

`tightPct` (0 to 100) sits beside the cuttings bed and swelling: it lowers
HOLE %, adds `dragPerTightPct` (0.8) to the drag over the clean hole, and
shows as overpull when the crew picks up for a connection (the floorhand
calls "tight on the connection" past 10%). Pipe left still in the salt
with `tightPct` over `stuckTightPct` (50) for 2 minutes is stuck, and
frees by the jar sequence like any stuck pipe. Casing over the salt ends
it.

A salt reaching down to 10,000 ft is 170 °F at its base and wants 13.9 ppg
to stand still there. Heavy mud holds it, but heavy mud is what breaks
down a weak zone above it, so the choice is between weight and reaming.

**It washes out in water-based mud.** Fresh water dissolves salt: every
100 ft drilled through salt in water-based mud adds `washoutPctPer100Ft`
(5) to the salt's `washoutPct`, which slows the annular velocity in it
(`AV × (1 − washoutPct / 200)`) and raises the poor-cement chance for
the casing over it by `× (1 + washoutPct / 50)`. Oil-based mud (the plan
screen's mud choice) doesn't wash out salt.

## 4. Heat

```
T_static(TVD)     = 50 + gradient × TVD / 100
T_bit circulating = T_static − coolShare × (T_static − flowline)        (coolShare 0.25)
pumps off         : T_bit climbs back to T_static with a half-life of reheatHalfLifeHours (2)
```

So a 20,000 ft well at 1.3° per 100 ft is 310 °F standing still and about
270 °F circulating with the flowline at 150 °F. The TEMP gauge still shows the flowline; the plan
screen shows bottomhole (plan v2).

**The measuring tool quits.** The MWD tool behind the bit is rated
`mwdLimitF` (300 °F, plan v2: "Measuring tools quit above 300 °F unless
upgraded"). While T_bit is over it, the tool is dark: the mud logger's
rock calls come from cuttings at bottoms-up instead of from the bit, so a
drilling break is called late, and the section gauge (Fireweed) goes
blank. It comes back once the bit cools under the limit by 10 °F. Staging
in after a trip and breaking circulation before bottom keeps it alive;
running straight to bottom after hours with the pumps off doesn't.

**Upgrade** "High-temperature MWD" (`upgrades.json`, heavy rig and triple):
rated 350 °F, $120,000. Plan v2 names the upgrade; the price is my pick.

**Crew heat.** Desert afternoons pass 110 °F. While the air is over
`heatAboveF` (104 °F), every crew task's incident chance is ×`heat` (1.25)
and connections take ×`heatConnectionFactor` (1.15) as long (water
breaks), the mirror of a freeze-up warning. Night tours are cooler; the
`tired` rise starts at hour 6 instead of 8 on a hot tour. The radio says
when the heat rule starts and ends.

## 5. The narrow window

Under the salt the pore pressure jumps to 15 to 16.5 ppg against a
fracture pressure of 16.6 to 17.5 ppg: often under a ppg of room, inside
the ±0.6 ppg truth band. Templates carry two casing points (surface shoe,
then intermediate under the salt) and the 8.5 in hole into the pressured
rock. Nothing new in the sim: the annular friction of 18,000 ft of hole,
the swab and surge of a trip and the kill's choke pressure all sit close
to the fracture pressure, so pump rates, trip speeds and the kill rate
matter more than anywhere before. The 15k BOP is what lets a kill hold.

## 6. Toolpush

Rank 4. `career.json` already has a line (7 wells as a Senior driller and
one kick killed cleanly, counted since the last promotion; a lost-time
incident starts the count again). Plan v2.1 also asks for reputation 70,
so the line gains that. `playableRanks` gains `toolpush`. A Toolpush:

- may own the heavy desert rig (trade-in as now) and sees Ossara wells;
- **picks the crew** (section 7);
- still takes the chair for the hard tours, as every rank does.

`career.json` lets a Toolpush take turnkey contracts, but plan v2.1 puts
turnkey with Rig manager (milestone 11), so this milestone takes it off
the Toolpush's list until it is built.

## 7. Crew skill

The crew on Sundog's rig has a **skill** from 1 to 5 stars. Until Toolpush
it is Sundog's crew, 3 stars, and changes nothing (the game plays exactly
as before). From Toolpush, skill counts:

| Per star over 3 (under 3 is the reverse) | Effect |
| --- | --- |
| connections | `−8%` time (5 stars: ×0.84; 1 star: ×1.16) |
| incidents | `−15%` chance on every crew task (5 stars: ×0.7; 1 star: ×1.3), after the other multipliers |
| warning signs | the derrickhand calls a pit gain `15%` sooner (a smaller gain) and the mud logger calls gas `15%` sooner |
| wages | `+$1,500` a day on the day rate (under 3: `−$1,000` a day) |

**Hiring.** Between wells a Toolpush can open the Crew card: the current
crew, and three crews for hire drawn from the career's `crew` stream
(skill 1 to 5, wages to match, one line about each). Keeping the crew is
free; hiring a new one takes the rig move day.

**Experience.** A crew gains a star after `starAfterWells` (5) wells
together with no recordable or worse (to 5 stars), and loses one at a
lost-time incident (a hand replaced).

## 8. Voices and sound

New radio lines: tight on the connection, the MWD going dark and coming
back, the heat rule, the Crew card's hires. They go on a script sheet
with an ElevenLabs quote for Kelbo's yes before anything is generated;
until then the radio shows the words with the crackle. Ossara gets a
desert wind layer in place of the prairie wind (synth, free).

## 9. Targets for the balance bot

| Target | Value |
| --- | --- |
| Careful driver | finishes every Ossara template over 50 seeds with no blowout and no stuck pipe in the salt |
| Greedy driver | sticks in the salt or loses returns under it at least once in 10 wells |
| Salt | a careful driver who reams on connections keeps `tightPct` under 30 through the salt |
| Heat | a careful driver keeps the MWD alive on 4 of 5 wells without the upgrade |
| Crew | a 5-star crew has about 30% fewer incidents than a 3-star one over 50 wells |
| Money | an Ossara well pays about three Coldspring wells' profit; the heavy rig pays back in 5 to 8 Ossara wells |
| Reputation | Toolpush by about well 20 for a careful player |
| Time | an 18,000 ft well plays in 35 to 50 real minutes for a careful driver |

## 10. Save

The career changes (the crew's stars and its clean wells toward the next
star, a pad in progress from `docs/rules/FIREWEED.md`) and the stars the
tour plays (`tour.crew.stars`) are save version 13,
written first so the other thread's 14 can follow. A version 12 save loads
with a 3-star crew and no pad. Hires on offer aren't saved: they are drawn
from the career's seed and well count, like the job board. The tour's
changes (`tour.salt` with `tightPct` and `washoutPct`, `tour.heat` with
T_bit and the MWD's state) take the next free version when they are built;
an older save loads with open salt untouched and the tool alive.

## As built (Toolpush and the crew)

- Toolpush is playable: 7 wells, reputation 70 and a clean kill since the
  last promotion. Turnkey is off its list until Rig manager. The heavy
  desert rig and Ossara wells come in the next change.
- Crew skill as section 7 (`crew.json`, `src/sim/crewskill.ts`): the stars
  change the tour's connection time and day rate (through `rigOf`), every
  crew task's incident chance and the pit gain and gas call thresholds.
  Experience and the Crew card's hires live in `src/game/career.ts`; the
  card's one line about each crew is by its stars.
- Save version 13 carries it (`career.crew`, `tour.crew.stars`).

## As built (salt, heat and oil-based mud)

- Oil-based mud is a plan-screen pick (Kelbo, 18 Dec 2026) wherever the
  region has `oilMud` in `regions.json` (Fireweed now, Ossara when it comes
  in). Prices in `drilling.json` `mud.oil`: the whole 450 bbl system at
  $110 a barrel at spud, $140 a barrel lost instead of $45, weight-ups
  ×1.5. In return: open-hole friction drops (`path.json` `muOil`), shale
  doesn't swell and salt doesn't wash out. Footage and turnkey are priced
  on water-based mud, so oil-based is Sundog's cost there; on daywork the
  operator pays and the budget follows the plan.
- Salt as section 3 (`salt.json`, `src/sim/salt.ts`): creep against
  reaming, HOLE % and drag, "tight on the connection" past 10%, washout
  slowing the mud (built as a higher cleaning velocity) and raising the
  poor-cement chance. **Stuck pipe isn't built**: the game has no stuck
  pipe or jarring yet, so tight salt costs ROP (HOLE %) and drag but never
  sticks the string. That is for Kelbo: build stuck pipe and the jar
  sequence, or leave salt as a slow-down.
- Heat as section 4 (`heat.json`, `src/sim/heat.ts`): the bottom of the
  hole cools toward the circulating temperature with the pumps on and
  heats back with them off. Over 300 °F the MWD goes dark: the section
  gauge's inclination and zone read `--`, the DD makes no new calls, and a
  drilling break is called a bottoms-up late. Simplification: the mud
  logger's new-rock call still comes at the bit. The TEMP gauge still
  reads the static temperature at the bit, as before.
- Crew heat: over 104 °F the incident chance is ×1.25 (the card names
  "Working in the heat"), connections take ×1.15 and the crew tires from
  hour 6. No well before Ossara is that hot, so nothing changes yet.
- Oil-based mud doesn't hide kicks the way real gas-in-oil-mud can (gas
  dissolves and comes out near surface): a simplification for now.
- The high-temperature MWD upgrade: $120,000, fits the triple and the
  heavy rig only (`upgrades.json` `rigs`), rated 350 °F.
- Save version 14 carries it (`tour.salt`, `tour.heat`, `plan.mud`).

## As built (the heavy desert rig)

- `rigs.json` `heavy` as section 2, from Toolpush (`career.json` rigs),
  traded in like the triple and coming with its autodriller. Its own
  `hookload.json` row: 1,500 ft of 6.75 in collars (they fit the 8.5 in
  hole) and a 75 klb block (my
  picks). Its 3D look is the single's bake, like every rig so far.
- A well may carry its own `tempGradientPer100Ft` (a hot Ossara template);
  otherwise the region's is used (`tempGradientOf` in `src/sim/data.ts`).
- The Ossara region (`regions.json` `ossara`, oil-based mud offered) and
  its eight templates (`docs/WELLS.md`). The two hottest run 1.4° per
  100 ft, past the 1.3 this page first said: below that no Ossara bottom
  passes 300 °F, so the MWD could never go dark. The under-salt rock is
  stronger than first written (fracture 17.7 to 17.9 ppg) and the deep zones
  under a flagged transition lighter (14.3 to 14.4 ppg): with the region's
  0.6 ppg offset and a 1.5 ppg transition rise, anything heavier couldn't be
  killed on the worst seeds.
- First probe (the careful balance bot, 4 seeds a template, 32 wells): 30
  handed over; the 2 lost were kills the bot opened up while the well was
  still alive. No MWD went dark: the careful bot keeps the pumps on. Real
  time 27 to 99 minutes (target 35 to 50); profit $360k to $770k a well.
  The full balance run is still to do.

## Picks for Kelbo to check

Every number above is my pick unless it says "plan v2". The ones that
change how the game feels: the heavy rig's $2.6M price and $48,000 a day;
the salt holding weight (14.5 ppg at 200 °F) and how fast it creeps; crew
heat (×1.25 incidents over 104 °F), which plan v2 doesn't ask for; the
crew star effects and wages; Toolpush's reputation 70 bar; turnkey moved
to Rig manager.
