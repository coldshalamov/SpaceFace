# SpaceFace foundation and release

**The [build map](../../../build_map.md#which-plan-to-use) sets the order.** These are the engineering outcomes behind the first playable Foundry and the first Helios shift. Use the boxes when the combined game reaches that moment. A builder only needs the one that applies.

## Start here

Check [active assignments](../../../build_map.md#work-in-progress) first. For unassigned product work, [implementation jobs](../fh2-jobs.json) and [builder instructions](BUILD-RULES.md) feed `node scripts/fleet/fnd-next.mjs 3`. A reported crash, lost input, corrupt progress or broken player route takes precedence. Then address motion, visibility and playability together. A completed job records a code change. It cannot close an outcome on its own.

| Design source | Which decision it supplies |
|---|---|
| [Owner rulings](../../../design/overhaul/00_RULINGS.md) and [the game](../../../design/overhaul/01_THE_GAME.md) | Player intent, controls, identity and authored physical interactions |
| [Engine target](../../../design/program/engine/TARGET.md), [invariants](../../../design/program/engine/INVARIANTS.md) and [performance](../PERFORMANCE-PLAN.md) | Timing, ownership, hardware and budgets |
| [Build map](../../../build_map.md) and [first hour](../README.md) | Decision order and reference routes. Use `node plans/first-hour/fh2-status.mjs --find=rope` to locate a job. The [INFERENCE board](../../../design/program/INFERENCE_IDEAS.md) is a filtered view of those same jobs. |
| [Flight and combat decisions](../../../build_map.md#flight-and-combat-decisions) | Reliable fire, a free sight and a close Foundry. In Adventure, keep height and the same physical tow through a view change on one Helios route. Scored Swarm stays planar. Production of new interiors stays in the world PR. |
| [Save standard](SAVE-STANDARD.md) | Stable identifiers, migration, refusal and recovery. Prove continuity using an isolated profile. |
| [VFX and animation](#vfx-and-animation) | What to build now, which runtime costs need headroom, and where to find the exact implementation briefs. |

The December 14 architecture survives where it fits the running code. Replaced wave schedules, duplicate measurement campaigns, machine-local notes and old dispatch packets have no assignment authority. Later ideas stay out of this pass. If an existing location, machine or encounter already ships, its stability, performance, presentation and continuity are in scope regardless of its original design date. Fold a new finding into its owner. Create a row here only when ownership genuinely differs.

## Where the demo breaks

Use the [build map](../../../build_map.md#the-scene-worth-showing) to decide what the player should see and the existing job below to fix what prevents it. Night packet IDs describe slices of these jobs. A packet can repair a producer while its player outcome remains open.

| Moment | Keep | Repair in the existing owner |
|---|---|---|
| Launch and return | Both doors reach moving ships. Retiring a Swarm run returns to a working title. | **LOAD-16, LOAD-21, LOAD-22.** Remove repeated preparation in the program table. On the next launch keep useful device work, retire the old run's waiters and bind the new fitted appearance. Fix the actual missing draw before relying on reveal. |
| First turn at Helios | The freighters, wreckage and overlapping threats make this a place worth mastering. | **SIM-32–35** own actual tick cost. **TIME-7, TIME-14, TIME-17** own visible cadence. Flight fell behind on the [December 19 source check](../PERFORMANCE-PLAN.md#december-19-two-doors-in-one-session). Separate tick cost, publication lag and presentation stalls. A hard burn also showed daylight between hull and blue trail. Trace the root on the drawn hull before changing art. |
| First court | One bright 10 t crate, three approaching Wasps, a legible Rope action and an escape. The second rush brings seven more. | **PLAY-SWARM, PLAY-LINE, PLAY-SCENE.** The small dark hull competes with the bright slab and floor arrow. Preserve the industrial floor. Use the existing hull light and material response to establish the bow against it. Carry the actual captured life through impact, reward and one clear call. A late unrelated kill gets no throw credit. |
| First paid load | The player can use the same physical trick to protect a shipment. | **PLAY-WORK, LIFE-29, LIFE-42.** Full hold, source rock gone, jump, save, reload. Give every earned unit one owner through that sequence. The berth, payout and next launch must agree. Keep world debris distinct from the pilot's earned cargo. |

## What is wrong

The engine repeatedly discovers the same bodies, candidate contacts, arrivals and draw state. Different consumers can read different instants. A small local correction can leave the other consumers behind. The interface shows the same defect in plain sight. In the White Side Rim flight, Helios appears on the tracker, edge, berth prompt and radar. One view says 657 m and the berth offer says 702 m. The hover panel on stationary scenery prints both an asset status and a rope refusal. The pilot is hard to distinguish against the repeated lights. A frame cannot establish the frequency of hitches or which measure of distance is correct.

A committed source change can also miss Play or rely on developer instrumentation that the product omits. Solving one of those problems does not automatically solve the others. Use the actual producers and consumers in the job briefs. Keep the fixed simulation, Rapier and WebGL2 while replacing duplicated work. If a bounded path still misses its budget, identify which remaining stage is over budget before changing backend. Keep enemy count, traffic, sharpness, authored detail, the loading film and deliberate battle slowdown intact.

## What has to work before adding more content

- [x] **A. One Play button for both modes.** The last selected client and matching desktop host opened Swarm and Adventure without developer tools. Repeat that check for each replacement. Keep the previous playable pair until the new one earns promotion. GATE-24 and GATE-23.
- [ ] **B. Immediate, predictable controls.** Use real press, hold and release through ordinary keyboard, pointer, pad and touch paths. Fire while moving, brake, boost, lock with Tab, cycle after a kill, pass under a passive HUD plate, interact with a real control, pause and return. A shot, trail, collision, sound and damage must identify the same life. F attaches and detaches. No invented throw, pointer steering or stuck hold across a menu. Try each equipped action on a legal moving body and an immune or blocked one in both modes. The effect must change the world as promised or make the refusal clear. TIME-22a, TIME-23 through TIME-28, PLAY-AIM, PLAY-POWERS and PLAY-LINE.
- [ ] **C. Steady flight in busy scenes.** Through Foundry round 6 and populated Adventure flight, keep simultaneous attacks, collisions, fracture, audio and the pilot in sync. Check ordinary travel, a dense encounter, debris, active tow, the boss and dock arrival. Distinct pictures must continue during intentional slow time. No catch-up flood, apparent teleport or long freeze. SIM-3, SIM-7, SIM-9, SIM-17 through SIM-25, DRAW-8, DRAW-14, DRAW-29, TIME-16, TIME-17, FX-9 and FX-14.
- [ ] **D. A coherent picture from entry through recovery.** No missing hulls, default shapes, detached trails, late chips or shader stalls at first use. Zoom out of a crowd and into port, resize at speed, minimize, restore, change scale and reacquire focus. No shrunken image, black edge, camera snap, clipped pilot or shifted pointer. Check the same view after retry. LOAD-9, LOAD-14, LOAD-16, LOAD-20, LOAD-31, PLAY-FRAME and PLAY-SCENE.
- [ ] **E. Finish the short game and want another run.** Complete both routes below. The player can tell what happened, what changed and what to do next by looking and listening. PLAY-VIEW, PLAY-HOVER, PLAY-INSTRUMENTS, PLAY-SWARM, PLAY-WORK, PLAY-SHELL and the FX jobs.
- [ ] **F. Release and maintain it safely.** Reproduce one release with the intended changes, run it without development hooks, verify recovery and compare ordinary play with the selected release. Repeated transitions must release prior listeners, workers, audio and graphics resources. No new runtime bypasses or feature switches. Migrate existing definitions through every caller. A rollback must restore a compatible complete pair. GATE, STRUCT, LIFE and CONTENT.

### Coverage across the game

Read the plan, the implementation and the last observation together. A result can justify cutting an idea as easily as adding one. Record the specific gap in the existing assignment or area brief. Count a route as observed only through its last verified action.

| Player question | Follow it through | Frequent blind spot |
|---|---|---|
| Can I start and get back in? | Packaged, browser and desktop entry, display size, storage, load recovery, controller adoption, remaps and focus | A held confirm and a fresh press on the first sample need different handling. |
| Did I do that? | Mouse, keys, pad and touch through worker input, Blood, collision, feedback and credit | A pointer, the visible hull and the body that took damage can represent three instants. |
| Can I improvise? | Towing, boosts, power combinations, release, wrecks, environmental hazards and enemy movement | A destroyed object may still be the pilot's weapon. Check both sides of the identity change. |
| Why did I lose? | Silhouette, shot origin, approach time, damage cue, caption, accessibility settings and recap | A visually nearby missile can be going away. A long fight can be a blocked shot repeated fifty times. |
| Will my next run change? | Gun and card offers, stacking, run reset, retry time, permanent pay and practice isolation | Watch the next projectile or payment. A description alone cannot show that a build works. |
| Can I go somewhere else? | Chase and overhead, chart, mission, claim, salvage, shipyard, travel, narrative state and persistence | Check the cargo, money, equipment and control after returning. A dock event alone proves very little. |
| Does it keep up? | Cold entry, first cast, crowded contact, long run, save, device loss and recovery | Compare elapsed game time, frame spacing and input response on the same move. Include the slower supported device. |

### Product routes for the director

| Where | What to play and observe |
|---|---|
| Swarm | Enter the Foundry from title. Play rounds 1–3, choose a real upgrade and use it in the next fight. Swing an enemy or rock into the pack. Verify a visible impact and one reward. Keep playing through the actual first boss, currently Iron Maw in round 5, into round 6. Check the Corsair Wing damage path when encountered. Exercise defeat or retire, Play Again and return to title. A different boss or outcome stays unverified until encountered. |
| Adventure | Start Act I · First Shift. Fly to the beacon, use E for Helios, dock, take Cut iron, fly to the claim, mine with G, attach a loose body with F, tow under thrust and release. Return, collect the payout once, fit or buy something and depart. Confirm ownership before taking titled freight. Save, quit the app, relaunch and continue. Check location, control, job, balance, cargo and fitting. Use a focused repeated-mining fixture with more than twelve rocks and floating pieces. |
| Continuity | During those flights open the map, change focus, pause, resume and return between modes. Cross a sector and revisit a familiar busy place. Confirm the pilot is visible, the ship responds and no old threat, wanted notice, effect, reward, input or announcement follows an unrelated run. Test invalid saves, failed loads, device loss and overflow with controlled fixtures. Do not damage the real profile or deliberately exhaust the laptop. |
| Flight composition | In ordinary travel, danger and approach, the pilot, primary threat and active action should be obvious before reading text. Use one destination name and distance plus a directional cue. A different berth must say how it differs. Fixed scenery stays quiet on hover. The radar, compact instruments and power cues must not crowd the pilot. Keep thin blue rope, red strain, strong thrust, legible cooldowns and deliberate neon clockwork and punk stencils. Check at 1280×720 and 1920×1080 over dark space and bright machinery. Verify contrast, reduced motion and navigation. |

The steady target is **60 distinct, evenly delivered frames per second** on the target laptop, Balanced at its default world raster on a 1080p display. During two minutes of representative play the [budget](../PERFORMANCE-PLAN.md) allows no frame over 100 ms. Aim for a complete worker step at or below 12 ms at the 99th percentile, GPU at or below 12 ms, main preparation 1.5 ms, submission 5 ms and HUD 1.5 ms. CPU and GPU overlap. Require Play Again under three seconds and critical assets ready before reveal. The earlier swarm12 simulation floor is a diagnostic. Compare actual progress against the requested game time during slowdown. A repeated picture, a fast empty room or a fast simulation in isolation cannot satisfy the flight target.

## VFX and animation

**Make force legible in the matter it moves.** At flight zoom a player should see where energy starts, how it travels, what resists and what remains. Machinery and player intent get the moving neon clockwork. A torn plate, burning fuel and cracked ice keep their own weight, light and texture. If the effect reads as evenly spaced beads, a flat reticle pasted on a hull or the same expanding ring in different colours, redo its silhouette, timing and contact before adding detail.

Read any brief from the [job list](../fh2-jobs.json) with `node plans/first-hour/fh2-status.mjs --job=FX-27` from the root. Substitute an ID below. Integrate in this order. The picker handles required inputs and shared files. Art production, replacements and repairs in separate owners can proceed together. Preserve the working field sheets, socket sampling, weapons and Rope.

| Playable increment | Jobs and visible decision |
|---|---|
| 1 · Force and response | Start FX-27 with a real Pull and kinetic hit. FX-28 covers overdraw and FX-29 cooks thermal art. Then FX-30 Pull and Shove, 31 Pin and Plow, 32 Bomb, 33 Telekinesis and Gyre, 34 Massline, 35 cloak and phase. Check empty casts, resistance, interrupted holds and real releases. |
| 2 · Combat and destruction | FX-36 weapons, 37 impacts, 38 shields, 39 damaged ships, 40 fracture, 41 combustion, 42 progressive failure. Play a throw into an occupied fight. Ordinary rock must still look unlike burning fuel. |
| 3 · Motion and activity | FX-43 hulls and joints, 44 propulsion, 45 mining, 46 services and salvage, 47 hazards and contamination, 48 environments and travel, 49 enemy commitments. Pair with PLAY-WORK and PLAY-SWARM. |
| 4 · Instruments and screens | FX-50 pointer, 51 instruments, 52 title, 53 menus and results. FX-14/18/20, TIME-20, PLAY-AIM, PLAY-SHELL and LOAD-17 own scheduling, navigation, rewards, film and handoff. Preserve live controls throughout. |
| 5 · Integration | Each owner supplies its working example and known limits with the change. FX-54 finishes the [authoring guide](../../../docs/visual-assets/VFX_SYSTEMS.md). Use the existing release session for both routes. Keep the VFX lab, demos and their public entry points unchanged. |

**Keep engine work moving.** FX-9–13 and FX-23/24/26 own retained batches, lighting, particles and event delivery. Use TIME-15 for world time, DRAW-11/25 for hull response and materials, LOAD-14/20 for program and upload readiness. If a body moves to another module, amend the remaining job paths before dispatch. Never restore a retired path to satisfy a brief.

**If the renderer lacks a fact**, follow the actual producer through the local and worker paths. The director adds the precise producer, projection, reader and test to the same brief. Extend an existing bounded outcome only when the game already knows the answer. Keep run, life, source, step and receiver distinct. No second contact pass, velocity inference, new saved fields or altered gameplay.

**Work now within the current cost.** Spend effort on authored textures, shape, curves, staging, socket placement, cancellation and shared GPU records. Replace the old work in the same change. Pay for larger art by retiring equivalent resident assets. Keep the current world raster, scene density, light counts and pass count. Do not budget against forecast engine savings. A missing reading leaves extra capacity unknown. Ship the prescribed bounded version. No dormant premium path.

**When a technique adds cost**, the director compares the affected stage and whole picture against the last comparable retail run on the same laptop, AC, Balanced, 720p world, same display, camera, load and route. Compare busy Foundry through round 6 and Helios with the same traffic and work, including overlap and first use. Each affected stage must have measured room beyond run noise, including the worst overlap, asset residency and time to reveal. Spend only that stage's margin and recheck the combined release. Do not borrow CPU savings for GPU work or add overlapping timings. If uncertain or slower beyond budget, keep the authored cheaper treatment and address the limiting owner. No per-effect scene copy, new full-screen pass, live fluid simulation or growing pool by default.

**Judge in motion during each batch.** Use the director's existing session above. Watch onset, hold, interruption, release and the next clean frame at flight scale over bright decking and dark space. Follow a real Pull against a constraint, a bomb on a swinging body and a Line release into a shield or hull when those outcomes occur. Separate fixtures cover combinations the run misses. Try low quality, reduced motion and reduced flash independently and together. Boundaries, warning direction, pilot, contact and refusal must survive. Check slow time, zoom, pause, docking, restart and return for stale trails or hidden work. Retain the two-minute gate above, report picture p95/p99 against 18/33.4 ms and worst active ten-second progress against 0.99 of requested pace. Require zero new shader links or first-use asset stalls in flight. Record what the player actually saw and any unobserved cases. No separate benchmark campaign.

<a id="decisions-that-constrain-every-job"></a>
## What the current design protects

The intent matters more than the particular structure below. Where the structure gets in the way, what would a simpler replacement have to preserve? For example, different ways of simulating ships can still agree about what a pilot hit, whether it caught fire and what they can tow away.

1. **Input and time.** Physical edges have one owner, one ordered sequence and a run identity. Poll before the presentation cap. The fixed world owns simulation time. One host holds the chosen pair of samples across intervening replies. Camera, screen aim, bodies, projectiles, sockets, markers, audio and damage use that displayed world. Give menus UI time. Preserve hit stop and authored slowdown.
2. **World and combat.** Publish lifetime, pose, motion and membership changes where they happen, keyed by run and occupant generation. Give spatial queries one ordered interface. Preserve the existing wing gather and contact ordering. Move every hit reader to captured facts before removing duplicate projectile membership. Keep passive targets, old save identities, friendly fire, physical tow and authored boss rules. No full-world pass to rediscover a changed subset.
3. **Delivery.** A picture follows its required structural changes and hit events. Bound packing, transport, application and deferred work. On overflow rebuild whole groups from a known state. A late packet from a former world cannot mutate the new one. Keep optional observation out of gameplay and count response at actual presentation.
4. **Rendering and loading.** Use the existing native draw path and retained records. Keep separate color and shadow visibility. Reserve the real fitted hull, socket, geometry, materials and pass variants before reveal. One device budget owns compile, linking and uploads. Retain offscreen casters. A viewport change is committed together with the complete image and input mapping. Zoom changes projection. Preserve the last valid view through suspended sizes.
5. **Screens, effects and audio.** Rank on meaningful changes and project moving elements each displayed frame. Reuse the HUD scheduler and cue owners. Avoid per-frame DOM reconstruction and layout reads. A failed or unavailable effect cannot cancel gameplay. Give each warning, selection and overlay one owner and a clear end condition. Every visible or audible choice stays with Codex.
6. **Runs and persistence.** Prepare one candidate privately. Publish only on a coherent first picture. Failed attempts leave the prior flight usable. Keep page storage bound to the committed campaign and generation. Capturing cannot settle a claim, change salvage or drop a tow. Restore pending gameplay in order and compare with uninterrupted play through the next ticks. Retire restore exceptions individually. LIFE-27/28, LIFE-34/35, LIFE-43/45/46 and LIFE-W10/11.
7. **Architecture and authorship.** One writer for a value keeps a hit or a payment from happening twice. Its current location is open to question. An existing hull, card or place can expose the tradeoff. When a test fails, what player promise was it protecting? A changed design may deserve a different expectation. Following the callers shows when the old path can go.

## Running the work on one laptop

Builders commit focused, checked repairs as soon as they work. Use the [verification guide](../../../docs/AGENT_FAST_LOOP.md#land-a-change) to choose any shared route, replay or hardware check. One verifier covers the affected boundary. Keep the independent reviews specified by the active assignment. See [how to run a batch](BUILD-RULES.md).

A whole-directory cleanup needs an actual list of surviving files before it can go to a worker. Only a player-facing improvement in the same product justifies moving the Play version.

## Current release and known limits

**15 December, 18:28 Eastern.** Play selected `69e076d9ba3c` for both modes, including its matching host. Foundry Final was the test name for that combined release. The two earlier shortcuts were redirected to Play. Both modes and Play Again loaded. With Hitch and Autocannon S on Easy, Iron Maw fell and round 6 began. Pin and Plow worked. One resize from 1280×720 to 1440×810 filled the screen. The intermittent corner failure remains open. This run averaged **20.4 fps**, with a 50 ms median frame, a 350 ms worst gap and intentional world pace 0.879. This is below target.

The full Adventure job and return were demonstrated on an earlier build. Its 420-credit payment, cold return with 5,420 credits and 3/12 cargo do not establish continuity on the selected pair. The failed periodic capture retry fix `306f4f20e86` passed focused tests and is absent from that selection. The next release decision includes it and the full Adventure route. Preserve compatibility for an active Switchyard repair. A rollback to an older version can discard a dispatched crew’s position.

**Why the work crosses domains.** Earlier laptop runs saw CPU drawing of 18 ms in a fight and 25.25 ms at Helios. GPU world cost was 16.4 ms and 26.63 ms respectively, with 8.25 ms more for the final image in the fight. The separate dense simulation took 17.81 ms per step, including 5.65 ms AI and 5.00 ms physics. These were different workloads. Foundry glass replay cannot explain Helios. Picking one slow loop and declaring success misses the other independent costs.

**Keep the earlier negative results.** A getter on every alive read and a per-cell WeakMap selection worsened a dense step from 18.71 to 20.35 ms. Grouping 301 fixed bodies while still polling them at every time boundary worsened another step from 15.88 to 17.52 ms. Both attempts were removed. Publish changes directly. Preserve the existing wing gather, mapped surfaces, retained radar ground and chip carriers. Do not repeat experiments or implement a second copy of a system that already exists.

**Reading history.** The partial TIME-22 landing covered rope timing. TIME-22a owns the remaining input router. Existing work on shader readiness, grid reuse and postprocessing did not finish LOAD-20, SIM-7 or DRAW-14. The current jobs start at the surviving code. Earlier release comparisons and trial details remain in Git at `ab81c8f078d`. Update this section in place when the selected release or a technical decision changes.
