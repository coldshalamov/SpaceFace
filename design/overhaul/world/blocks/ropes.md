---
block: ropes
name: Everybody has a Rope
kind: through
size: all
state: proposed
hours: from the first dock to the end
neighbours: ground, dogfights, crowds, strange, harpoons, loads, nyx, tethys, dione
---

# Everybody has a Rope

Nobody else out here has a different set of rules, so what you do to them, sooner or later, somebody does to you.

![A knot of wrecks jammed in a dock mouth like a cork, with the queue building up behind it](../atlas/art/cork.webp)

## What it's made of

Your Rope is a machine anybody can buy the ordinary version of. Haulers, thieves and miners all have one. The police don't: they have [harpoons](harpoons.md). It attaches, it stretches, it
breaks at the same strain and it lets go of the same way. That one decision is where this game's jokes come from, and most of its nasty
moments, without anybody writing a line.

| Piece | Where | Up or down | Size | Kind | What it's for |
|---|---|---|---|---|---|
| An ordinary Rope | anywhere | 0 | r 2 | throw it | Grey steel, 90 long, same rules as yours. No alien in it, so it can't pick things out or change shape |
| Somebody with one | anywhere | 0 | r 12 | people | Uses it for their job first, and on you second |
| Whatever's on the end | anywhere | 0 | r 6 to 24 | throw it | Theirs until it isn't |
| A door | anywhere | 0 | 130 x 120 | way through | Every dock mouth. Finite, which turns out to matter |

## How it works

**Four things anyone with a Rope will do:**

1. **Tow.** They've a job. You see it going on when you arrive.
2. **Hold on.** They keep hold while the thing's worth more than the danger. So a thief with a good crate gets swung round your head with it, through
   their friends, still holding.
3. **Swing off the nearest heavy thing.** If you're towing something big, that's you.
4. **Let go last.** They let go when they're about to hit something, about half a second later than they should.

**It only gets funny when it's fair.** So: a boost always shakes off a line that's on you. It never happens in the middle of a fight you're losing.
No more than one of these on any trip, and none in your first hour except the ones you do to yourself.

### Things that will happen

Nobody scripts these. They're listed so whoever builds the parts knows what they're for, and can tell when it's working.

- **The cork.** You come home with a magnificent ball of ten wrecks. You fit through the dock door. It doesn't. It jams, the door's shut, and there's a
  queue. F lets you go and doesn't help them. Now you have to shove it out from the inside, with everybody's lamps on you.
- **The last car.** You Rope a train to steal the end wagon and the train doesn't notice. A thief Ropes you. A second thief Ropes the first. The three of you go through the
  station on time. Press F at the bend and you decide where the other two go.
- **It came with a pilot.** You grab a crate that's already being stolen.
- **The scale.** At [Dione](dione.md) your barge is holding one end of the beam down, and a customs cutter is sitting on the other. A thief takes the barge.
- **Just mine, thanks.** Ease your impounded ship out of the yard. It's stuck to the next one, and that's stuck to the next.
- **The lamppost.** You're hauling something enormous, very carefully. Somebody being chased Ropes you, swings round, and leaves twice as fast. You're now turning
  slowly to face whoever was after them.

### Things that will happen in the dark

The same rules with the lamps off. Fear here comes from **the Rope telling you the truth and you not having seen why yet.** Nothing jumps out, and you never see
what it was.

- **Extra weight.** In [the dust](nyx.md) your little crate is towing heavy. You turn your lamps on it, and it's a crate. Press F and it's gone from you at once, and it slides off
  *sideways*. There was a line on the far side of it. You'd been in a tug of war for a minute and hadn't noticed.
- **Too quick.** You Rope something past the end of your lamps, and pull. It hardly moves, so you pull harder. Then the line goes slack. It's coming, it's heavy, and
  letting go doesn't stop it. Which way do you go?
- **The second engine.** You cut yours to listen. Half a second later, another one cuts out.
- **The late hand.** Your pointer leaves a faint glow in the dust. A long way off, another glow draws the stroke you made four seconds ago. Stop, and it finishes yours. Then it
  makes one you didn't. Yours is always exactly where your hand is. That one is somebody else's, and it's learning. This happens once in a whole game.
- **Your own knot.** Down in [the rift](haumea.md), late, once.

## After F

Yours lets go, always, at once. Theirs lets go when they decide to, and that's the difference between you and them.

A line between two ships that both let go hangs there a second and falls apart. If you cut the towing end of somebody's line with a shot, their load is loose
and they turn round.

## What you see and hear

- **Yours is glass blue and thin.** Everyone else's is dull grey steel, and never blue, except in one place, late.
- A line has the same sound for everybody: slack is silent, tight hums, and near breaking it goes up and up. So you can hear one on you before you find it.
- A ship towing something leans. You can read what a stranger's carrying by their angle.

## What stays changed

A jam stays until somebody moves it. If you leave the cork in, there's a grumpy tug at it when you come back, and it costs you.

## What it joins

- **[Being jumped](dogfights.md):** the fight already starts with somebody's Rope on your load. This is where that comes from.
- **[Hyperion](hyperion.md):** a whole sport made of it.
- **[Strange cargo](strange.md):** they can use those too. The first time a thief throws a flare at *you* is a good day.

## First version

One road, one crate, one thief who holds on. Then a dock door and a big lump. **The question:** did anybody laugh, and what did they do next? If they reload, it cost
too much. If they do it again on purpose, build the rest.

## Plan jobs

| Job | What to do with it | Why |
|---|---|---|
| SIM-IMPOUND-HOOK | use | Dragging your ship out of the yard is where *Just mine, thanks* starts |
| SIM-ROPES-FOR-EVERYONE | new | One Rope any ship can hold, with the four habits |
| SIM-DOCK-MOUTH-JAMS | new | A door is a real hole, so a big enough lump plugs it |
| CONTENT-DARK-LINES | new | Extra weight, too quick and the second engine, in the dust and the rift |

## Still open

- **The lamppost is the likeliest of these to annoy people.** Once a session, never in a fight. If it isn't funny the first time, take it out.
- How many ships can hold Ropes at once before the physics costs too much. Hyperion wants eight, so measure it there.
- Whether a jammed door can trap somebody with no ship big enough to clear it. The dock's own tug has to turn up inside a minute.

## Whose idea

**The owner's:** robbers on the routes with Ropes, "fun physics playground", and that nobody cares about voices. **Proposed here,** 22 December: everybody under one rule, and what follows
from it. It answers a gap these pages admitted to, that not much is funny on purpose and only two places are frightening.
