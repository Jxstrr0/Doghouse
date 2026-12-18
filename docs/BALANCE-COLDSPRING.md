# Balance bot report: Coldspring Foothills

Written by `BALANCE_REGION=coldspring npm run balance` for version 0.9.0.0: the careful driver plays every Coldspring template on 20 seeds and the greedy driver on 10 (240 wells), and the careful driver plays the Esker templates on 10 seeds for the money comparison (80 wells). The drivers are in `tests/balance/bot.ts` and the targets come from docs/rules/COLDSPRING.md section 8. Every run is seeded, so the same code always writes the same report. The bot fills no kill sheet: it plays as the toolpush filling it in (the Kill coach's way), and it plays on a bare triple.

- **careful**: the plan's mud, a flow check on every sign, shuts in on the first gain or the KICK lamp, treats the mud as soon as the H2S lamp asks, normal speed.
- **greedy**: fast mode, mud 0.2 ppg under the plan, heavy weight on bit, shuts in at 12 bbl, treats the mud only once drilling has stopped at 50 ppm.

## Targets

| Target | Wanted | Bot | Met |
| --- | --- | --- | --- |
| Careful driver, every template | no blowout, no H2S exposure | 0 lost, 0 exposed, 0 timed out, of 160 | yes |
| Greedy driver, H2S exposures | at least 1 in 20 sour wells | 2.9 in 20 (10 in 70 sour wells) | yes |
| Careful driver treats before the 50 ppm stop | on at least 4 of 5 sour wells | 100% of 140 | yes |
| A Coldspring well pays | 2 to 4 Esker wells | 3.2× (careful mean $187k against $58k) | yes |
| The triple pays back | in 5 to 8 Coldspring wells | 6.4 wells ($1200k ÷ $187k) | yes |
| A 13,000 ft well, careful | 25 to 40 real minutes, nearer 25 (Kelbo, 18 Dec 2026) | median 26 min, 41% of 56 in the band | yes |

Kick speed is left until the newcomer playtest (Kelbo, 18 Dec 2026) and reputation is the Esker report's career run.

## Where a 13,000 ft well's time goes

Mean real minutes for the careful driver's 56 wells from 12,000 to 14,000 ft, by what the rig was doing. Shut in is split into reading the pressures, waiting on kill mud and circulating the kill.

| Part | Mean real minutes |
| --- | --- |
| drilling | 11.7 |
| killCirculating | 5.7 |
| casing | 3.4 |
| trip | 2.8 |
| connection | 2.1 |
| shutInReading | 0.9 |
| shutInWaiting | 0.8 |
| flowCheck | 0.2 |
| leakOff | 0.1 |

## Wells, by driver

| Driver | Wells | Handed over | Lost | Timed out | Kicks a well | 50 ppm stops | H2S exposures | Median real minutes | Mean profit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| careful | 160 | 100% | 0 | 0 | 0.93 | 75 | 0 | 26 | $187k |
| greedy | 80 | 90% | 8 | 0 | 1.64 | 77 | 10 | 32 | $139k |
| careful, Esker | 80 | 100% | 0 | 0 | 0.35 | 0 | 0 | 10 | $58k |

## Wells, by template

Handed over, median real minutes, mean profit and the highest H2S reading for each driver.

| Template | TD | Careful | Careful min | Careful profit | Careful peak ppm | Greedy | Greedy profit | Greedy peak ppm |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| coldspring-01 | 10,780 ft | 100% | 19 | $128k | 67 | 80% | $52k | 200 |
| coldspring-02 | 11,538 ft | 100% | 19 | $155k | 56 | 90% | $115k | 121 |
| coldspring-03 | 12,066 ft | 100% | 27 | $168k | 66 | 90% | $116k | 769 |
| coldspring-04 | 12,733 ft | 100% | 22 | $170k | 56 | 90% | $120k | 852 |
| coldspring-05 | 13,555 ft | 100% | 34 | $185k | 69 | 100% | $161k | 888 |
| coldspring-06 | 14,143 ft | 100% | 29 | $194k | 0 | 90% | $149k | 0 |
| coldspring-07 | 14,788 ft | 100% | 31 | $194k | 77 | 80% | $98k | 2447 |
| coldspring-08 | 15,172 ft | 100% | 43 | $300k | 87 | 100% | $300k | 2348 |
