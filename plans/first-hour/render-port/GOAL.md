# SpaceFace engine foundation - finish the whole branch

Work in the existing `foundation/ember-perf` checkout. This file supersedes HANDOFF-EMBER, previous goal prompts and the original card order. [CPU](CPU.md) and [renderer](WORK.md) give mechanics for the referenced cards. [Checks](CHECKS.md) gives commands. Use [foundation](../foundation/FOUNDATION.md) for constraints, [save standard](../foundation/SAVE-STANDARD.md) for persistence and [performance](../PERFORMANCE-PLAN.md#target) for targets. Leave content jobs and releases alone.

**Already built** through eaade6ab3c and repaired through 42689ecf68 - live row writer, occupant matching, exact player gauges, table pose ownership, journal rebuild ordering, angle history, failed rebuild recovery. Keep these. The old hull ordering trial is closed. The older CPU and renderer commits include partial tools and experiments. Check production callers before counting any of them.

**Resume** - `node scripts/engine/render-port/queue.mjs --start` picks the first open section. `--list` shows all, `--job=F04` prints one. The lead updates only the brackets here with a checked batch. Use [x] for built and tested or already satisfied, [~] only for a settled serial or backend decision in F04 or F14, [!] for a concrete blocker. Put the reason and direct result for each ID in the commit body, including existing evidence for an already satisfied item. No separate ledger or empty commits. Leave a red or untested change open. Continue past blocked work, revisit it before finishing. When the queue is empty check F16. A section, a reviewer verdict and an empty queue cannot individually certify completion.

**Execution** - Lead integrates and owns this file. Give one helper a disjoint production path (start F03 while lead does F01), another the real consumer test, previous failure comparison and review. One writer per file. Work in dependency order where paths overlap. If tools are unavailable keep building serially. Use the nearest AGENTS.md. For each item follow the live caller, pin behavior, remove the redundant path or implement the missing one, then exercise the real producer through its consumer. Never add a parallel demo implementation. Never invent work for an already correct system. If a heading contains several obligations, close all of them.

**Check and ship** - Pin the starting SHA. Test 2-4 related edits together using `npm test -- <owned modules> <direct tests>` or `node scripts/engine/render-port/check.mjs A1 -- <owned paths>`. Grow green groups and split red ones at the first different behavior. Use the listed test names under test/ with .test.mjs. Keep assertions and goldens. Commit by path and push only owned checked batches to this branch. Use GitHub for broad tests and boots while continuing independent work. Check automatic runs with `node scripts/engine/render-port/ci.mjs --focus` and manual runs separately by ID. At risky boundaries, after five ordinary packets or before final integration, have independent Claude Sonnet 5.6 xhigh or zcode GLM 5.4 max review the actual change, fallback, failure/retry and evidence since the last review. Combine coincident checkpoints. Page large diffs. Fix findings, retest affected cases. If both unavailable leave review pending and keep building. No paid availability probes.

**Decisions** - Keep simpler ownership, deleted copies, bounded work and deterministic outputs when verified directly. A noisy timing never cancels such work. Only speed claims and added speculative machinery need repeatable matched gains. No timing loop per edit. Use one controlled batch comparison if practical. If busy, report speed unknown and continue. Preserve fixed steps, ordering, RNG, native authority, saves, full resolution, art, controls and motion. No quality cuts, hidden work, disabled tests or moving targets. Use one game-lock at a time. No whole suite locally, master, Play, release or rewriting others' changes.

## F01 [x] One decision for publishing a coherent roster - A1

Start at `publishRenderRoster` in src/core/wholeSimBrowserWorker.js. The non-flight step and zero-step detail callers separately test a pending rebuild. Make the writer reject pending journals before changing stamps or touching active/candidate tables. Remove redundant caller guards only after testing. Preserve the host's beforePublish hold, Continue error receipt, sealed restore, stopped clock and scheduled-step accounting. Test pending -> failed -> recovered, zero-step repair, deferred boot and a replacement table. No new sequence or stale picture while held, exactly one usable publication on recovery. Extend lean-transport-worker and local-combat-publication.

## F02 [x] Make launch and rebuild ownership explicit - A1, R8

Trace game:new -> newGameBoot -> game:started through coreSystem, laneSimulationService and presentationJournal. Replace the host's read of getDiagnostics().rebuildReason for control flow with direct owner state. Check the 60-turn fallback, cancelled launch, duplicate prelude, unrelated rebuild, failed boot, next launch and Continue during a hold. Scope suppression to the matching boot so it cannot suppress a later rebuild. Keep single successful rebuild and latest retained range. Use startup-journal, lean-transport-worker and local-combat-publication. Preserve failures from F01.

## F03 [x] Bound the simulation work done per tick - A0, A2

Use a comparable existing fight profile or `npm run fight -- --profile --scene=adventure` once, then select the largest repeated scan or allocation with a production caller. Compare Swarm combat and Adventure traffic. Trace entityIndexRead, the owning system and spatial index maintenance. Replace redundant scans with the existing ordered membership or grid where safe. Check against a simple serial oracle on dense, empty, teleported, boundary, tied, oversized and recycled bodies. Count visited rows or allocations, check ordered results, events and state. Use A2. Repeat for each distinct demonstrated dominant scan in those two workloads, without timing tiny edits.

## F04 [ ] Separate independent work from authoritative mutation - A3

On the F03 kernel separate read-only candidate generation from ordered commit where dependencies allow. Reuse existing job infrastructure. Test reversed and late completion, duplicate replies, cancellation, worker loss and shared-memory fallback against serial inputs. No main-thread wait, second state writer or detached buffer reuse. Parallel execution is conditional on independence and actual end-to-end benefit including transfer, waiting and merge. If serial is the right choice record why, keep the simplest correct production path and close the decision. Use A3 and the kernel's own parity test.

## F05 [ ] Bound the work crossing from worker to page - A1, A4

Follow diffAuxTables, replyDetail, leanTransport and simLaneMain for an idle turn, one changed row, catch-up and a roster replacement. Remove duplicate projection or unneeded scratch allocation on unchanged data. Reuse only storage no reader or transfer owns. Test dirty updates, family moves, deletes, overflow, torn reads, epoch changes and fallback without shared memory. Compare emitted rows, bytes or writes and ordered reliable events. No silent drops. Use lean-transport-worker, lean-transport-facade and A1.

## F06 [ ] One clock for displayed combat and one delivery per input - A6

Follow inputCapture/inputRing -> simLaneCommands -> flightActionLedger -> liveFlightStep -> committedCombatFrame -> presented actors and HUD. Fix duplicate sampling, obsolete queues and any disagreement about commit identity. Preserve independent pointer aim, press/release edges, held inputs, pause, focus loss, controller reconnect and touch. Test stalls, reordered replies and ID reuse. An action resolves once, aim stays current, projectile, tether and actor agree on the presented tick. Use A6, combat-table-route and combat-one-clock-playout. A submission timestamp is not display latency.

## F07 [ ] Reuse frame preparation without stale state - A4, R2

Trace renderUpdatePhase -> renderer.prepareFrame -> presentationPublisher/presentationWorld -> drawPreparedFrame. Identify repeated membership, metadata, mesh or HUD work within one frame. Consolidate duplicate transform metadata updates in applyTransform and use existing revision keys where possible. Test a repeated frame, moving camera, recycled slot, same-life remint, missing table row, pose feed replacement and late mesh. Count binds, visits and actual writes. Keep motion, VFX update order, visibility and fallback. Use A4, presentation-world and presentation-query-pose-dirty-retain.

## F08 [ ] Reduce drawing work in real scenes - R1, R6, R7

Start with Adventure Helios traffic, then Swarm combat. Use the existing replay or world-stills scene and submission counters to locate the highest repeated compatible work. Remove redundant state changes, uploads and compatible opaque submissions at their shared owner. Preserve per-instance appearance, draw order where meaningful, shadows, depth, transparency, culling, player identity and picking. Compare visible IDs, draw/instance counts and a matched view in motion. A hidden layer is diagnostic only. Follow remaining costly families with distinct causes. Do not retry the hull sort. Use R6/R7 and direct family tests.

## F09 [ ] Share assets and own GPU resource lifetimes - R3, R8

Trace assetLoader, textureBank, residencyManager and renderer disposal for duplicate decode, upload and retention. Coalesce equal in-flight requests with correct variant keys. Keep per-consumer cancellation and refcounts. Test simultaneous users, one abort, failed retry, last release, sector change and context restore. Track live resources across repeated cycles. Shared users must survive and final release must free owned resources once. Use R3, R8 and gap-context-loss-recovery.

## F10 [ ] Bound cold starts and first use - C0

Follow opening submission, pipeline readiness and precompile through both doors. Merge duplicate preparation and keep first-use work out of flight without moving it beyond a fake ready flag. Reassess the inherited shader concurrency change against memory pressure and actual outstanding programs. Prefer the established safe bound absent evidence for more. Test cancellation, failed resource, retry and first shot/impact. Count duplicate starts and peak outstanding work. Use C0 and a shared boot. Keep honest ready state and recovery.

## F11 [x] Save, restore and deterministic continuation

Follow saveSystem, save worker, workerContinueTransition and lane restore ownership. Verify current and old saves, failed write/retry, interrupted load and a second Continue in one session. Exercise seed, cargo, controls, pending events and first restored tick. Use bounded-autosave and gameplay parity. The known uninterrupted/reload split at tick 451 is separate from repeatability. Check the existing continuation builder's work first. Coordinate integration of a checked fix or leave the unresolved dependency explicit. Never copy another branch wholesale or bless drift.

## F12 [ ] Stop lifetime leaks across transitions - A5, R8, R9

Trace creation and teardown of workers, ports, listeners, scheduled callbacks, pools, shared slots and audio/visual owners across menu -> flight -> menu -> other mode. Remove leaks and duplicate disposal. Invalidate stale replies by generation. Test a late callback after close, resize, context loss, pause/resume, input recovery and repeated entry. Counts return to their steady bound and old state cannot mutate a fresh session. Use A5, R8, R9. A separate render thread is conditional on a measured main-thread bottleneck and preserved input/DOM behavior.

## F13 [ ] Keep renderer internals behind the live owner - R2, R4, R5

Use queue.mjs --lane=device and --lane=post plus the actual caller chain. Move duplicated device setup, capability branching, material equations or post constants into the existing owner where shared. Keep one renderer, compatible shader variants, warmed fallback and identical pass order. Exercise affected real material families, color/alpha, bloom, motion, depth, VFX and HUD at play size. Reuse R2/R4/R5. Avoid abstract wrappers around a single unchanged call.

## F14 [ ] Decide the graphics backend on equivalent work - R0-R11

Separate portable foundation work from a platform bet. Use A0/R6 evidence to distinguish CPU simulation, preparation, submission, GPU passes and waiting. Check the existing R0/R1 comparison tools against equal content. A WebGPU trial requires a relevant constraint and a supported device. If justified, run R2-R6 on one representative live frame, then expand through R7-R11 only if it warrants it. Require image and behavior parity, repeatable end-to-end benefit, recovery and retained unsupported-device fallback before any default switch. Otherwise keep WebGL, state what remains untested and close the decision without claiming a port. Never leave a second unused production renderer.

## F15 [ ] Remove superseded paths across the batch

Trace every replaced entry through browser, Electron, worker, headless, dynamic imports, fixtures and generated bindings. Remove dead branches, obsolete toggles, counters and adapters left by this work. Preserve supported fallback routes and migrate test-only parallel implementations to production callers. Run `node scripts/generate-system-bindings.mjs --check` if schedule/bindings changed. Compare the branch range for accidental reversions or skipped assertions. Check each affected path once through its real consumer.

## F16 [ ] Verify the combined game and finish

Resolve open and blocked items and independent review findings. Push the checked code to this branch. On that exact revision require boot, architecture and gameplay parity, focused tests of changed paths and no newly introduced broad failures. Compare case and reason with the branch baseline, including missing/timed-out shards. Reuse completed jobs. For changed Continue behavior run `gh workflow run boot.yml --ref foundation/ember-perf -f doors=continue -f attempts=5` once on the final runtime revision and check all five plus New Game and Swarm. Share one moving comparison for changed visuals/controls and batch timing when available. Report built changes, conditional decisions, remaining failures, unknown performance and exact checked revision. Keep F16 open until these checks settle. A documentation-only closeout may name the unchanged tested runtime SHA. If anything required remains blocked, say incomplete and name the precise next action.
