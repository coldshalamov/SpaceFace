# Claude, build SpaceFace for a crowded screen

## Assignment from the owner

Own the performance and stability rebuild through a playable, integrated result. Make normal Adventure and Swarm feel as responsive in a packed fight as they do in open space. Make room for **hundreds of real, individually destructible enemies** in selected encounters. Let the player collect them with a gravity well, scythe through them with a tethered wreck, then tear open a path with an energy weapon. Leave room for a duel, a quiet flight or a boss to feel different.

Aim for **smooth 60 FPS at Balanced 1280×720 on the owner's Core Ultra 7 155U laptop with Intel graphics**, then pursue 1920×1080. Seek 2–3× more useful work per second at equivalent quality and pressure. Treat that multiplier as a research goal. Finish based on the player experience, sustainable capacity and headroom described below. A 60 Hz cap can hide capacity gains.

You may replace the enemy mind, scheduling, intermediate data structures, presentation model, renderer and language boundaries. The old implementations and old enemy tuning have no special status. Preserve the player's ideas. Keep the pointer under the hand, the weight and momentum of the tether, aim independent of ship motion, meaningful destruction, gravity and energy weapons, readable danger, Swarm progression and a persistent Adventure world. Preserve intentional time effects. Respect the owner's request for few local boots.

**Start by building the connected path below.** Use source and small deterministic checks as you go. Retain a sound intermediate change even when a busy laptop cannot resolve its timing. Judge the complete replacement once it owns its work. Carry the result into production and remove displaced work. A report, isolated kernel, optional flag or fast empty scene leaves this assignment unfinished.

## First assignment if you have one uninterrupted work block

Build a **gravity-well fight with 100 simultaneous light attackers and four full ships** as the first joined milestone. These counts are a starting design choice. Use a real eligible quota round in open space and its existing reward and progression owners. Introduce a seeded encounter recipe that another developer can run from gameplay and from a small simulation fixture. Leave a clear approach for the pilot, draw the crowd into a well, throw a wreck across it, then fire through the gap. The round must pay, end and restart.

1. Connect the wave request to the result of the actual Blood birth. Cover a temporarily full table, release, cancellation and retry. Then fill a live target through valid entrances. Record a high-water mark of actual living bodies and the time sustained, in simulation ticks.
2. Implement the dense steering branch and one complete many-target power. Have graphics build a persistent death effect in parallel. Keep pressure, steering, kills, impulses and rewards in the joined version. Make the most crowded instant an explicit case in the fixture.
3. Record the exact first unfinished function if resuming later. Continue to the grouped fighter controller and full ship renderer after the first slice. Do not spend the next work block rebenchmarking each prerequisite.

The rest of this document supplies the algorithms, boundaries and completion criteria. The first assignment proves the pieces connect. The remaining packages bring the whole game up to the target.

## The engineering call

The expensive choice is making one object serve every possible job. A fighter can be close enough to collide yet have no tactical decision due. A faraway trader can have cargo, a destination and consequences without needing a live rigid body. A visible ship can need accurate motion while its hull mesh, paint and weapon mount are unchanged. **Choose simulation detail, decision frequency, visibility and effect lifetime independently.**

Build one authoritative world with three kinds of work.

| Work | Representation | When to spend extra work |
|---|---|---|
| Ordinary attackers, fragments, bolts and field responses | Persistent columns in the existing Blood/Wasm battle world. Stable slot and generation. Group tactics, individual motion, health, impulses and ownership | Material interactions, current attacks, hard contacts, a grab, or named gameplay require it |
| Player, tether system, bosses, named ships, cargo, special mechanisms | Individually simulated motion and consequences. Use existing native physics for real joints, proxy shapes and continuous collision | Remain exact while consequential. Expensive reasoning runs when relevant even for full actors |
| Distant Adventure economy and travel | Persistent route, mission, cargo and encounter records with a next transition time | Materialize before interception, visibility or interaction. Preserve identity through return and reload |

Keep a separate visual representation of each class. One compact pose per hull should drive its geometry, shadows, sockets, picks, trails and HUD. Use persistent data for shots and effects. Presentation may interpolate two accepted states while the worker advances. No current gameplay result depends on a GPU readback.

### Why this direction

- The project already has Blood. `src/core/battle/battleCore.js` allocates a persistent Wasm world with columns for light bodies, full transforms and projectile flight. `src/core/battle/lightTable.js` runs grid, think, attack, zones, collide, move, shots, status, reap and regrid. The fastest new code often eliminates the trip back to a JavaScript object between those passes.
- `engine/battle/think.blood` and `move.blood` still have a dense-neighborhood problem. Put 500 eligible enemies in one cell. The steering loop can inspect 250,000 candidates, followed by up to 124,750 unordered body pairs for contact. These bounds describe loop visits. Actual contacts and time depend on the fight. Gravity makes this a real game design concern. Another language implementing the same loops inherits the same growth.
- Full fighters have their own sensors, steering, control, draw preparation and effects. `src/ai/core/brain.js` already caches neighboring row lists and `src/systems/aiPorts.js` already shares some observations. Sharing more query results alone leaves each pilot to process them. Change who needs a decision.
- Graphics work starts long before drawing. `src/render/renderer.js` reads a picture, binds rows, maintains the world, poses the camera and entity views, prepares instances, lights and shadows. `src/render/post/spaceRenderGraph.js` explicitly requires a WebGL renderer. A backend swap at the end inherits the upstream CPU work and cannot use the existing post graph as-is.
- Historical laptop readings in [the scoreboard](PERFORMANCE-PLAN.md) show slow frames even outside extreme crowds. One earlier informal 720p study saw 49 FPS with 500 light enemies and 33 with 20 full ships. The mixed case reached 37. These were different fights on older code, so use them only to motivate changing both full-ship cost and crowd cost. Never treat those numbers as today's baseline.

