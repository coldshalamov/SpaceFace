# Rendering

## Where to change the first frame

- `renderer.js` connects the live scene, camera and loading session. Change which roots and pools appear in `openingScenePlan.js`. GPU preparation and final capture consume the same generator.
- `shipEffectPools.js` owns instanced contact shadows, lamp flashes and shield shells. Import it directly when testing those effects. `worldFrame.js` supplies their clock. The VFX owner samples the camera radius once per frame.
- `openingPlanCapture.js` retries a changed selection and rejects a superseded world before publishing the plan. Read the current cohort at publication because reopening a room can replace it. Test this through `createOpeningCapture` in `test/again-second-opening.test.mjs`.
- `arenaSets/staticDeckGeometry.js` owns material compatibility, transforms, winding and UV copies. The deck builders choose the material and vertex cap. Only projected Foundry steel can omit authored UVs and tangents.

## Cooked places

[The archetype cook](../../scripts/build-archetype-table.mjs) writes the level
tables and one inventory per title, arena or sector under `assets/cooked/places/`.
Each inventory names its packages and gives each record a local tier and budget.
Shared geometry and material descriptions live once in `archetypes.catalog.json`.
Use `readCookedPlace(id)` from [cookedPlaces](../../scripts/lib/cookedPlaces.mjs) in tools
and tests to expand one place. Flight uses only the cast in `archetypes.index.json`.
The index also names each inventory and its preset totals. The worker and renderer share the sorted union of
level and place keys through [archetypeKeys](../../src/data/archetypeKeys.js).
Zero means unnamed. Regenerate with `node scripts/build-archetype-table.mjs`
after editing the cast or its packages. The release gate runs the same cook
with `--check` and rejects stale, missing and orphaned outputs.

Each Swarm set combines the mode, one arena and every boss pack. The cook
checks opening and reinforcement plans through the last endless round, plus
roster alternatives, drops, crowd families and debris. The set also covers
Bench hulls and fittings, wrecks and fragments, tells and effects. The title
set covers the painted wall, doors, both spray mark densities and the two
hulls the title can prefetch.

Look up a record by its archetype key. Its `budget` counts instances. Package
keys resolve locally to the asset ID, release GLB, parts, sockets and texture
references. Texture paths in a package are relative to its GLB. Place
`bytesByPreset` counts geometry once per package and textures once per image
hash, plus decoded title images. Record totals overlap. Procedural families
carry no package bytes. These estimates exclude runtime allocations such as
instance buffers and render targets.

## Worker timing and pose history

The [worker](../../src/core/wholeSimBrowserWorker.js) publishes a fixed 60 Hz
simulation step into the [render table](../../src/core/renderTable.js) (version 10).
Each slot carries `rate`, the mean speed applied over that step, and `deadlineMs`,
the scheduled crossing on the shared epoch timeline. A late wake can publish
several steps together. Each keeps its own deadline, including when work is
deferred to another wake. `wallStampMs` remains the actual publication time
for DisplayClock.

[Flight pacing](../../src/core/flightPacing.js) checks the committed ship roster
once per step. Fourteen hostiles within 420 units (a full picture) request 0.88×, until ten are left. It is the clock alone: no grey, no muffle. Attack and release
ease over 440 ms so the first fully settled step fits within half a second.
Telekinesis and pause still take precedence. An early telekinesis action spends
the partial tick once and starts the next interval at the action.

Both readers expose the newest four ticks through `bracket(timeS)`. The shared
reader samples the eight-slot ring. Transfer packets carry only missing slots
in that window, which main copies before returning the buffer. A new epoch or
lifecycle cuts the history. The existing display path can still pin its accepted
snapshot and previous tick for the duration of a draw.

## Drawn time

The [presentation runner](../../src/core/presentationRunner.js) opens a
[world frame](../../src/render/worldFrame.js) at the start of each display
callback, before draining replies. The lane's `readFrameTicks(out)` reads
`out.count` headers into reusable `out.ticks`, newest first. It leaves the
reader's display cursor alone. `wallNowMs` is the callback timestamp plus the
page time origin, on the same epoch as the tick deadlines.

