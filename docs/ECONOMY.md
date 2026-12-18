# Economy: plans, contracts, par and profit

Milestone 5's money model, in plain words. Every number lives in
`src/data/tuning/economy.json`; this note says what the numbers mean.

## The plan

Before spud the player picks a **plan** (`src/sim/plan.ts`): the contract,
the bit and where to set casing. `makePlan` works out par, the rate and the
budget from those choices, and the plan rides on the tour as `tour.plan`
(save version 6). A well file lists the contracts it offers (`contracts`,
daywork if it says nothing).

The **plan screen** (`src/ui/plan.ts`, words and numbers in
`src/ui/planview.ts`) opens a new tour on any well but the guided first
tour, before the clock starts. It shows the mud window with the forecast's
possible error and any possible transition zone, a casing marker to drag,
each section's mud and kick tolerance, bit and contract cards, and the par
numbers. Spud starts the tour again from the same seed on the chosen plan,
so the rock is the same rock the forecast described.

## Rig time

Sundog's own cost of running the rig is the day rate in `rigs.json`, per game
hour, times `rigTime.scale`. Game hours are short, so the scale lifts rig time
to about half the cost of a par well, which is the plan's target.

## Par

Par is the rig time an expert crew needs for the plan. `parFor` walks the
hole in 10 ft steps with the sim's own drilling formula: the expert drills at
40 klb and 180 rpm, makes a connection every stand, trips for a new bit when
the old one is down to 10% life, runs and cements each casing string and does
the leak-off test below the new shoe, and never loses time to trouble. Par
also prices the bits, the mud weight-ups and the casing. `parFor(...).curve`
gives depth against hours, for the well report's "you against par" line.

## Contracts

| Contract | Sundog is paid | Who pays bits, mud and casing | Lost well |
| --- | --- | --- | --- |
| Daywork | each hour at the rig cost + 25% up to par + 20% of hours, then at rig cost; plus a 10% bonus at TD under budget | the operator, against a budget of par cost + 20% | hours still paid, no bonus |
| Footage | a price per foot, set so a par well pays par cost + 25% | Sundog | nothing |
| Turnkey | par cost + 30%, once, at handover | Sundog | nothing |

Any lost well also costs Sundog the rig repairs after the blowout's fire:
a quarter of the rig's price (`blowout.repairShare`), on every contract.

The overtime rule and the repairs came from the balance bot (17 Dec 2026,
`docs/BALANCE.md`): when every slow hour paid the marked-up rate, a
beginner who took kicks and ran twice par earned more than a careful
driller, and a blowout on daywork cost nothing.

Daywork is the safe one and earns least; turnkey earns most and pays nothing
for a lost well; footage sits between. Footage and turnkey pay for speed and
punish trouble. Every contract makes money on a par well (a test checks it).

A region can thin the margin: `markupScale` in `src/data/regions.json`
multiplies all three markups and the daywork bonus. Coldspring Foothills
uses 0.5. Its deep wells on the triple run up four or five times Esker's rig
time, so at full markup a careful Coldspring well paid about six Esker wells.
At half markup it pays about three, and the triple pays for itself in about
seven wells, as the rules page asks (docs/rules/COLDSPRING.md section 8,
`docs/BALANCE-COLDSPRING.md`).

The guided first well's budget is twice par (`budgetSlack`), so the COST lamp
stays dark while a new driller learns.

## What a finished well pays

`settle(tour)` in `src/game/economy.ts` gives the fee, the bonus, the costs
(rig, repairs, bits, mud, casing, other), who paid the consumables, the profit and the
reputation change with its reasons. It works for a well that is lost or still
drilling too. The well report (milestone 5) reads it; the career (milestone 6)
will add it to Sundog's money.

## Reputation

Starts at 20. A clean well (no kick written up) +4, under par +2, each kick
killed cleanly +3, a kick over 25 bbl −5, a blowout −30. Recordables, spills,
H2S and lost-time incidents arrive with milestone 6.

## Kick tolerance

For each casing section, the largest gas kick that can be shut in and
circulated out without passing MAASP at the shoe, worked from the forecast:

- MAASP = (shoe fracture gradient − mud weight) × 0.052 × shoe depth
- the kick comes from the section's worst pore pressure (forecast plus the
  region's possible error) or, if the planned mud already covers that,
  0.5 ppg over the mud
- the gas column that fits = (MAASP − kick intensity × 0.052 × kick depth) ÷
  (mud gradient − gas gradient), turned into barrels with the annulus around
  the drill pipe and shrunk as the gas expands on its way up to the shoe

Under 10 bbl shows amber; zero (red) means the section can't take a kick.
Oil-based mud (gas dissolving in the mud) and the bottom-hole assembly's
smaller annulus aren't modelled yet.
