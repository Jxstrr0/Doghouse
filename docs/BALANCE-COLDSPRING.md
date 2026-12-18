# Balance bot report: Coldspring Foothills

Written by `BALANCE_REGION=coldspring npm run balance` for version 0.7.1.0: the careful driver plays every Coldspring template on 20 seeds and the greedy driver on 10 (240 wells), and the careful driver plays the Esker templates on 10 seeds for the money comparison (80 wells). The drivers are in `tests/balance/bot.ts` and the targets come from docs/rules/COLDSPRING.md section 8. Every run is seeded, so the same code always writes the same report. The bot fills no kill sheet: it plays as the toolpush filling it in (the Kill coach's way), and it plays on a bare triple.

- **careful**: the plan's mud, a flow check on every sign, shuts in on the first gain or the KICK lamp, treats the mud as soon as the H2S lamp asks, normal speed.
- **greedy**: fast mode, mud 0.2 ppg under the plan, heavy weight on bit, shuts in at 12 bbl, treats the mud only once drilling has stopped at 50 ppm.

## Targets

| Target | Wanted | Bot | Met |
| --- | --- | --- | --- |
| Careful driver, every template | no blowout, no H2S exposure | 0 lost, 0 exposed, 0 timed out, of 160 | yes |
| Greedy driver, H2S exposures | at least 1 in 20 sour wells | 0.9 in 20 (3 in 70 sour wells) | **no** |
| Careful driver treats before the 50 ppm stop | on at least 4 of 5 sour wells | 100% of 140 | yes |
| A Coldspring well pays | 2 to 4 Esker wells | 3.3× (careful mean $184k against $57k) | yes |
| The triple pays back | in 5 to 8 Coldspring wells | 6.5 wells ($1200k ÷ $184k) | yes |
| A 13,000 ft well, careful | 25 to 40 real minutes | median 41 min, 43% of 56 in the band | **no** |

Kick speed is left until the newcomer playtest (Kelbo, 18 Dec 2026) and reputation is the Esker report's career run.

## Wells, by driver

| Driver | Wells | Handed over | Lost | Timed out | Kicks a well | 50 ppm stops | H2S exposures | Median real minutes | Mean profit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| careful | 160 | 100% | 0 | 0 | 1.03 | 78 | 0 | 42 | $184k |
| greedy | 80 | 91% | 7 | 0 | 1.82 | 72 | 3 | 38 | $141k |
| careful, Esker | 80 | 100% | 0 | 0 | 0.39 | 0 | 0 | 10 | $57k |

## Wells, by template

Handed over, median real minutes, mean profit and the highest H2S reading for each driver.

| Template | TD | Careful | Careful min | Careful profit | Careful peak ppm | Greedy | Greedy profit | Greedy peak ppm |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| coldspring-01 | 10,780 ft | 100% | 27 | $129k | 72 | 80% | $51k | 200 |
| coldspring-02 | 11,538 ft | 100% | 28 | $159k | 57 | 90% | $117k | 121 |
| coldspring-03 | 12,066 ft | 100% | 47 | $163k | 66 | 100% | $153k | 234 |
| coldspring-04 | 12,733 ft | 100% | 34 | $178k | 58 | 90% | $120k | 1596 |
| coldspring-05 | 13,555 ft | 100% | 55 | $181k | 66 | 100% | $148k | 1031 |
| coldspring-06 | 14,143 ft | 100% | 47 | $192k | 0 | 90% | $149k | 0 |
| coldspring-07 | 14,788 ft | 100% | 49 | $184k | 1431 | 80% | $99k | 3053 |
| coldspring-08 | 15,172 ft | 100% | 59 | $290k | 1293 | 100% | $290k | 5117 |
