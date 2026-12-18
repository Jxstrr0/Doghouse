# The look: driller's chair screens

Kelbo picked this look on 18 Dec 2026 (it replaced "Night tour"). The game's
screens look like the touch screens in a modern driller's chair:

- **Calm greys, flat panels, plain numbers.** Panels are `--cab-1`, raised
  things `--cab-2`, edges `--cab-line`. Corners are small (`--radius`, 3 px).
- **Colour only means trouble.** White is normal, amber (`--warn`) a warning,
  red (`--danger`) danger. Nothing else on screen is amber, red or yellow, so
  a player's eye goes straight to what's wrong. Colour is never the only
  signal: lamps flash, the radio speaks.
- **Selected and main buttons are light grey** (`--accent` with
  `--accent-ink` words), not yellow. Safety yellow (`--derrick`) and sodium
  orange (`--sodium`) are only for drawings of the rig.
- **Type:** IBM Plex Sans Condensed (400 to 700), sentence case everywhere,
  figures all one width (`tabular-nums` on the body) so readouts don't jitter.
- **Radio speakers** keep soft tints (`--speaker-*`) that are never amber or red.

Every colour lives in the `:root` block at the top of `src/style.css`. A new
screen uses those variables and no new hex values.

Still to come (this thread's plan): bar indicators with the safe range in
place of the round gauges, trend tracks (hook load, standpipe, pit, gas over
time), a rebuilt computer cab, and two-column menus on wide screens. The
directions Kelbo chose from: https://claude.ai/artifact/JpFhpujoneqhfVfv3vKMN1