## What is already available on local master

The performance changes below are present by `c5e3309b843`. Foundry work was reviewed through `86c9fa6258c`. Other people are changing master. Check the actual functions in your checkout. If a referenced commit is missing, inspect its paths before rebuilding anything. No assumption of GitHub publication.

| Local change | What it establishes | What remains |
|---|---|---|
| `6719a7be248` in `src/systems/aiPorts.js` | A 96-contact observer's first cleanup went from 2,481 visits to 66. A handled cloak no longer requires another 96 visits | Keep this gain while replacing routine per-pilot reasoning |
| `15039327813` in `src/core/leanTurnPublish.js`, `leanTransport.js`, `simLaneMain.js` and `wholeSimBrowserWorker.js` | An ordinary timing sample can arrive after its ordered header. The next picture can proceed while the report is delayed | Count real eligibility and remaining reasons pictures wait. Preserve saves, events, clock changes, spill and recovery |
| `f5b02dee7d2` in `src/render/instanceLayer/bodyArchetypes.js` and `src/render/ships/hostileFittings.js` | Four Wasps crossing three damage thresholds and repairing required 16 whole-ship refits before, zero after. Only a certified mount changes groups | Generalize the data model to other rigid parts. Keep a real fallback for changed hierarchy or materials |
| `3545de0de1a` in `scripts/engine/wing-planner.mjs` | Working alternate full-fighter planner, no default change | Move from fixed poses to actual movement, restore deliberate combat pressure, integrate with the normal director |
| `c5e3309b843` in `scripts/engine/render-port/wing*.mjs` | Working native WebGL2 and WebGPU paths with actual release geometry, production pose sampling and two resident GPU history buffers | Replace the simplified material and motion fixture with complete moving fights and compare total cost |

The first three changes affect production code. The latter two are experiments. No whole-game multiplier has been measured. You can inspect both experiments without a boot.

```powershell
node scripts/engine/wing-planner.mjs
node scripts/engine/render-port/wing-check.mjs
```

## Build order and ownership

A lead owns the joined game and the result. Start the simulation, rendering and delivery work in parallel. Keep one writer for each shared surface. With a single implementer, work down the numbered packages, landing each connected piece before continuing. Make separate commits for coherent changes. Avoid mixing other builders' changes into yours.

| Owner | First deliverable | Integration point |
|---|---|---|
| Lead and encounter design | Package 1, then 4. A reachable dense fight with truthful counts and a pressure schedule | Sole writer of `src/systems/survivalWave.js` and encounter policy |
| Crowd simulation | Packages 2 and 3. Dense movement, hard contacts and mass powers | Sole writer of `engine/battle/`, generated core, `src/core/battle/` and `src/systems/battle.js` |
| Graphics | Packages 5 and 6. Bake ships, draw the same moving fight, retain impact effects | Sole writer of `renderer.js`, post graph and GPU buffers |
| Delivery and stability | Packages 7 and 8. Input through picture, travel, saves, resource life, recovery | Own worker transport, presentation clock, loading and retention. Agree the row contract with graphics before editing |

Start from the project's `AGENTS.md`. Coordinate active Foundry edits before touching wave dispatch. Use exact path commits on local master. The queue owns publication. No destructive checkout operations or unrelated workflow changes. If a lane is blocked, continue the independent implementation. Do not ask the owner to choose algorithms.

## 1. Make an actual crowd possible

**First playable slice.** Use an eligible open Swarm room. Give it a small group of dangerous full ships and repeated light waves. Start at 100 simultaneous attackers, move to 200, then explore 400. These are proposed engineering workloads. Choose the live target for each authored fight from sustained headroom and combat readability. Keep 500 light plus 20 full ships, coincident piles and overload beyond that on a separate capacity chart.

