---
block: totem
name: The launch totem
kind: through
size: all
state: proposed
hours: Swarm from round 7, and Adventure once a place wants one
neighbours: pointer, haul, crowds, foundry, lagrange, cryo
---

# The launch totem

Rope it, spin until you're a blur nobody can touch, point, and get fired through the crowd like a cannonball.

## What it's made of

A short machined post, rooted to the floor, with a column of light standing on it. It never moves. When it's asleep it's
a dark post you could swing off. When it wakes you can see it from anywhere in the room.

The plans already use the word totem for coils and cores you tow behind you. This one stays put, so it's always called
the launch totem.

| Piece | Where | Up or down | Size | Kind | What it's for |
|---|---|---|---|---|---|
| The post | anywhere | 0 | r 14, 40 tall | won't move | What your Rope grabs. Worn band, like every other post |
| The light | anywhere | 0 to 120 | r 8 | scenery | White, with every colour running round its edge. Only stands there when it's awake |
| The floor plate | anywhere | 0 | r 60 | scenery | Scorched and bare. Shows how wide your spin will be |
| The spin | anywhere | 0 | r 60 | takes it | Anyone who comes inside while you're spinning gets thrown out |
| The landing | anywhere | 0 | r 40 | scenery | A soft patch of light where the arrow says you'll end up |

**Its colour.** Blue-white is taken by the lightning coil, amber by Shove, violet by telekinesis, red by enemies, blue by
you. So it's white with a shifting rainbow edge, and it stands up in a column, which nothing else on the floor does. The
shape carries it if the room is bright.

**Where it goes.** Clear floor for 120 round it, and at least 300 of open run in two directions. In a Swarm room, two of
them, 500 or more apart, never in sight of the start.

## How it works

| Moment | What happens | Start with |
|---|---|---|
| Waking | At least three of your five powers are recharging and eight or more enemies are within 260. The nearest one lights | Stays lit 10 seconds |
| Roping it | You're pulled in to 60 and swung round it. You can't fall off or hit anything | A quarter of a second |
| Charging | Light climbs your hull, lightning jumps off you, and you go round faster and faster | Full in 1.5 seconds |
| Untouchable | From the first turn. Shots do nothing. Anyone inside 60 is knocked away hard | Thrown out at 200 |
| The arrow | Your pointer whirls round you, then becomes an arrow. It points where your cursor is | From half charge |
| Letting go | F, whenever you like. You leave from the post, straight along the arrow | 700 a second at full charge |
| If you wait | It fires by itself the way the arrow points | At 4 seconds |
| Landing | You slow over the last 100 and you're an ordinary ship again | 600 away at full charge, 250 at the least |
| Afterwards | It goes dark | 30 seconds |

**Nobody asks you to time anything.** Going round and leaving are kept apart. Wherever you are in the turn, you leave
along the arrow. That's why you're fired from the post and not from the rim.

**What you go through.** Anything up to 100 in weight breaks, which is everything up to a Warden. Heavier than that and
you stop against it, and it staggers. A boss staggers and loses nothing else. A wall stops you, unhurt, except where the
room says otherwise. What you break sticks to your nose and bursts off ahead of you when you stop.

**The price.** You land where you pointed, everyone you missed is behind you, and your powers are exactly as empty as when
you grabbed it, because nothing recharges while you spin.

**Letting go of a lump first.** You've got one Rope. Throw the lump, then grab the totem. That's the best four seconds in
the game if it works: everything you've gathered goes one way and then you go the other.

**The chain.** While you spin, a second totem lights if there's one within 600. Point at it and it catches you, already at
half charge. Three in a row at most.

**The spin and people's eyes.** Four turns a second would flicker. After two turns a second your ship is drawn as one
smooth ring of light, with no strobing, and the lightning stays under three flashes a second.

## After F

Here it's you who's let go. The rule of the place then happens to you, which is the best way there is to learn a place.

