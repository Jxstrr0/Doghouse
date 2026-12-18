# Names in Flare Stack

Every person, company, place and brand in the game is made up. These were
checked against the studio catalogue's taken list (`docs/LONGLIGHT-STUDIO.md`)
on 17 Dec 2026 (Kelbo's picks from the plan review). The well checker
(`src/sim/wellcheck.ts`) only lets a well name an operator from this page,
and every name lives in the string table, never in code.

## The contractor

- **Sundog Drilling Ltd.**: a small Tallgrass contractor; the player works here.

## Operators (the oil companies that hire the rig)

| Id | Name | Where |
| --- | --- | --- |
| `gullwing` | Gullwing Petroleum | Esker Plains light oil |
| `redCoulee` | Red Coulee Resources | Esker Plains oil and gas |
| `copperline` | Copperline Gas | Esker Plains and Coldspring gas; Frostbank (milestone 11) |
| `skarholt` | Skarholt Offshore | Grey Banks and Frostbank (milestone 11) |
| `ossara` | Ossara National Oil | Ossara Dunes (milestone 10) |

## Places

- **Tallgrass**: the invented western province where the career starts.
- **Esker Plains**, **Coldspring Foothills**, **Fireweed Basin**: regions of Tallgrass.
- **Ossara Dunes**, **Grey Banks**, **Frostbank**: regions abroad.

Retired (too close to names in other Longlight games): Tessal, Halvard, Hollin.

## Well names

A career well is named for its operator and its lease location, like
"Gullwing Petroleum 06-14": a legal subdivision (01 to 16) and a section
(01 to 36), the way a lease road sign reads on the prairies. No new names
are needed for wells.
