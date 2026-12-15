# SpaceFace engine target • 12 December 2026

Read [the build map](../../../build_map.md) for the game, [invariants](INVARIANTS.md) for the contracts and [the frame and loading plan](../../../plans/first-hour/PERFORMANCE-PLAN.md) for costs and job links. This is the implementation map for those contracts. The [job registry](../../../plans/first-hour/fh2-jobs.json) is the sole work list.

The reference scene is a rope release through a charging wing. The pilot should see the cable leave the hardpoint on the same picture as the rock, hear one impact for each real contact, bank the correct cargo and fly out through the wreckage without the clock falling behind. The same engine must also handle a quiet port with a full save and a jump into a busy yard. Optimise the three cases separately.

## 1. Frame ownership

| Owner | Inputs and outputs | Hard boundary |
|---|---|---|
| Main thread | Input edges, presentation clock, UI, audio and the existing WebGL2 renderer | Sample a quick press and release even inside a slow frame. Submit the latest coherent picture. No synchronous save or worker join here. |
| Simulation worker | Ordered intents, authoritative 60 Hz state, physical contacts, membership changes, committed outcomes | A tick commits once. Graphics quality cannot change AI choices, hit timing, custody, inventory or lifetime. |
| Asset and save workers | Decode immutable packages, serialise immutable save captures, report completion or cancellation to the current owner | Tag every result with identity and generation. A late result may release its own resources only. Never transfer an active simulation buffer to storage. |

Keep the shipped renderer and one simulation worker. Remove the old requirement for OffscreenCanvas, a WebGPU rewrite and a second Rust spatial grid. Those ports would move substantial work while leaving the observed fixed-step and upload costs in place. The present unit of change is a whole loop or an ownership boundary.

## 2. Simulation and contact

- **Already built.** `transformTable.js` owns the transform slots. `crowdCore/coreTransformTable.js` can back them with the core's linear memory. `ColumnVec3` exposes positions to the cold object shell. Keep stable iteration order independent of freed slot numbers. Generation and lifetime must survive reuse, world replacement, capacity growth and a second simulation on the same host. A typed view cannot outlive its backing store.
- **Broad phase.** Use `spatialQuery.js` and `csrGrid.js` for current-world neighbourhoods. Process births, despawns and displacements after the grid build exactly once. Swept queries must cover the whole segment plus both radii. Keep the ordered ship-only view in `ai/core/brain.js` while its subset, update phase or ordering differs. Share the same grid builder. Replace a second build only when one view answers both queries without filtering every projectile for each ship. Tagged and owner lookups belong to the entity index.
- **Projectile flight already runs outside Rapier.** `core/projectileFlight.js` integrates. `combat/projectileFlight.js` describes range. Move sweep candidates and time-of-impact resolution onto those flight columns, keep the earliest hit with deterministic ties and freeze the hit before returning a slot. Handle a pierce or bank along the unspent segment. Migrate threat prediction, mine sensing, kill attribution and drawing before removing an entity shell. No second ghost body.
- **Physics.** Rapier owns rigid motion. Deliver each shove and angular impulse once. The impact arm is a physical Y cross product and the game yaw has the opposite sign. Point impulses and shunts already have a torque owner. A burst can extend a stun, without replaying the torque from earlier hits. Separate the authoritative plane from the visible pitch and roll. A broken hull keeps its useful mass, attachment, salvage and momentum in the bounded body set. Fine fragments are pooled visuals. Wake on force. Never sleep a tumbling, targeted or tethered hull to recover budget.
- **AI.** Measure classification separately from sensing and deciding. Classify the current actor once, produce pack and individual ranges in the same ordered walk, retire invalid lives immediately. The split sensor query serves separated wings. Hostility, cover, cloak history and target choice remain per observer. A retaliation, warning, role change, grapple or imminent collision invalidates on that tick. Stagger expensive strategic choices by stable actor phase. Steering, avoidance and counterplay run every tick. Do not cache an ordered pair's hostility across an intervening law or combat event.
- **Bursts.** A simultaneous kill resolves credit, releases, removals and economy in event order in the current tick. Consolidate repeated index repair, compact once and detach the dead picture immediately. Defer only disposable presentation teardown, optional redecoration and serialisation of already captured state. No deferred damage or despawn cursor.

## 3. Publication and time

`wholeSimBrowserWorker.onSimStep` currently writes both `simPoseTable` and `renderTable`. RTB2 has eight slots. A second double buffer would make this worse. Keep writer and reader paired in each migration.