1. Follow `src/core/bigSwarmFlag.js`, `src/data/lightKinds.js`, `survivalWave._planLight` and `_dispatchLight`. Big swarm already replaces common fighters in eligible rounds. It schedules 60 through 500 **arrivals**, in arcs of 24 every 30 ticks. `src/data/swarmBrood.js` separately sets ordinary Brood to 12–40 and contains an older design assumption against hordes. The owner's current direction supersedes that assumption. Keep a controlled number of special Brood. Supply the bulk with cheap light combatants.
2. Fix admission before raising targets. The dispatcher increments `light.sent` for requested births. `battle._birth` can receive a negative slot and then clear the queue. Give each request a run, round, cohort and ordinal. Acknowledge it only after a slot and generation exist. Track pending, admitted, alive, grabbed, killed, withdrawn and cancelled separately. A rejected birth stays owed with its original seed and position intent until retry or explicit cancellation. Never pay twice or let a failed birth strand the round.
3. Maintain a live target with deterministic credits per entrance. Compute desired reinforcements from the authored floor minus live and pending attackers, capped by remaining quota, available slots and a per-tick entry budget. Count held bodies exactly once. Reserve capacity for debris, releases, splitters, projectiles, event bursts and required actors. Stop optional admissions before overflow. Surface every refusal and retry. Never reduce pressure in response to laptop speed.
4. Make density rise and fall. Prototype a flood through two routes, an opening cut by the player, a flanking surge, then a short salvage or precision interval. Separate body count from incoming damage. Rotate attack opportunities by sector so the player can read a lane through the crowd. A gravity well should gather real bodies. A thrown wreck should clear a visible track, carry momentum and leave salvage.
5. `_planLight` intentionally excludes staged Foundry layouts. Reuse the reachability decisions in `src/systems/foundryStageArrival.js`, the roster in `src/data/foundryStageCast.js` and the late-ship rules in `src/systems/foundryLateShips.js`. Supply authored entrances with floor clearance, wall-aware paths and off-screen travel before allowing those waves. Keep a safe first second, champions, teaching beats, actual freight and named actors. Check quota completion, the last kill, payouts, Again and boss arrival. Avoid turning every fight into a swarm.
6. Adventure already supports 60–400 per eligible encounter and a 600 combined ceiling in `src/data/lightPacks.js` and `src/systems/lightPacks.js`. Start with one qualifying hostile raid, preserve lawful traffic and story exclusions, and make reinforcements retreat or persist coherently on sector exit. Existing preferences must survive. After integration make selected authored dense fights available in normal play, with the extreme mode separate.

**Done when** a real encounter can sustain the authored concurrent body count, the player can see and affect that population, all requested lives reconcile, and the encounter can end. Report visible, attacking, simulated and queued counts separately.

## 2. Change how Blood handles a gravity pile

**Implement the first version in Blood.** Keep one world. A second independent combat simulation would require reconciling positions, ownership, damage and saves. Grow the existing columns with persistent scratch buffers and a few coarse entry points. Use `engine/battle/AGENTS.md` for the development build. Keep the generated layout and `src/core/battle/battle.wasm` synchronized with the committed source.

### 2A. Replace expensive social steering in dense neighborhoods

1. Read `grid.blood`, `think.blood` around the elbow-room loop, `layout.blood` and `zones.blood`. The existing counting grid gives contiguous spans. Estimate neighborhood occupancy by adding the lengths of the three surrounding row spans. Include adjacent cells so a clump on a boundary behaves coherently.
2. Keep the exact sparse rule. In dense areas deposit ordinary, steering-eligible bodies into a temporary finer grid once between the first grid build and think. Store weighted density, summed velocity, total weight, a team split if needed and a version stamp for touched cells. Begin with subcells about one common body diameter wide. Use a threshold band with hysteresis or a continuous blend. Avoid a second deposit during regrid.
3. Sample a fixed stencil for a density gradient and mean local flow. Steer toward the assigned approach lane, away from crowd pressure and with some of the flow. Subtract the body's own contribution. Resolve coincident centers with a deterministic direction from the stable body seed. Clamp acceleration and blend at density boundaries. Use world coordinates or fall back at clamped grid edges. A distant off-map group must never repel a nearby group just because they share an edge bucket.
4. Keep the existing rules for attacks, reservations, latching, flung bodies, obstacles, walls, route finding and the pilot. In particular a thrown object must not steer back into formation. Do not simultaneously run the full neighbor loop for crowd-controlled bodies.
5. Replace per-agent repeated route searches with a shared destination field where many bodies pursue the same reachable opening. Check what `route.blood` already supplies. Rebuild only for changed obstacles, target cells or blocked exits. Local steering handles the last few body lengths.

### 2B. Solve real contacts separately

A density field only removes the steering scan. `move.blood` can still enumerate every pair in a squeezed pile. Its `pair` routine changes positions and velocities in place, tests special cuts, transfers credit and applies damage. Arbitrary parallel assignment changes the fight.

