# The ten moments a player tells a friend about

> **22 December 2026.** The [world pages](../../../design/overhaul/world/README.md) win over this sheet wherever they describe the same place. The Mill and the Cathedral stay. The hatch under Morrowglass is still the first way down, then [the cave at Ceres](../../../design/overhaul/world/blocks/ceres.md).

> **21 December 2026.** The numbers, words and order in [the hit game](dir.hit-game.md) win over this sheet. The first haul let go, the Maw's last mouthful and the house ball coming down belong in the ten.

**Player gets:** ten scenes, all inside the first two hours, each built so a new pilot reaches it on the ordinary route and it looks, sounds and reads like the best thing in the game.

**Files:** this brief touches no source. Its eight new jobs (group `ten-moments`) name their own files; every other moment is built by rows already on the board, with the changes listed at the bottom.

**What to check in play:** play Swarm to round 8 on a second run, then a fresh Adventure save to minute 110. Each moment below should happen without a debug flag, at about the minute given, and every "today spoils it" cell should be gone.

Minutes are door time: Swarm minutes count from the first Swarm launch (runs included), Adventure minutes from New Game. A pilot who plays both doors meets all ten inside two hours.

## The ten, in the order a new player meets them

| # | Moment | Door, minute | Built by (open rows; **new** in bold) |
|---|---|---|---|
| 1 | First enemy thrown into another enemy | Swarm 0:45 (round 1); Adventure 3 | PLAY-TEACH-BY-DOING, FX-THROW-READS, FX-HIT-WEIGHT, CONTENT-KILN-LINE-BANK, **SIM-CAROM-HERO-BEAT** |
| 2 | First swing round a heavy thing, launch off it | Swarm 1:15 (round 1-2); Adventure 0-2 | PLAY-SWING (landed), PLAY-ROPE-TELLS, PLAY-TEACH-BY-DOING, CAM-WHEEL-TO-CHASE |
| 3 | First boss's weapon in the pilot's hands | Swarm 5 (first run, round 6, after the 3:55 Iron Maw) | CONTENT-BOSS-SPOILS-FIGHT, PLAY-BOSS-ENTRANCE, FX-LAST-KILL-BEAT, CONTENT-KILN-LINE-BANK |
| 4 | Catching a missile and sending it home | Swarm 8 (round 8); Adventure 50 (heat 3 seeker pair) | SIM-SEEKERS-ANSWERED, PLAY-BREAK-ROLL, FX-VERB-SOUNDS-WHOLE, CONTENT-KILN-LINE-BANK, **FX-MISSILE-COMES-HOME** |
| 5 | Seeing the claim working from the cockpit | Adventure 34 | CONTENT-FIRST-CLAIM-HELIOS, FX-YARD-IS-A-PLACE, CONTENT-WORKS-FEED-SHIPS, FX-ROOM-SOUND-IDENTITY, CONTENT-PEOPLE-RETURN |
| 6 | First relic: the Rope becomes a live wire | Adventure 40 | CONTENT-RELIC-SPINE, CONTENT-PEOPLE-RETURN, PLAY-ROPE-TELLS, **FX-LIVE-WIRE** |
| 7 | Running from the law and hearing "Lost them." | Adventure 52 | PLAY-OUTLAW-HOUR, SIM-SEEKERS-ANSWERED, CONTENT-OUTLAW-LADDER, FX-MUSIC-ARRANGEMENT |
| 8 | Threading the Mill into the Cathedral | Adventure 58 | **SIM-THE-MILL**, **CONTENT-MILL-VAULT**, FX-SECTOR-WONDER, PLAY-OUTLAW-HOUR |
| 9 | First hull saved up for, flown out of the yard | Adventure 75 (Pelican, 12,000 cr) | CONTENT-HULL-VERBS, CONTENT-MID-SHELF, FX-LOAD-SHOWS, FX-ROOM-SOUND-IDENTITY, **PLAY-HULL-ROLLOUT** |
| 10 | Flying down through a hatch under the lane | Adventure 105 | SIM-HEIGHT-STATE, PLAY-RISE-DESCEND, SIM-HEIGHT-COMBAT, PLAY-FLY-TO-SIGHT, CONTENT-UNDERDECK-SHELL, CONTENT-UNDERDECK-JOB, FX-UNDERDECK-LOOK, CAM-WHEEL-TO-CHASE, **CONTENT-MORROWGLASS-RUMOUR**, **FX-BELOW-THE-LANE** |

