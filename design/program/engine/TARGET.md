# SpaceFace engine target

Follow one Rope release from the key to the collision, the payout and the next picture.
Swarm and Adventure share that path. The expensive cases differ. A pack breaking apart
stresses contact and retirement, a busy port stresses queries, and Continue has to restore
the right ship, cargo and attachments before control returns.

This map describes the running engine. Each **target** points to its owner in the
[work list](../../../plans/first-hour/fh2-jobs.json). See [invariants](INVARIANTS.md)
for the numbered contracts, [playable flight](../../overhaul/10_ENGINE.md) for the
player's acceptance criteria and [performance](../../../plans/first-hour/PERFORMANCE-PLAN.md)
for budgets and dated measurements.

## 1. Frame ownership

| Boundary | Running code | What must survive the handoff |
|---|---|---|
| Device to worker | `src/core/inputCapture.js` captures key and pointer descriptors. `src/core/inputRing.js` queues commands and folds continuous samples between edges. `src/systems/input.js` applies device input. | A tap between frames is still a press. Keep the aim and the life the pilot saw with that press. |
| Worker to page | `src/core/wholeSimBrowserWorker.js` advances the world. `src/core/simLaneMain.js` receives published state, events and durable results. | Only the simulation settles a hit, changes custody or awards cargo. The renderer can miss a picture without repeating any of them. |
| Page to display | `src/core/presentationRunner.js` drives presentation. `src/render/renderer.js` prepares and submits the WebGL2 scene. HUD and audio also run on the page. | Camera, hull, Rope sockets and cues must agree on the body and instant shown. |
| Loading and saving | `src/core/loadSession.js` scopes opening work. `src/save/saveSystem.js` coordinates save capture and the save worker. | A result belongs to the launch or save generation that requested it. A canceled launch cannot replace a later world. |

The player boot in `src/main.js` checks cross-origin isolation, shared memory and WebGL2
through `src/core/bootCapability.js`. The worker owns the simulation even if the display stalls.
A fresh seeded worker for New Game and Again (target, LIFE-43) and a separately staged
restore for Continue, Load and F9 (target, LIFE-45) replace in-place run changes.
An Adventure crossing stays in the same worker (target, LIFE-49).

## 2. Simulation and contact

**Order.** `src/sim/schedule.js` declares the systems, modes, clocks and update order.
`src/core/authoritativeSimStep.js` applies input and runs the scheduled updates in one
loop with optional recording. AI precedes flight, weapons precede physics, and physics
precedes combat and the tether gameplay update. A Rope already attached applies its
spring before the native solve. A new press and an existing constraint enter at different
points in the step.

**Identity.** `src/core/entity.js` recycles ids and stamps each occupant with a generation.
`src/core/transformTable.js` stores current position, previous position and velocity in
columns. `ColumnVec3` exposes a vector view. The linked slot order preserves spawn order
when a slot is reused. Keep the occupant generation with any reference that can outlive
the step, including a delayed hit and a draw binding.

**Candidates.** `src/core/spatialQuery.js` builds the step query with `src/core/csrGrid.js`,
caches cover and tracks mid-step changes. `queryStepCandidates` handles a radius or a
segment. Consumers still use `src/core/spatialHash.js` too. Moving the core, combat and AI
readers (target, SIM-12) and the remaining readers (target, SIM-13) retires that second
grid. Preserve candidate order and the exact narrow test. A bolt crossing a cell boundary
and a pilot looking for cover need different tests.

**Bodies and shots.** `src/core/sg02DynamicBodyOwner.js` owns the Rapier bodies.
The attachment, contact, sleep and floor rules live under its physics helpers (I9–I11).
Plain bullets fly outside Rapier. `src/core/projectileFlight.js` holds a module-level
`ProjectileStore` from `src/core/projectileStore.js` and runs the flight kernel.
`src/core/physics.js` sweeps for hits. Store ownership per world (target, SIM-17)
and removal of the plain bolt entity shells (target, SIM-21) are separate changes.

**Consequences.** `src/systems/collisionConsequences.js` listens for physical impacts.
Damage, ownership and rewards belong to the deciding step. A rock released into another
ship needs the original actor, contact direction and closing speed even if the rock breaks.
Capture bolt hit data before listeners can change it (target, SIM-18).
Pilot sensing by occupied wing (target, SIM-23) and one helm decision per pilot life
(target, SIM-24) must preserve warnings and urgent responses.

