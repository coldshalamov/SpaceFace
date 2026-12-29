# CPU, parallel execution and loading

**Reference cards.** Check [current owners](../../../build_map.md#work-in-progress) before reusing a probe. The old sprint and its branch sequence are retired.

Print one job with `node scripts/engine/render-port/queue.mjs --job=A3`. Run `node scripts/engine/render-port/check.mjs A3` with your edited paths after `--`. These groups exercise existing contracts. Add the direct comparison for the code you change. [Commands and decisions](CHECKS.md) · [Renderer](WORK.md)

## A0 Find what holds up the next picture

**For a measured simulation problem.** Use the optional Swarm 6 handoff in CHECKS. Worker step includes packing. Main total contains its substeps. This in-process run omits message transport, real scheduling, rendering and display. Treat heap growth as a clue.

- Run `node scripts/engine/render-port/costs.mjs $capture` on a recent matching play-route directory. Without one, use the two opening routes in CHECKS once for the batch. Older captures can suggest a first edit. Separate Swarm combat and Adventure traffic. Keep failures, wait time and missing fields visible.
- In the slow windows use existing `src/core/frameTruth.js` and the frame ledger. Follow one input sequence through receipt, worker drain, simulation tick, pack, publication, main apply, camera, preparation, effects, draw/post, HUD and first correct submission. Join by generation and tick. Mark work that overlaps, queues, wake-up delays, picture age and gaps. Inspect individual slow frames before changing scheduling. Never sum group percentiles or call submit time GPU time.
- Late ticks with a free GPU → A2/A3. Timely ticks and old pictures → A1. Expensive preparation, submission or HUD → A4. Long first use → C0. Measured device pressure → R5/R6. Missing GPU time stays unknown. Compare frozen and moving frames, or 720 and 1080 on the same scene, only if that distinguishes causes. Restore full quality for decisions.

**Exit** · Pick the first expensive dependency per mode and start editing. Assign independent CPU and renderer jobs now. Start A6 input tracking before any scheduling change.

## A1 Remove waits and repeated work at the simulation boundary

**Transport owner · src/core/simLaneMain.js, renderTable.js, simLaneSharedCommands.js, simEventRing.js and src/runtime/simWorkerChannel.js.**

- Follow a reply from writer to reader. Measure copied bytes, pack/apply time, queue depth, skipped epochs, retries and age at submit. Check the existing shared table and lean roster actually bind on each target. Fix bypasses and duplicate serialization first.
- Reuse the table's versioned slots. Publish completed rows and a generation atomically. Read a consistent snapshot, interpolate valid history and reuse the last complete view on contention. Keep bounded retries. Coalesce superseded poses only. Preserve lifecycle, command edges, event order, acknowledgements, tick ownership and roster changes. Never block the UI on a worker.
- Test wrap, stale slot, changed occupant, spawn/despawn, full ring, restart, pause and fallback without shared memory. Preserve the existing transferable path and feature detection. Do not add a second command stream.

**Exit** · A1 wide plus direct shared vs fallback replay. Same ordered results, no torn pose, improved copying or age without added input lag. Reuse the short handoff comparison for CPU cost. Check actual queue age in A6.

## A2 Make the serial kernel cheaper before splitting it

**Simulation owner · npm run fight with --profile on the affected scene, then one measured system and its callers.**

- Use the per-system table to select a hot loop. Look first at repeated full scans, nested queries, per-entity objects and temporary arrays. Reuse the live index in `src/core/entityIndexRead.js` or the system's existing grid. Update moved, spawned and removed entries once per tick. Reuse typed scratch arrays, stable IDs and dirty spans where they save real work.
- Compare to the original traversal on a seeded dense fixture and at cell boundaries, including teleports, oversized objects, ties and recycled IDs. Preserve exact order, precision, dt, collision results, events, RNG draws and save shape. No blanket conversion to float32 or skipping active actors.
- If one loop still dominates, separate read-only inputs and bounded outputs for A3. Leave the rest of the game alone. Remove the slower implementation from production once the comparison passes.

**Exit** · Same state hashes and counts on matched fights, same ordered answers in the fixture. Compare step p95/p99, spikes and allocations. If the bottleneck moved, follow it.

## A3 Parallelize independent work with deterministic results

**Jobs owner · take one hot kernel from A2.** While A2 works, write its serial oracle and reverse-completion test. Draw the actual read/write dependencies for that tick. Only schedule independent work such as broad-phase candidates or read-only steering scores. Keep authoritative mutation in the simulation worker.

1. Freeze inputs for a tick. Partition by stable ranges into disjoint preallocated outputs. Reuse persistent workers and shared typed arrays where supported. Send small range descriptors. Measure dispatch, copies, wait, reduction, memory and lost main-thread time. Keep small jobs serial.
2. Reduce by original stable order, never arrival order. Commit once. Keep RNG use, physics resolution, commands, events and saves with the owner. Fence by generation and tick. On late or lost work invalidate the old output, recompute required ranges serially in safe storage and ignore stale replies. Never recycle a writable slot while an old job can touch it. No wait on the UI, no discarded authoritative tick.
3. Replay identical input with serial (0), then 1, 2 and up to 4 helpers **one configuration at a time**, capped by real spare capacity. Test reversed, delayed and duplicate completions, worker failure, no shared memory and save/reload. Compare per-tick state, RNG, event and command order. Stop at first divergence.
4. Keep the smallest pool that repeatedly beats optimized serial end to end with A6 intact. Keep serial alone if tied or slower. Try WASM SIMD only on a remaining compute-heavy contiguous kernel. Include conversion and startup cost and require exact authoritative answers. No second simulation engine.

**Exit** · A3 plus the kernel's new equivalence test. Report the winning width and inclusive step tails. Existing scheduler tests alone cannot validate new parallel code.

## A4 Shrink main-thread preparation, UI and submission

**Presentation owner · src/render/presentationWorld.js and the top measured binding, effect, HUD or draw producer.**

- Split `renderPrepareMs` from `renderDrawMs`, `applyMs`, `vfxMs` and `uiMs`. Match a frozen frame to a live one. Instrument only a missing boundary. Compare changed rows, traversals, bindings, calls, uploads and GC. Reuse transforms and material bindings across unchanged epochs. Flush only dirty spans.
- Invalidate on camera, occupant, device, visibility, viewport and quality changes. Keep current pointer and camera work on the fast path. Batch stable opaque draws by pass and material. Preserve transparent order, effect timing, lights, hit cues, text and object identity. Avoid DOM layout reads after writes. Coordinate draw changes with R6.
- Compare unchanged, moving and recycled actors, opening HUD and first combat. Check equal visible counts, stable IDs, target position and images before retaining a change.

**Exit** · A4 wide and the relevant frozen comparison, then one shared moving check in A6. Try A5 only if main-thread contention remains.

## A5 Test a separate render worker only when it can help

**Lead · one reversible experiment behind the current device boundary.** Keep simulation on its own worker. First compare identical backend and prepared frame with rendering on the main thread and in a persistent worker. Do not change backend during this comparison.

- Detect worker, canvas, device and transport support. Transfer a fresh canvas before obtaining a context. Main owns DOM, pointer, accessibility, resize and focus. The render worker owns its context, caches and device recovery. Deliver newest complete picture plus ordered resource/lifecycle changes. Bound outstanding work and count its age. No synchronous round trip per frame.
- Measure copy and queue cost, CPU overlap, frame gaps, input age and memory. Test resize, hide/resume, context loss, failed initialization and late replies. Replace a transferred canvas on fallback, rebind controls once and retire the old generation.

**Exit** · A5 wide, fallback and A6. Drop the experiment if it adds a frame of lag, changes the picture or merely shifts the same wait. Do not maintain two renderer implementations.

## A6 Prove responsiveness during motion

**Lead · establish before changes, reuse at integration.** Follow one trusted press through the correct ship life to the first submitted visible result. `scripts/measure-input-latency.mjs` watches thrust. Cover aim, fire, release, controller edges, camera turn, tow and pause/resume where affected. Inspect incorrect, lost, repeated and censored inputs. A submit witness cannot measure physical display scanout.

- Reuse the same moving Swarm and Adventure cases, controls, camera, device, quality, cadence and load. Check worker steps, picture age, main and GPU headroom, first control, p95/p99 intervals and gaps ≥50 ms. Check for uneven motion between good-looking stills. A short sample finds regressions. Keep extended runs for an actual winner.
- Existing targets at 60 Hz include p95 ≤18 ms and p99 ≤33.4 ms picture intervals, zero game-caused gaps ≥50 ms, worst active ten-second world pace ≥0.99 and physical input ≤50/75 ms p95/p99. Name the actual measured endpoint and missing evidence. Never promote a responsive cursor over a late world.

**Exit** · A6 wide and matched live results in both modes. If behind, return to the first late dependency in A0. Apply this check to WebGL improvements even when WebGPU loses.

## C0 Get first-use work out of play

**Loading owner · coordinate with R3 and R8.** Separate cold time to first control, warm replay and the first busy transition. Locate the blocking fetch, decode, compile, upload or allocation. Reuse existing asset loader, texture bank, flight program inventory and `scripts/fresh.mjs`.

- Bake static transforms, mesh packages, texture variants or shader keys offline only where measured. Deduplicate by effective content and device settings. Bound background decode and upload by available headroom. Give visible assets priority. Prewarm actual first-use pipelines without moving a stall to the first shot.
- Keep deterministic invalidation, cache ownership, memory bounds and cancellation on sector change or device loss. Compare bytes, resident resources, time to control and first-fight hitches on matched cold and warm runs. Preserve authored appearance.

**Exit** · C0 wide, matching assets and no displaced hitch. Share the startup and recovery run with R8. Rebuild only affected products.