Read `getWorldFrame()` throughout the callback. The record carries the stamped
`rate`, the drawn second `gameT`, its delta `gameDt` and a `bracket` of tick
IDs `a` and `b` with interpolation fraction `alpha`. Each callback contributes
its wall step once, including callbacks skipped by the frame cap. A present
gets at most 0.25 s of `wallDt` and 0.1 s of `uiDt`. The camera and VFX view
`frameClock()` exposes the latter as its wall step.

While running, the clock scales elapsed time by the newest rate and the
smoothed ratio of delivered to owed ticks. It corrects by up to 10% of
that advance toward 1.5 ticks behind the newest commit. Drawn time stays
inside the retained history and never retreats within a stream. A hold
or pause keeps the picture still while UI time runs. A cut reseats the
picture without integrating the jump. A lifecycle or run change clears
the previous history, including any carried cap interval.

The [speed-line overlay](../../src/render/feel.js) advances and redraws its
visible wake on every presented frame. At a 30 fps cap that gives 30 updates
per second. Hidden and idle overlays still skip canvas work.

## Presentation randomness

Seeded presentation noise draws from the one canonical
[mulberry32](../../src/core/rng.js) in `src/core/rng.js`. The canvas-texture,
planet and deep-field background builders import it, and the thruster texture
sampler (`src/render/thruster/textures/sample.js`) re-exports it.

Three presentation streams predate that copy and deliberately keep their own
arithmetic under names that say so, because switching them to canonical would
change what the player sees or hears: `mulberry32ZeroSeed` in the illustrated
stencil and wear builders (seed 0 is kept rather than mapped to 1),
`mulberry32UnsignedZeroSeed` in the bark voice and fragment-family builders
(unsigned `>>> 0` state, seed 0 kept), and `mulberry32PreAdvanced` in the
station bar contacts (state starts advanced by the mulberry constant and mixes
in place). The simulation fallbacks in asteroid motion, mining and salvage are
separate again and are not presentation code.

## Flight arrivals and fitted parts

After the first playable frame, [the renderer](../../src/render/renderer.js) checks
resolved spawn receipts against the live roster. A nearby arrival takes one place
in the existing mesh queue. Unknown identities and conflicting mounted occupants
still trigger a full reconcile. Distant bodies can enter range without another
spawn event. A moving body without a mesh gets a new check when it crosses a
64-unit cell, even with the camera parked. Periodic discovery still covers
neighbours without presentation rows. Releasing a streaming hold wakes discovery.

[The parts library](../../src/render/partsLibrary.js) tests each stationary hull
against the changed view before revisiting its pooled parts. Those parts keep
their matrices while the hull stays in view. Crossing the visibility boundary,
changing detail, fitting new parts, taking damage and repairing the ship all
refresh its submission. A held camera can still see a change of fittings.

## Loading, arena sets and shadows

[The renderer](../../src/render/renderer.js) installs [warm and prefetch methods](../../src/render/load/warmPaths.js)
on the same `render` object that handles menu, save and wave events. They start
the roster and opening warmups, park hidden roots and release them at teardown.
[Shared helpers](../../src/render/load/warmShared.js) select hulls and request
authored assets for both warmups and live admission. The [flight cook](../../src/render/flightCook.js)
still controls when the opening roster joins the live scene.

[Arena sets](../../src/render/rendererFoundrySet.js)
reconcile the scene with the current run, advance the Foundry machines and
update the other arena stages. [Shadow policy](../../src/render/rendererShadows.js)
positions the shadow camera, selects casters and tracks lights and receivers.
Both use [shared renderer helpers](../../src/render/rendererShared.js).

During flight, an active realtime shadow map refreshes on the same present
when casters, the light frustum or the snapped follow point change. Pending
refreshes stay armed until drawn. A clean map reuses its depth texture. This
rule applies in space and in the Foundry at every frame cap.

## World matrices

[The presentation pass](../../src/render/presentedSceneMatrices.js) updates moving
scene roots once for colour, bloom and shadow depth. A placement owner calls
[`freezeStaticTransformRoot`](../../src/render/staticChildMatrices.js) or its
`Marked` variant after freezing the children. Only fully rigid placements leave
the frame loop. The Helios gantry and tugs can animate their buffers while the
dock stays parked. A temporary cull freeze never registers a placement.

After changing a frozen transform, call `updateMatrix()` on the changed node.
The highest changed ancestor updates the branch once. Hidden changes remain
pending until reveal. Shadow scheduling reads the same changes even outside
the view camera. Adding a child returns the placement to the moving pass so
attachments follow their owners. Scene disposal releases the bindings and
the listeners that track light targets.