1. First keep the current solver for every hard pair. Split the candidate lists into ordinary neighbors and high-consequence bodies. Maintain a conservative swept list for the pilot, load, fast intruders, flung or tumbling actors, credited debris, cutting or explosive bodies, walls and any pair capable of causing damage. Include radius, motion during the tick and plausible solver displacement. Canonicalize by stable keys, process each eligible pair once, preserve deterministic order and same-tick chain reactions.
2. For dense, low-speed pairs that can only separate, prototype a grouped pressure and separation solve. Use a bounded number of spatial iterations on read-only positions, mass-weighted displacement into scratch columns, then one commit per body per iteration. Carry unrelieved compression into the next solve. Conserve center of mass in a closed group. Keep a sparse pair fallback for ambiguous contacts. Merely choosing the first eight neighbors biases the outcome and can drop a weapon hit.
3. A new impulse can turn a soft body into a dangerous projectile mid-tick. Promote and reconsider its affected region before committing consequences. If a safe separation cannot be proved cheaply, keep that region on the exact solver. Record the share of soft and hard work so a packed fight cannot silently fall back everywhere.
4. Check the existing three-second 500-body pile and the 600-speed throw in `test/battle-core/move.test.mjs`. Add a well near a wall, opposing wells, two moving throws, a chain blast, held and released debris, and a character in a doorway. Require separation, finite state, no free energy, no unexplained kills, correct credit and no tunneling. Use work counts for the ordinary, compressed and hard-contact populations. Dense soft work should approach a fixed amount per body. Genuine interactions still cost time.

## 3. Move entire destructive actions across the boundary

Start with one action that affects 200 bodies. **One intent in, native selection and consequences, one ordered result stream out.** Keep positions, impulses, effects with gameplay consequences, health, credit and lifecycle in the same owner through the pass.

- In `src/core/battle/packFront.js`, `strikeRows` already routes unrestricted circular strikes to `bt_strike` in `engine/battle/strike.blood`. Directed, limited and status-bearing cases still form JavaScript hit records, sometimes sort them, and call back per target. Extend the native operation family to support cone, swept beam or capsule, pull, tangential impulse and common status masks. Use exact overlap tests after the grid query. Give nearest-K a bounded selection with distance and stable identity ties. Preserve current grid order for uncapped effects. Leave unusual authored callbacks outside the numerical loop.
- In `src/systems/battle.js`, collapse per-body shove and repeated blast work. `_readEvents` walks the entire outside list for each `E_BLAST`, including scenery and extra shapes it immediately rejects. Populate a compact list of eligible ship and drone victims while exporting outside rows. Give pilot-only splash a direct victim. For many ships, bin that compact list by radius. Apply height, faction, immunity, ownership and uniqueness rules in stable order. Invalidate or revalidate after listeners mutate the world. A multi-shape haul takes one blast.
- Look at `_thrownWreck`, `lightTable.js` and the existing projectile flight columns before adding a new kernel. Carry all victims of a throw through one pass. Track spent wrecks, rebound ownership, shields, burn, knockback, death and rewards once. Keep the full-physics bridge narrow for Rapier bodies and joints. Compare proxy against swept contact for fast lines and large loads. Do not duplicate integration in two engines.
- Keep `lightBodies.js` and `lightGrab.js` as the identity boundary. Transfer a grabbed body from a row to one exact body with health, spin, velocity, mass, owner, statuses and remaining lifetime. Suppress the original row while held. Rejoin once settled. Reject stale references after slot reuse, restore and travel. Never require a permanent full NPC just because a shot or beam touched it.
- The current limits include 4,096 body slots, 4,096 shots, 8,192 events and 4,096 picture rows. Make `H_EDROP`, outside omissions, refused spawns, shot exhaustion and missing picture rows visible. Reserve or stage authoritative consequences before committing a burst. If capacity fails, handle it explicitly with deterministic recovery and a reproducible failure. Never lose damage, credit, kills or required tells. Pool optional fragments and cosmetic emissions separately.

**Language policy.** Blood is the default for stable, dense numeric passes in this world. JavaScript remains appropriate for mission rules, authoring, menus and sparse orchestration. Use Rust/Wasm for a complete kernel when existing native support or a demonstrated compiler limitation makes it the better owner. Compare data preparation, calls and result handling together. A smaller binary helps download and startup. The per-frame win comes from eliminating work, copies and stalls.

## 4. Replace universal full fighter thinking

Use `scripts/engine/wing-planner.mjs` as an executable sketch. In 120 fixed-pose ticks with five wings of four it reduced sensor rows from 400 to 166, doctrine updates from 260 to 159 and full steering passes from 2,400 to 933. The other 1,467 used simpler steering. Both paths wrote 2,400 controls and refreshed 814 hazard rows. **Fire requests fell from 1,073 to 479 pilot-ticks.** This is a change in behavior. It does not measure shots landed, difficulty, or an FPS advantage.

1. Build an encounter director above `src/systems/tacticalAI.js` and `src/ai/core/brain.js`. Assign approach corridors, flank sides, anticipation, attack windows, breaks and regroup points. Start with the prototype's staggered 12-tick schedule as a seed. Split long planning work across ticks. Refresh a plan on a meaningful target, route, casualty or threat change.
2. Decouple permission to attack from permission to run expensive reasoning. Choose a desired number of meaningful threats per sector and time window. Let several slots overlap. Fill an abandoned window from a reserve. A cheap pilot can execute a preplanned run, windup and retreat while still obeying its own visibility, range, line of fire, ammunition, law and warning rules. `src/ai/engagementAuthority.js` retains the final veto. Do not share knowledge about unseen or cloaked targets across unauthorized observers.
3. Every moving body still gets a steering output and hazard response every tick. Promote on closing time to impact, predicted line or wreck intersection, incoming weapon, damage, current windup, grab or objective relevance. Use time to interaction rather than camera distance. Promotion is immediate. Relax back with hysteresis. Keep commanders and special maneuvers individually controlled. Replace the prototype's hand-fed alarms with the real spatial query.
4. For ordinary reserves, sample the crowd field and follow a retained path instead of paying for both the full `_avoidShips` scan and a new controller. In Adventure, schedule remote job and traffic transitions from `src/systems/traffic.js` and `npcJobs.js`. Materialize legal identity, cargo and history before an encounter. Nearby traffic gets collision protection even between decisions.
5. Compare equal intended pressure using actual authorized shots, warning lead, simultaneous threats, safe approach lanes, hits, kills and survival over paired seeds. Make the game more interesting if the old AI was weak. Preserve old replay references for unchanged behavior. Keep new tactics on their own versioned scenarios so intentional changes remain visible.