F fires you early if you press it early. You're never held. In the first half second you just get the ordinary small
launch, so a wrong grab costs nothing.

## What you see and hear

- **Awake:** a white column over the heads of the crowd. It draws them in, so they pile up thicker on some sides.
- **Spinning:** the camera holds still on the post and widens to 300, so you can see where to point. It never spins with you.
- **Sound:** a rising note, then a gap, then a crack. In the gap everything else goes quiet.
- **Firing:** one streak of light, and a lane through the crowd that stays open for two seconds.

## Place by place

| Where | What happens to you |
|---|---|
| [The Foundry](foundry.md) | You bounce, three times, like anything else thrown in there |
| [Lagrange](lagrange.md) | You curve round the core. The arrow bends to show it |
| [Cryo](cryo.md) | You rip the ice open along your path, and you're over it before it goes |
| A [road](open-space.md) | One fires you clean across it, up to 3,000, with another at the far end to catch you |
| [The dust](nyx.md), [the ice town](nereid.md) | None. One is about hiding and the other about being gentle |

## What stays changed

Nothing is saved in Swarm. In Adventure a totem you've used once stays on your chart as a post with a light over it.

## What it joins

- **[The pointer](pointer.md)** becomes the arrow. This is the form people will remember.
- **[Crowds](crowds.md):** it wakes because of a crowd and it needs one. With eight ships it's a waste.
- **[The haul](haul.md):** throw it before you grab.

## First version

One totem in the Foundry, on a key that wakes it at will, with one round's crowd. Full charge, the arrow, the shot and the
dark. No chain, no nose full of wrecks. **The question:** after five goes, do you look for it when you're in trouble, and
do you laugh when it fires? If you grab it and wait for the four seconds to run out, the arrow isn't doing its job.

## Plan jobs

| Job | What to do with it | Why |
|---|---|---|
| SIM-LAUNCH-TOTEM | new | The post, the spin, the shot and the dark |
| FX-LAUNCH-TOTEM | new | The column, the charge, the arrow and the lane |
| SIM-ARC-COIL-ROUND-SIX | use | The coil still turns up in round 6. The launch totem waits until round 7 so they don't arrive together |
| CONTENT-LIVE-CORES | use | Those are the towed kind. Nothing here changes them |
| FX-SPEED-READ-LAUNCH | use | Streaks on a launch. This is the biggest launch there is |
| PLAY-CALM-SWITCH-LINE | use | Anyone who wants less flashing should already have been told where the switch is |
| SIM-BOMB-BLAST-JUMP | use | Your own bomb throws you clear. A small cousin of this, and far enough back in the queue not to get in its way |

## Still open

- Whether 700 a second is stopped properly by a wall. It covers twelve units a tick, which should be safe.
- Whether 100 is the right weight to stop you. Being stopped dead at full speed might feel bad, even when it's fair.
- Whether being untouchable for four seconds makes hard rounds easy. The 30 seconds of dark is the dial.
- Thin: what lights one in Adventure, where fights have fewer ships.

Three relatives, for later. **The catcher** asks when: Rope a broken dish, everything fired at you stops and circles
you, and letting go sends it back. **The drill head** at [Ceres](ceres.md) asks which way through. **The dead flagship**
at [Io](io.md) asks who gets hit.

## Whose idea

**The owner's, all of this:** "if you tether a certain kind of totem it's stuck in its location, glowing and obvious, and
when you tether it you charge up with light and start spinning faster and faster and there's electricity arcing off you,
but the cursor transforms into an arrow". "Now you're spinning so fast you shouldn't be asked to time it." "You shoot
that way when you release and you bowl through enemies like super sonic." "I think I'd be untouchable in fact when
enemies try to get close they get knocked away by it because I'm still spinning at high power like a bowling ball but I
just haven't released."

**Ours, to test or throw out:** every number, waking when you're empty and crowded, the light drawing them in, the four
seconds, the dark, the chain, the wrecks on your nose, being stopped by heavy ships, what each room does to you, and the
colour.