## 3. Publication and time

1. **Earn a step.** The worker runs `FlightStepClock` in `src/core/flightPacing.js`,
   derived from `FixedStepClock` in `src/core/clock.js`. A turn can take up to four
   fixed 60 Hz steps within a 14 ms work budget. Extra whole debt is shed and the
   fractional phase survives. Three or more hostiles within 900 world units request
   0.88× speed with a 440 ms ease each way. This is a gameplay effect. A slow display
   never supplies the target tick.
2. **Publish the result.** The shared flight path writes RTB2 in `src/core/renderTable.js`.
   Version 10 has eight slots. A slot includes body rows, player vitals, structural
   sequence, beams, tether and projectiles. Each scheduled step carries its mean rate
   and deadline separately from the actual publication timestamp. A frozen keepalive
   consumes a scheduled slot without publishing a new gameplay picture.
3. **Read a picture.** The reader offers four ticks of history. Main's `DisplayClock`
   still blends from the latest publication timestamp using the page's eased rate.
   `src/render/snapshotFence.js` selects the display sample. The renderer uses both
   `src/render/presentedFrameRecord.js` for poses and camera and `src/render/worldFrame.js`
   for time. Building the common record in the frame host (target, TIME-9), moving
   hulls and combat off DisplayClock (target, TIME-10) and removing the page ramp
   (target, TIME-11) keep every drawer on the same bracket. Snap across a change of
   world or occupant. Never blend a new ship from the position of a dead one.
4. **Deliver facts in order.** `src/core/leanTransport.js` consumes ordered ring records,
   overflow data and durable messages alongside the replaceable picture. A skipped pose
   cannot cancel a save, press or reward. Gating each picture on its required event
   prefix belongs to the publication change (target, LIFE-27).

The transport can also send an RTB2 roster by transfer. The compact PSE1 codec in
`src/core/simPoseTable.js` serves the pose-only case without a render-table writer.
These are alternatives to the shared roster. Retiring the pose codec (target, LIFE-8)
and restricting the player transport to shared RTB2 (target, LIFE-W2) have different scope.

## 4. Arrival, rendering and cost

**Opening.** `OPENING_ADMISSION_HANDLES` in `src/core/loadSession.js` lists the waits
for shaders, meshes, residency and first presentation. `src/render/pipelineReadiness.js`
and `src/render/residencyManager.js` still stage and guard draws. A shader link says
nothing about whether a particular mesh and its textures reached this graphics context.

The Swarm and title sets (target, LOAD-10) and Adventure and player sets (target, LOAD-11)
specify what can appear before the next transition, including later waves, fits and
breakage. The load session will join the required set once and check a hidden frame
for zero new links and first uploads before reveal (target, LOAD-16). The per-context
link gate owns completion and stock-program recovery (target, LOAD-20). A context
change invalidates the old GPU work. Keep the save available on failure.

**Submission.** `src/render/instanceLayer/instanceLayer.js` uses InstancedMesh for
a single geometry and BatchedMesh for multi-geometry fittings. It also owns the rock
pool. `src/render/rigidOpaqueBatch.js` remains a separate path (target, DRAW-10).
Retained bindings (target, DRAW-8) and a visible list per view (target, DRAW-27)
must preserve articulated joints, picking, transparency and shadows.

**Materials and light.** `src/render/materialLibrary.js` names surface roles.
A material family registry with shared shader inputs is planned (target, DRAW-12).
`src/render/nocturne/bridge.js` sets `NOCTURNE_GPU_POINTS` to two. The pool in
`src/render/dynamicLightPool.js` assigns requests to those lights. Routing every
effect light through it remains work (target, FX-11). Keep the impact, fuse and
Rope cues readable when a request loses its light.

**Cost.** `src/render/opaqueStateSort.js` counts program and material changes and
distinct lit and effect materials within opaque passes. Read those counts alongside
uploaded bytes, preparation, submission and GPU time. The [rendering guide](../../../docs/systems/rendering.md)
explains what the counters cover. The moving fight on the reference laptop decides
whether the pilot can see and control the result.