**Done when** extra attackers add mostly movement and local interaction cost, with tactical cost following active threats and encounters. No idle-looking queue, unexplained fire, immunity, loss of tether response or broken traffic jobs.

## 5. Replace per-part preparation with persistent ship data

Treat this as a combined renderer redesign. A new backend may only pay off after both the data layout and submission model change. Build each contender through its final picture before using timing to select one.

### A. Compile the parts once

At ship package preparation, bake immutable local transforms, mesh ranges, material families, texture references, LODs, damage alternatives, socket offsets, bounds and shadow geometry. Split rigid geometry from animated parts, glass and additive emissions. Group compatible opaque sections by material pipeline and geometry. Keep actual texture detail, correct normals, emissive response and depth. One shader may use a material index when that is cheaper than separate submissions. Avoid shader variants for every paint choice. Keep doors, barrels, thrusters and gameplay sockets independently addressable.

At spawn, assign a stable visual slot with a lifetime generation. Change the slot's paint or damage indices only on a real change. Update the few moving joints and engine outputs every picture as needed. A stable full ship should cost one pose update plus its active joints. Hidden source meshes must not keep preparing transforms for a replacement pass. Preserve hero details and picking with compact bounds or on-demand exact tests.

### B. Change where the renderer starts

Start from `src/core/presentationRunner.js` where the picture is accepted, and `src/core/renderTable.js` for handed-off state. In `renderer._preparePresentedFrame` branch after reading the accepted picture and required lifecycle work, **before** the old entity view and instance preparation for covered actors. Follow `_bindPresentedRows`, `_posePresentedCamera`, `syncEntityViews` and `_prepareInstanceFeed`. Split shared camera and lifecycle work from the legacy mesh walk. Each actor has one active presentation owner. During development use a separate diagnostic replay for the reference.

- Cache immutable definitions by content key. Keep dynamic data in contiguous arrays. A publication includes epoch, lifecycle, tick or publish sequence, occupant, stable ID, transform, discontinuity, scale, damage, team and attachment changes. Distinguish a drawing slot from simulation identity.
- Retain two accepted snapshots. Upload only a new snapshot when the prior one is still resident. Reuse the old buffer for alternate pictures of the same pair. Explicitly seed both on skipped publications or loss of continuity. Store positions relative to a local origin. Handle origin changes, travel, spawn, death, reused slots, teleports, shortest yaw, bank, pitch and free tumbling quaternions. Do not read a recycled table slot in a later task.
- Use the same selected time and pose for hulls, gun flashes, trails, shadows, aim tags and the ends of the tether. The independent pointer follows current input. A displayed acquisition mark and the accepted target must agree.
- For ordinary Blood rows, inspect `src/render/lightSwarm.js` and `lightHulls.js` first. They already batch bodies. Preserve that advantage. Remove duplicate classification, attachment and rebuild work from the expensive full actor path.

### C. Implement two serious contenders

| Route | Design |
|---|---|
| Current shipped WebGL2 | Keep as a full-quality reference and a recovery option |
| Packed WebGL2 | Bake compatible ranges. Stream compact instances. Compare CPU-prepared poses against vertex interpolation. Use stable buffers and instancing. Avoid per-part matrix and material writes |
| Resident WebGPU | Keep two history buffers, static package buffers and reusable render bundles. Run compute once per body for interpolation, visibility, projected detail and compatible draw lists. Use stable transparent ordering. Compare direct ranges and indirect draws. Only a small view and time block changes between repeated pictures |

The existing experiment `scripts/engine/render-port/wing-check.mjs` feeds the same 20 release Ashline Dart hulls and 477,000 LOD0 triangles to twelve paths. It exercises two snapshot pairs, a recycled occupant, a warp, a row reorder, damage, camera motion and rotation wrap. On the laptop's Intel ANGLE D3D11 and Intel Xe-LPG WebGPU adapters, four pictures agreed to at most one pixel per picture beyond four RGB levels. This is a 384×224 color and geometry check with baked shading. The motion is synthetic. There are no textures, real attachments, shadows or post effects. Readbacks are for correctness only.

