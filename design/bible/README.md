# The SpaceFace bible

One place that says what this game is, how each part should be, and whether it exists yet. If two documents disagree about the design, this page says which one wins.

- [The experience](experience.md): every moment in order. What you see, hear and feel, when, and what to check on video.
- [The areas](#the-areas): 349 decisions, each written once.
- [The engine target](engine-target.md): how the engine should be built.

## The game

You fly a prison tug that can move anything. Rope a dead ship, swing it into the living ones, and they stick to it. The bigger your ball, the more it breaks and the more you have to lose. Let go when you dare. Swarm is thirty rounds of that. Adventure is a world to do it in.

## What holds it up

1. **Weight.** The thing on the line is heavy and you feel it through your own ship.
2. **Greed.** One more, or let go? The same question by the second, by the round and by the run.
3. **Release.** It leaves whole, it hits, it bursts, and it was clearly you. Then quiet.
4. **A swarm is one thing.** You plow it and part it.
5. **Everything is ammunition.** Whatever tried to kill you is what you throw next.
6. **A gig in a scrapyard at three in the morning.** Neon clockwork, stencil and spray, no pity.
7. **Your hands never wait.** F lets go in the same picture. The game never slows you, shakes you or steers you.

When two of these pull apart, [PIL-09](areas/pillars.md) says which gives way.

## Where we are

**The haul is not built and nobody has flown it.** Most of what follows is a bet on it. Build it in this order: [what it breaks, what sticks, letting go, keeping it](areas/rope-and-haul.md). Then the owner flies it for ten minutes and answers one question: did you want another go? ([PIL-06](areas/pillars.md)) Lines that say "waits for the owner's yes" are not to be started before that.

| | Decisions |
|---|---|
| Built | 10 |
| Partly built | 237 |
| Not built | 102 |
| All | 349 |

"Built" means the code is in the game. It does not mean anyone found it fun.

## How to use it

1. Find your moment in [the experience](experience.md). Say which feeling you serve.
2. Read the decisions with its IDs. **Decision** is what to build. **Check** is how you know. **Now** says what exists and where, as of 22 December 2026.
3. If it names a picture, look in [pictures](areas/pictures.md) for the approved plate. Until one is approved, the words win.
4. Build it, play it, and say in your report what a player now gets.
5. When you land something, change its **Now** line in the same commit.
6. To change a decision, edit it where it stands. Never write a second one somewhere else.

A number marked **(start)** is a first guess: change it freely in play and write the new one here. An entry marked **Owner's call** always says what to build until it is answered.

**Selling is parked** (owner, 22 December: not to think about Steam yet). The store and launch entries, and questions 5, 6 and 8 below, wait.

**Which page wins**

1. The owner's newest words, kept in [the rulings](../overhaul/00_RULINGS.md).
2. The numbers in [the hit-game sheet](../../plans/first-hour/briefs/dir.hit-game.md), except where the table below says so.
3. This bible.
4. Everything older. Read it for facts, not orders.

The code settles what is true today. It does not settle what is right.

**Where this bible changes the sheet or a job**

| Entry | Build this | Instead of | Why |
|---|---|---|---|
| [ROPE-14](areas/rope-and-haul.md) | The haul also bursts once it has broken a ship and slows under break speed. **Now**, in SIM-HAUL-LET-GO | Only on contact, distance or 150 ticks | A good throw went harmless and drifted |
| [ROPE-11](areas/rope-and-haul.md) | 0.85 a break today. After the owner's yes, heavier hauls keep more | 0.85 always | Three and twenty aboard ploughed equally far |
| [ROPE-22](areas/rope-and-haul.md) | House ball at (142, 199) | Row FX-HOUSE-BALL's (104, 188) | It stood inside the first swing |
| [OPEN-05](areas/opening.md) | "{key} lets go. Hits harder." | "Thrown hits double." | It is not double |
| [CTRL-03](areas/controls.md) | Pad: RB rolls, left-stick click boosts | Row PLAY-BREAK-ROLL's flick alone | A dodge is one press |

The first, second and fourth differ from the sheet itself. The house ball and the pad differ from job rows. Whoever builds the row follows the entry.

## The owner's call

Only taste. Each can be answered in one line, and nothing waits for them: the entry says what is built meanwhile.

| | Question | We would say |
|---|---|---|
| 1 | Do the ships stuck to your ball talk, or are they silent and funny? ([VOX-03](areas/voice.md)) | Silent. Store line two becomes "Then let go." |
| 2 | On a pad, does the right stick move the pointer or turn the ship? ([CTRL-04](areas/controls.md)) | Move the pointer |
| 3 | Two posts that wind you up and throw you across the room, from round 7? ([SHIP-11](areas/ships-and-rooms.md)) | Yes, once the swing is good |
| 4 | Our smiley redrawn as a gear with a missing tooth? ([ART-09](areas/art-direction.md)) | Yes |
| 5 | Which person do we pay first: a print artist, a band, or Kiln's voice? ([ART-07](areas/art-direction.md), [MUS-01](areas/music.md), [VOX-02](areas/voice.md)) | In that order |
| 6 | Is Swarm $9.99? ([SHOP-04](areas/store-and-launch.md)) | Yes. Say nothing about Adventure's price yet |
| 7 | Two players on one ball, as the free update after the sale? ([SHARE-05](areas/sharing-and-community.md)) | Yes |
| 8 | The store makes us use its own label for the free ten rounds. Allowed there and nowhere else? ([SHOP-05](areas/store-and-launch.md)) | Yes |

The owner is shown three pictures next: an ordinary fight, a big ball, and a burst ([P1 to P3](areas/pictures.md)).

## The areas

| Area | IDs | Decisions | Not built |
|---|---|---|---|
| [Pillars: what the game is](areas/pillars.md) | PIL | 11 | 3 |
| [The Rope and the haul](areas/rope-and-haul.md) | ROPE | 26 | 21 |
| [The first run](areas/opening.md) | OPEN | 11 | 3 |
| [Camera](areas/camera.md) | CAM | 9 | 3 |
| [Controls](areas/controls.md) | CTRL | 11 | 2 |
| [Flight and physics](areas/flight.md) | FLY | 9 | 0 |
| [Guns and powers](areas/weapons.md) | WPN | 18 | 4 |
| [Enemies](areas/enemies.md) | FOE | 12 | 1 |
| [Bosses](areas/bosses.md) | BOSS | 9 | 0 |
| [Rounds and the run](areas/rounds.md) | RUN | 17 | 3 |
| [Cards and rewards](areas/cards.md) | CARD | 11 | 1 |
| [What stays between runs](areas/between-runs.md) | META | 7 | 1 |
| [Difficulty](areas/difficulty.md) | DIFF | 6 | 1 |
| [Impact: stops, slows, numbers and debris](areas/juice.md) | JUICE | 12 | 7 |
| [Effects](areas/vfx.md) | VFX | 7 | 2 |
| [Art direction](areas/art-direction.md) | ART | 10 | 3 |
| [Ships, rooms and things](areas/ships-and-rooms.md) | SHIP | 15 | 4 |
| [Screens and glass](areas/interface.md) | UI | 15 | 3 |
| [Type and colour](areas/type-and-colour.md) | TYPE | 5 | 0 |
| [Sound](areas/sound.md) | SND | 7 | 4 |
| [Music](areas/music.md) | MUS | 6 | 3 |
| [Voices and words](areas/voice.md) | VOX | 7 | 1 |
| [Death and failure](areas/death-and-failure.md) | DEATH | 4 | 1 |
| [Accessibility and settings](areas/accessibility-and-settings.md) | ACC | 6 | 0 |
| [Story and people](areas/story.md) | STORY | 10 | 2 |
| [The world](areas/world.md) | WORLD | 12 | 0 |
| [Economy and jobs](areas/economy-and-jobs.md) | ECON | 11 | 3 |
| [Building and mining](areas/building.md) | BUILD | 7 | 1 |
| [Growing in Adventure](areas/adventure-growth.md) | GROW | 6 | 0 |
| [Speed and the engine](areas/performance.md) | PERF | 11 | 3 |
| [Platforms](areas/platforms.md) | PLAT | 5 | 2 |
| [Saves](areas/saves.md) | SAVE | 5 | 1 |
| [Store and launch](areas/store-and-launch.md) | SHOP | 8 | 8 |
| [Sharing and community](areas/sharing-and-community.md) | SHARE | 7 | 6 |
| [How we work, and what we owe](areas/production-and-legal.md) | PROD | 7 | 2 |
| [What each pile of content is for](areas/content-kinds.md) | KIND | 6 | 0 |
| [Reference pictures](areas/pictures.md) | PIC | 3 | 3 |

