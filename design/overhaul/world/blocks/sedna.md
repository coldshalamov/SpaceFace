---
block: sedna
name: The dark road
kind: road
sector: sector_sedna_dark
size: road
state: proposed
hours: 8 and later
neighbours: eunomia, ashfall
search: lamplighter, dark road
---

# The dark road (Sedna Dark)

Race from one dead lamp to the next before the last one goes out, and if you reach the end the road stays lit.

![Map of the dark road](../maps/sedna.svg)

[Sedna Dark · route, concept art and play question](../atlas/roads.md#sedna-dark)

## What it's made of

One road runs from the breakers' yard to the moon, seven thousand units with a bend in the middle. Fourteen lamp
posts stand along it 420 to 510 apart, so from one you can just make out the next. Eight still have their lamp. Six are
bare poles, and their lamps are drifting about near the bend.

A keeper robot, six lost lamps and a saved row of lit ones are in the game. That row goes nowhere today. This stretches it
along the road.

| Piece | Where | Up or down | Size | Kind | What it's for |
|---|---|---|---|---|---|
| Gate to the breakers' yard (built) | 4342, -868 | 0 | r 60 | way through | |
| Gate to the moon (built) | -1074, -4296 | 0 | r 60 | way through | |
| Lamp posts, first half | line 4000, -930 to 1000, -1480, 7 of them | 0 | r 14 | won't move | Swing off them |
| Lamp posts, second half | line 700, -1780 to -860, -3990, 7 of them | 0 | r 14 | won't move | Most of the six bare ones |
| Lost lamps (built) | spread 700 round 900, -2100, 6 of them | 0 | r 10 | throw it | Tow one to a bare pole and it sits on top. They move here with the keeper |
| The keeper (built) | 900, -1400 | 0 | r 14 | people | Moves here from (200, -800), which is inside the radiation |
| Survey post (built) | -480, 620 | 0 | r 60 | building | Repairs, no fuel. |

## What you do

**The first minute.** You see one pole in your headlights. You brush past within 60 and it comes on, orange, and shows you
the next. Then it starts to flicker. You've got six seconds. Reach the next pole in time and everything behind you stays
on. Miss, and the line goes dark, one lamp at a time.

**The gaps.** You get five or six before a bare pole ends it. So you fish a lamp out of the dark, tow it to the pole, and go
back to the start.

**The whole run** is fourteen poles in under a minute, from either end. With nothing on your Rope it's about four seconds
from one to the next. Light the fourteenth and they all stay on.

## From above, and behind your ship

- **From above:** The line growing, and at the end both halves lit with small ships on them.
- **Behind your ship:** The race. One pole in your headlights, the next just past the end of them, and black between. You can't see how far it is, so you hurry.

## After F

It stays where you leave it. A lamp let go within 60 of a bare pole floats up and sits on it.

## What you see and hear

- **Light:** almost none, then a line of orange dots getting longer behind you.
- **The sight:** wheeled right out at the bend, both halves lit, and small ships going along them.
- **Sound:** a thump and hum as each lamp catches, and a tick as it runs down.

## Who's there

Once three lamps are back on their poles, two or three ships come out of the dark to drink the light. That's built. A pole
with one clamped on won't light, but it's holding still with its back to you. Once the road's lit they stop.

## What stays changed

A lamp you've put back stays on its pole. Finish the run and the road is lit for good. Haulers start using it, and you can
follow one or rob it.

## What it joins

- **[Eunomia](eunomia.md)** and **[Ashfall](ashfall.md).** It's the quiet way to the moon.
- **[The story](story.md):** nobody needs this road.

## First version

Six poles, six lamps, six seconds each. **The question:** when you miss one, do you go straight back to the start?

## Plan jobs

| Job | What to do with it | Why |
|---|---|---|
| CONTENT-DARK-ROAD-LAMPS | new | Stretches the built row along the real road, and makes it a race |

## Still open

- The built keeper talks on the radio and holds grudges. I'd cut that and keep the lamps.
- Thin: why you'd come here once it's lit.

## Whose idea

The lamps and the keeper were in the game. **Proposed here:** the race, and other ships using the road.