The fixture combines seven rigid indexed ranges into one per wing with the same triangle count. The shipping game's draw count is a separate measurement. The CPU control uploads 400 instance bytes per picture. Packed endpoint interpolation uploads 640 per pair. Retained history takes a 480-byte seed and 480 per subsequent publication. All use a 16-byte view block per picture. At one picture per tick CPU preparation can move fewer bytes. The WebGPU bet is eliminating repeated CPU scene work, retaining state and sharing one pose across passes. At 20 bodies a separate compute dispatch can also be wasteful. Keep the simpler packed path competitive.

**Next graphics deliverable.** Capture a short moving sequence once from Foundry and one from busy Helios. Include actual camera, player, roster, birth/death IDs, damage changes, effects, light sources, shadows, material references, HUD anchors and the accepted picture times. Replay from the same data before object construction on each path. Compare a minimal diagnostic with hull submission removed, the current scene, packed WebGL2 and resident WebGPU. Disable readbacks for timing. Include setup and uploads on the path that needs them. Ensure the GPU route owns world, depth, transparency, bloom, slow-time mask and composite. Avoid copying a frame between GL and GPU. Test recovery from device loss. Only after comparing whole solutions, remove packing, residency or compute one at a time to identify dependencies.

**Why resolution can seem irrelevant.** 1080p shades 2.25 times as many pixels as 720p at the same scale. It still asks the same number of pilots to think, makes the same contacts and may submit the same geometry. Check actual raster size, scale, frame cap and adapter. With a matched moving camera, expensive resolution-sensitive passes point to fill, bandwidth, overdraw or post. Flat results with expensive GPU work can implicate geometry or submission. Flat results with idle GPU time point upstream. Lowering resolution cannot repair late simulation or stale pictures.

## 6. Make mass destruction cheap to present

1. Preserve exact victims, impulses, drops and payout order. `battle._tellKills` already produces one `light:killed` receipt with detailed rows and grouped causes. Keep heavy simulation listeners on the worker. Ship compact visual facts to the page. Do not build hundreds of general-purpose event objects and scene nodes to reconstruct one explosion.
2. Follow `src/render/vfx.js` into `src/render/vfx/transientSprites.js`. Its 1,024-entry ring retains births, yet `_integratePops` expands active deaths into flash and smoke records every picture. With 500 overlapping deaths, two 13-float records each imply 52,000 bytes of CPU writes per full-overlap picture. Prototype a resident ring with roughly eight floats per birth, about 16 KB once. These are record sizes. Count real uploads separately.
3. Derive drift, flipbook frame, spin, glow, puff and expiry from birth and the effect clock in two instanced passes. Handle wrapped spans, late arrivals, camera rebasing, paused time, reduced flash, smoke near protected hulls and transparent order. Use a lower-resolution target for broad smoke and bloom if it preserves the crisp line and shot tells. Keep dangerous projectiles and attack warnings readable at the busiest moment.
4. Extend `test/vfx-priority-admission.test.mjs` around its 500-death case. Preserve the 500 flashes and 500 puffs through retirement. A frame with no new births should have no repeated full birth upload. Include a second burst before the first expires. Keep the loudest few spatial sounds and a continuous group layer. Reuse existing coalescing in `src/audio/audioSystem.js` and damage grouping in `src/ui/floatingText.js`.
5. Keep immediate aim and threat HUD data on the picture clock. Update ledgers, labels and counters only on changes. Batch DOM reads before writes, reuse text and icon storage, and keep synchronous layout and audio decoding out of combat.

## 7. Decouple work without adding a frame of latency

```text
input and aim ──► authoritative worker tick ──► ordered consequences + sealed poses
       │                    │                               │
       │                    └──► deferred work on snapshots │
       └──► current pointer                    accepted pair ──► picture, HUD and sound
```

- The fixed-step worker already runs independently. The main thread should take the newest coherent pair and draw without waiting for profiling, a future tick, save compression or GPU completion. Preserve acknowledgement of every critical outcome. Reuse the ring and transport. Count `inlineSamples`, `sampleWaitsAvoided`, `lateSamples` and `heldForDurable` in `lane.getDiagnostics().lean.transport`.
- Separate durable state changes, ordered transient gameplay events and replaceable visual samples. Drop obsolete visual work only when the presented picture can catch up without losing a required event. When a worker lags, preserve the last coherent picture, retain live pointer response and expose picture age. Put bounds on catch-up, queue age and in-flight frames. Repeated pictures or a moving HUD over a frozen world do not qualify.
- Add a worker for jobs with slack such as asset decode, route planning from a frozen map, distant economy or save encoding. Use a bounded mailbox with generation, tick and deadline. Discard stale results. Give required work a serial fallback. Do not block the UI on a worker or fan out the contact solver into jobs that immediately join. Keep one writer for each value, deterministic reductions, `state.rng` and `state.simTime`.
- Keep authored adrenaline separate from machine load. `src/core/flightPacing.js` and `src/data/paceCrowd.js` ease over 440 ms toward 0.88× at 14 qualifying hostiles within 420 units, releasing below 10. The existing ship index may miss a fight made mostly of light rows. Feed a compact local threat count from Blood to the same clock. Weight imminent attacks and collisions, test that a high-speed pass through harmless traffic feels right, and tune around the owner's subtle 10% intention. Never use slow motion as load shedding.
- Preserve deliberate precision time for grip and power choices. `src/data/telekinesis.js` has a much deeper 0.03× aim effect. Keep that separate from ordinary attachment and adrenaline. Keep easing and release cues responsive. Integrate requested scale over wall time when reporting simulation pace. At a steady 0.88×, 52.8 simulation steps per real second can be correct while presentation remains at 60.

