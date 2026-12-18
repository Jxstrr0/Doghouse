# Frostbank: rules page

Plan v2.1 asks for each region's signature troubles to be written down as
formulas and tuning rows before they are built. This is Frostbank's, for
milestone 11, with the **Arctic winter rig**. Grey Banks, the other
milestone 11 region, and the **Rig manager** rank that opens both are on
`docs/rules/GREYBANKS.md`; the region music is planned in `docs/MUSIC.md`.
The numbers are starting values: the balance bot (`npm run balance`)
settles them against the targets in section 9.

Frostbank is an Arctic island drilled only in winter: wells of 6,000 to
14,000 ft for Skarholt Offshore and Copperline Gas, reached by an ice road
that opens after New Year and goes soft in the spring. The troubles are the
**ice-road season clock**, **permafrost** and **gas hydrates** (plan v2.1),
and the Arctic rig's own, **cold starts**. Crew incidents and the CREW lamp
work as on Esker Plains (`docs/rules/ESKER.md`), colder.

All game-time durations below are game seconds, minutes, hours or days.
Depths are ft, pressures psi, mud weights ppg, temperatures °F.

## 1. The region

| Tuning (`regions.json`, `frostbank`) | Value | Why |
| --- | --- | --- |
| `depthFt` | 6,000 to 14,000 | plan v2.1, Regions |
| `offsetPpg` | 0.4 | plan v2.1: Frostbank ±0.4 |
| `transitionChance` | 0.3 | |
| `tempGradientPer100Ft` | 0.9, below the permafrost (below) | plan v2.1: Frostbank 0.9 below the permafrost |
| `groundF` | 14 | the frozen ground's temperature near surface |
| `permafrostBaseFt` | 1,200 to 2,000, per template | |
| `climate.monthMeanF` Jan to Dec | −22, −24, −18, 0, 22, 38, 45, 42, 32, 14, −6, −18 | a high Arctic coast |
| `climate.daySpreadF` | 10 | Arctic highs and lows |
| `climate.swingF` | 3 | little sun in winter, so little daily swing |
| `latitudeDeg` | 70 | for the 3D sky: polar night in January, long days by April |
| `season` | ice road open 5 Jan, soft 15 Apr, ±7 days | section 3 |
| `shallowWater.chance` | 0 | frozen |

**Temperature.** Plan v2.1's land rule (50 °F at surface plus the gradient)
doesn't fit frozen ground, so Frostbank has its own profile:

```
in the permafrost: T(TVD) = groundF + (32 − groundF) × TVD / permafrostBaseFt
below it:          T(TVD) = 32 + gradient × (TVD − permafrostBaseFt) / 100
```

So the base of a 1,600 ft permafrost is 32 °F and a 12,000 ft well is
126 °F at the bottom: a cool well, with the cold at the top.

The operators are Skarholt Offshore and Copperline Gas (`docs/NAMES.md`;
no new name needed). Frostbank needs the Arctic winter rig, so a Rig
manager.

## 2. The Arctic winter rig

The seventh rig (plan v2.1: "Season clock, cold starts, hydrates").

| Tuning (`rigs.json`, `arctic`) | Value | Plan v2.1 |
| --- | --- | --- |
| `maxDepthFt` | 14,000 | 14,000 ft |
| `hookLoadKlb` | 500 | 500 klb |
| `pumps` | 2 | 2 pumps |
| `gpm` | 0 to 900 | 400 to 900 gpm drilling |
| `wobKlb` | 0 to 60 | |
| `rpm` | 0 to 180 | |
| `mudPpg` | 8.8 to 15.0 | |
| `standFt` | 62 | 2 joints, ~62 ft |
| `connectionMinutes` | 3 | top drive |
| `surfaceHoleIn` / `holeIn` | 12.25 / 8.75 | plan v2.1: Double, Arctic |
| `pipeOdIn` / `pipeIdIn` | 5 / 4.276 | plan v2.1 |
| `bopPsi` | 10,000 | |
| `dayRate` | $60,000 | |
| `price` | $4,000,000 | game money, traded in like the others |
| `comesWith` | `heatedFloor`, `autodriller`, `pvt`, `mudChiller` | enclosed and heated |
| `rank` | Rig manager | plan v2.1: "Arctic and deepwater" |

**Enclosed and heated.** The derrick and floor are wrapped in windwalls and
heated: freeze-ups build up at `× arcticFreeze` (0.25) of the open rate
(the heated floor's ×0.5, then the enclosure's ×0.5), and the floor's crew
tasks don't take the cold multiplier (section 6). Tasks outside the
enclosure (the cellar, the camp, steaming lines) do.

It gets its own `hookload.json` row. Its 3D look reuses the double's bake
with the windwalls added (section 8).

