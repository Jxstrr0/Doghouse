# Grey Banks: rules page

Plan v2.1 asks for each region's signature troubles to be written down as
formulas and tuning rows before they are built. This is Grey Banks', for
milestone 11, with the two offshore rigs and the **Rig manager** rank that
opens deep water. Frostbank, the other milestone 11 region, has its own
page (`docs/rules/FROSTBANK.md`), and the region music is planned in
`docs/MUSIC.md`. The numbers are starting values: the balance bot
(`npm run balance`) settles them against the targets in section 11.

Grey Banks is a cold northern sea: wells of 12,000 to 22,000 ft for
Skarholt Offshore, from a **jackup** standing on the seabed in shallow
water, or a **semi-submersible** floating over deeper water with its
blowout preventer on the seabed. The troubles are **heave**, **gas in the
riser**, **weather days** and **very expensive mistakes** (plan v2.1). Crew
incidents, freeze-ups and the CREW lamp work as on Esker Plains
(`docs/rules/ESKER.md`), with a wet, windy deck instead of a prairie lease.

All game-time durations below are game seconds, minutes or hours. Depths
are ft measured from the rotary table (RKB), pressures psi, mud weights
ppg, wave heights ft, temperatures °F.

## 1. The region

| Tuning (`regions.json`, `greyBanks`) | Value | Why |
| --- | --- | --- |
| `depthFt` | 12,000 to 22,000 | plan v2.1, Regions |
| `offsetPpg` | 0.5 | plan v2.1: Coldspring Foothills and Grey Banks ±0.5 |
| `transitionChance` | 0.4 | as Coldspring: a flagged transition zone is often real |
| `tempGradientPer100Ft` | 1.0, counted from the seabed (below) | plan v2.1: Grey Banks 1.0 |
| `seabedF` | 38 | cold bottom water |
| `climate.monthMeanF` Jan to Dec | 34, 33, 35, 39, 44, 49, 53, 54, 50, 45, 40, 36 | a raw maritime climate: rarely very cold, never warm |
| `climate.daySpreadF` | 5 | |
| `climate.swingF` | 3 | the sea keeps day and night alike |
| `sea.monthMeanHsFt` Jan to Dec | 13, 12, 11, 9, 7, 6, 5, 6, 8, 10, 12, 13 | significant wave height: a winter sea about 4 m, a summer one about 1.5 m |
| `sea.spread` | 0.35 | how far a 6-hour block may sit from the month's mean (section 3) |
| `sea.persistence` | 0.8 | storms last a day or two, not one block |
| `latitudeDeg` | 60 | for the 3D sky: short winter days |
| `shallowWater.chance` | 0 | (shallow gas instead, section 7) |

Offshore the sea replaces rock at the top of the well, so the rock is
weaker near surface than on land: Grey Banks templates carry fracture
gradients that start low under the seabed (about 11 ppg at 1,500 ft below
it) and a narrow window in the shallow section. That is template data, not
a new rule.

**Temperature.** On land the well starts at 50 °F at surface (plan v2.1).
Offshore it starts at the seabed:

```
mudlineFt = airGapFt + waterDepthFt                      (RKB to seabed)
T(TVD)    = seabedF + gradient × (TVD − mudlineFt) / 100  (below the seabed)
```

