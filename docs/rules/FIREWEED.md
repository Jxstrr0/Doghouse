# Fireweed Basin: rules page

Plan v2.1 asks for each region's signature troubles to be written down as
formulas and tuning rows before they are built. This is Fireweed Basin's,
for milestone 10. The numbers are starting values: the balance bot
(`npm run balance`) settles them against the targets in section 9.

Fireweed Basin is northern Tallgrass shale gas: the bit goes down about
8,000 ft, turns through a curve and runs a **horizontal lateral** of up to
10,000 ft along a thin shale. The wells are drilled from **pads** by the
**triple pad rig**, which walks from one well to the next, and a **Senior
driller** runs them. The troubles are **hole cleaning** in the long
lateral, **torque and drag**, and **keeping the bit in the zone**, with a
directional driller calling the slides (Kelbo, 18 Dec 2026, decision card:
"Slide when the DD calls it"). Freeze-ups, crew incidents and the CREW lamp
work as on Esker Plains (`docs/rules/ESKER.md`), and the winters are
colder.

All game-time durations below are game seconds or minutes. Depths are ft
(MD is measured depth along the hole, TVD is true vertical depth),
inclination is degrees from vertical, pressures psi, mud weights ppg.

## 1. The region

| Tuning (`regions.json`, `fireweed`) | Value | Why |
| --- | --- | --- |
| `depthFt` | 6,500 to 8,500 TVD | plan v2: about 8,000 ft down |
| `lateralFt` | 4,000 to 10,000 | plan v2: up to 10,000 ft laterals |
| `offsetPpg` | 0.3 | plan v2: Fireweed Basin ±0.3 |
| `transitionChance` | 0.3 | the shale is overpressured more often than the forecast says |
| `tempGradientPer100Ft` | 1.1 | plan v2: 8,000 ft TVD is 138 °F at the bottom |
| `climate.monthMeanF` Jan to Dec | 3, 8, 18, 36, 49, 57, 61, 58, 48, 35, 17, 6 | northern Tallgrass: colder winters than the plains |
| `climate.daySpreadF` | 11 | |
| `climate.swingF` | 10 | |
| `shallowWater.chance` | 0.2 | |

The operators are Copperline Gas and Red Coulee Resources (`docs/NAMES.md`);
no new names are needed. Fireweed wells need the triple and reputation 45
and up on the job board.

## 2. The well path

A Fireweed well is drilled straight down to the **kickoff point** (KOP),
builds angle through a **curve** at a steady build rate, lands at about 90°
in the target shale and runs a straight **lateral**. Steering is in the
vertical plane only: the lateral runs straight away from the pad, and the
game never asks which compass direction it points.

```
R          = 5,729.6 / BUR               (ft; BUR in ° per 100 ft)
TVD(MD)    = MD                          above the KOP
           = KOP + R × sin(θ)            in the curve, θ = (MD − KOP) / R radians
           = landing TVD + lateral drift in the lateral
inclination = θ in degrees (0 above the KOP, about 90 in the lateral)
```

With the plan's build rate of 8° per 100 ft, R is 716 ft: the curve takes
1,125 ft of hole to drop 716 ft and turn 90°. A well landing at 8,000 ft
TVD kicks off at 7,284 ft; with a 10,000 ft lateral its TD is 18,409 ft MD,
inside the triple's 20,000 ft measured reach.

As built, the sim keeps the bit's **inclination** and TVD step by step
(the actual path, which wanders from the plan) and a survey list (MD,
inclination, TVD) every 93 ft. Every depth the pressure model needs comes
from that path:

| What | Uses | Why |
| --- | --- | --- |
| Hydrostatic, pore and fracture pressure, the kill mud weight, MAASP | TVD | weight only acts straight down |
| Annular and string friction, pipe and annulus volumes, strokes, bottoms-up, lag | MD | friction and volume run the length of the hole |
| Which rock layer the bit is in | TVD | the layers are flat sheets (section 4 adds a dip) |
| Temperature | TVD | |

The fluid column already stacks slugs along the hole; each slug's
pressure becomes `0.052 × density × (TVD at its bottom − TVD at its top)`,
so a slug lying in the lateral weighs nothing on the bottom.