## 3. The ice-road season clock

The rig, the camp, the casing and the mud all come over an ice road that
only exists in deep winter. Every Frostbank well must reach TD and have the
rig off the island before the road goes soft.

```
road opens  = seasonOpen  (5 Jan) + N(0, seasonSpreadDays) days      (seasonSpreadDays 4, clamped ±7)
road soft   = seasonClose (15 Apr) + N(0, seasonSpreadDays) days     (drawn on the well's `season` stream)
rigOffDays  = 3                                                       (rig down and out over the road)
deadline    = road soft − rigOffDays
```

**The job's start date.** A Frostbank offer on the job board starts on a
date inside the season, drawn so that the days left are between
`slackMin` (1.4) and `slackMax` (3) times the plan's par days. Early-season
offers are relaxed; late ones are a race.

**Forecast and truth, again.** The plan screen shows the forecast close
(15 Apr) and the days left against par. The true close is drawn on the
seed and may come a week either side. A warm spell shows it early: from
`warnDays` (10) before the true soft date, the radio says the road is
softening ("haul trucks are running light"), and the plan's outlook turns
amber.

**When the road goes soft first.** If TD isn't reached by the deadline,
the toolpush calls it: the well is suspended where it stands (the hole is
cemented back to the last shoe, the crew task rolls as a casing job) and the
rig races out. The well is paid as an unfinished one (`settle()` as now:
daywork hours paid, footage paid for the feet drilled, turnkey nothing),
and on top:

| Item | Value | Why |
| --- | --- | --- |
| `strandedDollars` | $400,000 | the rig comes out by barge in the summer instead |
| reputation | `seasonMissed`, −8 | the operator waits a year for the well |

Pushing on past the deadline isn't offered: the trucks won't wait. The
season makes trouble time count twice: a stuck pipe or a long kill early in
a tight window can cost the well.

## 4. Permafrost

The top 1,200 to 2,000 ft is frozen ground, held together by its ice. Warm
mud thaws it.

```
thawPct += thawPctPerHourPerF × max(0, T_mud − 32) × hours        (thawPctPerHourPerF 0.6)
                                                                    (while the permafrost is open hole)
```

`T_mud` is the flowline temperature. The enclosed rig's pits are warm, so
unchilled mud comes back at about 45 °F in the surface hole: at 0.6 that is
about 8% an hour. `thawPct` (0 to 100) does three things:

- it washes the hole out: HOLE % falls and the annular velocity in the
  permafrost drops by `× (1 − thawPct / 200)`, as Ossara's salt washout
  does (`docs/rules/OSSARA.md` section 3);
- it raises the poor-cement chance for the surface casing by
  `× (1 + thawPct / 40)`;
- past `settleAtPct` (70) the ground under the cellar settles: the crew
  stops to re-level the substructure (`relevelHours` 8, a crew task rolling
  `struckByEquipment` or `slipOnFloor`).

**The mud chiller** (`mudChiller`, standard on the Arctic rig) cools the
mud going down. It is a switch on the panel, **Chill**: on, the flowline is
held at `chilledF` (28 °F) after a lag of 20 game minutes, which stops the
thaw; it costs `chillerDollarsPerHour` ($400) and makes the mud thicker
(annular friction `× chilledFriction` 1.15, so ECD rises). Casing set below
the permafrost ends the thaw.

So the surface hole is a choice: chill it and pay in money and ECD, or
drill it warm and fast and hope the cement holds.

## 5. Gas hydrates

In and just under the permafrost lie **hydrate** layers: gas locked into ice
(the rock table's `hydrate`, 50 to 300 ft thick, 800 to 3,000 ft deep, per
template). They hold their gas while cold and under pressure. Drilling them
lets it out in two ways:

```
cuttings gas    = hydrateGasPerFt × feet drilled in the layer                 (gas from the drilled-up hydrate)
wall gas rate   = hydrateWallRate × max(0, T_mud − hydrateStableF(BHP))      (while the layer is open hole)
hydrateStableF  = 34 + 0.006 × (BHP at the layer − 500)                        (warmer is stable under more pressure)
```

Both go into the annulus as gas slugs at the layer's depth. It is not a
kick (the rock's pore pressure isn't beaten), but it looks like one: high
gas units, gas-cut mud at the shakers, and a pit gain near surface as the
gas expands. A flow check tells: hydrate gas flows a little with the pumps
off and fades over a few minutes; a kick keeps coming. The danger is real
all the same: gas-cut mud lightens the column, and a shallow gas sand under
the hydrate can then kick for real.

What helps: chilled mud (section 4) keeps the wall stable; heavier mud
raises the stable temperature; drilling the layer slower cuts the cuttings
gas.

