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

Everyone out here follows the lamps, and you can pick the lamps up.

![Somebody has moved the lamps, and a convoy is following them](../atlas/art/sedna-lamps.webp)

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
| Lost lamps (built) | spread 700 round 900, -2100, 6 of them | 0 | r 10 | throw it | Weigh 20. Tow one anywhere, let go, and it stands there lit. They move here with the keeper |
| The teeth | spread 420 round 1500, -2700, 14 of them | 0 | r 45 | won't move | Black rock south of the bend. Nobody comes here twice |
| The lee | -300, -1500 | 0 | r 260 | building | A quiet hollow with a few dark ships tied up in it. Not everybody who hides here is bad |
| A convoy | line 4000, -930 to 3400, -1040, 5 of them | 0 | r 16 | people | Freighters nose to tail, with weak lamps of their own. They go from light to light |
| The keeper (built) | 900, -1400 | 0 | r 14 | people | Moves here from (200, -800), which is inside the radiation |
| Survey post (built) | -480, 620 | 0 | r 60 | building | Repairs, no fuel. |

## What you do

**The first minute.** A string of orange lights goes off into the black and stops. You follow it, because what else would you do? At the last lamp there's nothing. You've
just learned what everyone who flies here does.

**The rule.** A lamp stays lit while there's another lit one within 520 of it, all the way back to a gate. Break the string and everything past the break goes
dark, one at a time. **Any lamp will do anywhere.** Pull one off its pole and it comes with you, glowing. Let go and it stands where you left it.

**Mend it.** Six are missing at the bend. Fish them out of the dark, and stand them in the gap. The line runs on, pole after pole, all the way to the moon gate, and about a
minute later the first convoy comes round the corner with its lamps on, and goes past you. It pays, and it's the prettiest thing on this side of the chart.

**Move it.** They go from light to light. That's all they know. So you've got the road in your hand.

- A crew's waiting at the bend for the next convoy. Swing the line out round them, and nobody ever knows how close it was. They pay you double at the far end.
- Or lead five fat freighters off among the teeth. It's not even hard. It's all yours, and so's the wreckage, and it'll still be there next time you use this road.
- Or lead the crew that's after *you* in there. Turn your own lamps off.

**You've got as many lamps as you've got.** Every one you move leaves a pole dark, so you're always moving the hole along as well as the road, and you've a convoy coming at a hundred a second.

**An hour later** you're on this road at the end of a long run, tired, with a load on. The lamps go left. You're sure they used to go straight on.

## From above, and behind your ship

- **From above:** You're drawing. Wheeled out, it's a line of light with a kink you put in it, and five small lights that believe it.
- **Behind your ship:** You're one of the ones who believe it. One lamp in your headlights, the next past the end of them, and black between.

## After F

A lamp stands where you leave it and keeps burning, if it's near enough to the string. Let go within 60 of a bare pole and it hops up on top. Thrown, it goes out, and lights again where it stops.
Anything else you let go of here is somewhere in the dark. A lamp next to it helps.

## What you see and hear

- **Light:** almost none, then a line of orange dots getting longer behind you.
- **The sight:** wheeled right out at the bend, both halves lit, and small ships going along them.
- **Sound:** a thump and hum as each lamp catches, and a tick as it runs down.

## Who's there

- **Convoys,** five at a time, once there's a road. Half an hour apart, or when you've been away.
- **Other people who've had the same idea.** Two or three tugs, thin and quiet. Once a trip they'll have moved one. If you see a gap, count.
- Two or three ships that clamp on to a lamp to drink it. That's built. The lamp dims and the string breaks there.
- **The keeper,** the old robot, straightens one lamp at a time, back toward where they ought to be. If you've bent the road and want it bent, you've about ten minutes.

## What stays changed

Every lamp stays where it's standing, which is fourteen numbers in the save. The road's as you left it. If you wrecked a convoy, the hulls are in the teeth for good, and the convoys that come after carry
somebody with a gun. If you've seen ten through safely, there's a new lamp on a new pole, and it's a slightly better orange.

## What it joins

- **[Eunomia](eunomia.md)** and **[Ashfall](ashfall.md).** It's the quiet way to the moon.
- **[The story](story.md):** nobody needs this road.

## First version

Eight lamps, a line of five boxes that go to the nearest lamp they haven't been to, four rocks. No keeper, no crew. **The question:** what does somebody do in the first five minutes if you don't tell them they're allowed? If
nobody wrecks one, make the boxes look richer.

## Plan jobs

| Job | What to do with it | Why |
|---|---|---|
| CONTENT-DARK-ROAD-LAMPS | new | Stretches the built row along the real road, with lamps that light each other and can stand anywhere |
| SIM-SEDNA-CONVOYS | new | Ships that go from light to light, and the crews who move lamps |

## Still open

- The built keeper talks on the radio and holds grudges. I'd cut that and keep the lamps.
- Wrecking a convoy has to cost something you can see. The guns on the next one are a start.
- The first draft was a race from lamp to lamp against a six second fuse. It's gone. You did it once and never needed to come back.

## Whose idea

The lamps and the keeper were in the game. **Proposed here:** the race, and other ships using the road.
