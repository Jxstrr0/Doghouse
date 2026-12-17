# Balance bot report

Written by `npm run balance` for version 0.5.0.1: four drivers play every Esker Plains template on many seeds (1000 wells), then 6 careers each of 15 wells. The drivers are in `tests/balance/bot.ts`; the targets come from docs/rules/ESKER.md section 6. Every run is seeded, so the same code always writes the same report.

- **careful**: the plan's mud, a flow check on every drilling break, shuts in on the first gain or the KICK lamp, steams the lines at the first freeze warning, normal speed.
- **greedy**: fast mode everywhere, mud 0.2 ppg under the plan, heavy weight on bit, shuts in at 12 bbl, steams only once the lines freeze.
- **beginner**: never touches the mud fader, reacts 15 real seconds after a sign, shuts in at 8 bbl, a rough hand on the choke.
- **killer**: the careful driver on mud 0.4 ppg light, so it takes kicks and kills each one by the book (weight up and wait).

## Targets

| Target | Wanted | Bot | Met |
| --- | --- | --- | --- |
| Careful driver, recordables | under 1 in 5 wells | 0.033 a well | yes |
| Careful driver, lost-time incidents | under 1 in 20 wells | 0.018 a well | yes |
| Greedy driver incidents | at least 3× careful's | 2.8× over careers (0.64 against 0.23 a well, near misses included); 2.1× on the same bare rig | **no** |
| Careful driver, every template | no blowout | 0 lost of 400 | yes |
| Beginner meets a warning sign | on every well | 99% | **no** |
| Kicks, first sign to 10 bbl | 30 to 90 real seconds | 50% of 257 in the band, median 58 s | **no** |
| First upgrade affordable | after 2 to 3 wells | careful buys its first at well 1, 1, 1, 1, 1, 1 | **no** |
| Upgrade payback | 2 to 4 wells each | pvt 1.1, gasDetector 1.7, ironRoughneck 3.3, heatedFloor 1.9, extraPump 6.9, shakers 2.2, autodriller 4.2 wells of median careful profit ($36k) | **no** |
| Driller (rank 2) | after 3 wells, no LTI | careful promoted at well 3, 3, 3, 3, 3, 3 | yes |
| Senior driller's bar, careful | by well 8 | met at 8, 8, 8, 8, 8, 8 | yes |
| Senior driller's bar, beginner | by well 15 | met at 10, not by 15, not by 15, 10, 10, 14 | **no** |

## Wells, by driver

| Driver | Wells | Handed over | Lost | Timed out | Hours / par | Kicks a well | Median kick | Biggest kick | Near misses a well | Recordables /100 | LTI /100 | Freeze warnings a well | Mean profit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| careful | 400 | 100% | 0 | 1 | 1.12 | 0.32 | 0.5 bbl | 28.8 bbl | 0.56 | 3.3 | 1.8 | 0.07 | $55k |
| greedy | 200 | 97% | 6 | 1 | 1.11 | 0.70 | 3.5 bbl | 233.2 bbl | 1.19 | 6.5 | 2.0 | 0.09 | $47k |
| beginner | 200 | 79% | 34 | 8 | 2.19 | 3.46 | 0.0 bbl | 1561.5 bbl | 0.61 | 3.0 | 1.0 | 0.04 | $20k |
| killer | 200 | 91% | 4 | 14 | 1.95 | 2.68 | 0.0 bbl | 107.5 bbl | 0.65 | 2.5 | 1.0 | 1.10 | $44k |

Real minutes to play a well (mean): careful 15, greedy 22, beginner 85, killer 71.

## Kick speed

Real seconds from the first warning sign of a kick to 10 bbl in, for every kick left to reach 10 bbl (the careful and killer drivers mostly shut in first).

| Driver | Kicks timed | 10th pct | Median | 90th pct | In 30 to 90 s |
| --- | --- | --- | --- | --- | --- |
| careful | 7 | 25 | 33 | 52 | 71% |
| greedy | 56 | 33 | 222 | 732 | 34% |
| beginner | 163 | 22 | 50 | 136 | 53% |
| killer | 31 | 27 | 56 | 233 | 61% |

## Wells, by template

Handed over, hours over par and mean profit for each driver.