So a 20,000 ft well in 1,200 ft of water is 225 °F at the bottom, under the
MWD's limit, with the bottom water cooling the riser's mud on the way up
(the flowline reads 20 °F under a land well's).

The operator is Skarholt Offshore (`docs/NAMES.md`). A jackup job needs a
Toolpush (plan v2.1: Toolpush unlocks "heavy and offshore rigs"); a
semi-submersible job needs a Rig manager ("Arctic and deepwater").

## 2. The two offshore rigs

| Tuning (`rigs.json`) | `jackup` | `semi` | Plan v2.1 |
| --- | --- | --- | --- |
| `maxDepthFt` | 25,000 | 30,000 | 25,000 / 30,000 ft |
| `hookLoadKlb` | 1,000 | 1,250 | 1,000 / 1,250 klb |
| `pumps` | 3 | 4 | 3 / 4 pumps |
| `gpm` | 0 to 1,300 | 0 to 1,600 | 600 to 1,300 / 700 to 1,600 drilling |
| `wobKlb` | 0 to 90 | 0 to 90 | |
| `rpm` | 0 to 180 | 0 to 180 | |
| `mudPpg` | 9.0 to 18.0 | 9.0 to 18.0 | |
| `standFt` | 93 | 93 | ~93 ft |
| `connectionMinutes` | 3 | 3 | top drive |
| `surfaceHoleIn`, `intermediateHoleIn`, `holeIn` | 17.5, 12.25, 8.5 | 17.5, 12.25, 8.5 | |
| `pipeOdIn` / `pipeIdIn` | 5.5 / 4.778 | 5.5 / 4.778 | as the heavy rig |
| `bopPsi` | 15,000 | 15,000 | BOP on deck / subsea BOP |
| `bop` | `surface` | `subsea` | |
| `waterDepthFt` | 100 to 400 | 800 to 3,000 | jackup "shallow water" |
| `airGapFt` | 100 | 80 | deck to sea |
| `dayRate` | $150,000 | $350,000 | plan v2.1: rig time up to $350k (semi-sub) a day |
| `price` | $9,000,000 | $18,000,000 | game money, traded in like the triple |
| `comesWith` | `autodriller`, `ironRoughneck`, `pvt`, `gasDetector` | the same, plus `heaveComp` | offshore rigs come fitted out |
| `rank` | Toolpush | Rig manager | |

**The jackup** stands on three legs on the seabed. Once it is jacked up the
drilling is like land: the BOP is on the deck, there is no heave, and its
troubles are getting there and getting things aboard (section 4).

**The semi-submersible** floats on anchors. Its BOP sits on the seabed and
a **riser** (a 21 in pipe, 19.5 in inside) carries the mud back up to the
rig. Two thin pipes run beside the riser, the **choke line** and the
**kill line** (3 in inside), so that the well can be circulated with the
BOP shut (section 6). The rig rises and falls with the swell (section 5).

Each gets its own `hookload.json` row. Their 3D look (section 10) reuses
the triple's bake with the lease swapped for the sea until the rig art is
redone.

## 3. The sea

The sea has its own seeded stream (`sea`), so a well's weather is the same
on every replay. The sea state is drawn per 6-hour block, carrying on from
the block before:

```
x_k  = persistence × x_(k−1) + √(1 − persistence²) × spread × N(0, 1)
Hs_k = monthMeanHsFt[month] × exp(x_k)                     (significant wave height, ft)
```

Hs moves smoothly between blocks over the first hour of each. With a
winter mean of 13 ft, about one block in nine is over 20 ft and about one
in a hundred over 30 ft.

**The forecast.** The plan screen and the radio show a three-day weather
outlook. The first 24 hours are the truth (the stream is drawn ahead at
spud); after that, each block's centre is the truth blurred by a fixed draw
(`forecastSigma` 0.15 on day 2, 0.25 on day 3) and shown as a band
(`± 30%` on day 2, `± 50%` on day 3), the same forecast-and-truth idea as
the rock. The formulas are in `src/sim/sea.ts`, the rigs' numbers in
`src/data/tuning/sea.json`.

| Operation | Allowed up to Hs | Rig | Why |
| --- | --- | --- | --- |
| Drilling, tripping, circulating | 20 ft | semi | the heave compensator's stroke |
| Running casing, cementing, the BOP test | 13 ft | semi | long strings hanging off the rig |
| Crane lifts (casing and mud aboard) | 10 ft | both | the supply boat alongside |
| Jacking up or down, moving | 8 ft, for 12 hours | jackup | legs landing on the seabed |
| Staying latched to the BOP | 30 ft | semi | over this the riser must come off (section 6) |

Starting values in `src/data/tuning/sea.json` `limitsFt` (they belong to
the rigs, so they sit with the heave numbers rather than the region).

## 4. Weather days

When the sea is over an operation's limit, the crew **waits on weather**:
the toolpush calls it on the radio, the drilling stops with the bit off
bottom and the pumps circulating slowly, and the clock runs at the crew's
speed (`time.json` `crew.waitOnWeather`, 1,440×: a day in a minute) until
the forecast block is back under the limit. Kicks, losses and the rest of
the sim still run during the wait; a warning sign drops the clock to the
played speed as always.

Who pays for a weather day (`economy.json` `weather`):

| Contract | Weather hours |
| --- | --- |
| Daywork | the operator pays the rig cost with no markup (`standbyShare` 1.0) and the hours don't count against par or the budget |
| Footage | Sundog pays; the footage price allows for the month's expected weather (below) |
| Turnkey | Sundog pays; the price allows for it the same way |

```
expected weather share  = the share of the month's blocks over the drilling limit, from the month's mean and spread
footage and turnkey price × (1 + expected weather share)
```

So a summer footage well is cheaper and riskier than it looks, and a winter
one pays more for the time the sea will take.

**Casing points wait for the sea.** Casing can't come aboard over the crane
limit or be run over the casing limit, so reaching a casing point in a
storm means a weather wait. The plan screen's outlook lets the player time
it: drill slower, or circulate the hole clean while the sea drops.

**The jackup's move.** The rig move day (`career.json` `rigMoveDays`)
becomes, for a jackup, the move plus the wait for 12 hours of sea under the
jacking limit, at most 72 hours (`jackMaxHours`; past that Skarholt takes
over the standby), at `moveShare` (0.5) of the day rate, paid by Sundog
when the well is done. The plan screen shows the wait to expect in the
well's month (the mean of 200 fixed draws): next to nothing in summer,
about two and a half days in December.

*As built (18 Dec 2026):* the first numbers (6 ft for 24 hours, no cap) had
a winter jackup waiting a month to move, $2.25M of standby. The jackup
stops for nothing else but crane work, so on its wells only casing points
wait on weather, and its footage price allows for the crane's share
(`sea.json` `pricing`: the month's share over 10 ft × 0.2, about a fifth
of a well being crane work).

**Crane lifts.** Every casing job and every 300 bbl of new mud brings a
crane lift, a new crew task (`craneLift`, rolling `struckByLoad` or
`pinchedHand`, iron roughneck no help). Its incident chance is
`× (1 + Hs / 10)`: a lift at 9 ft is nearly twice as risky as one in a calm.

## 5. Heave (the semi-submersible)

The rig rises and falls with the swell. Its heave (crest to trough, ft) is
a fraction of the wave height, `heave = raoHeave × Hs` (`raoHeave` 0.35: a
13 ft winter sea heaves the rig about 4.5 ft), on a `heavePeriodS` (12 s)
cycle.

**The heave compensator** (`heaveComp`, standard on the semi) holds the
string still while drilling, but not perfectly:

```
WOB swing     = ± compResidual × heave            (compResidual 0.8 klb per ft: ±3.6 klb in a winter sea)
bit wear      × (1 + heaveWear × heave)           (heaveWear 0.03 per ft)
```

The weight indicator and dial show the swing. Holding weight inside a band
is harder, and a PDC bit at light weight in a big swell chips (the bounce
rule, `drilling.json`).

**Surge and swab on connections.** With the string in the slips it moves
with the rig, so every swell pushes it down and pulls it up the hole:

```
pipeSpeedFtPerMin = π × heave / heavePeriodS × 60
surgePsi          = surgeK × MW × pipeSpeedFtPerMin × MD / 1000 / (holeIn − pipeOdIn)
```

with `surgeK` 0.014: about ±60 psi at 15,000 ft in a winter sea. Bottomhole
pressure swings by that amount every 12 seconds while the slips are set. In
a narrow window that is enough to swab in a little gas or break down a weak
shoe, so in a big sea the connection gas lamp tells the truth.

**Above the drilling limit** the compensator runs out of stroke: the crew
waits on weather (section 4). Reduced motion stops the camera's heave, as
plan v2.1 says; the gauges still show it.

## 6. The riser, the subsea BOP and gas in the riser

On the semi, the hole from the seabed up is the riser. The sim's column
(`src/sim/column.ts`) gains its shape:

```
annulus capacity above mudlineFt = riser (0.3695 bbl/ft for 19.5 in) − pipe displacement
annulus capacity below mudlineFt = the hole's, as now
choke line                       = a third column of mudlineFt ft at 0.0087 bbl/ft (3 in inside)
```

Slugs carry on moving through the change of size, so bottoms-up takes
longer and a gas bubble slows as it enters the riser.

**Shutting in closes the BOP at the seabed, not at the rig.** Everything in
the hole below the BOP is shut in as on land. Anything already above it, in
the riser, is open to the air: a gas slug that got past the BOP before the
shut-in keeps rising, expanding with nothing to hold it (Boyle's law at the
riser's own pressure), and throws the riser's mud up through the rotary
table when it nears the surface.

```
riser gas in the riser at shut-in → it keeps migrating and expanding
riser unloading when riser gas within 1,000 ft of surface exceeds unloadBbl (10 bbl)
```

**The diverter.** A new button, **Divert**, sends whatever comes up the
riser overboard through the diverter lines instead of onto the floor. The
mud thrown overboard is lost from the pits (paid for as new mud). Riser gas
that unloads without the diverter shut is a crew task roll at
`× riserUnload` (8) and an incident report "mud and gas on the rig floor";
nobody is hurt on screen, as the safety rule says, and the Divert button is
the fix. The radio calls gas in the riser ("gas past the stack") as soon as
there is any above the BOP after a shut-in.

So the lesson offshore is the same as on land, only sharper: shut in
early, before the gas gets past the stack.

**The choke line.** With the BOP shut, the kill goes up the choke line, not
the riser. Its friction adds to bottomhole pressure while circulating:

```
CLF = k_cl × MW × (Q / 1000)^1.8 × mudlineFt / 1000          (k_cl 110, scaled from k_pipe's 20 for the thinner line)
BHP while killing = the column + the choke's pressure + CLF
```

The crew measures the choke line friction with the slow circulating rates
(it goes on the kill sheet as **CLF**). Bringing the pumps up to the kill
rate, the driller holds the casing gauge at `SICP − CLF`, not at SICP; the
toolpush coaches it. In the deepest water CLF can be bigger than a small kick's SICP: then even
the choke wide open over-pressures the hole, and a slower kill rate is the
only way to keep the shoe whole. When gas reaches the thin choke line it
races up it and the casing pressure drops sharply as its hydrostatic goes:
the column already gives that, once the choke line is a column of its own.

**Riser margin.** If the riser comes off, the mud between the seabed and the
rig is replaced by seawater, and the well loses that much hydrostatic:

```
BHP with the riser off  = 0.052 × (8.6 × waterDepthFt + MW × (TVD − mudlineFt))
riser margin            = the mud weight that keeps BHP with the riser off over the true pore pressure
```

The plan screen shows, for each section, whether the planned mud has riser
margin. Most deep sections won't; that is normal offshore and only matters
when the riser comes off.

**Emergency disconnect.** When the forecast block is over the latch limit
(30 ft), the toolpush calls it a few hours ahead: the crew hangs the pipe
off on the BOP rams, shuts the BOP and unlatches the riser (a **Disconnect**
the player confirms; 1 game hour). The riser's mud is lost overboard. The
well waits on the seabed with the BOP shut: if the mud had no riser margin,
the open hole goes underbalanced and a kick comes in under the shut BOP,
contained but waiting. Re-latching after the storm takes `relatchHours`
(4) and refills the riser with new mud; the shut-in pressures on the gauges
then show whether a kill comes first. Not disconnecting in time bends the
riser: `riserDamageShare` (0.05) of the rig's price and a reputation hit
(`riserDamage`, −10).

## 7. Shallow gas

The top hole on both rigs is drilled before there is a BOP: the jackup
drills it on a diverter, the semi drills it with no riser at all, the mud
going out on the seabed. A Grey Banks template may carry a **shallow gas
sand** (`shallowGas` in the template, chance per seed) in that section.

| Rig | What happens | What the player does |
| --- | --- | --- |
| jackup | gas comes up the conductor; it can't be shut in (the rock would break) | **Divert**, and pump heavy mud at the top of the pump range until it dies (pressure in the sand falls as it drains; `drainHalfLifeMin` 20) |
| semi | the gas boils up at the seabed under the rig | the ROV camera shows it; pump heavy mud, or **pull off location** on the anchors and spud again 200 ft away (the top hole's time is lost, the well is safe) |

The template checker makes sure the surface casing is set below the shallow
gas on every seed.

## 8. Very expensive mistakes

The day rates already make time expensive. On top:

- A blowout offshore costs the repairs (`blowout.repairShare` of the rig's
  price, as everywhere) plus a spill clean-up (`offshore.spillDollars`,
  $2,000,000) and twice the reputation hit (−60).
- A bent riser (section 6) and a lost shallow-gas top hole cost what they
  cost in time and money; the well report lists each.
- The incident report and the share card show the costs as they are.

## 9. Rig manager

Rank 5. `career.json` already has a line (10 wells as a Toolpush and
reputation 70, counted since the last promotion; a lost-time incident
starts the count again). `playableRanks` gains `manager`. A Rig manager:

- takes **turnkey** contracts again (the Toolpush gives them up,
  `docs/rules/OSSARA.md` section 6);
- may own the semi-submersible and the Arctic winter rig, and sees deep
  water and Frostbank wells;
- runs a **fleet** of up to three rigs;
- still takes the chair for the hard tours (plan v2.1).

**The fleet.** Sundog may own `fleetSlots` rigs: two at promotion, three
once the career has 40 wells and reputation 85 (plan v2.1's Rig manager
row). Each rig keeps its own rig kit and crew (crew stars from
`docs/rules/OSSARA.md`); kit marked "travels" moves with the player's rig.
On the job board each offer can go to any idle rig that can drill it.

The player drills one well at a time, on the rig they are sitting in.
While they do, each other rig with a job works its well **off screen**,
run by its toolpush, and its result comes in when the player's well ends
(one off-screen well per played well):

```
hours         = par × exp(N(offscreenTimeMu, offscreenTimeSigma))       (mu 0.15 + 0.05 × (3 − stars), sigma 0.15)
trouble       ~ kicksPerWell and stuckPerWell from the template, × (1 + 0.15 × (3 − stars))
incidents     = the crew tasks of a par well, rolled on the career's fleet stream with the safety rates
blowout       = blowoutPerWell (1 in 400) × (1 + 0.5 × (3 − stars))
money         = settle() on those hours, as for a played well
reputation    = half of what a played well would earn or lose
```

The results are shown on a **fleet report** card between wells, and they
count in Sundog's safety record. An idle rig costs `stackedShare` (0.2) of
its day rate for the days the player's well takes.

**Taking the chair.** When an off-screen well rolls a kick, the toolpush
calls the player out: between wells, a **call-out** offers to play that
well's hard tour, starting with the well just shut in on that rig (the
same start as the `?scene=kill` test scene, on that well and depth). The
player runs the kill; its result replaces the roll. Turning down the
call-out leaves it to the roll, with the crew's stars.

## 10. The 3D window

- The sea instead of the lease: a moving water surface and a horizon, the
  supply boat alongside in a crane lift, spray in a storm. The semi's
  camera rises and falls with the heave (not with reduced motion).
- Day and night at latitude 60 (`latitudeDeg`): winter days about six
  hours long.
- The blowout scene offshore: the spray, the crew clearing the floor to the
  lifeboats, then the fire, as on land.
- Phone budget unchanged: under 50 draw calls and 6k triangles on every
  tier (`docs/RIG.md`).

## 11. Targets for the balance bot

| Target | Value |
| --- | --- |
| Careful driver | finishes every Grey Banks template over 50 seeds with no blowout and no riser unloading |
| Greedy driver | gets gas past the stack at least once in 10 kicks on the semi |
| Weather | a winter Grey Banks well spends 5 to 15% of its time waiting on weather; a summer one under 5% |
| Heave | a careful driver on the semi keeps the bit within 10% of par wear in a winter sea |
| Deep water | a careful driver's kill in 2,000 ft of water keeps the shoe whole with the CLF rule |
| Fleet | a three-rig fleet with 3-star crews earns about 2.5 times one rig's profit over 20 wells |
| Money | a jackup well pays about 1.5 Ossara wells' profit and the jackup pays back in 5 to 8 wells; a semi well pays about 2.5 and the semi pays back in 6 to 9 |
| Reputation | Rig manager by about well 35 for a careful player |
| Time | an 18,000 ft offshore well plays in 35 to 50 real minutes for a careful driver, weather waits included |

## 12. Save

Grey Banks and the fleet were planned as save version 14; the jackup's
sea lands as version 15 (milestone 10's salt and heat took 14 first) and
the semi and the fleet take the next free numbers. The saved well gains the rig's `bop` kind, `waterDepthFt` and
`airGapFt`, and any shallow gas sand. The tour gains `tour.sea` (the
current block, the stream's carry-over value and the outlook), the heave,
the riser state (latched, disconnected, re-latching), the diverter, and the
choke line's slugs. The career gains the fleet (each rig with its kit,
crew and job), the off-screen wells in progress and any call-out waiting.
A version 13 save is a land well with one rig, so it loads with no sea, no
riser and a fleet of one.

## Picks for Kelbo to check

Every number above is my pick unless it says "plan v2.1". The ones that
change how the game feels: the jackup's $9M and the semi's $18M (game
money); the sea's monthly wave heights and the weather limits (20 ft to
drill, 13 ft for casing, 30 ft to stay latched, 8 ft for 12 hours to
jack up, at most 72 hours' wait); daywork paying weather
hours at cost; the riser unloading rule and the Divert button; pulling off
location as the semi's answer to shallow gas; the spill cost and the
doubled reputation hit offshore; the fleet's off-screen roll and the
call-out; the third fleet slot at 40 wells and reputation 85 (plan v2.1's
Rig manager row, read as the fleet's growth since Rig manager is the top
rank); the 3D look reusing the triple's bake with the sea.