## Each moment at its peak

| # | The picture at peak | The sound | The one line | What today spoils it |
|---|---|---|---|---|
| 1 | A roped Wasp leaves the Rope as a 300 ms streak, folds into a second Wasp; both hulls tumble apart, 60 ms world hold, camera still | Rope twang, then the hero wallop under a medium hull impact | Kiln, first time in a run: "That was his friend." (DIRECT-FIRST-TEN-MINUTES); later caroms: "They do your work for you." | A Rope throw still ploughing (inside 1.5 s, >= 40 wu/s) beats as ploughKill and kicks the camera, but a Shove or telekinesis throw, or a slowed Rope throw, that kills a light hull gets no hero beat (only a heavy victim earns one); the throw is hard to follow, and the kill reads as a pip and a number |
| 2 | Pilot whips round a 8,000-mass rock on a white-hot taut Rope, lets go at the top of the arc and leaves on a streak | Tension rises thin to sharp, release twang, wind-up whoosh | Lesson: "[rope] again — launch." | The cable is a thin quiet line; a perfect release has no cue of its own |
| 3 | The Iron Maw's intake, torn off the wreck, glows on the pilot's nose at the start of round 6 and drinks a whole pack | Bolt-on clank in the breath, then the intake's roar on first fire | Kiln: "Wear it. It's still warm." | The spoil is a bench pick at round 10; the Maw drops nothing; the pilot never touches it |
| 4 | A red-blinking missile turns in a Shove, its lamp goes steady cyan, and it flies back up its own smoke trail into the launcher | Inbound rising tone cuts dead, a falling two-note chirp, then the launcher's own blast | Kiln: "Return to sender." | Seekers cannot be turned; a turned round would still blink red-orange and read as a threat |
| 5 | Undocking at Helios, the pilot sees their rock lit: drill lamps on, ore pods leaving it on the conveyor | A drill grind from the rock's own position every 5 s, silent when the works starve | Dockmaster: "That's your rock lit up. Keep it that way." | The claim is a panel number; the rock looks like every other rock and makes no sound |
| 6 | The Rope's core turns white and crackles; a raider crossing the taut Rope jerks, stunned, while the pilot's Wasp shots land | A rising two-note buzz when the Rope goes live, a sharp zap per bite | KAEL: "You found one. Don't weigh it at a station." | The relic changes a stat; the Rope looks and sounds the same as before |
| 7 | Rock-field shadows, the patrol's search sweeps past, the Wanted plate dims out | The chase layer cuts on the next bar, a two-note falling bell, the bed alone for 4 bars | Quiet fixer, on radio: "Lost them." then "Come home the long way." | Helios sends three responders in 1.25 s for a first offence and nothing marks getting away |
| 8 | Six rock halves grinding round a shared orbit, sparks in five hair-thin seams, one open gap sliding past once a minute; the pilot drops through it into a lamp-lit vault | Stone-on-stone grind loud at the seams, quiet in the vault | Quiet fixer: "Cathedral's open tonight. Mind the Mill." | The Cathedral is a wreck marker on the chart; nothing at Ceres moves or can be threaded |
| 9 | The Pelican backs out of the Helios berth with its scoop open, yard lights on it, the old hull left in the berth behind | Two-tone yard horn on the first departure | Clerk: "Signed, stamped, yours. Scratch it and it's still yours." then the hull's own line | Buying a hull is a toast; the first flight out sounds like every undock |
| 10 | A white maintenance hand on Morrowglass's bow points down; the pilot sinks through the hatch, the camera eases into chase, the lane's traffic slides overhead | The open lane drops to a lowpass, metal room reverb comes up, a heavy hatch grind | Bar rumour: "Morrowglass is dead in Vesta Forge. Everyone strips her deck. Nobody looks under it." | There is no height, no hatch and no reason to go to Morrowglass before the third hour |