**Hydrates in the choke.** Gas, water and cold make hydrate plugs in the
choke and choke line during a kill. While gas is passing the choke and the
air is under 32 °F, the choke's effective opening shrinks by
`plugPctPerMin` (2% a minute, halved by the Arctic rig's heated choke
house), so holding the drillpipe schedule needs more and more choke until
the choke won't open far enough. The fix is a new button on the kill
screen, **Glycol**: the crew injects glycol at the choke (a crew task,
`mixMud`'s rolls), clearing the plug over 2 minutes and costing
`glycolDollars` ($2,000). The same rule applies to a semi-submersible's
subsea BOP and choke line in Grey Banks, where the seabed is 38 °F
(`docs/rules/GREYBANKS.md` section 6).

## 6. Cold starts and the cold

**Cold-gelled mud.** Mud standing still in the cold sets like jelly. After
the pumps have been off a while, the first strokes have to break that gel,
and the pressure to do it lands on the bottom of the hole:

```
gelPsi  = gelPsiPer1000Ft × MD / 1000 × min(1, offMinutes / 120) × coldFactor     (gelPsiPer1000Ft 12)
coldFactor = 1 + max(0, 32 − T_air) / 40                                          (about 2.4 at −25 °F)
```

`gelPsi` is added to bottomhole pressure as the pumps start and fades as
mud moves (gone after one string volume pumped). Starting at full rate
applies it all at once on top of the full annular friction; bringing the
pumps up slowly (under 30% of the rate for the first 2 minutes) halves it
and lets it fade before the friction arrives. At 10,000 ft after two hours
with the pumps off at −25 °F, `gelPsi` is about 290 psi, enough to break
down a weak shoe. The toolpush teaches it on the first Frostbank well
("break circulation easy, she's been sitting").

**The cold on the crew.** Outside the enclosure, under `coldBelowF`
(−22 °F, −30 °C), every crew task's incident chance is `× cold` (1.3),
with a new kind, `coldExposure` (frostbite, a recordable). The crew works
outside on the cellar, the camp and steaming lines; the enclosed floor is
spared. The radio says when the cold rule starts and ends.

## 7. Voices and sound

New radio lines: the road's state and the days left, the road going soft,
the chiller on and off, gas from the hydrates, the choke plugging and the
glycol, breaking circulation easy, the cold rule. They go on a script sheet
with an ElevenLabs quote for Kelbo's yes before anything is generated;
until then the radio shows the words with the crackle. Frostbank gets an
Arctic wind layer and the enclosure's heaters (synth, free).

## 8. The 3D window

- The enclosed derrick: windwalls around the floor and the lower derrick,
  so the window looks out through the doorway and the V-door to the snow.
- Polar night at latitude 70 (`latitudeDeg`): in January the sun stays
  under the horizon, with a blue noon twilight; by April the days are long.
- Blowing snow, the ice road's truck lights at the edge of the pad, the
  camp's lit windows.
- Phone budget unchanged: under 50 draw calls and 6k triangles on every
  tier (`docs/RIG.md`).

## 9. Targets for the balance bot

| Target | Value |
| --- | --- |
| Careful driver | finishes every Frostbank template over 50 seeds with no blowout, inside the season on 9 of 10 wells |
| Greedy driver | misses the road at least once in 10 late-season wells, or breaks down the shoe with a cold start |
| Permafrost | a careful driver who chills the surface hole keeps `thawPct` under 20 |
| Hydrates | a careful driver never takes hydrate gas for a kill and shuts in (the flow check tells them apart) |
| Money | a Frostbank well pays about two Coldspring wells' profit; the Arctic rig pays back in 5 to 8 wells |
| Time | a 10,000 ft well plays in 25 to 40 real minutes for a careful driver |

## 10. Save

Frostbank comes in the same save change as Grey Banks, version 14. The
saved well gains the season (start date, true soft date) and the
permafrost base and hydrate layers. The tour gains `tour.arctic`: the
permafrost's `thawPct`, the chiller and its lag, the choke's hydrate plug,
and the minutes the pumps have been off for the gel. A version 13 save is
on a warm well, so it loads with no season, no permafrost and no plug.

## Picks for Kelbo to check

Every number above is my pick unless it says "plan v2.1". The ones that
change how the game feels: the Arctic rig's $4M and $60,000 a day; the ice
road's dates (5 Jan to 15 Apr, a week either way) and the start dates
drawn at 1.4 to 3 times par; the stranded rig's $400,000 and −8
reputation; the chiller as a live switch on the panel rather than a plan
choice; hydrate gas that looks like a kick; the Glycol button; cold-gelled
mud as the "cold start" (plan v2.1 names cold starts without saying what
they are); the cold on the crew (×1.3 under −22 °F); Skarholt Offshore and
Copperline Gas as Frostbank's operators instead of a new name.
