---
block: dione
name: The weighbridge
kind: road
sector: sector_dione_lane
size: road
state: proposed
hours: 3 to 6
neighbours: tethys
---

# The weighbridge (Dione Lane)

Drop something heavy on one end of an old scale, and whatever's on the other end goes flying, you included.

![Map of the weighbridge](../maps/dione.svg)

[Dione Lane · route, concept art and play question](../atlas/roads.md#dione-lane)

## What it's made of

It's a freight road with one gate, from Tethys. Just short of the end lies a dead scale, and it's a seesaw. One end is a
round deck with a hole in it, over a square pit. The other is an iron scoop, which is the heavy end and rests low, with a
chain from it over a wheel and down into the pit.

| Piece | Where | Up or down | Size | Kind | What it's for |
|---|---|---|---|---|---|
| The deck (built) | 620, 40 | 0 | r 160 | takes it | An iron ring. Stops what you let go of on it. 280 or more tips the beam |
| The hole | 620, 40 | 0 | r 60 | way through | The way into the pit. Leaves 100 of deck all round it for the barge |
| The beam | 445, 40 | -20 to -4 | 350 x 16 | scenery | On a pivot at the deck's rim. A bit shorter than your Rope. You fly over it |
| The scoop | 270, 40 | 0 | r 40 | carries you | Whatever's here when the deck drops goes off west, flat, down the road you came by |
| The pit (built) | 620, 40 | -180 to -20 | 280 x 280 | scenery | Wider than the hole |
| The old piece (built) | 620, 40 | -140 | r 6 | throw it | On the end of the chain. Comes up to -50 when the beam tips, hard or gently |
| The dead barge (built) | 1040, -120 | 0 | r 26 | throw it | Weighs 300, just enough. 450 from the deck |
| Dione Exchange (built) | 920, 280 | 0 | r 90 | building | Buys by weight |
| Dione Customs (built) | -580, -980 | 0 | r 60 | building | Looks at what you're carrying |

## What you do

**The first time** you see the tilt and the barge, and you know what to do. Get behind the barge, fly at the deck, let go. It weighs 300, so you can't swing it, and you've got 450 to
get it moving, which is about right. The deck goes down with a boom, the chain runs, and a small round thing comes up into the light, where your pointer has been leaning
since you came near. You sink a little way, touch it, and it's yours.

**Then you get in the scoop.** With the barge down, the scoop's up. Pull the barge off and it drops, ready. So: bowl the barge from the far side with a line of 90, boost past it, and be sitting in the scoop when it lands. You leave at
twice the speed you can fly. Miss, and you've thrown a barge at a customs house.

**Then you put other people in it.** Whoever's chasing you follows you over the scoop. Customs parks its cutter there, because it's flat, and it's always parked there. Anything at all on that end goes down the road like a shell: a rock, a bag of
ore for the Exchange, a [harpoon skiff](harpoons.md) with somebody in it.

**The rate.** What lands decides how far it goes, so it's a game about finding the biggest thing you can get moving. There's a row of scratches down the road with the names of ships beside them, and yours goes on it where you stopped.

## From above, and behind your ship

- **From above:** The whole seesaw at once: barge, deck, beam, scoop. That's how you know what to do without being told.
- **Behind your ship:** Being the thing on the other end. You leave the scoop at twice the speed you can fly, and from here you feel it.

## After F

What you let go of floats, as on any road. On the deck it stops and gets weighed. Under 280, the beam twitches. Over that,
the scoop lifts gently if the thing came in slowly, and kicks if it came at 45 or faster: 250 a second for a starter ship,
less for anything heavier.

## What you see and hear

Cold blue, a row of yellow lamps leading to the scale, and a slow creak. When it tips, one huge low boom, and every lamp
swings.

## Who's there

- **A weighing machine** that shows a number and doesn't chat.
- **Customs,** two ships.

## What stays changed

The barge stays on the deck and the beam stays down. Pull it off and the scoop drops back, ready again. The piece is gone. **The marks down the road:** the furthest a thing's ever been thrown, and what it was. Beat your
own and the old one's painted out.

## What it joins

- **[Tethys](tethys.md):** the one gate. Plate comes in.
- **[Ships and pieces](ships.md):** the third of the eight.

## First version

The built deck and barge, and a grey beam with a scoop that kicks. **The question:** the second time, do you get in the
scoop yourself?

## Plan jobs

| Job | What to do with it | Why |
|---|---|---|
| CONTENT-RELIC-SITE-COUNTERWEIGHT | use | Most of it looks built. Cut the way in down to the hole, or the barge has nothing to lie on, and have the machine show a number, not talk |
| SIM-DIONE-SEESAW | new | The scoop and the kick |
| PLAY-RELIC-COUNTERWEIGHT | use | In the game. The trick shouldn't count for a paid load |
| FX-RELIC-CLUES | use | The tilted beam and chain come up with the site, not later. Draw them solid |
| fh2-d-practice-yard-retire-dione | use | Target practice moves to Helios |

## Still open

- The piece's limit, close up and for a few seconds, isn't in any job yet.
- Bowling the barge *and* getting to the scoop first is a trick, so it needs the barge to be slow: at 45 it takes two seconds from 90 out. Try it before deciding where the scoop goes.
- It's a road with one end, and a distance to beat is only worth so much. If it's thin, let what you fire down the road arrive at [Tethys](tethys.md).

## Whose idea

**From the plans:** the scale, the pit, the barge and the piece. **Proposed around it:** the seesaw.
