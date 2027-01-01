# The hit game · one fight people want to show

The pilot cuts a loaded tow just before the front rank, goes through a fighter nose first and banks off the wall. The load is still on its way. On the next try they hold the line and turn, so the burning load reaches the pack first. Both moves take the same controls. Aiming at the gap and missing everything is possible too.

This is one fight to compare against. The [owner's direction](../../../design/overhaul/00_RULINGS.md#current-direction--31-december-2026) leaves room for other ways to use the same objects. The [build map](../../../build_map.md#which-plan-to-use) suggests priorities, the [work list](../fh2-jobs.json) points to files and checks and the [Rope decisions](../../../design/bible/areas/rope-and-haul.md) explain the starting numbers.

## What to try next · 1 January

1. **Can I read my own move?** In a recording with labels off, mark a fighter while firing past it. Tap F as it dies. The pilot gets a miss and the next ship keeps its course. Aim into space and try again. That second press may catch a neighbour. Try the same move across a [brief input interruption](../../../test/input-lifecycle.test.mjs). Watch for the pointer jumping or the guns following the line.
2. **Can I turn the room against them?** At the start press, aim a throw along the long edge. A centre on the lit corner counts. A centre just clear of the short side survives. The [boundary check](../../../test/foundry-machine-kills.test.mjs) covers both. Against a Bruiser, a [last-moment sidestep](../../../test/raider-slip-window.test.mjs) cancels its burst. Check whether the lamps and the charging ship make those choices legible at play size before adjusting damage again.
3. **Can I name what I took?** Pick a card and look away from the offer. Its name and color follow the choice. The next pick works immediately. Pause to distinguish held ranks from timed bonuses. Pick up the same gun effect in Adventure and compare its expiry. Show the pilot which gun gained the shot before adding another rank family.
4. **Is it still my ship when I come back?** Pause during boost. Try holding Shift, releasing it and toggling it. Continue while towing one of [two similar rocks](../../../test/continue-tow-line-restore.test.mjs). Dive for the Counterweight and [climb by hand](../../../test/chase-pilot-intent.test.mjs) before asking for overhead. Each is a chance for a stale command to break trust.

The checks linked here prove outcomes in the simulation. The open question is whether a new pilot sees the opportunity in time and tries it again without a prompt.

### Where the next comparison starts

After the [starting press](../../../test/foundry-machine-kills.test.mjs) took the shape of its lit bed, the [round nine Hornet](../../../test/helpers/swarmRaiderFight.mjs) on `15df71c00ad` bowled a Bruiser and cleared 32 kills in 80.6 seconds. It peaked at four bodies on the line and came home with 260 hull and 45 Scrap. At 37.6 seconds it went 9.8 seconds and 39 shots without a paid kill. At the end of that stretch the nearest surviving enemy ship was a Bruiser, 83 WU away. Look there first. Was the pilot dodging, firing into cover or waiting for a way back into the fight?

This is a new starting point. Other systems changed since the earlier Raider runs below. To judge the press alone, compare the same approach along both edges on one build. To judge the fight, compare a pilot who never turns with one who cuts across the Bruiser's lane. A faster clear can still feel worse if the pilot never had to choose.

## The short list

On 31 December the [first-hour board](../fh2-jobs.json) exposed 101 open assignments in its default view. These ten comparisons pick the parts with the most leverage across that list. Several rows share work. Track completion against the individual briefs.

| Rank and existing work | Choice worth challenging | Smallest comparison that matters |
|---|---|---|
| 1 · `review-enemy-passes` | Assume survival means the player fought well. | Hold fire at one bearing. Compare against a pilot who moves once. Change the entry arc or obstruction that feeds the lane. Keep a readable escape. |
| 2 · `first-swing-and-flight` | A good release always means throwing a load. | Try the same approach with the pilot as projectile. Compare tight, slack, reversed and interrupted pulls. Keep the actual tangent and the pointer independent. |
| 3 · `game-fight-feel` | Only a specialist hull deserves a satisfying ram. | Let the starter break a light line on boost. Keep the Mule's broader, heavier reach. A narrow miss passes through empty space. |
| 4 · `review-throws-and-guns` | A different simulator can change what a hit means. | Send the same blow into a full fighter and a Blood row. Follow the second hit, wallet and wreck after promotion. Keep one owner for each impulse. |
| 5 · `review-wrecks-and-hits` | Every violent contact should tax the pilot's hull. | Bank off a wall, then cross a working crusher or blast. Movement teaches the first rule and damage teaches the second. |
| 6 · `first-ten-minutes` | One lesson needs its own scripted enemy. | Make a dangerous object reachable before the pack arrives. Shoot it, tow it hot, then prime and throw it. Try a weak hit and a short line. |
| 7 · `fh2-feel-swarm-curve-20-steps` | Each mode needs its own gun math. | Count real projectiles with the same rank in both modes. Combine gear and a second rank. Check duration, cap, run reset and retained pay. |
| 8 · `game-run-worth-repeating` | The number of cards measures variety. | Offer a pick that changes where the next shot or swing goes. Use the same encounter to compare two choices, then retry with neither. |
| 9 · `game-two-views` | Releasing pitch means return to the surface. | Dive, let go and shoot at depth. Ask for overhead beneath steel, cancel once and let the next climb finish. |
| 10 · `SIM-HEIGHT-COMBAT-steps` | A target is near if its map dot is near. | Put two targets at identical map coordinates on different decks. Try the same surface pulse, chase shot and intervening cover. Repeat with a live tow. |

The larger [world](../ADVENTURE_WORLD.md) and [performance](../CLAUDE_PERFORMANCE_BUILD.md) plans serve this fight. A first visit to an underdeck should exploit the very cover seen from above. A slow contact, spell or camera handoff is worth fixing wherever the cost sits. More card families, a bespoke power for every corpse, extra currencies, haul seats and additional interiors can wait until they change one of these choices.

### What the pilot should be able to do without looking down

Try this before adding another enemy or weapon. Hold a turn with Shift. Swing a fighter with F and fire past it. Lock a second fighter and Pin the engine beside it. Keep firing and pull off the lock. Right-drag a box off to one side and click through the gap. A spectator should be able to point to the catch, shot and destination even with hints off.

- **Read the hand first.** [Guns](../../../test/target-truth-projection.test.mjs), [Pin](../../../test/bends-anchor.test.mjs) and [telekinesis](../../../test/telekinesis-system.test.mjs) each have an independent reason to aim somewhere. The Rope by itself is no order to shoot. A click aims from the catch. A drag sets the direction.
- **Spend movement on the trick.** Keep F and Shift close. Try the two mouse thumb buttons for Pull and Shove or the keypad for all five. Check a slow [pull away](../../../test/pq-164-02-trackpad.test.mjs) with the trigger down. A correction following the victim should keep the lock.
- **Cut repeated instructions.** The catch mark, the tightening line and a changing flight path each teach something different. An extra key caption or a grade after every throw takes the eye off the hit. Keep the first lesson, refusals and breaks.
- **Next comparison.** Watch one fresh pilot try that sequence without coaching. Record the first moment they look away from the fight or blame the wrong object. Change the reach, response or mark there before proposing another prompt. Timing and aim checks alone cannot settle this.

### What the first pass changed

**Which end should fly?** Compare a pot, a loose wreck and a heavy rock on the same turn. The ship used to take the full swing bonus from all three. Now the pilot keeps a small nudge and earns the rest from both the turn and the weight on the line. The [launch calculation](../../../test/pilot-launch.test.mjs) gives a 35 t ship moving at 150, swinging against a load moving at −150 at radius 90, another 28.2 off 27 t, 42.2 off 35 t and 67.5 off 70 t or more after half a turn. A separate [flight with keys and contacts](../../../test/rope-catch-release.test.mjs) at `dbd53cab15` let a 35 t wreck go at 252 and added 19 to the ship. The forecast uses the same launch share. The bonus leaves the load's own exit vector alone.

**What should a missed throw cost?** An intact Crucible still burns a path. Damage it first to risk a blast under tow. Keep that choice while comparing the same swing one tick before and after the rope goes slack. Watch for a sling sound on a drop, or a hard-earned release disappearing for a single step.

**Which way is safe?** The nearest closing impact owns the [warning](../../../test/seeker-tell-worker-consumer.test.mjs), even outside the lamp budget. Listen from each side with a second missile following. A single Shove that turns both should answer once. Compare it against the familiar lock sound. Use the existing pulse for that comparison. A second warning loop is off the build list.

**What can I keep?** A pilot can compare checkpoint loss against ending a run before leaving. After defeat, Back points to the way out and a fresh acceptance leaves. In Adventure, compare the recovery quote to the actual cargo bill and restore a completed chart twice. A chart pays once. These checks cover choices and transactions. A pad in hand, a muted phone and the live mix still have separate things to tell us.

### Opening check on `b1525fa8aa`

[The same build](https://github.com/coldshalamov/SpaceFace/actions/runs/53066289841) put a pack in view in under five seconds on all twelve approaches. A southbound boost changed from 7.30 s on [the earlier build](https://github.com/coldshalamov/SpaceFace/actions/runs/53012160783) to 3.82 s. The first dive followed at 4.42 s. None of the routes recorded blind fire, a visible spawn or a pack on screen with nothing in reach to swing.

The Hornet finished the second round in 40.75 s without firing its gun. It kept all 260 hull and at least 200 of 240 shield. Both raid throws paid after release. In Adventure, Fly to berth brought the sample home at 32.9 s and the wallet gained 450 credits. Check the cargo and payment together. On the earlier build the ship docked alone. The Maw and Raider checks were still red on this build.

### Two harder fights

Follow the weapon through a change of state. Can the player still use the thing they made? A kill count missed both of these cases in the [earlier checks](https://github.com/coldshalamov/SpaceFace/actions/runs/53075305976).

* [Iron Maw](../../../test/helpers/swarmMawFlight.mjs). Catch the boss, box a spent shell and pitch it through the jaw. The throat stays hot while guns do full damage. The local Hornet on `11fde0608d` returned the shell for 95.2 damage, earned 25 Scrap and finished in 51.05 s. Check the floor at the kill. An earlier clear paid the same bonus and left no jaw. Ordinary wreckage now leaves room within the 32-piece limit for two halves and a 40-tonne jaw.
* [Tug of War](../../../test/helpers/swarmChargeFight.mjs). A live catch can die on the line. Its wreck keeps the identity of that hull for the throw. A recycled body gets no credit. On the local `f71dc8ccd0` route, the first swing spent the load. The pilot caught again, cut four bodies loose including two Raiders and hit a Bruiser at tick 3173. The round paid 45 Scrap and ended with 198 hull.

On `79f2039d83` the Maw pilot shoved rocks and changed direction after three blocked shots. Asteroid hits fell from 85 to 24, but station hits rose from 17 to 48. The pilot finished in 50.15 s with 135 hull instead of 66. The second kill site needed a wider split. The halves can drift apart with the jaw still near the kill, using the same collision checks.

**Raider recovery, 1 January.** With the same [round-nine pilot](../../../test/helpers/swarmRaiderFight.mjs), compare 4d9305e498 with 8366b0c3b2. Raiders now move around the press to find a firing angle. The longest gap between kills fell from 17.1 to 8.9 seconds, shots in the gap from 69 to 35 and clear time from 87.5 to 70.4 seconds. Both runs bowled a Bruiser, killed 32 and earned 45 Scrap. Hull fell from 198 to 86. The new run took a sustained burst from close Bruisers and 48 from the press. Check whether a pilot sees the closing burst and the press bed in time to peel away. A scripted route cannot settle that.

**What to keep between waves.** A full rack can buy a second copy of the primary at the pad. Heavy Hands follows the pilot through refits. Heavy Hands, Dead Weight, Double Scrap and Loose Cannon wait through shopping and resume with the next fight. Magnet still gathers loose loot. Check the [break clock](../../../test/swarm-drop-break.test.mjs) and [actual gun swap](../../../test/swarm-pad-mount.test.mjs) together before adding another timed pickup.

### What changed in the same fight

These are headless comparisons. A fresh pilot still needs to see the danger, understand the choice and want another try.

- [Put the gun away in round two](../../../test/helpers/swarmOpeningFlight.mjs). The Hornet used to turn away from the last Corsair at 130 WU, then try to drop a 96 WU bomb. The [recorded pilot](https://github.com/coldshalamov/SpaceFace/actions/runs/53000267826) left it alive after 79 seconds. With the close pass in `26f2696a47`, the pilot caught that same ship, spent 293 ticks towing it and cleared in 3,418 ticks with full hull and no primary shots in round two. This was a change to how the pilot flew the encounter.
- [Fly the first job](../../../test/helpers/adventureFirstFlight.mjs). In the [shared runs](https://github.com/coldshalamov/SpaceFace/actions/runs/53000267826) on `1e56957a34`, Hitch returned the sample and earned 450 credits in 25.5 seconds. In two separate raids the pilot caught a Wasp on the first attempt, cut and scored a collision kill after release. One throw hit stone and the other hit a payload. The [full opening](../../../test/wave-a6-opening-slice.test.mjs) also reached the Swing Drive purchase and fitted it on [that build](https://github.com/coldshalamov/SpaceFace/actions/runs/53000267991/job/164104420767).
- [Cut or coast](../../../test/mule-ram-blade.test.mjs). Approaching the same Wasp at roughly 179 WU/s, the loaded release gave the pilot about 14 WU/s and threw the fighter. The slack release gave zero and made ordinary contact. Leave the cursor where the player put it. A gap between fighters is a valid course.
- [Bowl a Wasp](../../../test/battle-core/throw-evolutions.test.mjs). A stock Mule going straight at 220 WU/s sent the Wasp forward at 275 WU/s without boost. The Wasp lived to hit a second fighter and the pilot earned that kill. A flank brush and a hot lure stayed clear. [Bow limit](../../../test/ship-stats.test.mjs) shows 35 t on the fitted Hitch and 79.5 t on the 53 t Mule before run upgrades.
- [Click off axis](../../../test/telekinesis-system.test.mjs). With the pilot at (0, 0) and a stationary catch at (100, 100), a click at (300, 100) used to miss by 66.7 WU at that distance. The new shove points due east. The [preview](../../../test/telekinesis-vfx.test.mjs) shows that bearing before the press. Compare a moving catch next.
- [Ram with a shield](../../../test/promoted-impulses.test.mjs). Plating and Shield spend the shield on impact. When the same Reaver left the crowd one step earlier, the shove used to jump by a third. Now it gains about 74 WU/s on either side of the switch. A fighter beyond the edge stays clear.
- [Shoot](../../../test/crucible-pulse.test.mjs), [drag or release](../../../test/crucible-rupture.test.mjs). On the isolated gun bench the small pulse laser cracked the Crucible on hit two and burst it on hit seven. In the Foundry, the pilot's gun and upgrades change the count. Watch for the split. A primed collision at 74 WU dealt the pilot 25 damage. At 160 it still threw the pilot clear with zero damage. A final enemy shot keeps its owner. The pilot can change the outcome by shortening the line.
- [Start in Hitch](../../../test/first-crucible-flight.test.mjs). The old 281 WU catch could leave the picture as the camera settled. The Crucible now sits above the light crate, 140 WU from the starter. The shock reaches 228 WU. At 132 or more the pilot's own blast costs no shield. In ordinary round one, the pot starts banked. Catch it, crack it or knock it one radius away to wake it. Catching the crate leaves that decision open.
- In the ordinary room at seed 73311, two screen-aimed pulse shots cracked the casing. F caught it four pixels outside the rim. With W and A for a second and another tap of F, the pot flew freely for 39 ticks. Four kills paid and the pilot was unharmed. On the earned Hornet, one autocannon hit and a longer right swing paid seven. The checks send in-process page input to the simulation. The pick scene includes the pot and the adjacent crate steel.
- [Hold the pointer still](../../../test/foundry-opening-camera.test.mjs). Shooting used to start the fast camera dive. In the 1280 × 720 Hitch check the melt shifted 252 pixels sideways by the time F landed. The pilot got a rock. Now a standing burst steadies the arrival. In 26 ticks the melt moved zero pixels at entry and six when already descending. F caught the casing both times. Steering, manual zoom and the blue pointer remain immediate.
- [Replay nine Hornet approaches](../../../test/helpers/swarmCrucible.mjs). With the Rope already on, the first hit cracked the pot. The third still left a choice. The fourth burst it. One hit, W and D and a cut gave 57 ticks of free flight before impact. Ten kills paid and the pilot took no damage. Under boost with the caught length, the pot burst 148 WU from the pilot for zero damage. On the same boost, holding `[` to reel in put it 106 WU away and cost about eight shield. Sending the intact load wide paid nothing. Holding W through the pack left burning ships. The hot throw kept laying fire after release in ordinary and Big Swarm.
- [Catch, shelter, gather](../../../test/first-foundry-throws.test.mjs). Bring the Shield Bell close and shoot through its guards. A long line leaves the pilot exposed. Both guards disappear on overload and the cover prompt waits for recovery. The [Gravity Core](../../../test/gravity-haul.test.mjs) tows at 90 t and takes its inner pull with it when thrown. At 155 WU/s, two Wasp wrecks turned a survivable hit into two paid Reaver kills. A wider throw bent a fighter’s path and did no damage. In a continuous Big Swarm comparison the pilot could initially collect none of 28 loose fragments. After the change seven pieces joined a full wreck by tick 243 of the tow.
- [Pick from the same opening hand](../../../test/rope-swing-length.test.mjs). On a 200 WU catch the crate came into reach after 62 ticks. Long Reel cut that to 54. Shot kept 62 and fired two bolts. [Adventure](../../../test/adventure-salvo-pair.test.mjs) lends the same Shot rank at paid kills 1, 6, 11 and Pierce at 3, 8, 13. Each lasts 90 simulation seconds. On three lined-up hulls the starter hit once, then twice on each of the first two with both ranks, then once on each of those two after Shot expired. Loading a save, starting a new life or entering Swarm clears the loans. A jump keeps them.
- [Change depth](../../../test/fields-integration.test.mjs). Two wrecks at the same map dot, 44 WU apart vertically, used to appear together on all three previews. Pull and Shove stay at the height of the cast. The Plow follows the bow. A hull that physically reaches the plane still counts. Check [clearance on the way back](../../../test/flight-surface-return.test.mjs) with a low beam and with loose cover.

## What the pilot can read

The best first flight leaves a pilot with a theory to try next time. Give them the evidence on the thing they changed.

- **Which end did I launch?** A slack drop clicks, a thrown body kicks and a self-launch pushes through the pad for as long as the ship gains speed. The [pad comparison](../../../test/gamepad-hero-rumble.test.mjs) uses the same starting speed. The response follows the release.
- **How close am I to setting it off?** Listen for the [first split](../../../test/audio-crucible-crack.test.mjs), watch the [dial fill](../../../test/pro-status-d8.test.mjs) and notice which way the jets bend. A stripe reaching the winch means the pilot is inside the burn. The [opening camera](../../../test/foundry-opening-camera.test.mjs) leaves room for both choices before F. A manual zoom still wins. The Rope pin shows when the pot can be thrown. If the pilot reels inside the blast, the close warning takes priority. It uses the same clearance as the explosion.
- **What did the last kill buy?** The [Adventure gauges](../../../test/adventure-salvo-pair.test.mjs) have separate clocks. Count cyan Shot bars and follow the mint Pierce streak through its marks. A beam-only fitting stays silent. A full rack can renew time without promising a fourth rank. Swarm keeps the hand across the wave break. Fixed fans keep their spread. Each projectile has its own path and all share one limit on secondary effects.
- **Why go below?** In Helios, choose Freight Lift Apron on the chart and fly to the entrance. At the white lights [hook the 24 t tub overhead](../../../test/flight-passage-chart.test.mjs). Dive through the blue gate in Chase. The [lamps](../../../test/flight-passage-view.test.mjs) show ship and load separately. The open gold flank gives 20% boost and a solo dive gives 35%. With a qualifying wreck, rock or piece of debris weighing at least 15 t still on the line and both bodies past the arm, the pilot's exit gives full boost when the lift is ready. The tow time waits for the load to exit too. Try cutting early.

The [shared Hornet comparison](../../../test/helpers/swarmCrucible.mjs) keeps the ship and room fixed. Compare `rush` with `short` to isolate the reel. For the shared readout, try `node scripts/ci/look.mjs crucible` and check the revision attached to it. Read release speed, time in flight, blast clearance, pilot damage, paid kills and the last patch of fire. Ordinary fire hits and Big Swarm fire kills measure different things. Those runs supply a world aim point. The [Hitch comparison](../../../test/first-crucible-flight.test.mjs) starts at a pixel on the melt. A fresh pilot finding the pot, choosing a cut and wanting a second go is the remaining question.

**Next comparison.** Watch a new player find the first trick with the opening hints off. Does the choice survive a real shot from a moving ship? Does the next hand make that player try a different angle? Then try the [amber latch](../../../test/flight-passage-lift.test.mjs) in the lift's shadow. The Kestrel can track the latch from below, release a six-cell pod, catch it, climb with it and throw it. In the page input check the Chase shot hit the underside at Y −18.88. A flat cast through that pixel would have landed about 186 WU away. A shot from above or wide of the latch hits steel. If the pilot cannot see the opportunity, adjust the light, approach or silhouette before spending work on another mechanic.

**Where Blood earns its keep.** Start with repeated contact, visibility and blast work over many bodies. Compare the same opening and the same cut on full ships and rows. Count surviving targets, wallet, pose, and time spent transferring the result as well as kernel time. Keep the camera, pad, instrument and shader reading the committed outcome. A second damage calculation for the picture would let the warning drift away from the actual hit.

## 1. Five milestones

Use the [current order](../../../build_map.md#what-to-build-next). First swing, first run, another evening in the Foundry, the shared systems and the first Helios shift. World production and selling have separate decisions.

The owner tries the ordinary packaged game in rounds 1–3 before we build on the haul. Watch a clean swing and an awkward miss. Can you feel the load? See how to collect another? Choose the instant of release? Did you want another go, and what would you try? A visible clump that simply adds damage is a failure.

If a moving hit reads as a tap, check the relative speed and body contact first. Try the 30 WU/s break threshold against 45 on the same approach. If grabbing loose wrecks is the actual difficulty, try the wider 60 WU pickup separately. Either change can make a good hit feel automatic. Keep the miss possible. A bad result calls for a better move, never an automatic change of premise on a calendar date.

Then watch fresh pilots uncoached, including someone on a pad. Investigate even one lost input or inescapable death. A voluntary retry is useful evidence when you know what they wanted to try. Record the decision that changed in the owning job. Skip ballots and duplicate reports.

## 2. The haul

The swing, pickup, release and round carry are integrated. Use [the live numbers](../../../src/data/haul.js) and [the hull cards](../../../src/data/hullFeel.js) for a baseline. Check actual impact, pilot motion and a miss before adjusting any of them.

**The wrecking ball.** The body on the pilot's Rope is the **core**. A hostile ship the core breaks sticks to it. So does any
loose wreck of a hostile ship it touches, whoever killed it or froze it. The whole lump is **the haul**. The player never reads the
words core, member or combo.

| Part of the move | Current behaviour and candidates to compare |
|---|---|
| What sticks | The main piece of a dead hostile ship. Ordinary loose wrecks need 20 ticks to settle and 4 t to count. A towed Gravity Core can also collect a settled Big Swarm fragment on contact. |
| What stays free | Rocks, crates, drones, bosses, protected cargo, mission loads and a body held by another tool. A wreck just released has 120 ticks to get clear. |
| Cap | Eight. [Long Reel](../../../test/rope-swing-length.test.mjs) changes how quickly the catch comes in. Try a ninth seat only if it changes a decision and the pilot can still see the next hit. |
| **One body** | The haul is one physical body. The core keeps its native body and gains one round collider per wreck. A stuck wreck keeps its picture and its entity and has no body of its own. No springs and no joints between them, so it cannot trail, rattle or drop to the deck |
| Seats | a wreck sits where it hit: the nearest distance along that direction at which it clears the core and every other wreck by 0.8 of their summed radii. Try the hit angle, then 30 and 60 degrees to either side; the closest seat wins, ties to the first tried. It eases into place over 6 ticks |
| Felt weight | `core + (max(core, 0.75 × pilot) - core) × min(count, 6) / 6`. A core heavier than that keeps its own tow weight. A heavy anchor can swing the pilot around it. |
| What it breaks | a hostile ship that is not a boss, when they close at 45 WU/s or more, the haul itself is moving at 45 or more, and the ship weighs no more than the haul's **strength** |
| Strength, on the Rope | the core's mass, never counted below 24 or above 40, plus **half** the living mass of every ship aboard |
| Strength, let go | the same core figure plus **all** of it |
| After a break | Start with 0.85 of pre-hit speed. After the owner's play decision, keep 0.85 while attached. In flight use the larger of 0.85 and `M / (M + m)` for each break, with actual pre-hit haul mass M and target mass m (ROPE-11) |
| Its own pilot | takes no damage from it, on the Rope or for 90 ticks after. The bump stays |
| Picking up | a haul and a loose wreck that may stick to it never damage each other, and neither do two bodies of one haul. A stuck wreck cannot be damaged by anything until the burst. After it, it is an ordinary fragile wreck again |
| Cover | shots stop on it. In milestone 1 nothing can shoot a piece off |
| Knocks | A hit at 90 WU/s or more can shed wrecks once per 30 ticks. A wall takes one per three aboard, up to three. A machine, boss or too-heavy ship takes up to three. From round 3, wall and machine losses break up after 20 ticks. Difficulty variants and enemy counters are later proposals. |
| Letting go | F, always, at once. The haul leaves with the speed it has and takes its full true weight. The pilot gets the same small, capped launch as always, haul or no haul. Nothing is added to the haul's own speed, with one exception that is a law of one room: in Lagrange, let go while it goes round the core and the core slings it, along the way it was already moving |
| In flight | A haul can break through one ship and fly on. A loaded Gravity Core carries a tighter field, ordinarily 160 WU. In flight the field draws ships toward the wrecks without area damage. Only contact lands the blow. On a clean miss the wrecks keep the flight velocity, with no sideways scatter. |
| **The burst** | A wall, machine, boss or too-heavy ship breaks the load apart. Use the speed before contact. The [flight rule](../../../src/systems/haul.js) also ends a cast at the edge of the picture, after 150 ticks, or when it slows after a break. The ordinary haul can scatter early for a nearby group once the lane ahead is clear. The Gravity Core forgoes that help so the pilot owns the miss. |
| Between rounds | the haul stays on the Rope through the breath. You open the next round by throwing it. The Rope comes free at a round's start only when it is tied to the room or to something heavier than four pilots, because that held the ship still |
| Not kept | never saved. A cut, a new room or the end of the run drops it with no burst |

Target Swarm masses are Wasp 16, Dart 20, Lancer 24, Corsair 36, Reaver 60, Warden 96, Lawman 140, Bruiser 150 and Anchor 420. Check the spawned entity and the Blood row against the same [roster](../../../src/data/swarmCharacter.js).

| Aboard | Breaks on the Rope | Breaks when let go |
|---|---|---|
| nothing, a crate | Wasp, Dart, Lancer | the same |
| 3 Wasps | Corsair | Reaver |
| 5 Wasps | Reaver | Warden |
| 8 Wasps | Reaver | Bruiser |
| heavier ships | each one aboard counts for its own weight, so a stuck Reaver is worth nearly four Wasps | |

**Swing length.** The base reach is 390. In Swarm the winch normally winds in or pays out to 90 WU for a moving load of at most two pilot masses. Touch the reel to take over. The Crucible keeps its caught length because winding it to 90 would pull a long catch inside the 132 WU burn radius. Compare pot catches at 74 and 160 with the crate at 40 and 200 using [real inputs](../../../test/rope-swing-length.test.mjs). Extra length above eight wrecks belongs to the later capacity decision.

**The other tools.** A held haul cannot be boxed, pulled, shoved, pinned or scooped by its own pilot, one exception: a
telekinesis box that touches it lets the Rope go and throws the whole lump as one body. A haul in flight is an ordinary
heavy body and every tool moves it.

**How it reads.** The lump is the meter. No bar, no number, no ring. A stencil word pops beside it for 0.8 s when it
grows, and the burst stamps the biggest word it earned, once. A haul let go that hits nothing gets no word, no big sound and no
beat: the party is for the hit. Each word is what the pilot would be charged with:

| Count | 3 | 5 | 8 | 12 |
|---|---|---|---|---|
| Word | LITTERING | LARCENY | PIRACY | ACT OF GOD |

Swarm only. In Adventure those are real offences, so the haul there says nothing.

**After the owner says yes**, in this order: letting go pays 3 × count × count Scrap, and ten times that in score (nothing under three, half when
the pilot did not choose it); on a boss a let-go haul piles in, one wreck after another; the cap grows; the enemy
starts to answer it (a lit Dart shakes three off from round 3, a Lancer shoots one off from round 7).

**Order of building.** What it breaks, then what sticks, then letting go, then keeping it through the breath. One
builder, one after another, because each moves replays. Test in the real Foundry with its floor and a free pilot. A test
in open space with the pilot pinned passes on a haul that is broken.

## 3. Seeing it

| Moment | Camera |
|---|---|
| Swarm at rest | 160 |
| Any living hostile within 260 WU | at least 200, and no more for a pack |
| Something on the Rope | up to 240; with three ships aboard or more up to 300, and only as far as the ball needs (about 250 for three Wasps, 290 for eight), so the whole ball stays in the picture all the way round; up to 330 with more than ten. The zoom goes by the length of the Rope and the size of the ball, never by where it is in its lap |
| From letting go until 0.4 s after the burst, and for the whole of a boss fight | up to 300. The frame holds the pilot and the lump together until it lands |
| Adventure and chase | Use the [shared view and height rules](../../../build_map.md#flight-and-combat-decisions). The Swarm numbers here describe overhead combat |

- **The glass is wide and short, so every fight distance is a pair:** to the side, and above or below. At 200 a player
  sees 166 WU to each side, 112 up and 86 down. At 160 it is 133, 90 and 68. The simulation uses these fixed pairs and
  never reads the camera.

| In Swarm, measured from the pilot | To the side | Above or below |
|---|---|---|
| Wasps and other small ships wait here, and dive in from here | 120 (95 in rounds 1 and 2) | 70 |
| Small guns fire only inside | 150 | 80 |
| A small ship outside this for 3 s turns back | 180 | 110 |

- **The pack comes to the picture.** The hall stays its size. A pack enters as one clump no wider than 120 WU, by a door
  within 600 WU of the pilot. Snipers, Bruisers, Wardens and bosses keep their own ranges, and the edge arrows cover them.
  A bare crate on the Rope reaches 108. In rounds 1 and 2 the pack waits inside that on every side, so a new pilot's first
  full swing hits something. From round 3 it waits just outside it to the side. A full haul reaches 130 to 138, so a good one is
  paid in full.
- **Three things in every frame:** you are the one pale, cool ship. They are dark bodies with hot lights and hot rims.
  A dead one keeps its paint and loses its lights, so a haul reads as a pile of ships and not a pile of coal.
- **The picture test.** Any fight frame, shrunk to 320 pixels wide, still shows the pilot, the Rope and the nearest
  threat. If it does not, that is the next art job, ahead of any trim, decal or new model.
- Nothing round is drawn on the glass except the selection marker.
- **The Rope is a thin blue line that turns red with stress** (the owner, 14 December). Never a beam, never white, never
  thick. It is drawn under the ships and the haul, so the haul is what you look at.
- **Nothing in a room stands as high as the lens.** At the closest view the camera is about 154 above the floor plane.
  Cranes, columns and signs that stood taller are lowered or moved to the walls, so nothing ever fills the glass.

## 4. The first run

**Every tool works from the first second** (R7). The glass introduces them; it does not lock them. A tool's slot is
absent until the round that teaches it, or until the pilot presses its key, whichever is first. Then it stamps on and
stays, for good, on that profile. No tool ever costs a card.

| Round | Slot | One line, once |
|---|---|---|
| 1 | Tether | Keep the binding in the control strip. A hover marks the object. The line shows a catch and the released load shows where the turn sent it. Skip repeating instructions on ordinary targets. |
| 2 | Telekinesis | "Hold {key} — box them." |
| 3 | Shove | "{key} — send them back." Darts are coming at you |
| 4 | Pull | "{key} — bunch them." A crowd round a Bruiser |
| 5 | none | the first boss teaches itself |
| 6 | Bomb | "{key} — stick it. Press again." Something is charging in a straight line |
| 7 | Pin | "{key} — stake one." A sniper that will not come closer |
| 8 | Plow | "{key} — gather. Let it go." A floor full of mines |
| 9 | Target lock | "{key} — your guns lead it." |

- Start at (0, 260) with a 10 t crate at (−95, 248) and the Crucible at (−132, 307). In the [matched gate runs](https://github.com/coldshalamov/SpaceFace/actions/runs/52978430631), a single movement tap and a plain crate catch both left the ten Wasps alive for their orders. A parked pot used to take all ten on the tap.
- [OPEN-03](../../../design/bible/areas/opening.md) owns the three approach positions and the second rush of seven. Let both swing directions work. Test a hesitant pilot, immediate gunfire and an early miss. If they cannot see a way out, fix the approach before changing the count. A first hit on a timer is never the goal.
- On a fresh profile Launch has focus. Let the pilot choose a ship and gun on the first visit. Keep terms and bets out of the first approach.
- The loading card shows three keys: fly, shoot, Rope.
- [New pilots](../../../src/data/swarmFeelProfile.js) get a little less damage relief on each of their first five real runs.
- The first breath gives a new pilot a gun, Long Reel and a Telekinesis choice. A pilot who bought Extra Card gets a second hand. Follow one pick into the next pack. The [dealer](../../../src/systems/runSession.js) owns the hand, and the [rank table](../../../src/data/swarmRanks.js) owns the promises.
- A round-1 banner is the round's name. No banner in the first 20 seconds is longer than five words.
- Space dodges, one press: a short roll toward the turn key you are holding, a quarter-second safe, and the Rope stays on.
  In flight, Space leaves the radio playing. Shift boosts. At speed the bow can drive through a light fighter.
- On a pad the left stick flies and the right aims independently. RB rolls, left-stick click boosts and LB alone is Telekinesis. Preserve existing choices. Feel a tick when a wreck sticks, a knock when it tears off and one long hit when it bursts.
- The first court has a Crucible. Round two adds a Shield Bell. Round three adds a Gravity Core. The [Arc Coil](fh2.feel-environment.totem-floor-proof.md) arrives in round 6. It can kill small ships before you hit them, so the pilot gets a chance to learn a physical swing first.
- The shops on the floor sell during a fight. The pad you are over always opens its card: press once, fly across it,
  it is yours. The first time you can afford something out of sight, one amber tag at the edge of the glass points to it.
- If a launch fails, the message is the only thing on the screen, in plain words, with Try again.

## 5. The question, at three sizes

The wrecking ball asks **one more, or let go?** Greed works at three scales. A pilot who finds a different use for the load has given us another reason to play.

| Size | The choice | What greed can cost |
|---|---|---|
| Seconds | Keep swinging or let go | a wall takes one in three, a machine takes up to three, and from round 3 they are gone for good |
| A round | Kiln's bet, on the ledge in the breath | the stake |
| A run | after rounds 10 and 20 Kiln opens the door: **walk out with your deposit so far, or stay on the floor** | die later and she keeps the last third |

The deposit is Kiln's own joke and already on her sheet. **Thirty rounds gets your deposit back.** It is three thirds, and
every ten rounds cleared earns one. Walk out and you keep every third you earned. Die on the floor and she keeps the last
one. What a run opens for good grows with what you kept: one thing for nothing kept, two for a third, four for two thirds, seven for all
of it. The steps grow so that walking out at ten is a good answer and never the best way to open everything:

| Die at 8 | Walk out at 10 | Die at 14 | Walk out at 20 | Die at 24 | Clear 30 |
|---|---|---|---|---|---|
| 1 | 2 | 1 | 4 | 2 | 7 |

Walking out is a win, with its own ending. Both keys say what they keep and what they open before you press them. From the fourth
run on, a death before three rounds are cleared opens nothing. The old "Bank half, keep
flying" key goes. The free edition ends at 10, where the only choice is the door.

**Rounds 1 to 10** each have one job for the haul. The heaviest ship of a round arrives last, by name, when ten are
left (not in 8, which ends on a clock), and in the first four rounds it is one size bigger each time, so the whole question is learned by round 3 and without a
word of explanation. Round 2 is fodder in clumps, so a haul of five happens, and then one **Corsair**: a bare crate bounces off it, two dead
Wasps aboard break it. Round 3 ends with one **Reaver**: a haul of three bounces off it on the Rope and breaks it when you let go. Round
4's **Bruiser** needs eight, let go. Round 7 brings the Lancers.

**Round 5, the Iron Maw.** Its broadside leaves spent shells on the floor. Throw one back through the open jaw
with the swarm or sling it from the line for triple the bite. Guns normally do half damage. A successful return
opens the armor for the rest of that battery's recovery. Damage stops at each hull break, at 68 percent, 30 percent
and zero. The jaw becomes a heavy weapon for the next round.

**Round 10, the Corsair Wing.** Five aces in formation. Catch them one at a time on one Rope. When the fifth sticks:
"Full set."

## 6. The house ball

Something to want from the first frame. In the Foundry a ball of dead ships hangs on a chain from the roof, near the start. Try (142, 199), radius 40, clear of the first swing and both exits. The spray grin catches the furnace light as the camera opens up. Keep the starter crate the obvious first grab.

- It is solid. Anything knocked into it hurts itself. It does not move.
- It hangs by three links. **A haul of three or more, let go into it, breaks one link.** The link falls and rings.
- On the third it drops to the deck 60 WU from you, on the side away from the nearest wall. F ropes it, like anything else.
  It is a full haul, eight aboard, once a run.
- Kiln, once: "That's mine. That's coming off the deposit."
- Lagrange and Cryo get their own answer later. It does not have to be a ball.

## 7. Who talks

| Voice | How much |
|---|---|
| **Kiln** | She opens a round with one line and reacts to one deed in it. Never explains, never cheers. Her face, cut to a three-tone stencil, is at the Swarm door and beside her verdict on Run Over. Never during a round |
| **The freight** | Silent. A name on a plate spins past the glass. A loose light keeps blinking inside the load. Let the bent metal and the wheels of the winch tell us how many ships are aboard |
| Everyone else | Silent in the Pit. No cargo demands, no taunts, no patrol talk |

Nobody dies in the Pit. They will be back. Kiln is text until a human records her. Let an important warning interrupt her.

**The gallery watches.** Lamps along the crane rails are the crowd (`04_SWARM.md` already has them). They lean in as
the haul grows, stamp in time with the band from five aboard, and throw their light about when it lands.

**The band is conducted by the haul.** One aboard brings in the bass, three the drums, five the guitar. When it bursts,
everything stops for two bars but the bass. The music is what greed sounds like.

## 8. After the run

**Your score is your sentence.** The pilot went to prison for moving things. Swarm's score is shown everywhere as
**years**. "What did you get?" "Four hundred and twelve."

Run Over becomes the charge sheet, in the frame it already has: the ship in its cradle is the booking photo.

> KILN: "The wall is undefeated."
> LARCENY ×3 · PIRACY on the Iron Maw · Assault with a deadly crate · Discharging a firearm indoors ×31 · Feeding the animals
> **SENTENCE: 412 YEARS.** SERVED: 4:12.
> KNOWN ASSOCIATES: Dez, Marge, Little Dez and five others.
> Deposit: forfeit.

The last line is one of: "Deposit: forfeit." "Deposit: a third, returned." "Deposit: two thirds, returned." "Deposit:
returned in full."

- At most five charges, the heaviest first, each from something that really happened, with its count. The first three
  runs show two.
- One press saves the sheet as a picture, with the run code on it, so a friend can fly the same thirty rounds.
- One press saves the best moment as a video, tall by default, with its sound. It is written on the player's own machine
  and nothing is sent anywhere.
- Again is under the thumb and takes 3 seconds or less.
- Every run moves one thing closer: a new hull, a new card, a door in the hall. One at a time, named before the run.

**Chat on the Rope.** A streamer types a channel name in Settings. People in that chat become the pilots: their names
are on the ships, on the haul and under Known Associates. Read only, no log-in, off until typed.

## 9. The bar

Use the [performance plan](../PERFORMANCE-PLAN.md) for the current budgets and the batch verifier for the actual route. Measure launch to control, Again to control, a crowded fight and the gap during a heavy burst on the same build. Preserve the encounter, audio and picture. A quick launch followed by a frozen first attack still fails. A material count or a clean replay alone says nothing about that hitch.

## 10. The style: neon clockwork, lived in

Punk and edgy, loosely cyberpunk, mixed with *Firefly* and a little *Cowboy Bebop*. House style stays neon clockwork
and spray-smiley punk. Take the principle from those shows, never a name, a line, a logo, a tune or a character.

| Principle | In the game |
|---|---|
| **The Pit is a gig in a scrapyard** | a hall, a band, a crowd on the rails, a promoter who keeps the deposits |
| **Everything is second-hand.** Ships are homes with tape on them | warm lamps in cold metal, mismatched plates on the pilot's side, clean paint only on the law |
| **Every official sign has been answered** | stencil says NO LIFTING. Spray says WATCH ME |
| **Cool is restraint** | after the biggest hit of a round, one bass line |
| **Every episode has a title** | each round opens on a card: name, number, one flat colour, hard cut |
| **Losing is part of the job** | no "defeat", no pity. A sentence, a joke, Again |

Never: chrome-and-purple cyberpunk, rain-and-katakana wallpaper, cowboy hats, catchphrases, Kiln making quips in a fight.

**The house print** (settled on 21 December, after the painted rooms and the card posters went up). Everything outside the fight
looks like a gig poster pasted up in a scrapyard:

- **A screen is a room.** A painted place, dark on the side where the words stand, and stencil letters straight on bare steel.
  No boxes, no cards, no panels round them.
- **A card is a poster.** One ink, a coarse halftone, one huge joke of a picture, no words in it. It hangs from the crane. The ink
  says which branch it is: amber Guns, coral red Bruiser, cyan Rope, violet Powers, acid green Ram, steel blue Ghost, tangerine legendary.
- **What a player sends to a friend is a poster too, and it shows the ball.** The saved charge sheet is your sentence in huge letters
  and, under it, your own ship dragging the biggest ball of wrecks you had, made of the very ships that were in it. The store picture is
  the same scene with the name. Both are renders of the game's own ships in four flat inks, drawn by one script; none of it is generated.
- The recipe, the references and the tools are in `tools/art/house-prints/README.md`. New pictures follow it. Nothing new is
  drawn as a line diagram, a glowing icon or a dark rounded box.
- **Two sheets of rules for each screen.** The desktop look is in `pitDoorLayouts.js`, `runOverSheetLayouts.js`,
  `frontDoorLayouts.js` (all in `src/ui/orrery/`) and `src/ui/pilotCardsHang.js`. The older layout files serve phones and short
  windows. A change to one of these screens is made in both and looked at in both.

## 11. Selling it (parked)

The owner parked editions, pricing and promotional work. Keep the local handoff easy to open and play. The old proposals remain in history.

## 12. What waits

- After the owner decides the swing works, build the release payoff, heavier carry-through, boss pile-in, haul cards, the house ball and the band reacting to the load.
- After the unaided first run, apply the same verbs to a complete first shift in Helios. Keep existing saves, startup and controls working throughout.
- Other rooms, later fights, the wider campaign and authored world variations stay with the world plan. The local two-player idea, Cellmates, remains parked. Two ships, two Ropes, one iron ball and one shared sentence.

## 13. Corrections to older words

| Where | What is true now |
|---|---|
| HANDFUL, ARMFUL, PILE-UP, LAST CALL | LITTERING, LARCENY, PIRACY, ACT OF GOD |
| Seat springs, `feltMassMult`, rings of seats | gone. One body |
| Tools that are locked until a breath | tools are hidden, never locked. Section 4 |
| "Kiln has your ship's papers" | the deposit |
| `dir.first-ten-minutes.md`, Swarm rows 0:00 to 0:42 | section 4 |
| `dir.bosses.md` B1 | the Maw eats hauls. Section 5 |
| Freight Train | "Your haul breaks a ship of any size." Never a boss |
| Kiln's 320-line bank | thirteen kept rows, one deed line a round |
| The 0.85 hostile rim, dark hulls with hot lights | stand |
