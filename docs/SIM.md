# How the sim works

The sim is one pure, seeded model of the well in `src/sim/`. The screens only
read it and send it inputs. Every number it uses lives in
`src/data/tuning/*.json`, and every formula has a unit test in `tests/sim/`.

## Random numbers (`rng.ts`)

sfc32 seeded by cyrb128, one named stream per system (`rock`, `kick`, `gas`,
`noise`, `radio`, `bit`). A well's seed plus a stream name gives that stream,
so the same seed always plays the same well, and extra draws in one system
never change another. Each stream's state is four numbers, saved with the game.

## Pressure (`well.ts`)

| What | Formula | Notes |
| --- | --- | --- |
| Hydrostatic | `P = 0.052 × MW × TVD` | psi, from ppg and ft |
| Annular friction | `APL = kHole × MW × (Q/1000)^1.8 × MD/1000` | kHole 1.6 for an 8.75 in hole; zero with pumps off |
| ECD | `ECD = MW + APL / (0.052 × TVD)` | 11.3 ppg at 850 gpm and 4,500 ft gives 11.56, inside Kick's 11.49 to 11.62 |
| Influx | `q = cPerm × underbalance × open ft / 1000` | bbl/min; cPerm 0.0005 (tight sand) to 0.004 (fractured carbonate) |
| Losses | `q = 0.002 × psi over fracture`, up to 20 bbl/min | starting value, not from Kick |
| Standpipe | `SPP = P_string + P_bit + APL` | plan v2; 2,705 psi at 11.3 ppg, 850 gpm, 4,500 ft, inside Kick's 2,188 to 3,211; zero with pumps off |
| String friction | `P_string = kPipe × MW × (Q/1000)^1.8 × MD/1000` | kPipe 20 for 5 in pipe |
| Bit nozzles | `P_bit = MW × Q² / (12031 × TFA²)` | TFA 0.6 sq in |
| Pipe capacity | `C = ID² / 1029.4` | bbl/ft; 5 in pipe (4.276 in ID) holds 142 bbl at 8,000 ft, 1,421 strokes at 0.1 bbl a stroke |
| Annulus capacity | `C = (Dhole² − OD²) / 1029.4` | bbl/ft; 8.75 in hole round 5 in pipe holds 401 bbl at 8,000 ft |
| Kill mud | `KMW = MW + SIDPP / (0.052 × TVD)` | mixed rounded up to 0.1 ppg (11.22 is mixed as 11.3) |
| ICP | `ICP = SIDPP + P_SCR` | 300 + 600 = 900 psi in plan v2's example |
| FCP | `FCP = P_SCR × KMW / MW` | 600 × 11.3 / 10.5 = 646 psi |
| MAASP | `MAASP = (EMW_LOT − MW) × 0.052 × TVD_shoe` | 13.5 ppg leak-off, 10.5 ppg mud, 3,500 ft shoe: 546 psi |
| Differential sticking | still over 2 min, over 1,500 psi against open permeable rock | |

`readOpenHole` reads every open layer (below the casing shoe, above the bit)
against one wellbore pressure, as a ppg equivalent: the ECD while pumping,
the mud weight with pumps off, or more when shut in. It returns each layer's
gap to pore and fracture pressure, the total influx and losses, and the
tightest margins either side.

In a vertical well this model's ECD is the same at every depth (friction and
depth grow together), so layers are read at their deepest open point, where
the psi gap is biggest.

## The fluid column (`column.ts`)

Plan v2's well model: the drill string (filled from the top) and the annulus
(filled from the bit up) are stacks of slugs, each a fluid (mud, gas, oil or
water) with a volume and a density. Positions come from stacking volumes by
each column's capacity in bbl per ft.

| What | How |
| --- | --- |
| Pumping | Pit mud goes in at the top of the string; the same volume leaves the bit into the bottom of the annulus; whatever no longer fits leaves the top of the annulus |
| Pressure at a depth | Surface pressure + the weight of every slug above (0.052 x density x height) + a share of the annular friction by depth |
| Gas | Absolute pressure x volume stays the same (Boyle), so gas grows as it rises; with the pumps off it migrates up about 1,000 ft per game hour |
| Losses | Mud leaves at the losing depth; with the pumps off the level in the annulus falls, which lowers bottomhole pressure |
| Closed well | With the BOP shut, fluid only leaves through the choke. The well is slightly springy (each bbl squeezed in raises the pressure by 1 / (compressibility x liquid volume), about 190 psi per bbl at 8,000 ft), and much softer with gas in it. The surface pressure is solved each step so that what comes in matches what the choke lets out |
| Choke | `P = MW x Q^2 / (12031 x A^2)`, the nozzle formula; the open area is 2 sq in x opening squared, so the fader is fine near closed |

Neighbouring mud slugs within 0.02 ppg are blended, and a stack never holds
more than 40 slugs. Plan v2's worked example volumes (142 bbl in 8,000 ft of
5 in pipe, 401 bbl of annulus) are tests.

## Known simplifications

- Vertical wells only so far (TVD = MD). Horizontals come with Fireweed Basin.
- One mud in the hole: plan v2's fluid column (a stack of slugs in the string
  and the annulus) comes with milestone 2's kills. The kill sheet formulas
  above are tested now and wired in then.
