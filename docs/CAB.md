# The landscape cab (milestone 9)

Turn the phone on its side, or open the game on a computer, and the screen
becomes the driller's console: three columns, laid out the way the controls
sit around the chair in a real doghouse.

| Left hand | In front | Right hand |
| --- | --- | --- |
| The weight indicator, and under it the brake handle (or the WOB fader) | The readouts, the window, the radio and the gauges | The lamp panel, the faders (rotary, pumps, mud, choke) and the four buttons |

The same parts as the portrait screen, moved into columns (`arrange()` in
`src/ui/screen.ts`), so nothing is built twice.

## When the cab layout is on

`CAB_QUERY` in `src/ui/layout.ts`: the screen is wider than it is tall, at
least 37.5 lines of text wide and 18.75 tall (600 x 300 px at normal text).
The sizes are in `em`, which follow the phone's own text size, so with big
text a phone on its side keeps the portrait panel, which scrolls down and
never clips (the same rule as portrait at big text, Kelbo 17 Dec 2026).

The layout check (`scripts/layout.mjs`) tests every screen at 360 x 560
(portrait), 740 x 300 (a phone on its side with the browser's bars showing)
and 1280 x 720 (a computer), at 100%, 150% and 200% text. At normal text the
cab must fit with no scrolling. `LAYOUT_ONLY=computer npm run layout` checks
one size.

## The brake handle

Kelbo's call (18 Dec 2026): in the cab the brake handle drives weight on bit.

- Down is the brake set. Lift the handle and the drum lets the block down,
  faster the higher it goes (60 ft/min at the top, times the lift squared,
  `hookload.json`). The readout above the handle says the feed rate.
- The bit tags bottom, the string stretches, and the weight indicator shows
  the weight on the bit. Hold weight by matching the feed to the drilling
  rate: ease the handle back as the weight builds.
- The handle moves the way a hand moves it: grab anywhere and drag, and it
  follows the finger from where it was, never jumping, so a touch can't drop
  the block. Arrow keys step it finely, Page Up and Page Down in big steps,
  Home sets it. **Set brake** sets it at once; so does Shut in.
- When the crew has the string (a connection, a flow check, a trip, shut in)
  the handle is greyed out and says "Crew's got it".
- When the brake takes over (turning the phone, loading a tour) the handle
  starts where it holds the bit as it is: feeding at today's drilling rate
  if the bit is drilling, set otherwise (`handleToMatch` in
  `src/game/session.ts`). Turning back to portrait hands the fader the weight
  the brake had on.
- On the guided first tour the toolpush stops the clock once, the first time
  the brake holds the weight, and points at the handle (`guide.brake`).

**Weight in the cab** on the pause card switches the left hand back to the
WOB fader (saved in `doghouse.settings.v1` as `weight`). A rig with the
autodriller always uses the fader: the autodriller holds the weight you set.

## The weight indicator

A big cream dial like the gauges (`src/ui/weight.ts`). The needle is the hook
load, everything hanging from the block. The orange pointer on the rim is the
off-bottom weight: the block and the string turning clear of bottom. Let the
block down and the needle falls back from that pointer; the shaded arc
between them is the weight on the bit, and the digits in the bottom of the
dial say it. The scale runs to the rig's hook load rating, with a red tick at
the top. Past the bit's top weight the arc turns amber and the floorhand
calls it on the radio.

## Still to come in milestone 9

The cab in 3D (the chair's view of the rig floor and derrick, the brake
handle and joystick moving with the controls, the screens, the annunciator
and a radio handset that lights when someone talks), a keyboard map,
gamepads, looking around by dragging and tapping a screen or lever to zoom.
