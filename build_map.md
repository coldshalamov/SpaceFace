# SpaceFace build map

[Engineering priorities and assignments](plans/first-hour/foundation/FOUNDATION.md) · [First-hour design](plans/first-hour/README.md) · [Performance targets](plans/first-hour/PERFORMANCE-PLAN.md)

**I went to prison for moving things I shouldn't. They gave me a ship that can move anything.**

That is the pitch. Put a wrench in a nice orderly machine and let the player discover the machine makes a better weapon. Spend the next stretch of development making it possible to play an uninterrupted evening. Protect the fight, the player's time and the strange places worth getting to.

This map describes the intended game and links to the original briefs. Its priority numbers describe the design cut of 12 December. For current work use the [foundation checklist](plans/first-hour/foundation/FOUNDATION.md). The brief families and INFERENCE entries supply context for the assigned change.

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

**What could still go wrong.** Ember's handoff describes uncommitted work. A faster bolt can leave the lead indicator behind. A fifth shot can copy a whole spread. A new opening bearing can skip the encounter a replay was meant to exercise. Resolve those specific cases before treating a changed replay as expected. The handoff reports movement in `47a`, `swarm-r1`, `swarm-chain`, `swarm-restart` and `swarm-tether-throw`, including a missing required event in `swarm-r1`. A deterministic repeat alone does not explain the loss. The closer framing, opening and HUD still need a look in ordinary play.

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