## Crowd draws and lighting

The [instance layer](../../src/render/instanceLayer/instanceLayer.js) chooses the
carrier from the number of geometries in a crowd range. One geometry uses
InstancedMesh with per-instance surface attributes. Several geometries use
BatchedMesh with a surface texture and a matrix per joint. Each crowd draw shares
one material per compatible surface key and carrier kind. The prewarm and live
carriers use the same shader hook. Three binds each batch's finish texture after
its colour texture on every draw, even when the material stays bound. Retiring a
carrier frees its own buffers and texture. The last carrier releases the material,
and context loss clears the cache. Other instances borrow their source material.

The rock pool lives in the same module.

The [Nocturne bridge](../../src/render/nocturne/bridge.js) sets the GPU point-light
count to two. The [dynamic light pool](../../src/render/dynamicLightPool.js) changes
which requests occupy those lights. An impact can keep its emissive mark without
lighting the nearby hull. The number of requests can exceed the number of lights.

For opening readiness, the [load session](../../src/core/loadSession.js) tracks
shader, mesh, upload and presentation work separately. A linked program can be
shared by a hull whose geometry has yet to upload. See
[I18](../../design/program/engine/INVARIANTS.md#2-rendering-and-readiness)
for the planned reveal condition.

## Package geometry after upload

Flight and previews can draw the same package on different WebGL renderers. After
upload, [residencyManager.js](../../src/render/residencyManager.js) can release CPU
arrays that the immutable package can supply again. Position, index and other
CPU-required attributes stay available. [packageCpuDetach.js](../../src/render/packageCpuDetach.js)
tracks which renderers have usable buffers for the released data.

A single-surface [crowd carrier](../../src/render/instanceLayer/instanceLayer.js)
registers its geometry as a view of the source. They share the package mark and
vertex buffers. The carrier owns its instance data and its own vertex array bindings.
An ordinary clone that copies the mark has no claim on the source's buffers.

Three can upload an empty array during projection, before the draw guard runs.
[The vendored uploader](../../vendor/three.module.js) reports the allocating renderer.
The guard skips that renderer's draw and queues a refill from the source package,
even when only a carrier is visible. A renderer with a valid upload keeps drawing
while the donor loads or if its layout fails validation.

After validation, `invalidateGeometryUpload` drops the empty allocation and clears
the source and view bindings on the affected renderer. The next upload uses the
restored arrays. Recovery never dispatches `dispose` on live geometry because
listeners use that event to retire dependent resources.

## Opaque draw-list state counts

[`opaqueStateSort.js`](../../src/render/opaqueStateSort.js) counts what each sorted opaque list costs
per draw: `draws`, adjacent `switches` between program ids, adjacent `materialSwitches` between
material ids, distinct `litMaterials` (built-in lit classes: standard, physical, lambert, phong,
toon — the classes the flight program table binds lit surface programs to) and distinct
`effectMaterials` (ShaderMaterial/RawShaderMaterial or unlit). The `last*` fields report the most
recent list; the `passes` array tags the same cumulative counts by the active render target (for
example `canvas` or `depth:1280x720`) so shadow, depth and colour passes stay separate. The
transparent comparator is pairwise and never sees the list, so it is not counted.

[`presentationRunner.js`](../../src/core/presentationRunner.js) diffs the counters across each
presented frame and publishes `opaqueDraws`, `programSwitches`, `materialSwitches`, `litMaterials`
and `effectMaterials` on the frame sample (shared with the hitch recorder and frame truth), and
calls `sampleOpaqueSortFrame` on the Tier-1 counters. The snapshot reports it under
`nondeterministic.opaqueSort` (last, peak and total). These are reported counts only; the draw-lane
gate is `renderDrawMs`. `scripts/probe-player-build.mjs --route-only --flight-cadence` prints an
`OPAQUE_SORT` line per door with `renderDrawMs` and the per-frame counts, and stores the same
sample on the cadence evidence in `report.json`.

The frame budget, the gates that read it and the dated readings live in
[`plans/first-hour/PERFORMANCE-PLAN.md`](../../plans/first-hour/PERFORMANCE-PLAN.md);
[`design/overhaul/10_ENGINE.md`](../../design/overhaul/10_ENGINE.md) owns the playable-flight
acceptance.