## 8. Keep the whole game stable

Performance is a condition of adding features. New content should declare its representation, lifetime, maximum active population, expensive transitions, asset dependencies and response to overload. A new enemy family should normally add a data row, a shared behavior and a visual recipe.

| Player moment | Implementation job | Required result |
|---|---|---|
| New Game, Continue and first shot | Build a manifest of actual starting geometry, material variants, sounds and effects. Share the shader recipes with runtime. Prepare the entry set before reveal, admit the next sector incrementally and retire the old set after readers release it | No first-cast compile, model pop-in or large decode hitch. Count the complete wait to control |
| Fast traversal and dock approach | Predict the reachable envelope from velocity, turn, tether extent, camera and load times. Stream ahead with hysteresis. Never hide a body that can intercept the player | No visible substitution or invisible collision. Turn around immediately and fly back |
| Adventure save and return | Freeze coherent versioned state at an authoritative boundary. Snapshot dirty domains. Encode and write off the critical flight path. Explicitly migrate new schemas | Existing saves still load. Held bodies, light packs, rewards, jobs and mission flags come back exactly once. Use temporary saves |
| Menu, pause, Again, sector changes | Bound pools and per-sector caches. Retire event subscriptions, audio nodes, workers, GPU buffers, render targets and pipelines by generation. Invalidate callbacks on transition | After warmup, repeated round and travel cycles plateau in live resources. No stale draw, double audio, duplicate award or retained old scene |
| Minimize, resume, lost device or worker | Pause clocks deliberately. On restore discard stale time debt and obsolete jobs. Rebuild GPU state from owned assets plus a current coherent snapshot. Preserve a working GL fallback | Sound, input, full world motion, pointer and tether resume together. A failed restore leads to a recoverable exit |

## How to judge the big redesign

### Avoid the local maximum

Compare complete, competing designs for the same job. Use small checks while building to establish semantics, complexity and counts. Do not require every preparatory commit to produce a measurable FPS gain. Delete the old work from the candidate path before comparing it. Track remaining duplicate paths and remove each after parity or an intentional gameplay decision. An inconclusive measurement remains inconclusive.

At 60 FPS a new picture is due every 16.67 ms. Worker, main and GPU can overlap. Identify the dependency that made a picture late. Do not sum their independent percentiles. A hypothetical 30 ms CPU path and 24 ms GPU path still take at least 24 ms at steady state if only the CPU is fixed. A threefold improvement in one serial component taking half the frame yields only a 1.5× total speedup. Attack the connected set of delays.

1. Use the existing frame ledger in `src/core/presentationRunner.js`. Join input sequence, worker command, accepted tick and generation, first and last required consequence, chosen pose pair, preparation, GPU submission and evidence of presentation. Record the age of the displayed player, wreck and attackers. Mark unavailable timestamps unknown. Physical display latency requires its own observation.
2. For each rough window separate late simulation, blocked delivery, CPU preparation, draw submission, GPU work, compositor scheduling, first use, garbage collection and storage. Collect counts on the same window. Include body kinds, occupancy histogram, peak candidate pairs, accepted births, promotions, shots, hits, effects, material switches, bytes written, dropped events and oldest queued age. A lightweight summary in an existing trace is enough.
3. Fix the first late dependency and any parallel path that independently exceeds budget. In a pile, inspect dense steering and contacts. On a mass kill, inspect outcome fan-out, VFX and burst allocations. With a fresh worker and old picture, inspect barriers and preparation. With low CPU and high GPU, inspect geometry, material and pixel passes. With small component totals and long gaps, inspect scheduling, presentation queues, driver waits and uncaptured pauses.
4. Compare fixed-work time and **capacity at the same smoothness** separately. Use the largest sustained live, visible, interactive count at the chosen pressure. An encounter that fires half as often, draws fewer effects, slows the clock, or hides bodies cannot claim an equivalent-work win. Publish an intentional redesign separately with its own gameplay outcomes.

### Use the cloud for breadth and the laptop for the final experience