**Kicks in the lateral.** Gas that comes in along the lateral barely moves
the bottomhole pressure until it reaches the curve, so the pit is the
first and only honest sign (the radio says so the first time). The influx
formula counts open ft along the hole, but only the `influxOpenFtMax`
(500) nearest the bit: shale gas flows from the fractures the bit has just
opened, and without the cap a 10,000 ft lateral would kick a hundred times
harder than a vertical well. With the pumps off, gas migrates at the usual
speed times `cos(inclination)`: it sits still in the lateral and climbs
once it reaches the curve.

**The kill sheet** works out the kill mud from TVD and the strokes from
MD, as now. On a horizontal well the drillpipe schedule has two breaks, at
the KOP and at the end of the curve, because kill mud only adds weight
where the hole goes down. The sheet draws the three-part line; at Senior
driller the player still fills in kill mud, ICP, FCP and strokes, and the
game draws the breaks.

## 3. Rotating, sliding and the directional driller

The bottomhole assembly on a directional well has a **mud motor** with a
bent housing. The motor turns the bit from the mud flow, so the bit turns
even when the string doesn't:

```
bit rpm = surface rpm + motorRevPerGal × gpm          (motorRevPerGal 0.25: 600 gpm adds 150 rpm)
```

| The player does | Called | The well |
| --- | --- | --- |
| rotary up, drilling | **rotating** | holds its angle in the curve; drops `rotateDropPer100Ft` (0.3°) per 100 ft in the lateral (the bit sags) |
| rotary at zero, pumps on, drilling | **sliding** | builds (toolface high side) or drops (toolface low side) at the motor's yield, `slideYieldPer100Ft` 10° per 100 ft, give or take `slideYieldNoise` (15%, drawn per slide from the `steer` stream) |

So sliding is just the rotary fader at zero while the bit is drilling on a
directional well; the one new control is a **Toolface** switch (high side
or low side). The rotary fader still works as it always has on vertical
wells.

**The directional driller** (a new voice on the radio, "DD") watches the
surveys and the gamma and calls each slide:

- **In the curve**, once a stand: "Slide 70, rotate the rest", worked out as
  the footage that keeps the build on plan:
  `slide ft = stand ft × (BUR needed ÷ slideYieldPer100Ft)`, rounded to 5 ft,
  with BUR needed from where the bit is to the planned landing.
- **In the lateral**, when the DD's projection of the bit 100 ft ahead
  leaves the middle half of the target zone: "Slide 20, high side", the
  footage that brings the projected path back to the zone's centre line.
- **Landing**: the DD calls the landing at 88° to 92° within the zone.

The DD reads the gamma at the sensor, `gammaLagFt` (50 ft) behind the bit,
so he sees the zone's edge after the bit does. A slide taken late, the
wrong toolface, or rotating through a call lets the bit drift out of zone.

**In zone.** The target is the pay shale itself (a layer flagged
`target` in the template, 30 to 60 ft thick). The share of lateral ft
drilled inside it is the well's **in-zone %**, on the well report and its
share card. At 90% or better the operator adds `inZoneBonusRep` (+2)
reputation; under 70% it takes `outOfZoneRep` (3) away. Out of zone the
bit drills the rock above or below at that rock's rate, so the rate of
penetration changes too, which is the first thing a sharp driller notices.

**The section gauge** (third gauge page, and the cab's right screen in
landscape): inclination, the bit's height above or below the zone's centre
line with the zone drawn as a band, the toolface, and the DD's last call.
The SECTION gauge turns amber when the bit is in the outer quarter of the
zone and red outside it.

**Assist** "DD slides for you": the crew takes the slides at the DD's call
(the toolface and the rotary) while the player keeps weight, pumps and
pressure. Like every assist it is marked on the report.

## 4. The zone dips

The forecast draws the pay shale flat. The true shale dips by
`dipDeg`, drawn per seed from the truth stream within ±`dipMaxDeg` (0.6°):
over 10,000 ft, 0.6° is 105 ft of TVD, two or three zone thicknesses. Up
dip the zone climbs away from a bit that is held flat; down dip it falls
away. The DD's calls follow the true zone as his gamma sees it, which is
what makes the calls worth taking.

## 5. Torque, drag and weight transfer

A pipe lying in the lateral weighs nothing on the hook but drags along the
low side of the hole. The sim uses the simple "soft string" sum:

```
w          = pipe weight in air × (1 − MW / 65.5)               (klb per ft, buoyed)
F_lateral  = μ × Σ w × Δmd × sin(inclination)                   (klb, along the hole)
T_friction = μ × Σ w × Δmd × sin(inclination) × r_pipe          (kft-lb, r = OD / 24 ft)
T_bit      = μ_bit × WOB × bit diameter / 36                     (kft-lb)
μ          = muCased (0.2) inside casing; muWater (0.3) / muOil (0.2) in open hole
             × (1 + cuttingsPct / bedMuPct)                      (bedMuPct 50: a 25% bed adds half again)
```

For 5 in pipe (19.5 lb/ft) in 11 ppg mud, a 10,000 ft lateral weighs
162 klb lying down; in water-based mud that is 49 klb of drag, 32 klb in
oil-based.

| String | Hook load (`hookload.ts`) | Weight at the bit |
| --- | --- | --- |
| picking up | free weight + F | none |
| rotating | free weight − surface WOB + `rotateDragShare` (0.1) × F | surface WOB − 0.1 × F |
| sliding | free weight − surface WOB + F | **surface WOB − F** |

Free weight is the string's weight in the vertical part and the curve's
vertical share. **Sliding loses weight to drag**: the weight dial (and the
WOB fader, which sets surface weight) reads what the driller slacks off,
and the bit gets that less the drag. Late in a long water-based lateral a
slide needs most of the triple's 80 klb just to reach the bit: the DD
says "she won't slide" when F is more than the fader's top less 10 klb.
Cleaning the hole (section 6) and oil-based mud bring F down.

**Torque.** Rotating turns T_friction + T_bit into surface torque, on a
new TORQUE reading beside DRAG. Past the top drive's limit
(`rigs.json` `torqueLimitKftLb`, triple 30) the top drive stalls: the
rotary stops until the weight comes off (the DRAG lamp goes red, the
radio calls it). A clean hole stays well under it; a 40% cuttings bed in
a long lateral doesn't.

**DRAG lamp.** Drag in a horizontal well is mostly the friction the
model expects. The DRAG lamp and gauge read the drag **over** the clean
hole's (cuttings, swelling, a tight spot), so they keep meaning "trouble"
on every well; the hook load and weight dial show all of it.

## 6. Hole cleaning

The plan's rule, by inclination:

| Section | Minimum annular velocity (`drilling.json`) | Cleans when |
| --- | --- | --- |
| under 30° | 120 ft/min (as now) | flow over the minimum and the pipe turning |
| 30° to 60° | 200 ft/min | flow over the minimum and `cleanRpm` (100) or more: cuttings slide back down a bed in this band |
| over 60° | 180 ft/min (plan v2) | flow over the minimum and 100 rpm or more |

The section the bit is drilling sets the rule. In the triple's 8.75 in
hole round 5 in pipe, 180 ft/min takes 379 gpm and 200 ft/min 421 gpm, well
inside its pumps. **Sliding never cleans**: every 100 ft slid over 30°
adds `slideBedPctPer100Ft` (2) to the cuttings bed whatever the flow,
because nothing stirs the low side. The bed then raises drag and torque
(section 5) and lowers HOLE %, and pack-off works as it does now.

The catch is the ECD: annular friction runs the length of the hole, so at
18,000 ft MD and 8,000 ft TVD, 800 gpm of 11 ppg mud adds 0.5 ppg. Pumping
hard to clean a long lateral can break down a weak zone, so the flow has
to be enough, not as much as the pumps give.

## 7. Pads and walking the rig

A Fireweed job is a **pad**: `padWells` (2 to 4) wells from one template,
drilled one after another from one surface spot, each with its own seed,
report and pay. Taking a pad takes all of its wells; walking away from a
pad part-way costs `padQuitRep` (5) reputation.

Between pad wells the triple **walks** to the next well's spot on its own
hydraulic feet: `walkHours` (3) of game time at the day rate in place of
the rig move day (`career.json` `rigMoveDays`), and the operator pays
`padBonusDollars` ($30,000) for each well after the first, the move it
didn't have to pay for. The walk is one crew task (`walkRig`, rolling
`struckByEquipment` or `slipOnFloor`, iron roughneck no help). The walk is
a short scene: the rig slides sideways on the pad between the tours.

Not in this milestone: batch drilling (all the surface holes first) and
anti-collision between neighbouring wells.

## 8. Voices and sound

New radio lines: the DD's slide calls, "she won't slide", landing and out
of zone calls, the top drive stall, and the walk. They go on a script
sheet with an ElevenLabs quote for Kelbo's yes before anything is
generated; until then the radio shows the words with the crackle. The
motor and top drive strain are synth layers (free).