## Two-minute shot list (the scene worth showing, and the trailer brief)

Cut on action, sound on, no captions burned in, no HUD numbers in frame. Each shot is a real play of the moment above, the camera as the player has it.

| Time | Shot | Moment | Hold on |
|---|---|---|---|
| 0:00-0:08 | Black. The Rope's latch clack. Hard cut to the Foundry: a Wasp on the Rope | 2 | The cable going white as it pulls taut |
| 0:08-0:20 | Swing round the press, release, the Wasp folds into its wingman | 1 | The 60 ms hold on the carom; Kiln's line under it |
| 0:20-0:30 | Next attacker comes in before the cheer ends; the pilot is already roping it | 1 | The cargo keeps moving: the crate the pilot was towing slides through frame the whole time |
| 0:30-0:44 | Missile inbound, rising tone; a Shove; the lamp goes cyan; the launcher bursts | 4 | "Return to sender." |
| 0:44-0:56 | Round 6: the Maw's intake glowing on the nose, a whole pack drawn into it | 3 | "Wear it. It's still warm." |
| 0:56-1:06 | Adventure. Helios undock; the claim rock lit, pods on the conveyor | 5 | The drill grind from the rock, the dockmaster's line |
| 1:06-1:16 | The Rope goes live; a raider jerks on the wire | 6 | The white core crackling |
| 1:16-1:30 | Patrol search in a rock field; the sweep passes; the bell | 7 | "Lost them." |
| 1:30-1:44 | The Mill turning; sparks in the seams; the gap comes round; the pilot drops in | 8 | The grind going quiet inside the vault |
| 1:44-1:52 | The Pelican backing out of the yard, the horn | 9 | The old hull left in the berth |
| 1:52-2:00 | Morrowglass's white hand; the pilot sinks through the hatch; the lane slides away overhead | 10 | Cut to black on the hatch grind |

