# SpaceFace build map

**I went to prison for moving things I shouldn't. They gave me a ship that can move anything.**

What else could you do with the thing trying to kill you? In Swarm you might steal its shield, drag its burning engine through the pack or add its hull to your wrecking ball. In Adventure you might need to deliver that engine intact. [The owner's direction](design/overhaul/00_RULINGS.md#current-direction--31-december-2026) leaves the tricks open.

<a id="1-where-to-start"></a>
## Which plan to use

**Start on local master.** Since 1 January 2027 the owner's first play priority is the new opening of Adventure, the prison break. Swarm's first five minutes come next. Follow the [next moves](#swarm-fight) for the fight itself. Claude leads the [performance work](plans/first-hour/CLAUDE_PERFORMANCE_BUILD.md). Use [working together](AGENTS.md#working-together) and the [fast loop](docs/AGENT_FAST_LOOP.md#land-a-change) for delivery.

### Work in progress

| Change | Start here |
|---|---|
| **The prison break: the first twenty minutes of Adventure**, and the alien in the player's hand, which is the swarm at the pointer for the rest of the game | Claude directs, Astra builds. Rooms in `src/features/tare/`, the creature in `src/render/opening/`. Open it in Dev with `?opening=tare`. When it is on, the old first shift goes. |
| **The Last Train, stages 1 to 4, as the ordinary start of Swarm** | Astra, directed by Claude. The [train brief](plans/first-hour/briefs/dir.last-train.md). Rounds 5 and on stay with the Swarm fight. |
| Foundation: anything a player meets in the first hour, in either mode, being reliable, fast and readable in code | Claude leads since 29 December 2026 and works on local master. Blood, the battle engine, is in master: extend it there, not on `blood-core`. Its rules are in the [Blood handoff](plans/first-hour/BLOOD_FOUNDATION.md). |
| [Whole-game waste review](plans/first-hour/WASTE-REVIEW.md) | **Opus or Astra** with the performance lead. Start at `DIRECT-WASTE-BASE` in the `whole-game-waste-review` group. Resume from the [coverage ledger](plans/first-hour/WASTE-REVIEW.md#coverage-ledger). Check all twelve branches across both modes before deciding to move on. |
| Swarm controls, combat and builds | Codex owns the feel and integration. Share one fight across the [next moves](#swarm-fight). The [flight campaign](plans/first-hour/CODEX_FLIGHT.md) is a regression reference. |
| The nanobot swarm at the pointer, and every power (Pull, Shove, Pin, Bomb, Plow, Gyre Snare, Cloak, Telekinesis) with its pictures and the Rope's reach | Claude leads a redesign since 31 December 2026, after the owner said the powers feel like random cheat codes and the swarm is still just a pointer. In chase view too, the pointer is the friend. The [director board](#director-board) describes the catch. Keep new power behaviour and upgrades with the companion lead. The working draft is local to that lead. |
| Review of every open plan, 1 January 2027 | Claude. Rows are being cut, merged and given their `craft`. Fill [`craft`](plans/first-hour/foundation/BUILD-RULES.md) on any new row. |
| General engineering and decisions spanning systems | Claude Code with Opus 5.6 at high effort can trace a move across systems, implement it and critique the result. Give it the player outcome and clear ownership. Codex keeps the overall direction, compares the alternatives and checks integration. |
| Mechanical work alongside each change | Muse with Ember 1.1 can find callers, check a table or assemble a small test fixture. Keep 3D, frontend, visual decisions and gameplay judgment with the main builders. |
| Persistent Adventure, mission continuity, economy and saves | [World assignment](plans/first-hour/ADVENTURE_WORLD.md). Share a fixture with the battle code when a reward, identity or save crosses that boundary. |
| Replay references | Gameplay parity compares with December 27 recordings made before Blood and later declared changes. Only the owner approves new ones. |

These assignments describe who is working where. An older brief may explain a choice worth revisiting. If two lists describe the same problem, one good fix can serve both.

| When you need… | Use… |
|---|---|
| How to improve the moving picture across both modes | [Visual direction and game feel](#visual-direction-and-game-feel) brings camera, placement, physical reactions, materials, light, effects, propulsion and HUD together on five repeatable moves. |
| How flight should look and feel | [Flight art direction](design/bible/areas/art-direction.md) and [effects](design/bible/areas/vfx.md). The pilot flies alone in chase. Overhead, the mouse gives the swarm its own aim. Carry that distinction, the weight of the hardware and the colour of each force into new levels. Use [hull silhouettes](design/bible/areas/art-direction.md#the-silhouette-is-a-promise) for the first choice of ship and gun and [derelict lighting](design/overhaul/07_LOOK_AND_LIGHT.md#derelict-lighting-in-flight) for wrecks. The December 26 direction supersedes older blanket bans on rings and cool light. |
| The owner's intent or a decision that changed | The current request and the latest applicable [ruling](design/overhaul/00_RULINGS.md). [The game in the owner's words](design/overhaul/01_THE_GAME.md) gives the larger idea. [AGENTS.md](AGENTS.md) covers working in this checkout. |
| What to build next | [Work in progress](#work-in-progress), then [production boards](#production-boards) and the [product backlog](plans/first-hour/fh2-jobs.json). Change the affected row when a decision changes. A paragraph in an old brief never creates work on its own. |
| How it should play | The [fight sheet](plans/first-hour/briefs/dir.hit-game.md) gives a first fight to compare against. The [bible](design/bible/README.md) explains the choices behind it. Try the [area index](#the-whole-game-area-by-area). Even a number already in the game can be a guess. |
| How to build it | [Foundation](plans/first-hour/foundation/FOUNDATION.md) for engineering outcomes, [module map](docs/MODULE_MAP.md) for current owners and [recipes](docs/BUILD_RECIPES.md) for the ordinary path into the game. Check the live producer when a dated status line disagrees with code. |
| Where the rest of the launch game lives | **[World design · PR #1368](https://github.com/coldshalamov/SpaceFace/pull/1368)** holds the sector plans, room variations, routes, encounters, model lists and visual references. Keep iterating there. Foundation workers can skip the PR. |

A missing capability comes back here as **one reusable change with a first-room or first-sector example**. For instance, carry the tow under one Helios beam. The destination that eventually needs a winding descent, its models and its missions stay with the world designers. Everything is intended for the same game at launch.

## Production boards

<a id="swarm-fight"></a>
### Swarm, the next moves

**The first fight should make someone want to try the same room again, on purpose, a different way.** One pilot shoots a hole in the formation, one uses a burning load to draw a line through it, one cuts loose and goes through first. If holding fire down one lane beats all three, the room is the first thing to change. The independent blue sight is part of the bargain.

Start with ordinary Swarm on a fresh profile. It sends full ships. **Big swarm** is an option in Settings. It sends many ordinary fighters as lightweight rows in Blood. The [route guide](plans/first-hour/BLOOD_FOUNDATION.md#which-fight) explains the exceptions. Try the same move on both. A ship can change from a row into a physical load and then wreckage. Keep the player's aim, the body's momentum and the right pilot's kill credit through those changes.

| Priority | Decision the pilot can make | What would change our minds |
|---|---|---|
| 1. Break the firing lane | Read the flare, turn on the rear pack, or swing a load across the court. | The [stock Hornet](plans/first-hour/briefs/dir.rounds-foundry.md#compare-the-same-pilot) got through the first wave holding one line. In the second, turning saved 255 damage. Can a pilot see the turn coming? Compare `hold`, `aim`, `delay` and `rope` on one build. Then check `approach` for a lost pack and `big-recover` for time to react. Start with `node scripts/ci/look.mjs pilots`. |
| 2. Launch either end | F catches the marked body. Swing or tow, cut to send it along its path, or use the swing to launch the ship. A boosted bow can break a light line from a standing start. | Compare a [real release and a miss](test/first-foundry-throws.test.mjs). A flung crate earns the same sound and directional sparks as a rock. A quiet drop stays quiet. Check a gap, a heavy, a wall bank and a working crusher. Steering and pointer aim stay independent. |
| 3. Make the next idea obvious | Start with the crate and [Crucible](test/first-crucible-flight.test.mjs) in view. Keep firing, tow a burning wake, or stop at the crack and throw. Hitch gets there in two pulse hits. Round two brings a [Shield Bell](test/shield-bell-tow.test.mjs). In three, sweep the [Gravity Core](test/gravity-haul.test.mjs) through fallen ships or Big Swarm fragments and bowl the load back. | The loose pot should look dangerous after the cut. Boost twice on the same line. Reel in on the second attempt. If a new pilot cannot tell why only the short tow cost shield, fix the leak, line or timing. Look for the Bell's two wings meeting around the pilot and the growing core without losing the gun sight. |
| 4. Make the next volley count | Fire +1 Shot through a second hull with Pierce. In Swarm keep the hand across waves, then bank the money and clear the hand. In Adventure the first and third paid kills lend Shot and Pierce, respectively, for 90 seconds each. Each repeats every five kills. | [Count the bolts and the hits](test/adventure-salvo-pair.test.mjs). Lose Shot first. See Pierce continue alone. Rigs share the caps. A beam cannot promise extra bolts. A [fixed fan](test/armory-fan-geometry.test.mjs) keeps its arc and rewards getting close. |
| 5. Give the other view a job | At Helios [Freight Lift Apron](test/flight-passage-chart.test.mjs), take the gold flank or bring a tow through the blue gate for full boost. Dive under the same beam in Chase to [shoot the fuel latch](test/flight-passage-lift.test.mjs) and steal the pod. | Match the same shot from above and below. The steel has to stop both a shot and a climb. Keep steering under cover, change your mind or come up with the live pod. Let someone find the latch from its light before building another underdeck. |

The [first-fight sheet](plans/first-hour/briefs/dir.hit-game.md#the-short-list) maps these bets to existing assignments. Use a matched simulation for the rule and an occasional shared play session for what it feels like. The owner's [first swing decision](plans/first-hour/briefs/dir.hit-game.md#1-five-milestones) still matters for the extra haul seats, income and boss feeding. The useful question for any addition is what a player could now do with an ordinary object.

<a id="directors-order--20-december-2026"></a>
<a id="directors-order--21-december-2026"></a>
### What to build next

**Follow one decision through its consequences.** Can a newcomer see a chance, try it, understand the result and get another attempt quickly? The strongest evidence so far is a physical handoff. A Raider dies and stays a weapon. A boss fires and gives the pilot a shell. Its jaw survives into the next room. The [fight records](plans/first-hour/briefs/dir.hit-game.md#two-harder-fights) also show where the action stalls.

| Current cut | What would earn the work |
|---|---|
| Get in and act | Use the same device from the title through movement, aiming, upgrades, death and retry. A fresh press reaches its destination once. A held confirm never buys, launches or retries twice. |
| Keep the fight moving | Compare a flank, Shove and a missed throw around real steel. Count time with neither side able to act, shots lost to the same obstacle and hull at the next useful decision. Preserve the player's chosen line of fire. |
| Make danger readable | Compare the nearest threat with the first one due to arrive. Give warning only while a response can change the outcome. Check muted play and captions too. |
| Make the result worth keeping | Carry one wreck, one upgrade and one payment across the boundary that can lose it. Try the next wave, retry, dock, save and Continue as applicable. |

The [coverage table](plans/first-hour/foundation/FOUNDATION.md#coverage-across-the-game) connects the rest of the game to those questions. Use the existing jobs for ownership. Hold extra intake rules, automatic attraction and endless replacement enemies until the ordinary return actually needs them. The new-player comparison can use the current Maw. A ship description can use its existing hull data without waiting for a new pricing system.

Start with the first swing. Fix a failed launch, lost input, broken save or blocked return wherever it occurs. Keep Adventure opening and loading while Swarm gets the first play decision. Independent engine work that helps either route can proceed alongside it.

| Order | What the player gets | The decision that matters |
|---|---|---|
| **1–9 · First swing** | An ordinary local launch, the close Foundry, a crate, a formation, a growing haul and one glorious release. Rounds 1–3. | The owner flies it. Can you feel the load, risk another turn and pick a better shot next time? Keep work that depends on that answer behind `DIRECT-OWNER-FLIES-THE-HAUL`. |
| **10–19 · First run** | Someone new can fight, miss, use a power, try another build, read the Iron Maw and get back in after losing. Rounds 1–5. | Let fresh players act unaided. Watch where they form a plan, lose it and recover. Use `DIRECT-FIRST-STRANGERS` to decide what needs changing. |
| **20–39 · A second evening** | Take the Foundry through ten rounds. A card changes a move, a wager tempts you, a boss tests a skill and the sentence remembers what you did. You can leave with a share or stay. | Try a different line through the same room. If the safest move solves everything, give the formation a new weakness or change what is at stake. |
| **40–89 · Shared systems and first shift** | After the first-run playtest, carry the same verbs to Helios. One honest job, a contested load, free climb, a dock, a useful purchase, a save and a return. Extend to the first working claim. | Does a choice in the field change what you own, what somebody does or where you can go on the next departure? Keep the world small enough to finish that chain. |
| **Remaining foundation upkeep** | Reliability, speed, access and maintainability across the same routes. | Pull a real blocker forward. Leave speculative cleanup behind the player-facing work. Selling and separate editions are parked. |

Priorities order work, dependencies express what must exist first. A picker can offer independent foundation work beyond the first swing when first choices are busy. Keep the haul's contact, capture, release and carry-over changes in sequence. A play decision belongs to the person who played. A green test or a vote cannot supply it.

### Give a worker one useful outcome

From the repo root, preview work without taking a claim.

```sh
node scripts/fleet/fnd-next.mjs 8
node scripts/fleet/fnd-next.mjs 12 --board=inference
node plans/first-hour/fh2-status.mjs --find=rope
node scripts/fleet/fnd-packet.mjs SIM-HAUL-LET-GO --dry-run
```

The number counts this batch's picks. A pick is a suggestion. Check `dirty`, `shared` and `blood-core` notes before assigning a writer. The Blood note compares declared paths with committed source changes on the branch. Check shared event and save contracts even when filenames differ. Give any overlap to one owner and advance independent work. Add `--explain` for exclusions. A named `--only` can bypass an unfinished prerequisite.

- **INFERENCE** is the small-work view of the same list. Use it to apply settled wording, fill specified data or make another bounded edit with an obvious check. The older `ember` view also contains specialist work. A short diff can still change a save, a replay or how the game feels.
- **Engine, design, UI, art and sound** take changes requiring judgement or integration. Work through the path a player actually uses. Keep the producer, its ordinary callers and the focused check together.
- Use [fnd-add](scripts/fleet/fnd-add.mjs) and [fnd-edit](scripts/fleet/fnd-edit.mjs) for the work list. Reuse an existing job first. Keep retired work findable. `scope: later`, sales at 97 and individual holds at 100+ stay out of automatic work. 99 can still be engine upkeep.
- Land each checked change locally. Share costly checks across the affected routes. One verifier handles any necessary boot, replay comparison or play judgement. Give them the move to try and the failure to watch for.

### Director board

**Director handoff.** Start with `node scripts/ci/integration.mjs --status`, `node scripts/ci/look.mjs overview --refresh` and `node scripts/ci/measure.mjs pending`. Distinguish local HEAD, the published build and the revision of each picture or result. Reuse the nearest evidence for orientation. For acceptance, match the affected code, route and settings. Put a recurring gap in [shared evidence](docs/GAME_EVIDENCE.md).

Choose one decision from the table. Give each builder the starting state, what to change, what must survive, a failure case and a check. Share one scenario across art, sound, gameplay and performance. A director follows each failure through reproduction, repair and recheck, including failures found outside the chosen row. If someone else holds the file, coordinate the fix. Carry the owner, failing revision, next action and proof link on the existing row until verified. If nobody takes it, the director owns it.

| Decision to protect | Build together | Try to break it |
|---|---|---|
| Shoot, swing or make a gap | [First fight](plans/first-hour/briefs/dir.hit-game.md), [Last Train](plans/first-hour/briefs/dir.last-train.md) and the [room comparisons](plans/first-hour/briefs/dir.rounds-foundry.md) share the same pilot. Start with one offered crate. Let the train headlamp be a promise in the distance. | Miss the crate, spend the explosive, lose the tow. Can I recover without waiting for a prompt? If the gun always wins, change the room before reducing gun damage. |
| Catch, steer or release | The blue eye tracks aim immediately. On catch, the rest of the friend can dive to the actual socket and pull taut. The sim owns the catch. Let strain build in the line, release in the torn metal and impact in the target. | Whip the pointer past a second target, cut early, pause, resume. No late retarget, false hit, stolen input or flash masking the next shot. Keep the current powers until their open decisions are settled. |
| Cash out or risk another ship | Let the same throw drive Scrap, card choices, replay and the Run Over object. Show the decisive wreck and the way it died before the totals. Give retry immediate focus. | Compare a snap, a miss and a paid hit. Replay and reloading never mint Scrap. A small throw should still be useful for survival. |
| Deliver, keep or betray | In Helios, turn in 47-A before pitching more work. A dock voice can recognise a returned pod. Let the next offer or a changed berth show who remembers. A quiet working port makes the breakers feel dangerous. | Decline, cross a gate, save and return. Check the same cargo, witness, credit and line of work. Losing a load must leave a way back into business. |
| Spend the metal or build with it | Show the shortfall on the actual part. Follow one unit from yard through the machine to a fitted change the pilot can feel. Use the same bill at Works and in the upgrade screen. | Cancel and reopen on pad and handheld. No lost focus, double spend or surprise reservation. Map Back returns to the same place and selection. |
| Know what just moved | Use the [five visual comparisons](#visual-direction-and-game-feel) for the [waste review](plans/first-hour/WASTE-REVIEW.md). Faction silhouette first, a restrained moving highlight second. Let a threat interrupt decoration and music. | At normal speed over the busiest ground, distinguish hostile, helper, pickup and inert wreck. Repeat in Big swarm. Reject a faster frame that loses a tell or changes the fight. |

At handoff, read outstanding measurements again. Follow the [measurement loop](docs/AGENT_FAST_LOOP.md#parallel-measurements) through a kept or rejected result. Check disk and `git worktree list` before big jobs and on exit. Respect the shared lock and memory limits. Use [housekeeping](AGENTS.md#working-together) for your scratch and verified clean temporary trees. Find the owner of unfamiliar or dirty trees and preserve unique work. Report the actual playable route, remaining failures and who will close them.


Try `node scripts/fleet/fnd-next.mjs 12 --board=director` for decisions that need taste, a whole run or a person playing. Before splitting a problem into jobs, what assumption is costing the player the most? What would you build from scratch today? Sometimes one change to the room, an object or a shared system makes several jobs unnecessary. The affected area and job can carry the decision. New sectors are reviewed on the world branch.

## The scene worth showing

A Wasp crosses the furnace light. You swing the crate too early. It misses the Wasp, catches the wreck of its wingman and pulls the tug sideways. Now there's weight on the line. You could release straight through the gap. One more turn might pull in the whole pack. The room is closing. You go for it.

The best part is the instant you decide to be greedy. The payoff is seeing the pack part along **your** line. The game has to be enjoyable when you miss that shot, too.

| Build through the ordinary game | What makes it worth doing again | Fix this before adding content |
|---|---|---|
| **Take control.** Launch into [the opening](design/bible/areas/opening.md). Find the tug, the crate, the approach and a way out. | The first move is yours. A cautious pilot can read the approach. A confident one can fire or Rope immediately. | An unseen hit, a rival grab, a scripted victory or a lethal chain at spawn. Change the path, contrast or warning. A faster first explosion earns nothing. |
| **Feel the weight.** [Catch, swing, gather and release](design/bible/areas/rope-and-haul.md) through a single formation. | A new piece changes the turn you were already making. The rope tightens, the engines load up and the mass follows its own arc. You can feel when another lap is risky. | More damage cannot rescue an invisible load, an unearned catch or a release that trails the hand. Check the actual path in both directions. |
| **Make the gap useful.** [Let the crowd part](design/bible/areas/enemies.md), carry a bad throw through recovery, then line up a second try. | Fly through, keep building or break away. The pilot who keeps swinging because they saw a better shot is doing something right. | A respawn seals the only exit. A second attack hides the first. You can already have too many enemies with two ships. |
| **Earn a reason to stay.** [Deal a card](design/bible/areas/cards.md), let the next target show what it changed, lose a run and [try again](design/bible/areas/death-and-failure.md). | I know what got me. I have an idea for next time. One input takes me back to the controls. | A damage percentage is the only visible change. The recap takes longer than the lesson. A failed load or a menu eats the retry. |
| **Make the same skill pay rent.** In [Helios](design/bible/areas/world.md), couple a real load, choose whether to intervene, recover it, dock, spend the proceeds and reload. | The same object, owner, damage and price make sense after a missed grab or a detour. Someone was working here before you arrived. | The job succeeds in a menu, a handoff duplicates the load, an unannounced view switch steals steering or a save forgets the consequence. |

Read the [experience](design/bible/experience.md) for the intended sequence. Its time marks help find a moment in a recording. Nobody earns a better opening by increasing the spawn rate.

### How crowded should it get?

Start with a decision from the pilot's seat. Count what competes for that decision. A dozen ships moving as a wing can ask one question. Two independently timed attacks, a grab prompt and a closing gate can already be too much.

| Situation | Start the comparison here | Change one thing if it fails |
|---|---|---|
| Foundry entry | One 10 t crate. Three Wasps fly in. The other seven come as a separate rush. Give the first swing and the exit their own space. | Try a cautious turn, immediate fire and an early release. If the approach can kill a learner before their first informed response, move the approach or separate the tells. Preserve the crowd for the payoff. |
| Mid-fight | One readable threat commits across a load. The next attack can exploit the recovery. Let the pilot see their last shot land. | Hold the roster fixed and change the angle or stagger. If a safe orbit wins for free, let the next wing cut that orbit. Leave another route open. |
| First Helios berth | A working tug approaches, yields, then resumes its job. The player has one real delivery. Give passing traffic a through lane separate from the load, the winch and the exit. | Try ignoring the tug, following it and cutting across it with a long tow. If the pilot grabs scenery or reads the berth as a menu, fix cue priority, silhouettes and right of way before adding more residents. |
| Quiet crossing | Give the player a reason to look ahead or back. Let a distant work light vanish behind a beam and reappear below it. | Cut empty distance when there is nothing to predict or reconsider. Keep silence when it lets the player notice a route, an absence or the weight behind them. |

Measure clearance with the actual hull and swept load in both turn directions. Compare time from **first readable warning** to contact against the time to notice, choose and execute an escape at the actual approach speed. Check the slow starter, a fast approach and a bad angle. A pilot needs room for a mistake. A count of actors, distance in world units or elapsed time to first action cannot establish that.

For a disputed change, try the same approach with one variable changed. Watch the ordinary opening once without coaching. After the move ask what the pilot thought would happen, why it went that way and what they'd try next. If they describe a different cause from the one the game used, fix the cue or the rule. Keep the version that lets players invent a second move. Check performance separately with the same fight on screen.

## Visual direction and game feel

**Make thirty seconds of ordinary flight worth showing someone.** Watch the tug cross a patch of hot grating, load the winch and send a wreck through a working machine. The moving light, change of direction, sound and damage should tell the same story. The best part is seeing another use for the wreck before it stops moving.

Use the [visual build plan](plans/first-hour/briefs/dir.visual-game-feel.md) for the comparisons, existing jobs and checks. The [art and play ideas](plans/first-hour/briefs/dir.visual-ideas.md) give the builder alternatives to try or beat. Work from established saves, ordinary routes and fights already in progress. The beginning sequence belongs to its own builder.

| Where to try it | Decision to carry across the game | What to compare |
|---|---|---|
| [Depart Helios](plans/first-hour/briefs/dir.visual-game-feel.md#helios) | Keep the split ring and sun. Put a working shift between the pilot and the skyline, then let the pilot leave it behind. | Same bank and boost with a crossing sled, with a close stationary reference and with neither. Can I feel speed and tell where the port ends? |
| [Fly a working installation](plans/first-hour/briefs/dir.visual-game-feel.md#industry) | Turn the best face of the machine toward the actual approach. Let the light travel with the part doing work. | Take the Freight Lift high, low and backwards. See the latch, the steel that stops the wrong shot and the missing pod on the return. Check another yard. |
| [Enter a wreck in chase](plans/first-hour/briefs/dir.visual-game-feel.md#wreck) | Let the headlights find a reason to turn. Give the light a source, something to interrupt it and a surface worth revealing. | Sweep a dead wall and a living breach at the same angle. Check the way back out into daylight with haze off too. |
| [Swing something immense](plans/first-hour/briefs/dir.visual-game-feel.md#mass) | Let the light load follow, a peer pull both ways and the anchor turn the ship. Spend the biggest reaction at the actual contact. | Match a graze, hard strike, early cut, sever and clean miss. Keep the blue point under the hand and the next input live. |
| [Survive a crowded Foundry](plans/first-hour/briefs/dir.visual-game-feel.md#crowd) | A cold lane, hot machinery, one impending attack and a dirty trick I can still see under fire. | Same pack and release in ordinary and Big swarm. Remove duplicate flashes and captions one at a time. Keep the real warning, the victim and a visible exit. |

**Where to spend 100 hours** · [Camera and depth](plans/first-hour/briefs/dir.visual-game-feel.md#camera) 18, [placement](plans/first-hour/briefs/dir.visual-game-feel.md#placement) 18, [interaction and destruction](plans/first-hour/briefs/dir.visual-game-feel.md#physical) 17, [materials](plans/first-hour/briefs/dir.visual-game-feel.md#materials) 13, [light and mood](plans/first-hour/briefs/dir.visual-game-feel.md#light) 11, [effects to cut or rebuild](plans/first-hour/briefs/dir.visual-game-feel.md#effects) 10, [ship and drive](plans/first-hour/briefs/dir.visual-game-feel.md#ship) 6, [HUD](plans/first-hour/briefs/dir.visual-game-feel.md#hud) 4, [integrated review](plans/first-hour/briefs/dir.visual-game-feel.md#evidence) 3. Measure cost throughout.

**First 12 hours** · Compare the cameras on a loaded turn and a fast pass. Correct the worst break in the moving picture. Carry that fix through a contrasting place and a crowded fight. [Keep the stronger version](plans/first-hour/briefs/dir.visual-game-feel.md#twelve) after watching both at play size and checking frame times. Use the [100-hour allocation](plans/first-hour/briefs/dir.visual-game-feel.md#investment) to guide follow-up work, including those 12 hours.

**Give me something to mess with.** A work lamp could be a prize, a way to look round a corner or a ridiculous flail. A witness can make the same piece of freight a liability. The organism in the tug might notice something in that beam before I do. Try the [portable lamp](plans/first-hour/briefs/dir.visual-ideas.md#lamp) with existing hardware before funding a new prop. Keep the decision to take it, the aim and the consequences in the pilot's hands.

## Flight and combat decisions

**Two hands, one ship and one alien.** The left hand flies the tug. The mouse or right stick places the alien sight. On touch keep both actions reachable. The targeting computer and the swarm are bonded. The pin goes exactly where the pilot points. Motes can trail its rim. Tab sends a trace to the marked hull and draws the ring underneath. F shows the legal grab and joins it with a thin glassy line. A selection, an aim point and an attachment can be three different things. Keep the old linked preset for pilots who chose it.

**One place through two cameras.** Overhead gives a clean fighting plane, independent swarm aim and room to see the whole arc. A surface shove should stay horizontal and leave the lower route alone. Chase is for flying the ship, its guns and headlights through depth. Neutral pitch should hold the depth you picked. An overhead request starts a physical return to the shared plane when clear. Keep chase control under cover and let the pilot cancel. Respect the hull, existing tow, target and momentum. A forced tow puzzle in chase adds little. Start with a real Helios passage and the usual fighting plane in scored Swarm.

**The shot is dependable.** Hold fire at the fitted rate. No gun heat lock or random power stall. The muzzle, path through cover and hit agree. F attaches and F again lets go with a small launch. Right mouse is Telekinesis. All Swarm tools work from the start. Teach one at a time and reveal a tool early if the pilot uses it.

<a id="second-pass--what-the-game-showed-us"></a>
### Give the player something to notice and misuse

- [Wasps](plans/first-hour/briefs/fh2-flightline-comb.md) leave holes in their line. Slip into one, turn and grab the last ship by its hot end. The wing sounds like fabric tearing.
- [Darts](plans/first-hour/briefs/fh2-flightline-fuse.md) make a promise they cannot take back. Walk one into a wall, or catch it with one click left on the fuse. The last click goes wherever you throw it.
- [Zealots](plans/first-hour/briefs/fh2-flightline-cantor.md) protect one side beautifully. Steal the one holding the formation together. Its note cuts out and two ships peel away. Now you own the middle.
- **Plow** takes the near edge of a rock bed. Steer it across the formation, release a broad front, slip through the gap. A grazing pass should make a smaller opening. Use the same move to clear ore from a tow lane. A true impact needs a readable front and a hole behind it.
- **Pull, Shove, Pin, Bomb and Telekinesis** should each solve a problem the gun leaves behind. Pull a straggler into the arc, Shove the blocker into a press, Pin the guard across its own lane, send the Bomb in with the load or take a body out of a crowd and throw it back. A reflection needs an obvious surface and a readable first bounce. An expert can plan a second.
- **The first hand of cards** changes the next approach. Two pursuers bank around a loose load. A gun pick can catch both, a Rope pick can swing through them and a survival pick can buy the turn through the gap. Check what the pilot actually does differently with the same setup.

### The two-minute design argument

A smuggler tows a sealed pod into a trap. A guard slips between the pod and the winch. The pilot cuts loose, grabs the guard and feeds it to the press. Keep the pod sliding across the bottom of frame. The punch line is the pilot leaving a valuable wreck and diving after the wage. **The cargo was moving the whole time.** If a pause, a cloud of sparks or an eager camera hides that fact, fix it at the source.

### The whole game, area by area

Each link goes to the design itself. Use the row's files for the implementation. A long-term decision here describes what the foundation must support. Check the order above before building its later content.

| Working on | Go straight to |
|---|---|
| The promise and the first minute | [Pillars](design/bible/areas/pillars.md) · [Opening](design/bible/areas/opening.md) · [Camera](design/bible/areas/camera.md) · [Controls](design/bible/areas/controls.md) · [Flight](design/bible/areas/flight.md) |
| Turning a threat into a weapon | [Rope and haul](design/bible/areas/rope-and-haul.md) · [Weapons](design/bible/areas/weapons.md) · [Enemies](design/bible/areas/enemies.md) · [Bosses](design/bible/areas/bosses.md) · [Ships and rooms](design/bible/areas/ships-and-rooms.md) |
| Why the next run differs | [Rounds](design/bible/areas/rounds.md) · [Cards](design/bible/areas/cards.md) · [Difficulty](design/bible/areas/difficulty.md) · [Failure and retry](design/bible/areas/death-and-failure.md) · [Between runs](design/bible/areas/between-runs.md) |
| Making a living in Helios | [World](design/bible/areas/world.md) · [Economy and jobs](design/bible/areas/economy-and-jobs.md) · [Growth](design/bible/areas/adventure-growth.md) · [Building](design/bible/areas/building.md) · [Story](design/bible/areas/story.md) · [Content types](design/bible/areas/content-kinds.md) |
| What the pilot sees | [Art](design/bible/areas/art-direction.md) · [Pictures](design/bible/areas/pictures.md) · [Type and colour](design/bible/areas/type-and-colour.md) · [Interface](design/bible/areas/interface.md) · [Access and settings](design/bible/areas/accessibility-and-settings.md) |
| What an action feels like | [Response](design/bible/areas/juice.md) · [Effects](design/bible/areas/vfx.md) · [Sound](design/bible/areas/sound.md) · [Music](design/bible/areas/music.md) · [Voice](design/bible/areas/voice.md) |
| Returning to the same game | [Saves](design/bible/areas/saves.md) · [Platforms](design/bible/areas/platforms.md) · [Performance](design/bible/areas/performance.md) · [Production](design/bible/areas/production-and-legal.md) |
| Parked decisions | [Sharing](design/bible/areas/sharing-and-community.md) · [Store and launch](design/bible/areas/store-and-launch.md) |

## What to keep, what to rebuild

Keep the pilot's progress and the ability to run the fixed step in a worker with no renderer. Everything from
the hull design to the way a turn feels can be rebuilt. When several systems fight over one decision, give
it one owner, move the ordinary callers and remove the superseded paths. Migrate changed save shapes.

[Engine in brief](design/bible/engine-target.md) · [Target architecture](design/program/engine/TARGET.md) · [Invariants](design/program/engine/INVARIANTS.md) · [Performance plan](plans/first-hour/PERFORMANCE-PLAN.md) · [Save standard](plans/first-hour/foundation/SAVE-STANDARD.md)

| Boundary | Replacement and retirement | First moment that needs it |
|---|---|---|
| Boot and travel | [Prepare the actual destination](plans/first-hour/briefs/fh2-departure-partition.md). One session owns the world generation, resources and first usable frame. [Ready actors](plans/first-hour/briefs/fh2-departure-actors.md) cannot depend on the first frame they block. Publish one immutable result. Replace subsequent scene scans with [changed resources](plans/first-hour/briefs/fh2-departure-ticket.md). | New Adventure, Continue with a custom ship, Retry, or a U-turn through the same gate |
| Content build | [Bake stable room geometry](plans/first-hour/briefs/fh2-departure-release.md) and deduplicate shader variants by pass at build time. Driver-specific linking still belongs to the live context. Keep machinery, break points, sockets, collision and independent lights addressable. | First encounter with a busy berth, first lit explosion, or a press starting to move |
| Simulation | The fixed step owns contacts, flight and resource settlement. Keep stable identities for things the pilot can interact with. Follow the [Blood owner](plans/first-hour/BLOOD_FOUNDATION.md) for projectile rows, hits and spatial queries. Retire superseded paths once covered. | A volley crosses a mining operation while a ship is attached to a cable |
| AI | Compare the [crowd brief](plans/first-hour/briefs/fh2-rush-split.md) with the actual Blood steering and route tables before assigning work. Preserve individual attacks, tells, interruption and recovery. | A formation splits around a freighter and one member becomes a thrown object |
| Destruction | Share the solved impulse, local contact and identity across hull, severed part, effects, camera and sound. Keep a continuous angular pose. Only consequential pieces enter collision. Cosmetic fragments use instance buffers and expire off the simulation clock. | A glancing shot turns an enemy end over end, the enemy hits a second ship and the surviving engine still has resale value |
| Rewards and persistence | A single outcome identifies the victim life, responsible pilot and cargo. Resolve once, present many ways. Persist skills on the pilot, installed hardware on its hull and a Swarm draft on its run. [The launch snapshot](plans/first-hour/briefs/fh2-carry-fitted.md) keeps the traits already in flight. | Pull a rig off an old ship and see exactly which trick remains on the new one |
| Interface | Let bound actions supply prompts, one owner decide input focus and the current objective provide its next physical action. The pause menu, controller, touch and keyboard must work after a failed start, a death, an intermission and a resume. | The first level-up interrupts a fight while the player is still holding fire |

### The long game already inside Campaign 47-A

Keep the [eight beats](src/data/journeyActs.js), [physical missions](src/story/campaign47a/embodiedMissions.js), three branches and [five endings](src/story/endings/endingDefs.js) in mind when designing the save and economy. The first shift is enough to build against. Kessler knows the weight before the sample reaches the scale. The pilot notices a filament react under load. Pay the pilot before asking them to care about the mystery.

The same load can become evidence, income or bait. Preserve who owned it, what happened to it, who witnessed it and what was paid. Keep observation separate from contamination. A player can spare Elroy without forfeiting power. A claimed rock can shelter a receiver or foul a sling. After a raid the pilot needs a way to make a living again. The ending should be able to return a physical object from the player's own history.

### Style and restraint

Foundry crews stencil a safety rule and cross out the last word. Hot iron, cold steel, a tooth missing from the clock and a spray-painted grin. Helios paints out graffiti except under the service lip. Clean inspection lamps, worn yellow handles and a cable that vanishes into the dark before the beam reaches the other end. The little ghost on the Hitch is personal. The X-eyed face belongs to the crews. Keep the living sight readable against both floors.

Use the [house voice](docs/worldbuilding/vibe/vibe-CANONICAL.md), [literary references](docs/worldbuilding/review/author-packets/README.md) and [DUST tone](design/program/dust/TONE_BIBLE.md) for situations. Le Carré and Greene suggest the favour buried in a lawful inspection. McCarthy and Conrad suggest leaving enough quiet to hear a winch labour before we find out why. Leonard suggests two competent people reaching for the same piece of salvage. Let Kiln say one dangerous thing and let the machine finish the sentence. Cargo stays silent.

### Words on the glass

| Say | Avoid in player text | What it is |
|---|---|---|
| the Rope, "rope it", Rope Class | Line, Massline, Tether (except the enemy name Tether Raider) | F attaches, then lets go with a small launch |
| Pull, Shove, Pin, Bomb, Plow, Telekinesis | Well, Repulsor, Gyre | the powers |
| the haul | combo, chain, flail, core, member | the lump of dead ships on your Rope |
| LITTERING, LARCENY, PIRACY, ACT OF GOD | HANDFUL, ARMFUL, PILE-UP, LAST CALL | a haul of 3, 5, 8, 12 |
| years, your sentence | score, points (in Swarm) | what a run was worth, as in "412 YEARS" |
| the deposit | papers, entry fee | your bail money. Kiln holds it. Thirty rounds gets it back |
| round | wave | one Swarm fight |
| Scrap | funds, credits (in Swarm) | Buy during the run. Eligible earnings also count toward lasting [upgrades](src/data/swarmUpgrades.js) on settlement. |
| credits, cr | funds, Scrap (in Adventure) | Adventure's money |
| the Pit, the Foundry, Lagrange, Cryo | arena, level | Swarm and its rooms |
| Run Over | game over, results | the screen after a run |
| the Rig | hangar, loadout, fit screen | where a ship is fitted, in both doors |
| the breath | intermission | the pause after a round, where cards, bets and stamps happen |
| Wanted | heat (on screen) | what the law thinks of you. Guns never have heat |
| relic | artifact, alien module | a piece of the old technology; it changes one power |
| the lane, above, below, a deep place | the plane, Y, altitude | where traffic flies, and the places off it |
| the claim, the yard, the Works | base, homestead | the pilot's rock, what is built on it, and the screen that builds |
| Pilot Buoy | Tutorial Beacon | the first marker outside Helios |

For a retired link or the reasoning behind an inherited brief, use the [previous map](https://github.com/coldshalamov/SpaceFace/blob/57483856a42829860ba69dbdd3260cb1eb04d785/build_map.md). Its dates, counts and assignments are historical.