## 9. Targets for the balance bot

| Target | Value |
| --- | --- |
| Careful driver | finishes every Fireweed template over 50 seeds with no blowout, in zone 85% or better |
| Lazy steering | a driver who never slides lands out of zone and drills under 50% in zone |
| Greedy driver | packs off or stalls the top drive at least once in 10 long laterals |
| Hole cleaning | a careful driver who rotates and holds the minimum flow keeps HOLE % over 60 to TD |
| Kicks | still 10 bbl in 30 to 90 real seconds from the first sign (left until the newcomer playtest, Kelbo, 18 Dec 2026) |
| Money | a Fireweed pad of 3 pays more than three Coldspring wells' profit |
| Time | a well with a 7,000 ft lateral plays in 30 to 45 real minutes for a careful driver |

## 10. Save

The well path is save version 12 (claimed between threads, 18 Dec 2026):
the saved well carries its planned path (KOP, build rate, landing TVD,
lateral length, the true dip), and `tour.path` holds the bit's inclination
and TVD, the surveys, the toolface, the slide in progress, the in-zone
footage and the DD's last call. A version 11 save is a vertical well, so
it loads with no path (TVD = MD) and nothing to steer. The pad (template,
seed, wells, wells done) lives in the career: save version 13, with the
crew's stars (`docs/rules/OSSARA.md`, section 10).

## As built (Fireweed region and templates)

- Region `fireweed` in `regions.json` as in section 1; eight templates in
  `src/data/templates/fireweed/` (table in `docs/WELLS.md`), reputation 45
  to 70, all on the triple.
- The plan screen and par read true vertical depth: the casing marker stops
  above the kickoff, each section's mud, weakest rock and kick tolerance go
  by its base's TVD, and the depth chart and the Hole view draw by TVD (down
  to the target's base), with "Bit 7,512 ft TVD" on the bit.
- The DD gives up on a slide that hangs (the bit getting under 30% of the
  brake's weight, 10 klb or more set) for 10 minutes: "Forget it, she won't
  slide", rotate on and make it up further along (`dd.giveUpSeconds`). Long
  laterals need it; without it a hung slide stopped the well.
- The balance bot turns on "DD slides for you" on directional wells. Its
  first probe (2 drivers, 8 templates, one seed each): every well handed
  over, 90 to 100% in zone, 10 to 47 real minutes, rotating rate with the
  motor up to about 900 ft/hr in the lateral (a balance item for the run
  at the end of the milestone).
- Pads as section 7, save version 13 (`docs/CAREER.md`, "Pads"). Not built
  yet: the walk's crew task (`walkRig` and its incident roll) and the short
  scene of the rig sliding sideways; the career screen says "The rig walks
  to the next well on the pad: 3 hours" instead.

## As built (Fireweed region and templates)

- Region `fireweed` in `regions.json` as in section 1; eight templates in
  `src/data/templates/fireweed/` (table in `docs/WELLS.md`), reputation 45
  to 70, all on the triple.
- The plan screen and par read true vertical depth: the casing marker stops
  above the kickoff, each section's mud, weakest rock and kick tolerance go
  by its base's TVD, and the depth chart and the Hole view draw by TVD (down
  to the target's base), with "Bit 7,512 ft TVD" on the bit.
- The DD gives up on a slide that hangs (the bit getting under 30% of the
  brake's weight, 10 klb or more set) for 10 minutes: "Forget it, she won't
  slide", rotate on and make it up further along (`dd.giveUpSeconds`). Long
  laterals need it; without it a hung slide stopped the well.
- The balance bot turns on "DD slides for you" on directional wells. Its
  first probe (2 drivers, 8 templates, one seed each): every well handed
  over, 90 to 100% in zone, 10 to 47 real minutes, rotating rate with the
  motor up to about 900 ft/hr in the lateral (a balance item for the run
  at the end of the milestone).
- Pads (section 7) come in the next change.

## Picks for Kelbo to check

Every number above is my pick unless it says "plan v2". The ones that
change how the game feels: the 10° motor yield and the DD calling slides
once a stand in the curve; in-zone reputation (+2 at 90%, −3 under 70%,
no money); the $30,000 pad bonus; drag friction 0.3 in water-based mud;
the top drive stall at 30 kft-lb.