Three readings the cut must survive (build_map's design argument): a spectator sound-off understands the carom and the Mill; a first-timer sees the Rope do everything; an expert notices the cargo was moving the whole time.

## Changes to existing rows (the lead applies these)

| Row | Exact change |
|---|---|
| PLAY-ROPE-TELLS | A rated (razor) release gets a 450 ms streak instead of 300 ms and a sharper twang variant `sfx_rope_release_razor` (same voice, pitch ×1.25); feelVerbCues' razor silence stays, this is the Rope's own sound. The live-wire look is FX-LIVE-WIRE's; leave the cable core colour free for it. |
| SIM-SEEKERS-ANSWERED | Every turned missile (Shove, telekinesis or the Rope) is stamped through `stampPlayerThrow(state, missile)` (src/systems/collisionConsequences.js:164), gets `data.returned = true`, `data.ownerId = state.playerId`, and `data.targetId` = the id of the ship that fired it (keeping `data.kind` 'missile' and `turnRate` > 0, so FX-MISSILE-COMES-HOME's lamp still finds it), and the sim emits `'seeker:turned' { missileId, verb, pos }` once per missile. |
| FX-VERB-SOUNDS-WHOLE | Item 3: on `'seeker:turned'` the inbound rising tone for that missile stops at once and a falling two-note chirp plays at `pos`, caption "Missile turned". |
| CONTENT-RELIC-SPINE | `'tether:latched'` carries `liveWire: true` when the pilot owns `mod_resonant_massline_m`, and that latch also emits `'relic:liveWireArmed' { targetId }`; every stun emits `'relic:liveWireShock' { targetId, pos, ownerId }`. The white core is FX-LIVE-WIRE's, not PLAY-ROPE-TELLS's. |
| CONTENT-BOSS-SPOILS-FIGHT | Spoils start with the round-5 Iron Maw (its intake), not round 10. The spoil breaks off the wreck as a body (`spawnPayloadEntity`, src/combat/industrialBeam.js:172, `payloadType: 'boss_spoil'`); roping it (`'tether:latched'` with its id) or flying into it during the breath bolts it on; an untouched spoil flies to the pilot at the next round start. The Anvil needs a spoil: its hammer plate (a Shove that knocks back twice as far). |
| CONTENT-KILN-LINE-BANK | Add two lines: spoil bolted on "Wear it. It's still warm."; boss killed with its own weapon "Killed by its own gun. Poetry." Keep "They do your work for you." on the carom (`hero:beat` cause `caromKill`), but never on the run's first thrown Wasp kill, which says DIRECT-FIRST-TEN-MINUTES's "That was his friend." |
| PLAY-OUTLAW-HOUR | "Lost them." is said on the radio by the Quiet fixer, sentence case, followed 2.5 s later by "Come home the long way."; the sting is a two-note falling bell. Her sealed crate stays a Ceres station delivery; her delivered line is "Cathedral's open tonight. Mind the Mill." and the same moment sets `state.nav.waypoint` (the shape onboarding.js writes ~:3336) to the Mill vault cache `poi_ceres_mill_vault` at Ceres local (300, 2150), label 'The Mill'. Add CONTENT-MILL-VAULT to its dependsOn: that row creates the poi this waypoint names. |
| FX-MUSIC-ARRANGEMENT | On the escape event the chase layer cuts at the next bar and the bed plays alone for 4 bars before the sector arrangement returns. |
| FX-ROOM-SOUND-IDENTITY | Claim accent: within 700 wu of the pilot's claimed rock with a running machine, a drill-grind accent every 5 s played at the rock's position (`play(id, { position })`), silent when the works starve. On `hull:rollout { defId }` (PLAY-HULL-ROLLOUT emits it on the first undock in a newly bought hull) play a two-tone yard horn instead of the undock clunk. |
| CONTENT-PEOPLE-RETURN | First-claim dockmaster line on the first undock after the claim runs: "That's your rock lit up. Keep it that way." |
| CONTENT-HULL-VERBS | Each hull row in src/data/ships.js gets a `signatureLine` string (≤8 words, said by the hull's maker over the radio), e.g. Pelican "Mouth open. Feed her rocks.", Hitch "Short line, strong pull.", Wasp "Light. Mean. Don't look back.", Hawser "She tows what you can't." PLAY-HULL-ROLLOUT reads it. |
| FX-SECTOR-WONDER | Split the Ceres half out at priority 20: it dresses the six Mill halves SIM-THE-MILL spawns (`data.millHalf` 0-5) as cut rock with lamp-lit cut faces and a spark seam on each narrow gap, and draws each half at radius 85 (the collider radius SIM-THE-MILL sets; the ast_common_rock mesh scale of 1.16 would close the seams), and renames the player string 'Wreck Cathedral' to 'The Cathedral' (one name, the existing site at Ceres local 300, 2700 is its body). Depends on SIM-THE-MILL. |
| SIM-HEIGHT-STATE | Name the field `entity.alt` (wu, negative below the lane) and the box `entity.data.depthBoxId`; both ride the render table so the camera and audio can read them in the worker build. |
| CONTENT-UNDERDECK-SHELL | The hatch emits `'underdeck:hatchOpened' { siteId, pos }` once when it opens for the pilot. |
| DIRECT-FIRST-TEN-MINUTES | Its 0:45 Wasps-into-Wasps throws are moment 1. FX-LAST-KILL-BEAT's 0.25 s quarter-speed hold on the first thrown kill and SIM-CAROM-HERO-BEAT's 60 ms hero hold never add: while both live the slower one wins (timeEffects keeps one hold per source). Its Dart line "Return to sender." and the turned missile's are the same idea and the same line; keep one bank row keyed on both. |

## Where this disagrees with an earlier call

- 05_ADVENTURE puts the Mill, the Cathedral and Morrowglass's lower deck in hours 2-3; this moves the Mill to minute 58 (on the Quiet fixer's crate run) and the hatch to minute 105, because the packet says no moment lands after the second hour. The rest of hours 2-3 stays where it is.
- R10's hero list gains the carom, but the camera stays still for it: in a pack, five caroms in ten seconds would shake the screen; the wallop and the 60 ms hold carry it.
- Two names for one place ('Wreck Cathedral' and 'the Cathedral') become one: the Cathedral.
