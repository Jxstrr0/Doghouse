# The career

Plan v2.1, Career and Ranks. The rules are pure functions in
`src/game/career.ts`; numbers are in `src/data/tuning/career.json`,
`economy.json` (money, bank line, reputation), `rigs.json` (rig prices) and
`src/data/upgrades.json` (upgrade prices and effects). What each upgrade does
in the well model is in `src/sim/kit.ts`.

## A career

One save slot holds one career: Sundog's money, reputation (0 to 100), the
player's rank, the rig and its kit, the safety record and a log of every
well. A new career has $15k (enough for the first upgrade after two or three
wells; Kelbo, 18 Dec 2026), reputation 20, a relief driller and the
single rig (valued at $300k).

## After each well (`finishWell`)

- Money: the well's profit (`settle()` in `src/game/economy.ts`). Below zero
  is the bank line: 0.05% a day interest on what Sundog owed going into the
  well, for the well's days plus one day to move the rig.
- Reputation: the settlement's lines (clean well, under par, kicks) plus −3
  for each recordable and −15 for each lost-time incident.
- Promotion: wells handed over at TD count toward the next rank; a lost-time
  incident starts the count again. Relief driller → Driller after 3 wells.
  Driller → Senior driller needs 5 more and reputation 40 (plan v2.1's "8
  wells" counts from the start). Senior driller came with Coldspring
  Foothills (milestone 8). Senior driller → Toolpush (milestone 10) needs 7
  more wells, reputation 70 and a kick killed cleanly; this build stops
  there until Rig manager arrives in milestone 11. A Toolpush takes daywork
  and footage: turnkey waits for Rig manager (plan v2.1).

## The crew (Toolpush and up)

Sundog's crew has 1 to 5 stars (`career.crew`; numbers in `crew.json`,
sums in `src/sim/crewskill.ts`). Until Toolpush every tour plays a 3-star
crew, which changes nothing (`crewStarsFor`). From Toolpush the tour gets
the career crew's stars (`tour.crew.stars`), and each star over 3 makes
connections 8% quicker, incidents 15% rarer (after every other multiplier),
the pit gain and gas calls 15% sooner, and adds $1,500 a day to the rig's
day rate (each star under 3: the reverse, and $1,000 a day less). The crew
gains a star after 5 clean wells together (no recordable or worse, handed
over), up to 5, and loses one at a lost-time incident. The **Crew card**
on the career screen shows the crew and three crews for hire
(`crewHires`, drawn from the career's seed and well count); hiring one
(`hireCrew`, two taps) takes the rig move day and starts its clean-well
count at 0.

## The job board (`jobBoard`)

Three different wells from every region's templates the career can take
(a Coldspring well needs the triple, so the foothills open with it): the
rig must be at least the template's rig and reach its deepest seed, and the
reputation must meet the template's `needs`. Contracts are cut to what the
rank may take (relief: daywork; driller and senior: daywork and footage). Past −$500k
only the three shallowest templates on daywork are offered. The board is
drawn from the career's seed and well count, so it is the same after a
reload. `lockedTemplates` says what each closed well needs, for the career
screen to show as a goal.

| Template | Needs |
| --- | --- |
| esker-01, 02, 08 | nothing |
| esker-03 | reputation 24 |
| esker-04 | reputation 28 |
| esker-05 | reputation 32 |
| esker-06 | the double, reputation 36 |
| esker-07 | the double, reputation 44 |

A well from a single's template drilled on the double uses the double
(`wellForOffer`).

## Pads (Fireweed Basin)

A job from a region in `career.json` `pads.regions` (Fireweed) is a pad:
2 to 4 wells (drawn per offer from its own stream, so other boards come out
as before) from one template, each with its own seed (`<pad seed>-<n>`),
report and pay. Taking the first well takes the pad (`takePad`): until it
ends, the board is only the pad's next well. Between pad wells the rig walks
`walkHours` (3) in place of the rig move day, and every pad well after the
first pays the operator's `bonusDollars` ($30,000), in the career log's
profit. A lost well ends the pad. Walking away between wells (`quitPad`,
two taps on the career screen) costs `quitReputation` (5).

## The shop

- Upgrades (`buyKit`) cost the plan's prices, or 60% second-hand. Money on
  hand only, never the bank line. Second-hand kit can be replaced with new.
- Rigs (`buyRig`): from Driller, the double ($600k); from Senior driller,
  the triple pad rig ($1.2M) for Coldspring Foothills; from Toolpush, the
  heavy desert rig ($2.6M) for Ossara Dunes. The old rig is traded
  in for half of what was spent on it (its price plus its rig kit); kit
  marked "rig" goes with it, kit that travels comes along. The triple and
  the heavy rig come with their own autodriller, new (`comesWith` in
  `rigs.json`).
- Some kit fits only the big rigs (`rigs` in `upgrades.json`): the shop
  doesn't offer it on a smaller one, and `buyKit` refuses it (`'rig'`).

| Upgrade | Price | Kind | Effect |
| --- | --- | --- | --- |
| Electronic pit sensors | $40k | travels | live pit gauge, 5 bbl alarm |
| Gas detector | $60k | travels | gas units live |
| Iron roughneck | $120k | rig | connections take half the time, half the connection incidents |
| Heated floor | $70k | rig | freeze-ups build half as fast, half the slips |
| Extra mud pump | $110k | rig | pump range top ×1.5 |
| Better shakers | $80k | rig | mud creeps 0.03 ppg per 1,000 ft, not 0.08 |
| Autodriller | $150k | rig | bit bounce chips half as fast |
| High-temperature MWD | $120k | rig (triple and heavy only) | the MWD keeps working to 350 °F instead of 300 °F |

## In the session (`src/game/session.ts`)

- `startCareer(session, seed)` starts a career; `session.career` is null in
  free play (the guided, practice and tutorial wells).
- `takeOffer(session, offer)` makes the offer's well on Sundog's rig with the
  kit Sundog owns and opens the plan screen. Kit bought during a well goes on
  the rig for the next one.
- `payCareerWell(session)` pays a finished (handed over or lost) well into
  the career once and returns what changed.
- `buyKitFor` and `buyRigFor` run the shop on the session's career.
- The assists live in the settings (`settings.assists`); `setAssists` copies
  them onto the tour when it is made or loaded and on every change.

Free play runs on the free-play rig: pit sensors and a gas detector, so the
gauges read live as they always have. A new career's rig has neither: the
derrickhand calls the pit every 15 game minutes, rounded to 5 bbl, and the
mud hand reads the gas as often, until Sundog buys the kit.

## The career screen (`src/ui/career.ts`, words in `careerview.ts`)

- Opened from the pause card's **Career** button. Before a career it says
  what one is and offers **Start a career**; the tour on screen carries on as
  free play, and the career begins with its first well off the board.
- Shows Sundog's money (amber on the bank line, red past it), reputation,
  how far the next promotion is, the safety record, what the last well did
  (a promotion stands out), the job board and what is still to come.
- **Take this well** runs `takeOffer` and opens the plan screen. Part-way
  through a career well the board is for the next one (no Take buttons), and
  the pause card has no Hold to start again: no rewinding.
- A career well is paid in (`payCareerWell`) the moment it is handed over or
  lost; **Drill another** on its report goes back to the career screen.
  Free play (the guided, lesson and practice wells) keeps the career but is
  never paid into it.
- The office talks: the dispatcher when the board opens, on a promotion and
  after a lost-time incident; the company man at spud on footage or
  turnkey, and at the end of a clean or written-up well.
- **Rig shop**, under the board: every upgrade with its new and
  second-hand price (`buyKitFor`), then the other rig with the trade-in
  worked out (`buyRigFor`). Each buy takes two taps ("Tap again to pay"),
  so a stray tap never spends money; an unaffordable button still answers
  with why. Money on hand only, never the bank line. Kit bought mid-well goes
  on the next well; a rig move waits until the well on hand is finished. The
  dispatcher calls in a rig move.
