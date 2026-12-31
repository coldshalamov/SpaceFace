# The SpaceFace bible

Use the [build map](../../build_map.md#which-plan-to-use) for order and scope. Come here to answer a design question.

- [The experience](experience.md) follows a pilot through a run and a first shift.
- [The areas](#the-areas) locate each decision by its short ID.
- [The engine target](engine-target.md) describes what has to work underneath it.

## The game

You fly a prison tug that can move anything. A dead ship can start a wrecking ball. A shield can move with you. A hot piece of machinery can turn your escape route into a trap for the ships chasing you. Swarm gives you a fight to improvise in. Adventure lets you live with what you did.

## What holds it up

1. **Weight.** You can feel what the line is doing. A gravity well that stays easy to tow as it grows could be a wonderful surprise.
2. **Greed.** One more, or let go? The same question by the second, by the round and by the run.
3. **Release.** You chose the instant. You can see what your timing did, even on a miss.
4. **A swarm is one thing.** You plow it and part it.
5. **Invention.** A few [simple properties](areas/weapons.md#wpn-12-what-are-hazard-totems) give the pilot room to discover a trick we never planned.
6. **A gig in a scrapyard at three in the morning.** Neon clockwork, stencil and spray, no pity.
7. **Your hands.** F lets go in the same picture. A little help can amplify the move you chose.

When two of these pull apart, [PIL-09](areas/pillars.md#pil-09-what-wins-when-two-good-things-fight) suggests a comparison.

## Where we are

The first decision is whether the [swing, catch and release](areas/rope-and-haul.md) make the owner want another go. The [current jobs](../../plans/first-hour/fh2-jobs.json) track the work. Individual **Now** lines are observations from when an entry was last touched. Verify the relevant producer if it has moved since then.

## How to use it

**Decision** records a design choice. **Why** gives the reason. **Check** suggests how to challenge it. Even a choice with a shipped implementation and a passing test can be worth replacing. [The owner's words](../overhaul/00_RULINGS.md#current-direction--31-december-2026) help distinguish the goal from our guesses. [Pictures](areas/pictures.md) give visual direction.

Use the [shared order of authority](../../build_map.md#which-plan-to-use). Keep the [fight sheet](../../plans/first-hour/briefs/dir.hit-game.md) and its implementing job in step. Revise the affected entry in place when its decision changes. The builder checks their change. One verifier watches the actual move for the batch.

The wider world, additional rooms and their model plans are developed in [PR #1368](https://github.com/coldshalamov/SpaceFace/pull/1368). Selling stays parked.

## The owner's call

Use [CTRL-04](areas/controls.md) for independent aim and [VOX-03](areas/voice.md) for silent freight. The next decision needs a playable swing. [PIL-06](areas/pillars.md) says what to watch.

The remaining proposals stay with their subjects. The winding posts are a [world idea](areas/ships-and-rooms.md), the missing-tooth grin belongs to [art direction](areas/art-direction.md), and a second player belongs to [sharing](areas/sharing-and-community.md). None is a prerequisite for the first swing. Commercial decisions remain in [store and launch](areas/store-and-launch.md).

## The areas

| Area | IDs |
|---|---|
| [Pillars: what the game is](areas/pillars.md) | PIL |
| [The Rope and the haul](areas/rope-and-haul.md) | ROPE |
| [The first run](areas/opening.md) | OPEN |
| [Camera](areas/camera.md) | CAM |
| [Controls](areas/controls.md) | CTRL |
| [Flight and physics](areas/flight.md) | FLY |
| [Guns and powers](areas/weapons.md) | WPN |
| [Enemies](areas/enemies.md) | FOE |
| [Bosses](areas/bosses.md) | BOSS |
| [Rounds and the run](areas/rounds.md) | RUN |
| [Cards and rewards](areas/cards.md) | CARD |
| [What stays between runs](areas/between-runs.md) | META |
| [Difficulty](areas/difficulty.md) | DIFF |
| [Impact: stops, slows, numbers and debris](areas/juice.md) | JUICE |
| [Effects](areas/vfx.md) | VFX |
| [Art direction](areas/art-direction.md) | ART |
| [Ships, rooms and things](areas/ships-and-rooms.md) | SHIP |
| [Screens and glass](areas/interface.md) | UI |
| [Type and colour](areas/type-and-colour.md) | TYPE |
| [Sound](areas/sound.md) | SND |
| [Music](areas/music.md) | MUS |
| [Voices and words](areas/voice.md) | VOX |
| [Death and failure](areas/death-and-failure.md) | DEATH |
| [Accessibility and settings](areas/accessibility-and-settings.md) | ACC |
| [Story and people](areas/story.md) | STORY |
| [The world](areas/world.md) | WORLD |
| [Economy and jobs](areas/economy-and-jobs.md) | ECON |
| [Building and mining](areas/building.md) | BUILD |
| [Growing in Adventure](areas/adventure-growth.md) | GROW |
| [Speed and the engine](areas/performance.md) | PERF |
| [Platforms](areas/platforms.md) | PLAT |
| [Saves](areas/saves.md) | SAVE |
| [Store and launch](areas/store-and-launch.md) | SHOP |
| [Sharing and community](areas/sharing-and-community.md) | SHARE |
| [How we work, and what we owe](areas/production-and-legal.md) | PROD |
| [What each pile of content is for](areas/content-kinds.md) | KIND |
| [Reference pictures](areas/pictures.md) | PIC |

