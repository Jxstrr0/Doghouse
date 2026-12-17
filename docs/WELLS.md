# Wells: templates, the generator and the checker

Plan v2's well content pipeline: wells are data, checked like code.

1. **Schema.** `WellSpec` in `src/sim/data.ts`: rock layers with forecast pore
   and fracture pressure, permeability, the fluid each holds and any hazard
   (`shallowWater`, see `docs/rules/ESKER.md`); the region, rig, operator and
   lease; the surface shoe and casing points; the flagged possible
   transition zone; the contracts on offer; the start date.
2. **Templates.** `src/data/templates/<region>/*.json`, about eight a region.
   A template is a well with a `vary` block and casing written as "above
   layer n". `generateWell(template, seed)` (`src/sim/templates.ts`) scales
   every depth by one factor, nudges each layer boundary and each layer's
   pressures, and picks the month, day and lease. The same seed always gives
   the same well. The save keeps the generated well, so changing a template
   never changes a well in progress.
3. **Checker.** `src/sim/wellcheck.ts`, limits in
   `src/data/tuning/wells.json`: layers from the surface, touching, past TD;
   the mud window open by 0.5 ppg plus the region's band each side; the shoe
   and casing points out of permeable rock; the starting mud and the
   default plan's mud drillable; TD inside the region's range and the rig's
   reach; operators from `docs/NAMES.md` only. Every hand-made well, every
   template and 50 wells from each template are checked in the PR check
   (`tests/wells/wells.test.ts`; `npm run wells` runs just that).
4. **Proof by bot** comes with the balance bot: the careful driver must
   finish every template over 50 seeds with no blowout.

## The Esker Plains templates

| Id | Operator | Rig | TD (ft) | What it teaches |
| --- | --- | --- | --- | --- |
| esker-01 | Gullwing | single | 2,400 | shallow water under the shoe, an easy oil sand |
| esker-02 | Red Coulee | single | 3,500 | a gas sand that wants a weight-up |
| esker-03 | Gullwing | single | 4,200 | hard anhydrite and dolomite: bit choice |
| esker-04 | Copperline | single | 5,000 | intermediate casing, a possible transition zone, deep gas |
| esker-05 | Red Coulee | single | 5,600 | a depleted sand that breaks down under heavy mud (summer) |
| esker-06 | Gullwing | double | 6,500 | deep oil: shallow water, hard rock, casing above deep gas |
| esker-07 | Copperline | double | 6,600 | two casing strings, a transition zone, winter only |
| esker-08 | Red Coulee | single | 3,000 | two shallow water sands under a shallow shoe, winter |
