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
| Kill mud | `KMW = MW + SIDPP / (0.052 × TVD)` | |
| Differential sticking | still over 2 min, over 1,500 psi against open permeable rock | |

`readOpenHole` reads every open layer (below the casing shoe, above the bit)
against one wellbore pressure, as a ppg equivalent: the ECD while pumping,
the mud weight with pumps off, or more when shut in. It returns each layer's
gap to pore and fracture pressure, the total influx and losses, and the
tightest margins either side.

In a vertical well this model's ECD is the same at every depth (friction and
depth grow together), so layers are read at their deepest open point, where
the psi gap is biggest.

## Known simplifications

- Vertical wells only so far (TVD = MD). Horizontals come with Hollin Basin.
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

Played time is 1 game minute per real second. Routine connections and trips
run on the crew's fast clock and drop to played time on any warning sign (a
lit lamp, a pit gain, gas, flow with the pumps off). The fast button is 4x
played time unless a lamp is lit. Shut in, the clock slows to 10 game seconds
per real second. Pausing is the screen's job. Every speed is in
`src/data/tuning/time.json`.

## Lamps (`alarms.ts`)

KICK, GAS, H2S, LOSS, BIT, HOLE, DRAG and CSG, each off, amber (warn) or red
(danger), from thresholds in `src/data/tuning/alarms.json`.

## The practice well

`src/data/wells/practice.json`: an Esker Plains vertical well from the
surface shoe at 450 ft to 4,800 ft on the single rig. A gas sand at 3,050 ft
wants more mud than the 10.2 ppg start; the pay sand at 4,600 ft wants about
11.5; the shale under the shoe breaks down above 12.4. Drilled at steady
settings it takes about 9 real minutes.
