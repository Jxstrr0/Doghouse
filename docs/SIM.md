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