| Template | careful | greedy | beginner | killer |
| --- | --- | --- | --- | --- |
| esker-01 | 100%, ×1.07, $12k | 100%, ×1.00, $11k | 100%, ×1.23, $13k | 100%, ×1.19, $12k |
| esker-02 | 100%, ×1.09, $18k | 100%, ×1.01, $16k | 96%, ×2.40, $14k | 96%, ×1.72, $15k |
| esker-03 | 100%, ×1.09, $26k | 100%, ×0.94, $23k | 100%, ×1.91, $20k | 100%, ×1.65, $22k |
| esker-04 | 98%, ×1.22, $55k | 84%, ×1.06, $39k | 76%, ×1.83, $26k | 96%, ×1.42, $51k |
| esker-05 | 100%, ×1.05, $66k | 96%, ×1.28, $64k | 84%, ×2.62, $52k | 76%, ×3.06, $52k |
| esker-06 | 100%, ×1.09, $105k | 100%, ×1.07, $99k | 40%, ×2.78, $6k | 80%, ×2.57, $86k |
| esker-07 | 100%, ×1.28, $139k | 92%, ×1.60, $113k | 36%, ×2.68, $17k | 80%, ×2.46, $100k |
| esker-08 | 100%, ×1.07, $16k | 100%, ×0.95, $14k | 100%, ×2.06, $13k | 100%, ×1.52, $15k |

## Careers

Each driver runs Sundog from a new career for 15 wells, 6 times: careful and killer take the board's first job on the safest contract and buy safety kit new, keeping $50k back; greedy takes the deepest job on the richest contract and buys second-hand; the beginner buys only the PVT.

| Driver | Money, well 1 | Money, well 3 | Money, well 5 | Money, well 8 | Money, well 10 | Money, well 15 | Reputation at the end | Driller at well | Wells lost | LTI | Kit at the end |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| careful | $224k | $132k | $90k | $144k | $110k | $115k | 96 | 3, 3, 3, 3, 3, 3 | 0 | 1 | pvt, gasDetector, heatedFloor, ironRoughneck, autodriller, shakers |
| greedy | $114k | $36k | $87k | $232k | $362k | $452k | 84 | 3, 4, 3, 3, 3, 3 | 2 | 1 | extraPump(2nd), autodriller(2nd), ironRoughneck(2nd) |
| beginner | $223k | $250k | $282k | $344k | $401k | $516k | 44 | 3, 3, 3, 3, 3, 3 | 0 | 1 | pvt |
| killer | $223k | $127k | $143k | $118k | $183k | $315k | 76 | 3, 3, 3, 3, 3, 3 | 0 | 1 | pvt, gasDetector, heatedFloor, ironRoughneck |

### One careful career, well by well

| Well | Job | Contract | Outcome | Profit | Money | Reputation | Rank | Kit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | esker-02 | daywork | handedOver | $17k | $227k | 24 | relief | pvt |
| 2 | esker-08 | daywork | handedOver | $16k | $183k | 28 | relief | pvt, gasDetector |
| 3 | esker-08 | daywork | handedOver | $16k | $129k | 32 | driller | pvt, gasDetector, heatedFloor |
| 4 | esker-01 | daywork | handedOver | $11k | $141k | 36 | driller | pvt, gasDetector, heatedFloor |
| 5 | esker-04 | daywork | handedOver | $53k | $74k | 40 | driller | pvt, gasDetector, heatedFloor, ironRoughneck |
| 6 | esker-04 | daywork | handedOver | $47k | $121k | 46 | driller | pvt, gasDetector, heatedFloor, ironRoughneck |
| 7 | esker-08 | daywork | handedOver | $11k | $132k | 52 | driller | pvt, gasDetector, heatedFloor, ironRoughneck |
| 8 | esker-03 | daywork | handedOver | $20k | $152k | 58 | driller | pvt, gasDetector, heatedFloor, ironRoughneck |
| 9 | esker-02 | daywork | handedOver | $13k | $166k | 64 | driller | pvt, gasDetector, heatedFloor, ironRoughneck |
| 10 | esker-05 | daywork | handedOver | $56k | $71k | 70 | driller | pvt, gasDetector, heatedFloor, ironRoughneck, autodriller |
| 11 | esker-03 | daywork | handedOver | $21k | $92k | 76 | driller | pvt, gasDetector, heatedFloor, ironRoughneck, autodriller |
| 12 | esker-03 | daywork | handedOver | $19k | $112k | 82 | driller | pvt, gasDetector, heatedFloor, ironRoughneck, autodriller |
| 13 | esker-05 | daywork | handedOver | $62k | $94k | 91 | driller | pvt, gasDetector, heatedFloor, ironRoughneck, autodriller, shakers |
| 14 | esker-02 | daywork | handedOver | $13k | $107k | 97 | driller | pvt, gasDetector, heatedFloor, ironRoughneck, autodriller, shakers |
| 15 | esker-08 | daywork | handedOver | $11k | $118k | 100 | driller | pvt, gasDetector, heatedFloor, ironRoughneck, autodriller, shakers |
