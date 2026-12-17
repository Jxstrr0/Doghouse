# Esker Plains: rules page

Plan v2.1 asks for each region's signature troubles to be written down as
formulas and tuning rows before they are built. This is Esker Plains',
for milestone 6. The numbers are starting values: the balance bot
(`scripts/balance.mjs`) settles them against the targets at the end.

Esker Plains is southeast Tallgrass light oil: vertical wells of 2,000 to
7,000 ft on the single and double rigs. It is cheap and forgiving. Its
troubles are **shallow water flows**, **cold-weather freeze-ups** and, as
everywhere, the **crew's safety**.

All game-time durations below are game seconds or minutes. Temperatures are
°F in the sim (°C on screen in metric).

## 1. Weather the sim feels

The 3D window's snow and cloud are presentation (`src/render/weather.ts`).
The sim has its own air temperature, from its own seeded stream (`weather`),
so the cold that freezes lines is the same on every replay.

```
T_air(t) = monthMeanF[month] + dayOffsetF + swingF × cos(2π × (hour − 15) / 24)
dayOffsetF ~ Normal(0, daySpreadF), drawn once per calendar day
```

| Tuning (`regions.json`, `esker.climate`) | Value | Why |
| --- | --- | --- |
| `monthMeanF` Jan to Dec | 7, 10, 23, 39, 52, 61, 66, 64, 54, 39, 23, 10 | southeast prairie normals |
| `daySpreadF` | 9 | cold snaps and chinooks |
| `swingF` | 9 | warmest at 3 pm, coldest at 3 am |

## 2. Freeze-ups

With the pumps stopped, water in the standpipe, kelly hose and flowline
starts to freeze. Circulating keeps the lines warm.

```
below freezing (T_air < freezeBelowF):
  pumps off:  ice += (freezeBelowF − T_air) / (freezeBelowF − refF) × dt_min
  pumps on:   ice −= meltPerMin × dt_min            (never below 0)
heated, winterized floor: the build-up rate is halved
```

| State | When | What happens |
| --- | --- | --- |
| Warning | `ice ≥ warnAt` | Floorhand on the radio ("standpipe's starting to freeze"), CREW lamp amber. Every crew task's incident chance ×3 until it is dealt with. |
| Frozen | `ice ≥ frozenAt` | The pumps can't move mud until the lines are steamed. CREW lamp stays amber; toolpush on the radio. |
| Dealt with | Pumps run until `ice` melts below `warnAt`, or the crew **steams the lines** | Steaming is a crew task (it rolls for an incident) that takes `steamMinutes` and sets `ice` to 0. |

Starting values (`safety.json`, `freeze`): `freezeBelowF` 23 (−5 °C),
`refF` −4 (−20 °C), `warnAt` 15, `frozenAt` 30, `meltPerMin` 3,
`steamMinutes` 10. At −20 °C a warning comes after 15 minutes with the
pumps off; a connection never gets there, a long shut-in on a cold night
does.

The danger is a frozen standpipe while a kick is shut in: the kill can't
start until the lines are steamed.

## 3. Shallow water flows

Some Esker templates mark a shallow water sand (above 2,000 ft) with
`hazard: "shallowWater"`. On a seed with a flow (chance `swfChance`), the
sand is artesian: its true pore pressure is the forecast plus
`swfPpg` (drawn from the `rock` stream, like a transition zone).

When it flows, it is an ordinary water kick through the fluid column, with
two Esker extras:

1. **Water cuts the mud.** Formation water reaching the surface mixes into
   the active pits:
   `MW_pits = (MW_pits × V_active + ρ_water × V_water) / (V_active + V_water)`,
   `ρ_water` 8.6 ppg (formation brine). The MUD gauge drifts down, and the
   mud logger calls the water cut.
2. **It washes out the shoe.** Water flowing past a shoe less than
   `washoutFt` above the sand erodes the cement: the shoe's strength drops
   by `washoutPpgPerBbl` for each bbl that flows, at most `washoutMaxPpg`.
   MAASP falls with it.

Signs: a pit gain, the MUD gauge falling, returns up, the mud logger's
water-cut call. The fix is the usual one, shut in and kill, and water
doesn't expand on the way up, which is why Esker is forgiving.

Starting values (`regions.json`, `esker.shallowWater`): `swfChance` 0.35,
`swfPpg` 0.3 to 0.8, `waterPpg` 8.6, `washoutFt` 600,
`washoutPpgPerBbl` 0.02, `washoutMaxPpg` 0.6.

## 4. Crew tasks and incidents

Every crew task rolls once on the sim's own `incident` stream, so adding
incidents never shifts the kicks and the same seed always gives the same
incidents.