- The annulus uses the rig's main hole size all the way up (no casing inside
  diameter above the shoe yet). kHole 1.6 and kPipe 20 were set for an 8.75 in
  hole and 5 in pipe and are used as they are on the single rig.
- Until leak-off tests arrive (milestone 2), the leak-off result at the shoe
  is the fracture pressure of the rock just below it. The practice well's
  surface shoe at 450 ft takes very little casing pressure, so shutting in a
  deep kick lights SHOE: true to life, and the reason real wells set
  intermediate casing.
- Uses the browser's `Math.pow`, `Math.exp` and `Math.log`. They can differ in
  the last digit between browsers, which doesn't matter for saves (they store
  state, not replays). If shared replays or daily seeds ever need identical
  runs on every device, port Season Ticket's `det.ts`.

## A tour (`tour.ts`)

One tour on one well lives in a single plain object, `TourState`: depths,
bit, mud, pit, kick and gas parcels, money, the radio log, and each random
stream's position. It has a `version` number and survives `JSON.stringify`
and back, so a tour can be saved mid-way and carry on exactly (Kelbo: a tour
resumes where it stopped, no rewinding). `step(state, inputs, dt)` moves it
forward up to one game second; `act(state, button)` presses a button;
`state.live` holds the readings the screen shows.

Each step, in order:

1. The rig state overrides the faders (pumps and rotary off on a connection,
   a flow check or a trip; off bottom when shut in).
2. The mud hand mixes toward the mud fader's weight while circulating, about
   0.1 ppg per 10 minutes per pump.
3. The pressure in the hole: ECD, plus choke back-pressure when shut in.
4. `readOpenHole` gives the influx and losses. Influx goes into the annulus as
   a parcel that reaches the surface one bottoms-up of circulation later.
5. Circulation carries kick fluid and gas up. Kick fluid reaching the surface
   shows as gas at the shakers; through the choke it leaves the pits.
6. Drilling: the rate model, bit wear (with PDC bounce in dolomite), drilled
   solids creeping the mud weight up, a cuttings bed if the flow is too low,
   new-rock calls, the mud logger's look-ahead, connections and TD.
7. Hole condition: open shale swells about 1% an hour in water-based mud;
   good flow with the pipe turning cleans out the cuttings bed.
8. Gas: background wander, kick gas and connection gas (a thin pumps-off
   overbalance gives a spike a bottoms-up after the connection).
9. The pit gauge reads every 30 s (no electronic sensors yet).
10. The rig's day rate runs.
11. Readings for the screen, timed modes, and the crew's radio calls.

Shut-in (simple, until milestone 2's full kill): the BOP closes and the
back-pressure builds over about two minutes to whatever stops the kick.
SIDPP is that back-pressure; SICP adds the light kick fluid in the annulus;
kill mud weight follows. Opening the choke bleeds the back-pressure and lets
the kick flow. Pumping through the choke weights the mud up and circulates
the kick out; when the mud holds the zone, the well is dead and can be opened.

## Clock (`clock.ts`)

Game seconds per real second, by rig state (plan v2):

| Rig state | Speed |
| --- | --- |
| Drilling, circulating | 60x (a 12-hour tour in about 12 real minutes) |
| Fast button | 240x, back to 60x on any early sign or a crew warning call in the last 5 game minutes |
| Routine connection, trip (crew clock) | 240x |
| Played connection (a warning sign showed) | 15x: a 4-minute connection plays in 16 real seconds |
| Flow check | 15x |
| Shut in | 10x |

A warning sign is a lamp that slows the clock, a pit gain, gas coming up, or
flow with the pumps off; a trip drops to 60x on one. However fast the clock
runs, the sim steps at most one game second at a time, so speed never changes
the well. Pausing is the screen's job. Every speed is in
`src/data/tuning/time.json`.

## Lamps (`alarms.ts`)

Plan v2's eleven lamps, thresholds in `src/data/tuning/alarms.json`:

| Lamp | Amber | Red | Slows the clock |
| --- | --- | --- | --- |
| KICK | 5 bbl gain, or flow on a flow check | 10 bbl gain | yes |
| GAS | 50 units over background | 200 over | yes |
| H2S | 10 ppm | 15 ppm | yes (no sour gas in Esker Plains) |
| LOSS | 5 bbl an hour lost | 20 bbl an hour | yes |
| SHOE | casing pressure 80% of MAASP | 95% | yes |
| DRAG | 20% | 30% | at red |
| HOLE | 60% | 40% | no |
| BIT | 25% life left | 10% | no |
| TEMP | 275 °F | 300 °F | no |
| COST | 90% of budget | 100% | no |
| BOP | white while the BOP is closed (a status) | | no |

The first eight sit on the main panel; TEMP, COST and BOP are a swipe away,
with a narrow marker at the end of the main row that lights for them. Amber
lamps carry a dot and red ones a triangle and flash, so colour is never the
only signal.

## The practice well

`src/data/wells/practice.json`: an Esker Plains vertical well from the
surface shoe at 450 ft to 4,800 ft on the single rig. A gas sand at 3,050 ft
wants more mud than the 10.2 ppg start; the pay sand at 4,600 ft wants about
11.5; the shale under the shoe breaks down above 12.4. Drilled at steady
settings it takes about 9 real minutes.
