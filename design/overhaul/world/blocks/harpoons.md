---
block: harpoons
name: Harpoons
kind: through
size: all
state: proposed
hours: from about hour two, and only when you're wanted
neighbours: helios, ropes, haul, ships, dione
---

# Harpoons

The police fire steel lines into your hull and lean back on their engines, and you get heavier and heavier until you do something about it.

![One line, two lines and three lines on the same ship, with how fast it can still go](../atlas/art/harpoons.svg)

## What it's made of

| Piece | Where | Up or down | Size | Kind | What it's for |
|---|---|---|---|---|---|
| A harpoon skiff | anywhere | 0 | r 11 | people | Small and light. Weighs 11 to your 18, so it can never stop you by itself. It hangs on behind and brakes |
| The bolt | anywhere | 0 | r 3 | throw it | A steel barb, 320 a second from 260 away. Under a second in the air, so you can dodge it |
| The line | anywhere | 0 | 120 x 2 | breaks | Dull steel cable with orange flags on it. It isn't a Rope: no glow, no blue, no alien |
| The other police (built) | anywhere | 0 | r 16 | people | The heavy ones chase and shoot. They never hook you, because at 70 they'd stop you dead |

## How it works

**It slows you. It never stops you, and it never takes the controls.** You can still steer, shoot, roll, use powers, let go of your own load and pick it up again.

| Lines on you | A starter ship at full throttle | What it's like |
|---|---|---|
| None | 195 | |
| **One** | 170 | A nuisance. You can live with it |
| **Two** | 103 | Really slow. You're going to be caught |
| **Three** | 69 | You aren't going anywhere until you deal with it |

Those come from the game's own engine code, with each line pulling back ten for every unit of speed. A bigger ship feels it less: a Drifter with three on still does 168.

**Everything you'd think of works:**

1. **Boost.** Every line on you shares the strain. One snaps in about a second and a half, and two in just under three. Three take four seconds out of a full tank of five, so on half a tank they hold. A strained line stays frayed, so the next pull starts where you left off.
2. **Shove them.** Any power that throws ships about snaps the line of whatever it throws. That's the answer to three.
3. **Kill the skiff.** It's small, it's right behind you, and it can't dodge while it's hanging on.
4. **Swing them.** It's eleven of weight on a short line. Turn hard and it comes round after you, through its friends.
5. **Rope the skiff yourself.** Its line drops, and now it's something to throw.

F still does one thing: it lets go of *your* Rope. It never means "break free". Nothing flashes up telling you which key to press. The line is frayed and your ship is slow, and that's the message.

### Keeping it fair

This could easily be the most annoying thing in the game, so these are rules and not starting points:

- **One bolt in the air at a time,** however many skiffs there are. The next one is never fired until four seconds after the last one hit or missed. So three lines take at least ten seconds, and you've had two chances to do something.
- **You always see it coming.** The skiff pulls out to the side, turns its lamp on you and winds up for a full second.
- **Never more than three on you.** A skiff for being a bit wanted, two when they're cross, three only when you've really done something.
- **When a line goes, that skiff needs eight seconds** to load another. **When the last one goes, nobody fires for six.** That's your getaway, every time.
- **Never in your first hour. Never in Swarm. Never while you're flying in or out of a dock.**
- **It's an occasion.** Once in a chase, and no chase within ten minutes of the last.

**What happens if you do nothing:** the heavy police catch up. That's all. There's no arrest scene and nothing is taken off you by the lines themselves. The fine and the dock counter are the ones already in the game.

## After F

If you were towing, letting go helps, and it's meant to be a hard choice. With sixty on your Rope one line takes you down to 150. With it gone you're back to 170, and the load goes on into whoever's behind.

A snapped line whips back at the skiff that fired it and leaves the barb in your hull until you next dock.

## What you see and hear

Orange flags fluttering on the cable, so you can count them. A thud and a shudder when a barb goes in. The engine note drops with each one. Under a boost the strands go one at a time, *tick, tick, tick*, and then a crack.

**From above** you see where each skiff is, which is best for shoving two at once or swinging one into another. **Behind your ship** you see less of them but you can dive, and a skiff that doesn't follow you down gets dragged through whatever's there.

## Place by place

- **[Helios](helios.md):** the usual place for it. Take a skiff down a side street on the end of its own line and see how it likes the chimneys.
- **[Dione](dione.md):** customs has two of them at the scale.
- **[Sker](sker.md):** no police. There's a rail outside hung with old barbs.

## What stays changed

Nothing. When it's over it's over. A punishment that follows you around for an hour is a different game.

## What it joins

- **[Everybody's Ropes](ropes.md):** a thief's Rope goes on your load because they want it. A harpoon goes in *you* because they want you slow. You can tell them apart at a glance.
- **[The lump](haul.md):** a dead skiff sticks like any other dead ship.
- **[Being jumped](dogfights.md):** the police version.

## First version

An empty stretch of road, two grey skiffs, one heavy ship behind, and no reason given. Then add the third skiff. **The question:** when the second line went in, did you *do* something, and did it work the first time you tried it?

If people sit there and get caught, or say "oh, not this again" by the third chase, take out the third skiff first, and then the whole thing. The game doesn't need it.

## Plan jobs

| Job | What to do with it | Why |
|---|---|---|
| SIM-LAW-HARPOONS | new | The skiff, the bolt, the line, the ways out, and every rule under *Keeping it fair* |
| PLAY-WANTED-PRICES | use | What being wanted costs at the counter still stands |

## Still open

- Whether one line is worth having at all, or is only a warning. It costs you about an eighth of your speed.
- Whether very big ships should get heavier lines. As it stands an Atlas doesn't notice, and that seems right for an Atlas.
- The speeds are worked out for flying straight. Nobody has turned, rolled or towed with one on.

## Whose idea

**The owner's,** 22 December: harpoon bolts that weigh you down and not the energy Rope, one slows you, two really slow you, three has to be dealt with, a boost or a push snaps them, the ships that hook you aren't heavy, and you're never hooked by ten at once. Also the worry behind it: "being able to get away or do SOMETHING is what matters". **Worked out here:** the numbers and the waits between shots. It replaces the lump of yellow iron these pages had before.