| Task | When it rolls | Touches |
| --- | --- | --- |
| `connection` | each connection | slips and tongs (iron roughneck) |
| `tripStand` | each stand pulled or run on a trip | slips and tongs, the floor |
| `casingJoint` | each joint of casing run | the floor |
| `mixMud` | each weight-up started at the hopper | the hopper |
| `steamLines` | each time the crew steams the lines | the floor |

```
p_kind = base_kind × fast × freeze × tired × secondHand × kit
one roll u per task:  u < p_lostTime                        → lost-time incident
                      u < p_lostTime + p_recordable          → recordable
                      u < p_lostTime + p_recordable + p_near → near miss
```

| Multiplier | Value | When |
| --- | --- | --- |
| `fast` | ×2 | the task runs while fast mode is on |
| `freeze` | ×3 | a freeze-up warning is up and not dealt with |
| `tired` | ×1 to ×1.5 | rising from hour 8 to hour 12 of the crew's tour (tours change at 06:00 and 18:00) |
| `secondHand` | ×1.25 | second-hand kit that the task touches |
| `kit` | ×0.5 | iron roughneck on connections and trip stands; heated floor on slips (`what` = slip) and on `steamLines` |

Starting chances per task (`safety.json`, `base`): near miss 0.003,
recordable 0.0003, lost-time 0.00008. The practice well is about 450 crew
tasks on the single, so a careful driller averages about 1.4 near misses,
0.14 recordables and 0.04 lost-time incidents a well.

What happened (`what`) is drawn from the task's own list (a connection: a
pinched hand or a slip; a trip: struck by pipe or a slip; casing: a strained
back; mixing: a chemical splash; steaming: a slip). The cause the card
names is the biggest multiplier that applied, or "nothing the driller
controlled" when none did.

| Kind | In the sim | Career |
| --- | --- | --- |
| Near miss | floorhand on the radio, a line in the log | counted |
| Recordable | the crew member is out for the rest of the tour: connections take `recordableSlowdown` (×1.25) as long until the next crew change | reputation −3 |
| Lost-time | radio goes quiet, CREW lamp red, the stop-work call; the tour stops: the clock jumps to the next crew change (rig time charged), then a fresh crew carries on | reputation −15, no daywork bonus, the promotion count starts again |

No assist changes the rolls: the safety record means the same for everyone.

## 5. The CREW lamp

The twelfth lamp, dark until now. Amber: a freeze-up warning, a frozen
line, or a crew member down after a recordable (until the crew change).
Red: a lost-time incident, until the stop-work is over.

## 6. Targets for the balance bot

| Target | Value |
| --- | --- |
| Careful driver, recordables | under 1 in 5 wells |
| Careful driver, lost-time incidents | under 1 in 20 wells |
| Greedy driver (fast mode everywhere) | at least 3× the careful driver's incidents |
| Careful driver | finishes every Esker template over 50 seeds with no blowout |
| Beginner driver | meets at least one warning sign on every well |
| Kicks | from the first sign, 10 bbl in 30 to 90 real seconds |
| Money | first upgrade affordable after 2 to 3 wells; each upgrade pays back in 2 to 4 |
| Reputation | Driller (rank 2) after 3 wells with no lost-time incident; Senior driller's bar (8 wells, reputation 40) met by well 8 for a careful player, by well 15 for a beginner |

The balance bot (`npm run balance`, `tests/balance/`) checks these and writes
`docs/BALANCE.md`; its first full run is in that file.

## 7. As built (save version 9)

The code is `src/sim/crew.ts` (weather, freeze-ups, crew tasks, incidents,
the CREW lamp) and `src/sim/tour.ts` (shallow water flows), with the numbers
in `src/data/tuning/safety.json` and `regions.json`. Choices made while
building it:

- **Crew jobs don't freeze.** On a trip, a casing job or a leak-off test the
  crew drains and winterizes the lines; only the driller's own pumps-off
  time (connections, flow checks, shut-ins, waiting at a casing point or TD)
  builds ice. Otherwise every long casing job in winter would end frozen.
- **The guided well and the lesson wells have no freeze-ups or incidents.**
  They teach one thing the same way every time.
- **Steam lines** is the casing button while a freeze-up warning is up (the
  action bar keeps four buttons at 360 px).
- **The clock.** A freeze-up warning slows the clock like a well-control
  lamp. A crew member down (CREW amber) doesn't, and a lost-time stop runs
  the clock on at the crew's casing pace to the next crew change, unless the
  well shows a sign. The driller's pumps stay as they were left through the
  stop; the bit is off bottom.
- **Water cut.** Water reaching the surface lightens the pits by the
  formula above, but the hopper keeps mixing toward the mud fader's weight,
  so on Esker's small flows it shows mostly as the mud logger's call.
- Trip stands roll as the trip goes (out and back in, a stand at a time);
  casing rolls a joint every 40 ft; a weight-up rolls when the mud fader
  asks for 0.1 ppg or more over the pits.
