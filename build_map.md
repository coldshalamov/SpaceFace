# SpaceFace build map

[Engineering priorities and assignments](plans/first-hour/foundation/FOUNDATION.md) · [First-hour design](plans/first-hour/README.md) · [Performance targets](plans/first-hour/PERFORMANCE-PLAN.md)

**I went to prison for moving things I shouldn't. They gave me a ship that can move anything.**

That is the pitch. Put a wrench in a nice orderly machine and let the player discover the machine makes a better weapon. Spend the next stretch of development making it possible to play an uninterrupted evening. Protect the fight, the player's time and the strange places worth getting to.

## World design after the first swing

[Flight atlas for all 25 sectors](design/overhaul/world/atlas/README.md) · [Three rooms, round by round](design/overhaul/world/atlas/swarm.md#round-by-round) · [Stock, kits and new models](design/overhaul/world/atlas/models.md) · [Original chart and block plans](design/overhaul/world/README.md)

**22 December. These jobs are in the work list.** Preserve the five milestones below, including the owner flying the haul and the five uncoached strangers. Use this order *within* the relevant milestone. The [work list](plans/first-hour/fh2-jobs.json) still sets priority. Tests of rooms two and three sit at 40, everything in Adventure at 60 or later, and a job at 100 is held. A `proposed` page is still the owner's to judge. The atlas changes no runtime defaults or release dates.

| When | Smallest thing to put in a pilot's hands | What to learn before repeating it |
|---|---|---|
| Adventure first, cheaply | `SIM-GATES-COME-CLOSER`. Move each gate in toward its place, using [the table of positions](design/overhaul/world/atlas/research.md#the-empty-road). Inner sectors first. It's numbers in one file, once everything that copies a gate's position has been found. | Is the trip better, or only shorter? Measured on the authored pieces: 81% of a leg has nothing in view now, 62% with this alone, 49% with the places built as well. |
| First swing | Keep `SIM-HAUL-STICK` and `DIRECT-OWNER-FLIES-THE-HAUL` about one pack, one swing and the next try. In separate [placement trials](design/overhaul/world/atlas/research.md#run-the-first-study), move the same stock so 2, 5 or 8 pieces are useful on approach. | Can they make the next throw on purpose? If mass is invisible, change its contrast and grouping. If it is unreachable, move the seam. A full field and an empty hand can coexist. |
| Aim in any place | Start from `FX-50` and [the exact sight](design/overhaul/world/atlas/flight.md). `FX-POINTER-CLOUD`, `FX-POINTER-GRIP`, then `CONTENT-POINTER-BOND` in Helios. Keep independent right-stick aim available in both views and retain linked steering as a preset. | Tab marks one contact while the pin stays on the hand. F grabs the legal preview, draws a glass filament and releases on the next press even mid-zoom. Fix a wrong pick or lost release before adding particles. |
| Free ten | In `CONTENT-ROUNDS-FOUNDRY-1-15` give round 8 a [nine-rock approach to the minefield](design/overhaul/world/atlas/tools.md#the-plow). Try a 40-unit offset first. Use the actual [Plow](src/systems/plow.js) and power settings. Try [one bank](design/overhaul/world/atlas/tools.md#the-bank) with one eligible projectile and an open flank. `SIM-LAUNCH-TOTEM` and `FX-LAUNCH-TOTEM` for the post. | Can the pilot predict the hit, clear a lane and use the trick again without a prompt? Separate capture, impact and visible credit. Change the failing part before raising damage. A bad launch still needs an early release. |
| Paid rooms | **Show each room's own trick in the first ten seconds:** a light under a grating, a 400 container going round the core, a hole with a ship bobbing in it. Build on [the room courses](src/data/swarmRoomCourses.js). `SIM-CROWD-ONE-SHAPE`, `SIM-FOUNDRY-FLOOR-BREAKS` with `PLAY-FOUNDRY-FALL`, `SIM-LAGRANGE-FEED-THE-CORE`, `SIM-CRYO-ICE-HOLES`. First take one machine through the floor, time one pulse and reclaim one frozen miss. | Scored combat stays on a shared plane. If pilots use the same solution in every room, change what a release leaves behind. Time the intended crowd on the target hardware at full art quality. |
| Adventure depth | Use `SIM-HEIGHT-STATE`, `PLAY-RISE-DESCEND` and the separate `SIM-HEIGHT-COMBAT-SHOTS`, `-BLASTS` and `-ROPE` work. First [Morrowglass](design/overhaul/world/atlas/home.md#vesta-forge) with `CONTENT-UNDERDECK-JOB`, then a Ceres cut and [one open climb at Triton](design/overhaul/world/atlas/roads.md#triton-wake). Keep `CONTENT-TWO-VIEW-JOBS-SWEEP` and `CONTENT-TWO-VIEW-JOBS-NEEDLE` distinct. | Behind the ship you fly up and down, on the open road as much as in a cave (`SIM-HEIGHT-EVERYWHERE`). From above it's flat. Reverse the change under a lip with a load, drop it, recover it and return. Fix mismatched cover, pursuit, steering or clearance on that trip before opening it to every sector. |
| Up means up | `PLAY-CLIMB-WITH-THE-NOSE`, straight after `PLAY-RISE-DESCEND`. The planned 32 a second is a nine degree slope at cruise and none of the chase routes work at that. | One hole in one floor at full speed, with a crate on. Do they turn round and do it again? Ask about feeling sick, and stop if so. |
| Hour nine isn't hour three | `SIM-STRANGE-FIRST-THREE`, `FX-STRANGE-WANTS`, then `SIM-STRANGE-LUMP`. [A stone, a seed and a drum](design/overhaul/world/blocks/strange.md) that do their home's trick anywhere. Then `SIM-ROPES-FOR-EVERYONE` for the [jokes](design/overhaul/world/blocks/ropes.md), and `SIM-LAW-HARPOONS` for the [police](design/overhaul/world/blocks/harpoons.md). | The second time somebody leaves Pallas, do they take one, and where were they going to use it? If it's used once and left, stop. Don't build the other four. |
| Working world | `SIM-PLACE-SETTINGS` and `SIM-LOAD-BODIES`. Give one worker a daily route, let the pilot interrupt it, then show the result next shift. Start with the market and the cut miners take home. `CONTENT-TRITON-EUNOMIA-GATE` is a later connection. | Revisit after save/load. One crate, one owner and one payment. Migrate changed save shapes. If the consequence is hard to see, change what the crew does on return before adding another district. |

Each new location gets a reason to exist, a route that works at the advertised load, a temptation, a way out and one detail that survives the visit. Commission its unique model after the [route and silhouette](design/overhaul/world/atlas/art/README.md) do their jobs in simple shapes.

## Production boards

### Director's order · 21 December 2026

**The sheet to read first: [the hit game](plans/first-hour/briefs/dir.hit-game.md).** One haul design, five milestones, and the numbers that win over any other file. The owner asked on 21 December for the plan to be reworked until the work described would make a hit. Seventeen areas were reviewed, each by two readers, then judged by four seats: publisher, producer, creative director, player. All four said yes, if there is one design for the star move and a person plays it before anything is built on top of it.

**Where the game stands.** The ideas are strong and the build does not show them. The last packaged release (15 December) ran the Foundry at 20 frames a second. A launch on 21 December took 34 seconds, and another stopped on an error; that error is fixed in the code and the fix has not been flown. No frame anywhere shows a haul, because it does not exist yet. Treat speed and feel as unproven until a person says otherwise.

**The order is five milestones, and priority on a row is its milestone.** The picker deals strictly by it. A milestone ends when a person answers its question, never when its rows are done.

| Priority | Milestone | It ends when |
|---|---|---|
| 1 to 9 | **The first swing.** Close camera, a pack that comes to the picture, the haul, ships you can tell apart, a launch that works, a package that can be handed over | the owner plays rounds 1 to 3 for ten minutes and wants another go |
| 10 to 19 | **Five strangers.** The first run, rounds 1 to 5, reasons to let go, the Iron Maw | three of five start a second run without being asked |
| 20 to 39 | **The free ten rounds.** The sentence in years, the clip, the house ball, the freight's talk, the gallery and the band, the store page | the store page is up (15 March 2027), clips go out every week, and the free edition is public (15 May) |
| 40 to 59 | **Swarm on sale.** 40 to 49 is the box: rooms two and three, thirty rounds, five bosses. 50 to 59 is the first free update, about two months later; its headline is Cellmates, two ships on one ball | three people start it again on a second evening unasked; September 2027 if 2,000 have asked to be told by 7 June, else November; the update two months later |
| 60 to 89 | **Adventure's first shift.** One good evening, paid for by the haul. Then the way down, then the yard | a new pilot comes back the next day |
| 90 and up | Tidying that no player meets | never urgent |

**How to work it.**

1. **Finish what is already built.** Work marked done and sitting uncommitted holds files the haul needs. Nine rows named STRUCT-LAND-… sort all of it into groups that land together, and say which job each one finishes. The picker deals them although their files are changed, because committing those changes is their whole job. They come before anything new.
2. **Take what the picker ranks first on your board.** If nothing there is free, take the next number down. Nobody waits. A crash, a lost input, a lost save or a door that does not open goes ahead of everything, wherever it is found.
3. **The haul is built by one strong builder,** one row after another: what it breaks, what sticks, letting go, keeping it. Each moves replays, so each lands alone and the director re-records.
4. **Build nothing on the haul until the owner has played it and said yes.** The rows that wait for that depend on DIRECT-OWNER-FLIES-THE-HAUL, so the picker holds them.
5. **Every batch ends with a package somebody could be handed.** One release candidate per landed batch. A failed one is the next first job and holds nothing else up. The Play button's version is the owner's to move.
6. **The director owns frame time.** Once per batch the seats finish and go quiet, the package is flown to round 6 with the log on, a dated row goes in the [batch scoreboard](plans/first-hour/PERFORMANCE-PLAN.md#batch-scoreboard), and at most two building jobs are written against the largest measured costs. Keep WebGL2, Rapier, the enemy count and the art. No engine port and no density cut.
7. **The list may not grow.** A new row at 1 to 39 enters when one lands or leaves.

**Adventure waits for the strangers.** Its door keeps opening, its saves keep loading and its crashes are fixed. Everything in its plan is kept and ranked. This is the director's call and the owner can turn it round with a word.

This is the decision map. The [job rows](plans/first-hour/fh2-jobs.json) supply the write sets, real dependencies, tests and board labels. [Foundation](plans/first-hour/foundation/FOUNDATION.md) describes engineering outcomes. [First hour](plans/first-hour/README.md) supplies authored situations. A dated brief, campaign receipt, reference video or INFERENCE idea supplies context only. Follow [owner rulings](design/overhaul/00_RULINGS.md) on conflict. Change a decision here and its implementing row together. Retire an obsolete row by naming its successor. A landed tag says which code shipped locally. Only play can settle whether a scene works.

**The promise.** Make the most dangerous thing in view the most interesting thing to grab. A spectator should be able to point to the attacker, see the pilot turn it into a weapon and know why the other ship broke. A pilot should immediately imagine a better shot. Swarm offers another chance to try it. Adventure asks what else you can do with the same skill when the load belongs to someone.

### The whole game, area by area

Director's pass, 20 December 2026. Sixteen reviewers read every system against its plan, and eleven more read 225 design briefs against the code. This section is what that pass decided. It covers the whole game, and each area names the jobs that carry it. A builder reads the row in the [work list](plans/first-hour/fh2-jobs.json), which holds the design call, the files and the check; the step-by-step for each kind of work is in [the build recipes](docs/BUILD_RECIPES.md). Where an older table on this page or an older brief disagrees with this section, this section wins.

**What the pass found.** The verbs are good and the engine is sound. The game around them is thin, repeats itself, and talks like a form. Of the 225 briefs, 173 had shipped and 52 had not. Of the shipped ones, 75 need more work to be right and now have a follow-up job each (the `review-*` groups). Of the unbuilt ones, 46 are now jobs, 4 are folded into new jobs and 2 are cut. With 97 new jobs for what no brief covered, the list holds 308 jobs a builder can be handed, and 26 more for directors only (see the Director board below).

**Hooks. These sell the game; every job should make one of them stronger.**

1. *The thing trying to kill you is your ammunition.* Rope it, grab it, throw it back. This holds at every scale: a Dart, a missile, a boss's own gun.
2. *One ship that can move anything.* Mass decides who moves. A bigger thing to swing is always a better idea.
3. *Two ways to see the same fight.* Overhead you command the room with the cursor. Behind the ship you dogfight and fly down into places. The pilot chooses; the game never switches for them.
4. *The power comes from somewhere.* The old technology weighs wrong, the ship is made of it, and each piece found changes what one power does.
5. *An outlaw career with a clerk's paperwork.* Punk on one side of the counter, stamps on the other.

**The voice.** Four registers, and nothing else speaks.

- *Madame Kiln* runs the Pit. A fight promoter who has seen everything: dry, never cheering, never explaining. Eight words or fewer. "Return to sender." "That's coming out of your deposit."
- *The freight* is the pilots stuck to your haul, in Swarm only. Ordinary people having a bad day: short, put out, never cruel, never about the player. Seven words or fewer, one line at a time. "Is that Dez?" "Hi, Dez." Nobody dies in the Pit.
- *The clerks* run everything in Adventure: docks, shops, the law. Someone with a stamp or a spanner commenting on what just happened, in under ten words, with one concrete object and no instruction. Money, weight and filing are the metaphors. "Hull wash is cash up front. You're short 40 cr." "REF 44-C is not a rule. It is a drawer."
- *People on the radio* (KAEL, Kessler, pilots) talk in sentence case, like a person, with a face. Three short lines at most.

Never: thanks, congratulations, "successfully", "Select a…", "Mission complete", advice, capitals for shouting, internal ids, units in a fight. Wall art is sprayed stencil and smileys. The game may be rude; it is never cute.

**The glossary. One name for each thing, everywhere the player reads** (STRUCT-ONE-NAME enforces it).

| Say | Never say | What it is |
|---|---|---|
| the Rope, "rope it", Rope Class | Line, Massline, Tether (except the enemy name Tether Raider) | the tool on F: attach, swing, let go with a launch |
| Pull, Shove, Pin, Bomb, Plow, Telekinesis | Well, Repulsor, Gyre | the powers |
| the haul | combo, chain, flail, core, member | the lump of dead ships on your Rope |
| LITTERING, LARCENY, PIRACY, ACT OF GOD | HANDFUL, ARMFUL, PILE-UP, LAST CALL | a haul of 3, 5, 8, 12 |
| years, your sentence | score, points (in Swarm) | what a run was worth: "412 YEARS" |
| the deposit | papers, entry fee | your bail money. Kiln holds it. Thirty rounds gets it back |
| the free ten rounds | demo | the free edition |
| round | wave | one Swarm fight |
| Scrap | funds, credits (in Swarm) | Swarm's money, gone at Run Over |
| credits, cr | funds, Scrap (in Adventure) | Adventure's money |
| the Pit, the Foundry, Lagrange, Cryo | arena, level | Swarm and its rooms |
| Run Over | game over, results | the screen after a run |
| the Rig | hangar, loadout, fit screen | where a ship is fitted, in both doors |
| the breath | intermission | the pause after a round, where cards, bets and stamps happen |
| Wanted | heat (on screen) | what the law thinks of you; guns never have heat |
| relic | artifact, alien module | a piece of the old technology; it changes one power |
| the lane; above, below; a deep place | the plane, Y, altitude | where traffic flies, and the places off it |
| the claim, the yard, the Works | base, homestead | the pilot's rock, what is built on it, and the screen that builds |
| Pilot Buoy | Tutorial Beacon | the first marker outside Helios |

**Faults that repeat. Recognise them and fix them the same way everywhere.**

- *Two of a thing.* Two openers, two surveys, four collision laws, three spellings of pay, five tables for a sector. Keep the better one, move its callers, delete the other in the same change.
- *Adventure by default.* Interface and systems mount for both doors and Swarm hides them one file at a time. Every module declares its door (STRUCT-DOOR-UI, SIM-DOOR-SYSTEMS).
- *Two designs for one thing.* The haul had three. One sheet holds the numbers; a row that disagrees with its sheet is the mistake.
- *Everything speaks at once.* Nine systems can put text on the glass. One owner, one line at a time, by rank (STRUCT-ONE-VOICE).
- *A number going up.* Cards, careers and discoveries that pay a figure. Pay with a thing the pilot can do, see or go to.
- *Told, not shown.* A lesson as a panel, a job as a paragraph, a ship's cargo as a HUD note. Teach by putting the thing in front of the pilot; show state on the body.
- *A menu where the verbs should be.* Salvage by holding a beam, a claim managed in a screen, a jump as a blackout. If the Rope or a power could do it, it should.
- *Built and never met.* Systems with no door on the ordinary route, flags written and never read. Wire it into the route a player takes, or delete it.
- *One giant file.* Two builders may never write the same file, so a 17,000-line file makes many jobs wait in line. Cut it along its seams (the STRUCT-SPLIT jobs).
- *Dead quiet.* A room, a dock or a sector with nothing moving and nobody wanting anything. Every place gets something that moves and someone who reacts.
- *Process as product.* Tests of documents, probes nobody runs, plans that say wait. Delete them (the diet jobs).

**Version 1** comes in two sales: Swarm first, then Adventure's first shift for people who already own it. In: Swarm complete (three rooms, thirty rounds, five bosses, cards, pairs, legendaries, unlock per run); Adventure's first shift (Helios and its two neighbours, Contract 47-A through Book 3, the first relic, the outlaw first hour, one claim, one deep place). Out, and deleted: the Circuits racing board, the kinetic league, the orbital gallery, the Swarm Hangar, Fortify, the older Boss Circuit. Kept: the six speed jobs and stunts. Everything after version 1 stays on the list at a lower rank; nothing is thrown away.

**Seven boards, by skill.** Every job carries a `board`. Deal work with `node scripts/fleet/fnd-next.mjs <n> --board=<board>`. An ordinary deal never hands out a director job.

| Board | Who | Kind of work | Open on 20 December |
|---|---|---|---|
| `engine` | strongest coders | simulation, saves, loading, structure, file splits | 138 |
| `design` | builders with judgment | rounds, cards, jobs, story, economy, enemies | 55 |
| `art` | 3D and effects specialists (Codex, Sonnet) | models, light, motion, effects, stills | 48 |
| `ui` | interface builders | glass, screens, input reach | 30 |
| `sound` | audio builders | cues, mix, music arrangement | 11 |
| `ember` | fast grunt workers | words, tables, deletions, mechanical sweeps | 24 |
| `director` | the largest creative models only | finished design detail, and the builder jobs that follow from it | 26 |

**The areas.** The bar names who does it best today. Borrow the idea, not the look.

| Area | The bar | Where it stands | The call | Jobs |
|---|---|---|---|---|
| Speed and loading | 60 frames on the laptop, control in ten seconds | 20 frames in the Foundry, 17 to 21 seconds to control on the last flown build | The fight itself runs at 60 on the laptop because the room is built to a budget; nothing is made emptier or uglier to get it | GATE-15 and the room budget jobs in the `hit` groups |
| Flight and the two views | Star Fox 64's roll, Rocket League's weight | No roll, dodge or dash exists; the chase view has no sight of its own | The wheel glides into chase; a roll shakes a missile; chase gets a gunsight and powers aim at it | CAM-WHEEL-TO-CHASE, PLAY-BREAK-ROLL, PLAY-CHASE-SIGHT, FX-SHIP-BODY-LANGUAGE, FX-SPEED-READ |
| The Rope and the haul | Spider-Man's swing, Katamari's ball | The Rope swings one thing at a time | A dead ship sticks to what you swing. Grow it, let it go, watch it burst. Numbers in [the hit game](plans/first-hour/briefs/dir.hit-game.md) | the `hit-haul` jobs, PLAY-ROPE-TELLS, PLAY-ROPE-NO-SILENT-NO, SIM-HELD-BODY-BLOCKS, FX-27, FX-33, FX-34, FX-37 |
| Powers and the throw | Control's Launch, the gravity gun, StarCraft's box | Each power has one form; a throw is hard to follow | Every power has its bends; the path shows before the throw and the tail after | CONTENT-POWERS-WHOLE, FX-THROW-READS, `review-throws-and-guns` |
| Guns and hits | Doom Eternal's feedback | Hits land without weight; walls stop the ship dead | Weight on the struck body; walls bank; damage shows on the hull; one collision law | FX-HIT-WEIGHT, SIM-WALL-BANK, FX-DAMAGE-SHOWS, STRUCT-ONE-COLLISION-LAW, `review-wrecks-and-hits` |
| Enemies | Hades' readable attacks, Halo's roles | Tells are faint; nothing fires a missile at the pilot | Every attack has a wind-up you can see; missiles join the cast and every tool answers them | PLAY-ENEMY-TELLS, SIM-SEEKERS-ANSWERED, PLAY-FIRST-DART, `review-enemy-passes` |
| The Swarm run | Hades' boons and pairs, Vampire Survivors' evolutions, Crimsonland's perks | Round one opens on a bet panel; many cards are a number; pairs are rare | Open on the fight; cards do things; pairs are new verbs; the hand shows what you have and gain | SIM-ROUND-HONEST, PLAY-OPEN-QUIET, PLAY-FIRST-STAKE, PLAY-FIRST-PICK, CONTENT-CARDS-DO, CONTENT-CARD-WORDS, CONTENT-DUO-CARDS, FX-CARD-MOMENT-WHOLE, PLAY-TRICK-RECEIPT, `review-card-deal`, `review-after-the-round` |
| Rooms and bosses | Hades' and Cuphead's entrances | Bosses arrive like any wave; rooms are empty sets | An entrance, a bar with notches, a held kill, the boss's weapon for a round, a room that watches | CONTENT-ROOM-CASTS, PLAY-BOSS-ENTRANCE, CONTENT-BOSS-SPOILS-FIGHT, FX-LAST-KILL-BEAT, FX-ARENA-REACTS, `review-late-rounds`, `review-other-rooms` |
| Between runs | Hades' house, Dead Cells' unlocks | Run Over points at screens that no longer exist; nothing changes the next run | Verdict, killer, best moment, build as a sentence; one unlock per run; rooms are earned | PLAY-BETWEEN-RUNS, STRUCT-SWARM-LEFTOVERS |
| Teaching | Portal: the room is the lesson | Lessons are panels and stack up | One thing per round, beside what it is about, retired the moment it is done | PLAY-TEACH-BY-DOING, PLAY-FIRST-DART, PLAY-ONE-OPENER |
| Glass and screens | Doom Eternal's five-second read | Adventure panels mount in Swarm; four names for the Rope | Five things in a fight; one door per module; one interface kit | FX-HUD-FIGHT-TIER, STRUCT-DOOR-UI, STRUCT-ONE-VOICE, PLAY-READ, `review-screens-and-jobs` |
| Words | Hades' reactivity, Papers, Please's counter | Shop text reads like a form; radio shouts in capitals | The glossary and the voice above, everywhere | STRUCT-ONE-NAME, CONTENT-VOICE-STATIONS, CONTENT-BRIEFS-IN-VERBS, CONTENT-KILN-LINE-BANK |
| Look | Homeworld's light and scale | Helios opens nearly black; hulls are flat without shadows; stations look empty | Depth baked into every body; a composed first frame; one wonder per sector; stations with life | FX-HULL-DEPTH-BAKE, FX-HELIOS-FIRST-FRAME, FX-SECTOR-WONDER, FX-STATION-LIFE, `review-ship-and-dock-look` |
| Sound and music | DOOM's music that follows the fight | Good mixer, synthesised content, rooms sound alike | Every verb has a voice; four music layers driven by the fight; each room its own air | FX-VERB-SOUNDS-WHOLE, FX-MUSIC-ARRANGEMENT, FX-ROOM-SOUND-IDENTITY, `review-the-mix` |
| Adventure's first shift | Red Dead Redemption 2's strangers, Freelancer's first hour | Two openers at once; four offers at the first dock; story rewards never arrive | One opener, one job, one thread; rewards arrive with a reveal; people remember | PLAY-ONE-OPENER, CONTENT-STORY-PAYS, CONTENT-PEOPLE-RETURN, CONTENT-HELIOS-WANTS |
| The old technology | Metroid: an item changes a verb | The story is paperwork; relics are stat modules far from the start | The first relic in the first hour; each relic bends one power; carrying them makes you interesting to the law | CONTENT-RELIC-SPINE, CONTENT-RELIC-BENDS, SIM-RELIC-VARIANCE, CONTENT-RELIC-BELOW |
| Outlaw life and the law | Grand Theft Auto's stars and escape | No fence before the second tier; three ships in a second for a first offence; no payoff for escaping | A fence in Helios, a stepped response, "Lost them.", a fourth career | PLAY-OUTLAW-HOUR, CONTENT-OUTLAW-LADDER, STRUCT-SPLIT-LAW |
| World, travel, discovery | No Man's Sky's wonder, Outer Wilds' finds | A jump is a blackout; a find pays 150 cr | Ride the jump; a find opens a place, a part or a person; docking is an approach | FX-GATE-TRANSIT, CONTENT-FINDS-OPEN-DOORS, FX-DOCK-APPROACH, STRUCT-ONE-SECTOR-CARD |
| Places above and below | Star Fox, Descent, Subnautica's depth | Designed in two briefs, none of it built | Two views: from above it's flat, behind your ship you fly up and down anywhere in Adventure. Some things are only found that way | SIM-HEIGHT-STATE, PLAY-RISE-DESCEND, SIM-HEIGHT-EVERYWHERE, SIM-HEIGHT-COMBAT, PLAY-FLY-TO-SIGHT, CONTENT-UNDERDECK-SHELL, CONTENT-UNDERDECK-JOB, FX-UNDERDECK-LOOK, CONTENT-TWO-VIEW-JOBS |
| Ships and money | Escape Velocity's next ship | Hulls differ by numbers; nothing to buy between 12,000 and 28,000 cr | Each hull has one thing only it does; always something to save for; cargo and fittings show | CONTENT-HULL-VERBS, CONTENT-MID-SHELF, FX-LOAD-SHOWS |
| Salvage and cargo | Hardspace: Shipbreaker | Salvage is holding a beam for eight seconds | Crack it, pull it apart, carry it | PLAY-SALVAGE-BY-HAND, STRUCT-ONE-ORE-PATH |
| The yard | Factorio's first machine, Mindustry's defence | The first claim is a sector away; raids are a dice roll; goods end in a sale | First claim at Helios; raids are fights on your ground; what the yard makes goes into ships | CONTENT-FIRST-CLAIM-HELIOS, CONTENT-WORKS-FEED-SHIPS, FX-YARD-IS-A-PLACE, PLAY-YARD-ALARM, `review-the-yard` |
| Code built properly | A studio's codebase: one owner per idea, files a person can read | 1.7 million lines; 63 files over 3,000 lines; about 7,500 test files for 4,000 source files; 1,700 scripts | Delete doorless modes; one of each; cut the giant files; diet the tests, scripts and documents | STRUCT-CUT-DOORLESS-MODES, STRUCT-SWARM-LEFTOVERS, STRUCT-ONE-SECTOR-CARD, STRUCT-ONE-PAY-FIELD, the twelve STRUCT-SPLIT jobs with STRUCT-21, STRUCT-22, STRUCT-25 and STRUCT-26, STRUCT-TEST-DIET, STRUCT-SCRIPT-DIET, STRUCT-DOCS-DIET |

**Order.** The priority number on the row decides, on every board. It is the milestone in the Director's order above. A prerequisite inherits the best number of anything waiting on it.

**One thing only the owner can settle.** The music is synthesised. FX-MUSIC-ARRANGEMENT builds the layers and rules a real score plugs into. A game at this bar needs a composer or licensed tracks for that score. The first purchase is one short track that follows the haul, because it is under every clip.

### Director board

**For directors only: Fable, Opus, GPT Astra, Gemini Neon.** (Owner, 20 December 2026.) One planning pass cannot hold every specific, and small builders should never be left to invent names, numbers, scenes or art direction. The director board holds the jobs where more creative detail is needed before building starts. A director's output is finished design and the builder jobs cut from it. The seeds, examples and voice in each job come from the lead director; the job extends them.

Deal them with `node scripts/fleet/fnd-next.mjs 3 --board=director --briefs`, or one by name with `--only=<id>`.

**How a director works a job.**

1. Read the job. Read the canon and the code it names before writing a word. The game's fiction is in [docs/worldbuilding](docs/worldbuilding/README.md) and is richer than the game shows: use it, do not replace it.
2. Keep every call already made on this page and in [design/overhaul](design/overhaul/README.md). Where you disagree, say so in one line in the job's notes and build on the call anyway.
3. Write finished specifics: names, numbers, lines, layouts, timings, art direction. Never options, never questions, never "the builder picks". Put them where the job says: a canon sheet, or one design brief under `plans/first-hour/briefs`.
4. Cut the result into builder jobs and add them with `node scripts/fleet/fnd-add.mjs <spec> --dry`, then without `--dry`. Each job is one thing a small builder can finish in 90 minutes, on the right board, with its files, its numbers, its exact words, its recipe from [the build recipes](docs/BUILD_RECIPES.md) and a check the builder can run.
5. Read three of your builder jobs cold, as a small model with no other context. If one would make its builder decide, guess or search, fix the job.
6. Do not boot the game. Stills and code are enough to design from.

**What makes a builder job good enough.** It says what the player gets in one sentence. It makes the call. It names the files and the owner of each piece of state. It gives every number. It gives every line of text in the voice. It names the recipe. It names the test or the still that proves it. It says what to delete.

| Job | A director designs | Then builders build |
|---|---|---|
| DIRECT-FIRST-TEN-MINUTES | both doors' first ten minutes, second by second | every beat no job builds yet |
| DIRECT-TEN-MOMENTS | the ten moments a player tells a friend about, and the two-minute shot list | what each moment is missing |
| DIRECT-JOB-AUDIT | every open builder job, read cold: split the large, fill the vague, fix stale anchors | nothing new: the same jobs, buildable |
| DIRECT-ROUND-SHEETS | thirty rounds in three rooms: name, cast, twist, the clever way, Kiln's lines | the rounds |
| DIRECT-CARD-SET | every card, every pair, twelve legendaries, six evolutions, five named builds | the cards and their pictures |
| DIRECT-BOSS-SHEETS | five bosses and three room champions: phases, tells, weak points, spoils | the fights, models and figures |
| DIRECT-ENEMY-BIBLE | every enemy's role, shape, tell and abuse, and five missing kinds | the cast |
| DIRECT-POWER-BENDS | four bends for each of the seven tools, and the twelve best pairings | the bends |
| DIRECT-SWARM-META | twenty unlocks, thirty of Kiln's dares, the nightly | reasons to run again |
| DIRECT-RELIC-CANON | the old technology's one story, reconciled with canon, and sites for relics two to eight | relics and their places |
| DIRECT-47A-SCENES | Contract 47-A, Books 0 to 3, as scenes a pilot plays | the story jobs |
| DIRECT-CAST-SHEETS | a play section for every person met in the first shift, with lines for what they notice | the lines, placed |
| DIRECT-LINE-BANKS | Kiln, the clerks, the radio, verdicts and rumours, by the hundred | the banks, placed |
| DIRECT-STRANGERS | twenty roadside scenes solved with one verb. **Retired 22 December:** [being jumped](design/overhaul/world/blocks/dogfights.md) and [what you do between places](design/overhaul/world/blocks/open-space.md) took their place | none |
| DIRECT-47A-BACK-HALF | Books 4 to 7 and an ending played with the verbs (after version 1) | later story jobs |
| DIRECT-SECTOR-PLAY-SHEETS | what a pilot does in each sector: the wonder's verb, wants, danger, jobs | sector content by board |
| DIRECT-DEEP-PLACES | five more places reached only by flying up or down | each place: shell, job, look |
| DIRECT-TWO-VIEW-SET | twelve jobs and six fights that make each view the smart one | the jobs |
| DIRECT-HULL-SHEETS | fifteen hulls and three dream hulls: fantasy, signature verb, look | rules and models |
| DIRECT-YARD-LADDER | ten machines, the parts bills, the raids, towable defences, the money curve to hour thirty | the yard |
| DIRECT-OUTLAW-SET | six Runner jobs, three heists, four named hunters, what Wanted looks like | the outlaw career |
| DIRECT-STATION-FACES | each kind of station's clerk, loudspeaker, signs and bay | words and bays |
| DIRECT-LIVING-WORLD | traffic with errands and events that start without the player | the events |
| DIRECT-PUNK-LAYER | sixty decals, the sprayed answer to every official sign, colour scripts, the twenty cheapest-looking places | art jobs |
| DIRECT-MOTION-LIST | a named motion with timings for every ship, machine, enemy, boss and plate | motion jobs |
| DIRECT-SCORE-BRIEF | tempo, layers, boss figures, stings and the thirty hero sounds; one page for the composer decision | sound jobs |

**Start with** DIRECT-FIRST-TEN-MINUTES, DIRECT-TEN-MOMENTS and DIRECT-JOB-AUDIT: they make everything already on the list land better. Then the fight sheets, because Swarm is the half of version 1 closest to done.

### What to build together

| Board | First coherent work | Next work and the decision it protects |
| --- | --- | --- |
| **engine** · Opus, Codex or Neon | LOAD-16 → LOAD-21 → LOAD-22 for opening work, SIM-33 for the activity owner, LIFE-64 for pirate consequences. Use separate owners where scopes allow. | SIM-34 separates force solving from visible maneuver state. LOAD-34 → LOAD-35 protects old and new resources through handoff. LIFE-44 → LIFE-45 → LIFE-46 owns host replacement and rollback. LIFE-W10 checks the next action after Continue. |
| **ember** · bounded implementation | PLAY-REEL holds one best incident. SIM-32 partitions wing candidates. SIM-35 handles quiet movers. LIFE-63 tracks the next earned scan. Each has its own producer, test and rollback boundary. | LIFE-40/41/42 migrate callers where the public route already exists. LIFE-52a–l fan out only after real worker replacement and their listed prerequisites. Stop a migration if the old listener still protects a live host. |
| **art** · 3D and effects specialist | PLAY-GATE puts the bow, incoming attack and throw corridor above stage markings. FX-44 separates thrust from wake. FX-27/28 establish shared event and coverage rules. | FX-33/34/37 carry grip, release and contact through a single incident. FX-38–43 give shields, hulls and machinery distinct failure. FX-45–49 make work and danger understandable at speed. Preserve authored geometry, scale and collision. |
| **ui** · interaction and layout specialist | FX-50/51 reconcile target, device glyph, threat and instrument with the picture the player saw. LOAD-17 keeps failed launch recoverable. | PLAY-LEAD follows a rank to its real seller. FX-20/53 unify results, fitting and retry. Require keyboard, pad, mouse and reachable touch, generous re-entry after focus loss, non-colour cues and reduced motion. |
| **sound** · sound and runtime specialist | FX-22 owns cancellation, then FX-25 separates score and location from individual voices. | Give the line audible strain before release, a short gap before contact, then a material-specific hit at its actual bearing. Duck beds under danger and speech. Check mute, pause, captions and restart. Keep offscreen threats locatable without a wall of warning tones. |
| **design** · director with a gameplay or narrative specialist | PLAY-DEAL owns the early power and pressure curve. PLAY-TARE owns the slip, loss, payment and recovery. | Check an enabling choice, its cost, and its payoff in the very next encounter. Keep balance, economy and story consequences together when they change a replay or durable receipt. No new zone, progression tree or currency in this cut. |

Preview one board with `node scripts/fleet/fnd-next.mjs 7 --board=ember --briefs`. Substitute engine, art, ui, sound or design. Use a single scheduler across boards. Width includes outstanding assignments. Choose the largest disjoint set that fits the actual provider and laptop. A claim protects files and shared resources across boards. Release the exact IDs on handoff. Never run multiple heavy checks or games. See [batch instructions](plans/first-hour/foundation/BUILD-RULES.md).

**One brief for an autonomous run.** Read the route and the job's intended player result. Trace the production writer and consumer first. If the result already works, record the live path and take the next eligible job. Otherwise implement the smallest complete change and remove the superseded path. Test one realistic success and the failure capable of breaking it. Ask a fresh reader to attack the specific failure, fix material findings and move on. Preserve a failing reproducer when a different owner must change. No conditional skips, synthetic success, invented quotas or recurring votes. Report exact files, what changed for the pilot and any unresolved risk. Refill available slots from the same board without a director message per job. Escalate new rules, appearance, controls, schema and cross-owner decisions once as a batch.

### Decisions that make these boards converge

1. **Show the verb.** Within the existing Foundry opening, a Wasp commits across a wingman's line. Keep its wind-up readable in a hard turn. A gun-only player has a clean answer. A curious pilot can aim a telekinetic throw instead. Show one device-correct invitation when the opportunity exists and clear it on use. Later a swung load leaves along its actual tangent. Do not teach the two releases as interchangeable. Use the live course over older rope-first or mandatory round-four freight scripts.
2. **Let skill change the next attempt.** The first deals reveal a bank or penetration route and a grip or displacement route. The next target gives the pilot a reason to use the choice. Armor exposes a weak stern. A Bruiser crossing a broadside becomes ammunition. Telegraph the opening, retain a recovery line on a miss, and give a practiced pilot a faster, riskier solution. Keep seeded opponents honest. Bank or keep going should risk something the pilot can name.
3. **Remember the right second.** Select the strongest proven physical reversal, keep its short lead-in and aftermath from the existing tape and name the cause in ordinary language. A spectacular early hit should survive a quiet ending. Show the fitted hull and what changed. Replay is voluntary, immediate Again always wins, and reduced motion has a legible still or text result. No second recorder, export service or social gate. A moment worth sharing should explain itself with the sound off.
4. **Make the same move pay rent.** Helios presents one identifiable berth, one real coupling and a rival with a readable intention. Let the pilot shield the load, throw the rival or release the load and recover it. Make Kessler's premature knowledge of the weight unsettling through the scale slip. Payment, missing cargo, evidence, heat and the next lead survive docking and Continue. If the player ignores dialogue, the physical result and log still tell the truth. Follow the first earned fitting into an ordinary job where its new reach is obvious.
5. **Give return visits a reason.** A successful Swarm build can point to one obtainable Adventure fitting. A fresh Adventure pilot can reach it independently. Later in the existing campaign, let one salvaged machine change a working site's next shipment, defence or sale. Reuse the trade, raid, rescue and ownership records. A failure should leave a recovery, debt or consequence that the player understands. Avoid compulsory grinding, timed retention rewards and offscreen punishment for leaving.
6. **Spend detail on causes.** Let nose, grip and threat win against both steel and sky. Use material changes, contact shadows, shaped working lights and existing instance variants before extra passes. Preserve the silhouettes of the two ships during a collision. Separate a shield deflection, torn panel, fuel ignition and cold drifting wreck by rhythm and direction. In quiet flight let distance, radio and the machine's idle carry the place. The title's stencil, riveted steel and spray face should feel like the same world as the instruments and the results.

### Carry the hook through the rest of the game

Use `node plans/first-hour/fh2-status.mjs --boards` for the full open catalogue. Only the foundation picker assigns work. A reference is a design source, including later acts. Check its current owner and live route before using it. Fold an overlapping idea into that owner's brief. When the player needs a distinct change, give the row one production owner, current paths, dependencies and a playable outcome before dispatch.

* **Swarm encounter design.** Pair curve 20 with main-event-mirror, 23 with orbit-tow, and 23b with cold-warden. One boss owner each. Mirrorjaw reflects the ranks the player chose. Make the pilot able to redirect that volley into its source. Teach a returning orbit with expendable freight before the Engine threatens a ship. Telegraph heat debt before the Warden collects. In backhalf, change what the pilot grabs or where they release. If the same safe orbit wins every room, vary the geometry or the enemy's intention before adding health. Build independent encounters in parallel after their shared actions work.
* **Adventure work and consequence.** Start with the homestead salvage, machine hull and shuttle escort rows. Carry one identifiable part from wreck to installation to a shipment whose fate depends on that machine. Persist the lot once. Branch repair, theft, sabotage and faction response from what actually arrived. Author the site, escort and buyer reactions in parallel against that common record. Let failure create a rescue or repair job without multiplying menus or chores.
* **Story and ending.** One narrative owner follows the weight discrepancy from PLAY-TARE through doors-weir, doors-signature, deep-evidence and deep-desk. Decide which witness knows what and when. A failed smuggle must change the evidence the desk can cite. Let the pilot recognize the first scale and choose what to move with the final throw. Write the after-uniform, silence and passage outcomes in parallel once those facts are stable. In after-shift, change an ordinary job in a way the pilot can trace back to that choice. Keep the ending intelligible with dialogue skipped.
* **Spatial ambition.** Treat vertical flight and the lower deck as one decision. Prove clearance, aim, line contact, enemy response and camera readability with the existing rotor before extending altitude to other encounters. If the visible tether crosses a solid obstruction, fix shared contact and depth cues first. Destruction art reads the same break that releases a usable fragment. No second simulation for spectacle.

### Checkpoint and cut line

Start with [the dated measurements](plans/first-hour/PERFORMANCE-PLAN.md#december-19-integration-check). Fix a blocked route, save loss, missed input or broken velocity before spending a frame on spectacle. Share a displayed pose, a single incident receipt and a single resource owner. A new cache must identify its invalidation event and lifetime. Measure the work removed alongside unchanged results. No density cuts, arbitrary module or asset ceilings, forced camera changes or hidden options.

For a release decision, sample an ordinary run with HUD and sound, a failed move and retry, then an Adventure load, return and Continue on the same build. Ask what a new pilot could see, predict, do and remember. Check for repeat stalls, handoff races, lost focus and old voices. Keep a separate verdict for retail hardware, controller, physical phone and old saves. A source boot, worker fixture or replay alone cannot answer those questions. Use the existing probes for a named decision and fix the first consequential failure. The director changes priority when evidence changes the bottleneck.


## Flight and combat decisions

**Keep the trigger dependable and the pilot in control.** The player can fire through the Foundry door as it opens, follow a target into chase view and make the next shot without waiting on a heat bar. Later, the same close view can reveal a passage under a wreck. Flying down is a deliberate action. The view button alone never changes the ship's position.

**Read this table before the session notes.** The foundation jobs own the existing game. The linked briefs supply design and examples. No row here marks an implementation complete. A proposed number, scene or reward stays a proposal until selected for that change.

| Decision | What to keep or try | Where it belongs |
| --- | --- | --- |
| **Owner rule** | Hold ordinary fire at the fitted rate in both modes. No heat lock, vent, substitute ammo wait, empty-capacitor stall or random ion interruption. Keep power cooldowns, Line limits, special equipment and enemy rules. | [R5](design/overhaul/00_RULINGS.md) · PLAY-AIM · [weapon exceptions and old saves](plans/first-hour/briefs/fh2.refvid.01-gun-reliability.md) |
| **Preserve** | 74° tactical view, manual view choice, stable horizon, saved custom settings. Keep aiming, steering, markers and grabs continuous even when the player changes their mind halfway. | TIME-28 · [one displayed pose](plans/first-hour/briefs/fh2.refvid.05-chase-closer-transition.md) · PLAY-FRAME · [one comparable flight](plans/first-hour/briefs/fh2.refvid.10-camera-capture.md) |
| **Review in the working draft** | 45 back, 18 up, 21 ahead and a 0.60–0.92 s switch. Try the closer framing separately from fixing aim. Face the real gate once on fresh standard Foundry starts. Let the pilot interrupt the opening immediately. | PLAY-FRAME · PLAY-SWARM · [gate and door timing](plans/first-hour/briefs/fh2.refvid.04-foundry-opening.md) |
| **Balance candidates** | Pulse 7.5, Auto 4 and Concussion 1.5 shots/s. Keep the heavy gun's 240 range for the trial. Do not automatically extend perks to missiles, fields, whole fans or enemies. | PLAY-AIM · [tuning and saved upgrades](plans/first-hour/briefs/fh2.refvid.02-starter-guns.md) |
| **Readable action** | Connect each real muzzle to its impact. Show the right grab control, an actual hit, a collected chip and a settled payment as distinct events. Boost dies away while drift continues. | FX-36 · [shots](plans/first-hour/briefs/fh2.refvid.03-shot-presentation.md) · PLAY-INSTRUMENTS, FX-51, FX-44 and PLAY-SWARM · [feedback and payout](plans/first-hour/briefs/fh2.refvid.07-combat-information.md) |
| **Scenery proposal** | Match numbered bays from roof to street. Signal the real approaching train. Keep the lane, collision and timing. | PLAY-SCENE · [freight road and skyline](plans/first-hour/briefs/fh2.refvid.06-foundry-landscape.md) |
| **Later Adventure** | Follow the ivory fingers under Morrowglass. Climb over a conveyor, free a rotor and tow it back through the maze or open the roof. The main recorder job stays playable if the rotor is lost. | One expedition · [controls, shots and Line](plans/first-hour/briefs/fh2.refvid.08-vertical-flight-core.md) · [room, exits, save and three future locations](plans/first-hour/briefs/fh2.refvid.09-lower-machinery-deck.md) |
| **Open ideas** | Make money visible and confirm collection first. Rings conflict with CX-093. Wider attraction, automatic repair and removing receipts each need a separate design choice. No loot changes bundled here. | [Loot alternatives](plans/first-hour/briefs/fh2.refvid.11-loot-readability.md) · outside current assignments |

**Replay risk.** The integrated flight, guns, camera and controls changed recorded combat. The 47-A reload is repeatable but disagrees with the old reference. Round one clears on a longer private run, while its short recording misses the clear. Preserve the event requirements and review the intended action and time window before replacing any shared reference. Keep lead, spread, initial bearing and the normal HUD in the same player check.

[Scenes, source observations and original alternatives](plans/first-hour/briefs/fh2.refvid.00-session-digest.md) preserve the reasoning. Cockpit view, a dive triggered by proximity, an automatic camera switch and a new capture utility are outside this cut.

## Assign work by player outcome

Under load, spend effort in this order. Reduce the material and geometry work the opening actually requests. Keep one publication for each fixed tick. Share candidate lists and decision work across each pack. Preserve collision, aim and presentation ownership throughout. A lower entity count or a shorter loading message cannot settle a performance question.

### The scene worth showing

**Swarm.** The pilot sees a Wasp bearing down on them and its wingman crossing behind. Catch the first, aim through the second and let go. The first ship carries its scars, rolls into the other and pays out as a physical hit. Give the bend in the line, the instant of release and the second collision room to read. Let the next attacker interrupt the celebration. A player who just shoots can still win. A player who discovers the throw should immediately want another target.

**Adventure.** Put that same skill to work. The first load has weight, the approaching raider has intent and the berth is a real place. Let the pilot turn a threat into cover or ammunition, then recover the load. The dock, the ledger and the next launch must agree about exactly what survived. Preserve the crooked cranes, working lights and the scale of the haul. Make it easy to pick the ship out among them.

Both scenes depend on a clean silhouette, an uninterrupted arc and an honest result. When the picture gets busy, spend contrast on the bow, the thing under control and the next danger. Leave scuffed floor markings and distant work lights in the scene. Give the line and the impact priority over repeated instructions or another panel. The [foundation outcomes](plans/first-hour/foundation/FOUNDATION.md#where-the-demo-breaks) name the owners.

## The production cut

| Priority | What earns the next session | Work families and entry points |
|---|---|---|
| 1. Safe passage | Launch to a moving ship, encounter the raider, dock, take a job, leave, quit in the middle of it and carry on. Fix the earliest broken transition. | [launch](plans/first-hour/briefs/fh2-launch-worker.md), [resident](plans/first-hour/briefs/fh2-resident-link.md), [picture](plans/first-hour/briefs/fh2-picture-arrival.md), [hands](plans/first-hour/briefs/fh2-hands-short.md), [passage](plans/first-hour/briefs/fh2-passage-contest.md), [checkpoint](plans/first-hour/briefs/fh2-checkpoint-tow.md) |
| 2. An uninterrupted brawl | The shot, the sound and the hit all agree under load. A fast camera never outruns the world. Keep the same crowd, illumination and physical possibilities. | [engine](plans/first-hour/PERFORMANCE-PLAN.md), [sector](plans/first-hour/briefs/fh2-sector-furnace-worksite-slot-index-map.md), [feed](plans/first-hour/briefs/fh2-feed-retain-visibility-cache-fields.md), [break](plans/first-hour/briefs/fh2-break-budget.md) |
| 3. The shot worth showing | Hit the wing, watch the cartwheel, turn it with another shot, catch it and use it again. Preserve the wreck's identity. | [strike](plans/first-hour/briefs/fh2-strike-glance.md), [carry](plans/first-hour/briefs/fh2-carry-fitted.md), [visceral](plans/first-hour/briefs/fh2-visceral-coast.md), [bends](plans/first-hour/briefs/fh2-bends-funnel.md), [arsenal](plans/first-hour/briefs/fh2-arsenal-punch.md) |
| 4. The run I almost quit | Make the first three deals sing. Let a new build demolish something before the room asks a harder question. Let me leave with a story even if I died. | [deal](plans/first-hour/briefs/fh2-deal-reply.md), [pitch](plans/first-hour/briefs/fh2-pitch-teeth.md), [pressure](plans/first-hour/briefs/fh2-pressure-lap.md), [floor](plans/first-hour/briefs/fh2-floor-returns.md), [recap](plans/first-hour/briefs/fh2-recap-replay.md) |
| 5. Thirty rounds with a reason | Survive by learning where things go. A falling load in Foundry, a returning load in Lagrange, a load carrying heat through Cryo. | [backhalf](plans/first-hour/briefs/fh2-backhalf-twenty-nine.md), [orbit](plans/first-hour/briefs/fh2-orbit-sling.md), [cold](plans/first-hour/briefs/fh2-cold-parcel.md), [main-event](plans/first-hour/briefs/fh2-main-event-regent-shed.md) |
| 6. Make it mine | The next ship handles a familiar job differently. Earn the Pit trick here. Pay for it by moving a load, stealing it or running the works. | [identity](plans/first-hour/briefs/fh2-identity-hitch.md), [inherit](plans/first-hour/briefs/fh2-inherit-route.md), [homestead](plans/first-hour/briefs/fh2-homestead-salvaged-module-fits-site-machine.md), [wayfinding](plans/first-hour/briefs/fh2-wayfinding-adventure-log-empty-next-step.md) |
| 7. Make it unmistakably ours | Recognise a ship by its cut, a place by how it treats light and a threat with the monitor turned away. Never lose a cue to the fireworks. | [metal](plans/first-hour/briefs/fh2-metal-kestrel-canopy-glint-trim.md), [mix](plans/first-hour/briefs/fh2-mix-offscreen-gun-direction.md), [small finishing work](design/program/INFERENCE_IDEAS.md) |

### What to build next

1. **Get the pilot to a real fight.** Both title doors reached flight on the [December 19 source run](plans/first-hour/PERFORMANCE-PLAN.md#december-19-two-doors-in-one-session). Preparing the picture still took most of the wait. Adventure then fell behind real time. Start with the [shared cast](plans/first-hour/briefs/fh2-resident-course.md) and [changed GPU work](plans/first-hour/briefs/fh2-departure-ticket.md). Compare cold Launch to steering and the first hard turn. For Adventure take the same test through [Helios](plans/first-hour/briefs/fh2-launch-berth.md), then save and Continue. Keep the opening movie moving.
2. **Make the first throw worth learning.** The six Foundry rocks now fill their intended diameter, with warm edges against a cooler floor. Keep the rocks, player bow and incoming Wasps readable together through the reveal and first turn. [Give the lesson the room](plans/first-hour/briefs/fh2-firstread-sightline.md), then test an off-centre Wasp hit through a second body. One loud, legible carom beats a new screen explaining six powers.
3. **Earn the next layer of spectacle.** During the first crowded wave, [classify once](plans/first-hour/briefs/fh2-rush-split.md) and [resolve the pile-up once](plans/first-hour/briefs/fh2-rush-deaths.md). Use the freed time for the pilot's rescues, enemy escape tells and the broken hull that keeps turning. Keep the first Adventure power's throw identical to the Swarm one. Its consequences make it different.

### Second pass · What the game showed us

The first actual opponent was a loading screen at 6%. The worker reached Three through the rope HUD. It never drew that HUD. [Take the presentation factories out](plans/first-hour/briefs/fh2-rush-adapters.md). The next obstruction was in the route test itself. It waited for combat while the ship selection card was still asking for a click. Keep the card. Its ship and the red-hot room behind it are a much better invitation than the paragraph explaining the right mouse button. [Show grab and release](plans/first-hour/briefs/fh2-firstread-card.md) and let the first room teach orbit.

The owner reports **three to five minutes to load**. Two local Adventure launches reached flight in 66 and 72 seconds after Launch. Even then the world ran at roughly half to seven-tenths speed. [Cut the actual wait](plans/first-hour/briefs/fh2-departure-actors.md) and [give the pilot a clear berth](plans/first-hour/briefs/fh2-launch-berth.md). A theft warning before the first input in one run undercuts the best joke in the premise. Let the player decide how long parole lasts.

The Foundry stills read as a lovely little machine between two very large boxes. Give the boxes a [load direction and a bite](plans/first-hour/briefs/fh2-backbeat-crane.md). Three pink silhouettes on one bearing are a good bowling shot and a poor cast of characters. The pack already has three attacks. Spend the next animation budget showing what each pilot is about to get wrong.

* [Wasps](plans/first-hour/briefs/fh2-flightline-comb.md) leave holes in their line. Slip into one, turn and grab the last ship by its hot end. The wing sounds like fabric tearing.
* [Darts](plans/first-hour/briefs/fh2-flightline-fuse.md) make a promise they cannot take back. Walk one into a wall, or catch it with one click left on the fuse. The last click goes wherever you throw it.
* [Zealots](plans/first-hour/briefs/fh2-flightline-cantor.md) protect one side beautifully. Steal the one holding the formation together. Its note cuts out and two ships peel away. Now you own the middle.

Each of these moves comes from the same flight record, tell and motor the crowd already uses. If a behaviour needs every ship to search the room again, redesign it. The [sensor pass](plans/first-hour/briefs/fh2-rush-sensor.md) shares candidates while keeping individual perception. A singer and a guard have different responsibilities even if they wear the same paint.

## First hour at the controls

First pay for what the pilot feels on every sortie. Startup, simulation, streaming, the three starters, the first chase, saving and getting back into the same fight take precedence over later unlocks. Use the [fleet check](plans/first-hour/briefs/fh2-helm-fleet.md) for common regressions. Spend individual tuning time on Hitch, Wasp, Mule and the yellow delta seen in Swarm, Hornet.

A powered [turn](plans/first-hour/briefs/fh2-helm-turn.md) should inscribe a curve in the vapour behind the bells. Cut thrust and the pilot can rotate to fire back down that line. Read the load in the [bank](plans/first-hour/briefs/fh2-helm-bank.md), the mass in the recovery and the aim in the [actual sockets](plans/first-hour/briefs/fh2-helm-airframes.md). Try the turn between the Foundry benches. A late turn can become a [shortcut through a failing repair](plans/first-hour/briefs/fh2-helm-breach.md). Leave half the bench in the pursuer’s path.

## What to keep, what to rebuild

Keep the two modes, the authored ships, the fixed step, the event bus, the recoil and tow verbs, the hand of three, the existing pilot economy and the eight campaign beats. Rebuild the places where the game assembles the same answer twice. Start each replacement at its producer, move all ordinary callers, then retire the old loop. Use the [performance plan](plans/first-hour/PERFORMANCE-PLAN.md) for budgets and tradeoffs.

| Boundary | Replacement and retirement | First moment that needs it |
|---|---|---|
| Boot and travel | [Prepare the actual destination](plans/first-hour/briefs/fh2-departure-partition.md). One session owns the world generation, resources and first usable frame. [Ready actors](plans/first-hour/briefs/fh2-departure-actors.md) cannot depend on the first frame they block. Publish one immutable result. Replace subsequent scene scans with [changed resources](plans/first-hour/briefs/fh2-departure-ticket.md). | New Adventure, Continue with a custom ship, Retry, or a U-turn through the same gate |
| Content build | [Bake stable room geometry](plans/first-hour/briefs/fh2-departure-release.md) and deduplicate shader variants by pass at build time. Driver-specific linking still belongs to the live context. Keep machinery, break points, sockets, collision and independent lights addressable. | First encounter with a busy berth, first lit explosion, or a press starting to move |
| Simulation | The fixed step owns contacts, flight and resource settlement. Keep stable identities for things the pilot can interact with. Replace the rest of the object-per-projectile update path with dense rows and ordered hit records. Give stationary geometry its own persistent index. | A volley crosses a mining operation while a ship is attached to a cable |
| AI | [Classify once](plans/first-hour/briefs/fh2-rush-split.md). Run a shared query per occupied neighbourhood. Each pilot still interprets its own view. Move individual enemies off the tactical stack only after their attack, tell, interruption and recovery are expressed in the cheaper motor. | A formation splits around a freighter and one member becomes a thrown object |
| Destruction | Share the solved impulse, local contact and identity across hull, severed part, effects, camera and sound. Keep a continuous angular pose. Only consequential pieces enter collision. Cosmetic fragments use instance buffers and expire off the simulation clock. | A glancing shot turns an enemy end over end, the enemy hits a second ship and the surviving engine still has resale value |
| Rewards and persistence | A single outcome identifies the victim life, responsible pilot and cargo. Resolve once, present many ways. Persist skills on the pilot, installed hardware on its hull and a Swarm draft on its run. [The launch snapshot](plans/first-hour/briefs/fh2-carry-fitted.md) keeps the traits already in flight. | Pull a rig off an old ship and see exactly which trick remains on the new one |
| Interface | Let bound actions supply prompts, one owner decide input focus and the current objective provide its next physical action. The pause menu, controller, touch and keyboard must work after a failed start, a death, an intermission and a resume. | The first level-up interrupts a fight while the player is still holding fire |

### One round I would change after watching it

In the captured first round a Wasp was barely wider than a reticle tick against the lit floor. The clearest marks were the coil, the map and the painted arrow. Then one kill earned a score, two messages and a marker. The most useful information was the empty lane the ship had just left. Bias local floor contrast under the flight path, give the enemy engine its two-prong flare and collapse routine kill messages into the existing tally. Save the spoken reaction for a reversal, a catch or a first combination. Leave the target silhouette, rope line and exit direction clear while the rest of the scene goes loud.

The original deal showed +1 Shot, Wide Bore and Cue Sight. The [revised first deal](plans/first-hour/briefs/fh2-deal-fork.md) offers fire, force and handling. Give all three the same setup in the next formation. Two pursuers slip past a loose load, then bank alongside a press. Twin bolts can tag both ships. Knockback can shove the lead ship sideways into its wingmate. A pilot who chose reach can snag the load from outside the turn and swing it through both. Leave a clean flight path through the middle. [The next deal](plans/first-hour/briefs/fh2-deal-reply.md) should give the pilot another use for the trick they just pulled.

### The two-minute design argument

The best trailer shot starts wide enough to see the mistake. A smuggler tows a sealed pod into a trap. A guard ship gets between the pod and the winch. Instead of cutting to an explosion, follow the smuggler as they cut the rope, catch the guard and feed it to the press. Keep the pod sliding across the bottom of frame. The punchline is the pilot leaving the wreck and diving after the wage. **The cargo was moving the whole time.** If the simulation pauses the pod, deletes the guard at zero hull, hides its trajectory in sparks or sends the camera after the wrong thing, fix that before producing a trailer.

Design for three readings of that moment. A spectator sees cause and consequence without HUD text. A first-time pilot sees where to put the rope. An expert sees that the same return stroke works with a mine, a loose counterweight or two pirates tied together. Use the actual identity of what was moved to settle credit. A named combination can celebrate an event. It must never be a hidden requirement for producing it.

## The long game already inside Campaign 47-A

Keep the eight beats in [journeyActs](src/data/journeyActs.js), their [physical jobs](src/story/campaign47a/embodiedMissions.js), the existing three branches and the [five endings](src/story/endings/endingDefs.js). Give each act a physical question. The following are design decisions for the build, not claims about completed content.

1. **First Shift · How heavy is this thing?** [Release](plans/first-hour/briefs/fh2-release-docket.md). Keep the chosen starter and working-class opening. Put the release slip where the pilot is already looking. Kessler knows the weight before the sample is on the scale. A filament recovered from a dead hull reacts to tension. The player earns money before being asked to care about the mystery.
2. **The Cinder Board · What can I feel through the cable?** [Bond](plans/first-hour/briefs/fh2-bond-knot.md). The organism is one fungus with local forms. It grows on dead material. The salvaged piece travels with the ship. A precursor device lets the pilot feel several moving bodies as one handful. A real Wide Mind step, then strength, survive refit and Continue. A capped build receives the normal equivalent settlement. Keep observation separate from contamination. A pilot can spare Elroy without forfeiting power.
3. **Three Doors, One Administrator · Who owns the load?** [Doors](plans/first-hour/briefs/fh2-doors-price.md). The freight line, customs weir and homestead frame all bear the same mark as the release papers. Discover it by stealing, weighing or building. Put the resulting specialization to work at an owned site. A labourer learns the turn, an owner chooses the lane, an outlaw knows where to cut it.
4. **The Deep Reach · What would you throw to get free?** [Deep](plans/first-hour/briefs/fh2-deep-return.md). Return a useful piece from the pilot's actual history. Give the same gravitational opening three valid meanings. Park or swing a dead frigate through the blockade, cut or batter the tower, tow or sling the evidence core. The last thrust belongs to the player. Then let the machinery wind down. The desk has their callsign on file six weeks before release.
5. **After the choice.** [After](plans/first-hour/briefs/fh2-after-shift.md). The uniform, Quiet work, the wormhole, the continuing ledger and the next courier each get one specific callback. Preserve the existing consequences and save rules. No compulsory reset to see the other door.

### A yard is an arena you designed yourself

Mine a channel, leave the structural rib, put the radiator where the rock can take the heat and choose which approach a shuttle uses. The same rib can shield a receiver or foul a long sling. Let a raider choose a real outbound load. The player can cut the load free to save it, use it as bait, or accept the loss and collect the raider's engine. A failed defence must leave a physical next job and a way to earn it. No invisible demolition while the pilot is elsewhere.

### Style and restraint

Helios paints out graffiti except under the service lip. Foundry crews stencil a safety rule and cross out the last word. The little ghost on the Hitch is personal. The X-eyed face belongs to the crews. Kiln says one dangerous thing and lets the machine finish the sentence. A dead ship gives its name away through the paint on the piece still rolling. No fake lens dirt, occult signs, screen shake on every hit, full-screen praise or compulsory social feed. The only thing that should look supernatural is how well the pilot can move a room.

Earlier design drafts are available from Git at `6c218c0453a:build_map.md`.
