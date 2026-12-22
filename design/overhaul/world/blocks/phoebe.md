---
block: phoebe
name: The chimes
kind: road
sector: sector_phoebe_echo
size: road
state: proposed
hours: any time after 8
neighbours: cryo, eris, haumea
search: chimes, bellhop, shard
---

# The chimes (Phoebe Echo)

Hit a crystal and it keeps the blow for four seconds, then gives it back just as hard.

![A row of loaded crystals going off in order behind you](../atlas/art/phoebe-chimes.webp)

![Map of the chimes](../maps/phoebe.svg)

[Phoebe Echo · route, concept art and play question](../atlas/roads.md#phoebe-echo)

## What it's made of

The road from Cryo to the last buoy is short, about 2,900 units, and most of it is an avenue. Eighteen tall crystals stand
down each side with 150 between the rows, so a ship with a load goes through with room to spare. The two sides are staggered.
Each crystal has one note and they climb from one end to the other.

A long way off to the east is the shrine, with sixty slabs of crystal hanging in a ball round it. That's built, and so are
five loose crystals beside it that ring when you throw something at them.

| Piece | Where | Up or down | Size | Kind | What it's for |
|---|---|---|---|---|---|
| Gate to Cryo (built) | -3522, -2817 | 0 | r 60 | way through | |
| Gate to the last buoy (built) | -1094, -4375 | 0 | r 60 | way through | |
| North row | line -3198, -3114 to -1498, -4204, 18 of them | 0 | r 14 | breaks | About 120 apart. They light up inside when they ring |
| South row | line -3068, -3020 to -1368, -4110, 18 of them | 0 | r 14 | breaks | The same notes, half a step later along the road |
| The shrine and its ball of crystal (built) | 280, -960 | 0 | r 120 | building | Repairs, fuel, scans. You can see it from the road |
| Five loose crystals (built) | line 108, -532 to -145, -808, 5 of them | 0 | r 14 | breaks | Throw a rock at one and it rings |

## What you do

**The first minute.** You come out of the gate and brush one going by, and it lights and rings. You think, how nice. Four seconds later it goes off like a cannon.

**What they do.** A crystal takes whatever hits it, a shot, a rock, a wing, a shock wave, and glows. How bright and how high it rings is how much it's got. Four seconds after the last blow, all of it comes
straight out both sides across the road. Drift past and it's only a note, because you hardly touched it.

**So you fly down the avenue setting traps.** Shoot them on your way through, left, right, left, and keep going. Behind you they're all lit, and whoever's chasing you is arriving at the first one at about four
seconds. They go off in order. You don't look round until the end.

**One goes off into the next.** They're staggered, so a crystal lets go into the one across from it, which takes it and lights up. One good shot at the Cryo end and it walks down the road by itself, a beat for each, getting quieter.
Stand a crate in the middle and it goes with it, from side to side, all the way to the other gate, faster than you can fly. That's a way to send a load. It's also a way to send somebody.

**One more.** A crystal can hold six good hits. You can hear when it's near, because the note starts to shake. Six and it goes with everything it's got. Seven, and it breaks, with you beside it, and that one's gone for good.

**An hour later** you've found out the last hit sets the clock, so if you keep tapping one it holds on, and you can keep two rows full, waiting, for as long as you've got hands.

## From above, and behind your ship

- **From above:** Which are lit and how brightly, and who's about to be between them. A load going down the road from side to side like a bagatelle.
- **Behind your ship:** Doing it at speed with the notes climbing on both sides, and the flash on your own tail fins when they start behind you.

## After F

It plays the road as it goes. A light thing rings each one it passes, and four seconds later gets hit by every one it rang. A lump goes off down the avenue like a firework. A load comes to no harm. It just arrives early.

## What you see and hear

- **Light:** pale blue-white. Each crystal lights from inside for as long as its note lasts, about four seconds.
- **The sight:** the lit stretch following you down the avenue.
- **Sound:** this is the place for it. The music stops here and doesn't come back until you leave.

## Who's there

Nobody on the road until you've somebody after you. A few quiet ships at the shrine. Now and then, somebody very good, practising. You can hear them from the gate.

## What stays changed

Every crystal that's broken is gone for good, and there's a hole in the tune where it was. The save keeps thirty-two things
a place and the avenue has thirty-six crystals, so the last four can't be broken.

## What it joins

- **[Cryo](cryo.md)** and **[the last buoy](eris.md).**
- **[The story](story.md):** nothing happens here.

## First version

Ten grey posts that hold a hit for four seconds and give it back, three dummies following you, one crate. **The question:** did you go back in, and did you do it in a different order? Then one with the crate only: how far can you send it?

## Plan jobs

| Job | What to do with it | Why |
|---|---|---|
| CONTENT-CHIME-ROAD | use | The two rows, what rings them and what breaks them |
| SIM-CHIME-GIVES-IT-BACK | use | Holding a blow, letting it go, and passing it on. The [loud crystal](strange.md) you can carry is the same thing |

## Still open

- The shrine's keeper robot asks you to ring five notes in order and tells you off in capitals. I'd leave the crystals and
  cut the talking.
- **Four seconds has to look like four seconds.** The glow climbs all the way up, or it'll feel like the game is slow.
- Two rows of blasts and a crowd may be a lot of bodies. It's one push each, all in one line.
- Cryo has its own gate to the last buoy, so this is always a detour. It's a detour that kills whoever's behind you, which is better than a pretty one.

## Whose idea

The shrine and the five loose crystals were in the game. **Proposed here:** the avenue you play by flying down it.