Use existing fixtures and [the measurement board](../../docs/AGENT_FAST_LOOP.md#parallel-measurements). Start with a local structural check that answers an actual question. Choose the relevant example for your change.

```powershell
npm test -- test/render-wing.test.mjs test/wing-planner.test.mjs
npm test -- test/lean-transport-sample.test.mjs test/lean-transport-facade.test.mjs
npm test -- test/ai-sensor-cloak-edge.test.mjs
npm test -- test/crowd-draw.test.mjs test/hostile-fittings.test.mjs
node scripts/engine/build-battle.mjs --dev test/battle-core/think.test.mjs test/battle-core/move.test.mjs
```

When changing Blood, use the ordinary `node scripts/engine/build-battle.mjs` before committing the release build. Follow `engine/battle/AGENTS.md` and check that the loaded core matches the new source. For the small graphics check in PowerShell, the following keeps a tight memory ceiling on the isolated page. It launches no game.

```powershell
$previousLimit = $env:SF_LOCK_MAX_COMMIT_MIB
$env:SF_LOCK_MAX_COMMIT_MIB = '2048'
try {
  node scripts/fleet/game-lock.mjs run -- node scripts/engine/render-port/wing-check.mjs --graphics
} finally {
  $env:SF_LOCK_MAX_COMMIT_MIB = $previousLimit
}
```

For worker comparisons use published immutable revisions. Start with `node scripts/ci/measure.mjs list`. Preview without dispatch using `node scripts/ci/measure.mjs compare master foundation/integration quick --preview`. Replace the example refs with actual base and candidate SHAs before real work. Confirm they contain the desired changes and equivalent drivers. Ordinary local commits alone provide no board result.

- First compare a complete candidate to the control on the same runner. If three **semantics-preserving** changes might interact, build the eight on/off combinations including a control and run two representative scenes, up to 16 cases under the board's 20-job limit. Use `adventure` and `wave12-ships20` where they engage the changed work. Use the existing Blood scenes for the relevant kernel. Add a deliberate pile and mass-death fixture if the existing scenes never hit the dense branch. Never represent a hardware-renderer test with a worker-only job.
- Use paired deltas within runners, a base-against-base control, alternating order in confirmation and retained artifacts. Reject timing comparisons with different populations, state or missing samples. For a behavior-changing controller, run a separate pressure-matched design comparison. Keep the board's ordinary equivalence checks intact. Recheck the winning joined build. Avoid paid runs or a new workflow without authorization.
- Keep heavy comparisons off the shared laptop. Use short real-route checks after a whole slice is integrated, then one quiet hardware acceptance batch. Respect `node scripts/fleet/game-lock.mjs run -- <command>` for game and browser work. `scripts/engine/crowd-test.mjs` has held, pile and real modes. `npm run flight -- <baseline>` handles its own lock and covers two openings. A held crowd, a source browser or a frozen still cannot establish the release result.

### Finish line

Use [the existing scoreboard](PERFORMANCE-PLAN.md) for dated evidence. The following are engineering targets. The owner cares about actual smooth motion across gameplay.

- **Normal game first.** Balanced 720p on the laptop, hardware adapter verified, final packaged candidate, authored quality and working input. Include New Game, Continue, busy Adventure traffic, high-speed traversal, tether attachment and swing, powers, dock, save, jump back, ordinary Swarm through round 6 and a late wave, an authored dense encounter, boss, maximum simultaneous deaths, pause, resume and Again. Include cold first uses and sustained play. For Continue reliability, use five successive successful restores on the same candidate plus New Game and Swarm at release acceptance.
- **Frame pacing.** Target a new coherent picture every refresh. As a minimum report 120-second interval p50 ≤16.7 ms, p95 ≤18 ms, p99 ≤33.4 ms and zero game-caused gaps ≥50 ms in each normal workload. Report every missed refresh, longest run of misses and repeated stale world pictures. A regular 33 ms hiccup still needs repair even if percentiles pass. Deliver at least 99% of requested world time in the worst active ten seconds. No lost or doubled presses. Keep the project's physical response goals of ≤50 ms p95 and ≤75 ms p99 distinct from software estimates.
- **Headroom.** Start with the project budgets of 12 ms complete simulation step p99, 1.5 ms main preparation, 5 ms submission, 1.5 ms HUD including style and paint, and 12 ms GPU. Seek ≤8 ms p99 for the headless swarm12 step. Track non-overlapping work, allocation bursts and memory drift. Do not call an unmeasured lane green. Repeat on 1080p once 720p is stable. Keep explicit player settings.
- **Scale.** Plot the onset of missed frames and stale input at increasing live populations, including the chosen normal density. Separately show 500 light plus 20 full, extreme gravity piles and unusually long chain reactions. Record which resource limits the next doubling. A heroic stress scene can miss 60 without sinking normal play. Once the game ships a dense encounter as normal content, that encounter owes the same smoothness as every other normal fight.
- **Safety and feel.** No missing collision, unawarded kill, orphaned target, double payment, exploding state, stale camera, lost save or silent overflow. Watch actual motion and listen to busy scenes. The player should see the corridor cut by a wreck, hear a coherent wave of destruction, locate incoming danger and immediately make the next precise grab.

### Handoff between sessions

Keep a short checkpoint with the actual local SHA, first incomplete package, next function to change, current behavior difference, obsolete path still running and evidence needed to finish. Report local, published and player-verified results separately. If the laptop is busy, leave timings open and keep building the missing architecture. Do not restart with another broad audit, hunt tiny constants or stop after a successful fixture.

**The deliverable is one playable game with room to add content.** Return the joined revision, the sustained population and pressure it handles, the slowest real situation, a comparison with its baseline, outstanding faults and the new cost of adding an enemy family. If the multiplier remains unknown, say so. Keep the experience and stability bar intact.