1. Share the same immutable roster for the point in the step where the two writers publish. Verify live identity, order, generation and omissions first. When order or membership differ, share the expensive membership lookup and retain each view's order. Maintain independent failure handling. An absent, overflowed or busy optional writer must never starve the working transport.
2. Add the structural sequence, player scalars and omitted-life coverage used by `presentationWorld` and `simLaneMain` to the versioned publication. Use the same representation for a shared ring and the transferable deployment path. Preserve support for hosts without isolation while shipping isolated builds where possible. Do not silently run the simulation on the UI thread.
3. Have `presentedFrameRecord` and `worldFrame` select one valid bracket per displayed frame. The worker owns the target tick: its free-running `FixedStepClock` steps the simulation at 60 Hz (at most four catch-up steps per turn) and every committed step is published; main's `DisplayClock` samples one presented moment per displayed frame from that published stream (TIME-7, TIME-9). Pause, context restore, teleport, seat change and origin change break the bracket. No interpolation across a recycled life. Draw camera, hull, tether, shadow, hit cue, minimap and audio emitter at that moment (TIME-13). Advance real-time menu animation independently. Use published time when a bracket runs dry. Record the deficit; a saturated worker is never hidden by slowing gameplay (the kept heavy-fight slow-down is a deliberate time effect, not a stall guard).
4. Keep ordered reliable messages for inventory, saves, acknowledged input, transitions and lifecycle changes. Pose traffic may skip old pictures. Acknowledgements and transactions cannot. Retire the pose writer and extra snapshot readers only after migrating the last consumer of sequence, transfer fallback, lag handling, vitals and cancellation. A rejoined sector must never resurrect a dead id.

## 4. Arrival, rendering and cost

**Cook once.** At asset build time emit stable content hashes, packed geometry, material families, LODs, bounds, collision references and attachment names. Bake static detail. Atlas only compatible surfaces with the same UV policy, colour space, sampler, mip use and lifetime. Count uploaded bytes, sample cost, batches and visibility together. A single large atlas that forces a whole sector into memory to draw a starter ship is a loss.

**Declare the playable set.** The title overlaps likely shared work with idle time. The chosen arena, ship, fitted gear, saved state and preset close over the actual playable set. Swarm includes later bosses, projectiles, breakage, refits and drops available without a transition. Adventure includes reachable approaches, claimed sites, the immediate mission cast, and entry traffic. Prepare the next sector behind its real transition. Exclude unrelated venues and menus. Keep a phone-specific resident set. Budget CPU and GPU memory separately.

**One readiness owner.** Use the existing load session. A frozen set of required lives feeds the ordinary mesh builder independently of the mutable streaming queue. Join by context generation, content, material variant, pass, preset and target format. Distinguish program link, geometry upload, texture residency and attachment of the actual authored body. Batch one lighting setup across compatible program issues. Join completion once per group. A reused program does not prove new geometry is resident. Touch the unique resources in their live passes before release. Skip a second whole-scene traversal on an unchanged roster. Dirty edges come from new life, loadout, material, target or context. No per-draw readiness checks or placeholders.

**Respond to failure.** Cancel the superseded launch, keep the save intact and let the player retry or back out. A mesh queue yield must not let live traffic displace the rest of the required cast. Keep a real content failure distinct from a retired owner. Rebind valid resident packages on restart. Never reuse a disposed root, an old promise or a GPU receipt across context loss.

**Submit.** Route compatible rigid bodies into the existing instance layer by geometry, material, pass state, visibility cell, shadow policy and LOD. Use changed ranges and one pose bracket. Animate nozzle heat, hull damage, faction marks and hit flash through instance attributes. Keep unique rigs, capes, articulated jaws, selection and cable sockets on their actual attachment transforms. Static merge is for fixed scenery. Transparent depth ordering, object picking and occlusion still apply. Collapse redundant batchers by migrating their real callers, preserving existing coverage throughout. Measure prepare and submit time, uploaded spans and moving frame gaps alongside draw count.

**Light and effects.** Fixed shader layout, bounded event-light slots and a shared light field per I19. The nearest hard impact earns a short light, a directional vent and one slow, readable slab. Distant hits share the pool. Protect incoming fuse, rope tension, exposed core and collision warnings before decoration. Keep the existing preset until moving GPU cost supports a higher native raster. A frozen still can isolate a pass, never certify flight.

## 5. Integration order

Work on independent owners in parallel. Prioritise eliminating a duplicate pass ahead of shaving arithmetic inside it.

| Slice | Change and removal | Smallest useful check |
|---|---|---|
| Launch | Replace repeated uncached link, buffer and field-stock work with one group per unique requirement. Remove old reissue loops as each consumer moves. | Selected ship changed during prewarm, queue reorder, cold launch, restart, bad asset then Retry, saved loadout |
| Crowd | One classification result, one ordered spatial view per genuine query domain, column sweeps, one death consequence per life | Fixed 60 Hz crowded bench with the same seed and density, a real multi-contact throw, a carrier death during a wave |
| Publication | Share roster and generation lookup, migrate pose-only fields, retire duplicate writer | Non-isolated transfer, reader skipping ticks, recycled id, lost context, save and Continue with live tow |
| Picture | Bind instances once, update dirty spans, share attachment sampling | Moving ship and rope against the near gate, Warden shield and damage cue, selection after a pool reuse |
| Persistent world | Snapshot after intent commit, serialise off thread, resolve one save generation, restore once | Busy yard, jump with freight, invalid old slot, reload during a job, no duplicate wage or owner |

See [budgets and live results](../../../plans/first-hour/PERFORMANCE-PLAN.md). The old inventory date, queue counts and external tool names are historical. The actual owner in source, the next change and its playable consequence belong in the corresponding brief.
