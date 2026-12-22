---
block: eris
name: The last buoy
kind: road
sector: sector_eris_margin
size: road
state: proposed
hours: 8 to 10 for the stolen piece, again at the end if you want
neighbours: cryo, phoebe, ashfall, haumea
search: metronome, margin
---

# The last buoy (Eris Margin)

Past the last buoy nothing ever slows down, and all the cargo anyone's ever lost out there is still going by.

![Roped to something huge that isn't going to stop](../atlas/art/eris-drift.webp)

![Map of the last buoy](../maps/eris.svg)

[Eris Margin · route, concept art and play question](../atlas/roads.md#eris-margin)

## What it's made of

South of a small station an old beacon sweeps a hot beam round once every eight seconds. Both are built. From the beacon a
line of buoys goes off to the south-west. The beam starts the first one, which starts the next, so a single blink runs away
from you down the line, out to the last one.

After the last one there's nothing on your chart, and nothing slows down. Thirteen hundred units on, one ship is
parked.

| Piece | Where | Up or down | Size | Kind | What it's for |
|---|---|---|---|---|---|
| Margin Fence (built) | -820, 360 | 0 | r 70 | building | Shop and dock |
| The beacon (built) | -60, 1700 | 0 | r 40 | won't move | Its beam reaches 560 and burns. Cross just behind it |
| The buoys | line -505, 1928 to -1840, 2612, 6 of them | 0 | r 14 | won't move | About 300 apart. The sixth is the last buoy |
| The drift | path -3300, 1500 > -2350, 2500 > -1300, 3900 | 0 | 700 x 200 | carries you | Lost things going across, not outward, at every speed from 30 to 160. New ones come |
| Something in it | line -3100, 1700 to -1500, 3650, 9 of them | 0 | r 20 | throw it | Weighs 40 to 400. The big ones are what you came for |
| The parked ship | -2997, 3205 | 0 | r 16 | building | The other pilot's. Nobody's aboard |
| Where the moon can go | -2900, 3300 | 0 | r 500 | takes it | Let go of the moon here and it doesn't stop |
| Gate to the moon's old place (built) | 3015, -3015 | 0 | r 60 | way through | The other two gates go to Cryo and to the chimes |

## What you do

**The first minute.** You see one blink go past you and away. You follow it. At the last buoy you cut the engine to stop, and you don't stop. You glide in silence for a good five seconds, and then something
crosses in front of you, lit from one side: a container, rolling, slowly. Behind it, half a house.

**The drift.** Nothing stops out here, so everything anybody's ever let go of is still moving, across the end of the road, for ever. Match its speed, Rope it, and it's yours. And you're its. It
doesn't slow down because you've got hold of it. **You take on what it's doing,** and the more it's worth the more it weighs, and the longer you hold on the further from the buoy you are.

**Getting home.** Your engine works, and it'll stop you in the end if you've nothing on. With 400 on the line it won't. So you've two ways back, and both are good:

- **Throw something away.** Swing it, let go outward, and it goes one way and you go the other. The heavier it is the better it works. So the best thing you've found all day is also the best thing to throw.
- **Hop.** Something's always going by the other way. Let go of yours, catch that.

*Which do you give up?* You came back with the small one, and you'll be thinking about the other one all night. It's still out there. You know which way it was going.

**An hour later** you find something in the drift you recognise. You threw it.

**With your piece stolen,** your pointer leans down this line. It's on the parked ship, held in a cradle the same shape as
yours, because that ship was built to carry it. You Rope it and pull it out. The lamp goes off. On your way back up the line
something Ropes you, turns you round to look at you, and lets go.

**Afterwards** the ship is only there sometimes. It leaves the release area clear when you tow the moon.

## From above, and behind your ship

- **From above:** Which way everything's going, and how fast, and what crosses what. It's a road with no road.
- **Behind your ship:** Going past the last buoy with your engine off and nothing ahead of you at all. It's the emptiest thing in the game, and it only works from here.

## After F

Like open space, up to the last buoy. Past it, whatever you let go of keeps going the way you let go of it, for good, and you go the other way by as much as it was worth. The game keeps the last twelve
things you threw, and how fast. A paid load that's drifting comes back round to the buoy in the end, so you wait for it, feeling silly.

## What you see and hear

- **Light:** thin grey fog, one white blink moving through it, and one yellow lamp a long way off.
- **The sight:** the blink going out along the line.
- **Sound:** a tick every eight seconds that gets quieter. Then nothing.

## Who's there

The other pilot, once, and they don't shoot. Ordinary smugglers near the station.

## What stays changed

The things you threw away are in the drift, going by, at the speed you gave them. Your piece back. If you send the moon out this way, the buoys go out one at a time from the last one in, and they stay out.
The ship is gone too.

## What it joins

- **[Cryo](cryo.md)**, **[the chimes](phoebe.md)** and **[Ashfall](ashfall.md)** by gate. From Sker you get here by the
  Foundry and Cryo, without passing the moon.
- **[The story](story.md):** the stolen piece, and one of three places to leave the moon.

## First version

Six blinking buoys, a line past which nothing slows down, nine boxes of different weights going across, and a lit post you have to get back to. **The question:** did you throw away the best one, and were you
cross about it?

## Plan jobs

| Job | What to do with it | Why |
|---|---|---|
| CONTENT-LAST-BUOY | use | The buoys, the blink that runs down them, the glide and the parked ship |
| SIM-ERIS-DRIFT | use | Things that never slow down, the kick you get from throwing one, and remembering which were yours |

## Still open

- The first buoy is now 500 from the beacon, inside its sweep. The parked ship is about 4,388 from the middle.
  Fly past it at boost and make sure the remaining 812 is enough to turn without hitting the edge.
- The drift runs *across* the sector so nothing meets the edge head on. With 810 left past the ship, one going straight out would hit it.
- An empty ship can always burn home. If somebody can get stuck, the drift is too fast.
- Thin: whether meeting the other pilot here steals from the end of the tow, where they turn up again.

## Whose idea

**Proposed:** all of it but the station and the beacon. Worked out here: that the stolen piece is kept on this ship, which
gives the road something to be for in the middle of the game.
