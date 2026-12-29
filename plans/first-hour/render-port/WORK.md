# SpaceFace · renderer port cards

**Reference cards.** Use [Codex E–G](../CODEX_FLIGHT.md) for the current renderer assignment and decision. Reuse individual checks as needed.

Print one card with `node scripts/engine/render-port/queue.mjs --job=R1`. Commands below use the repository root. [Goal](GOAL.md) · [Checks](CHECKS.md). The hull, pixel and queue tools exist. Other new names below are implementation tasks. Introduce only what the first live caller needs. Time boxes limit investigation before trying the alternative. They do not certify a pass.

## R0 Freeze one workload and calibrate the device

**Renderer owner · alongside A0 · scripts/engine/render-port/**

- Save the full base SHA, browser version, GPU, graphics preset, viewport, internal buffer and effective DPR in the scratch run directory. Make one immutable comparison per batch. Use the same input, model bytes and reference camera in both arms. Pin BASE once in the shell as described in CHECKS.
- Use the existing calibration in CHECKS when its inputs match. Otherwise run the targeted checks and one locked hull calibration. Compare shipped → stock, stock → nodes-gl, nodes-gl → nodes-gpu, then the two endpoints. The first differing pair localizes an engine upgrade, material translation or driver issue. Require real GPU selection. If unavailable, work on the paired WebGL paths and hold the WebGPU verdict.
- Check `scripts/test-kit/resolveThree.mjs`, `vendor/three.core.js`, `scripts/lib/retailBundleAliases.mjs` and `index.html` once. The game and its registered tests use patched r184. The isolated arms use installed r186. Keep modules, loaders, shader chunks and transcoders in their own realms. Transfer plain state or asset bytes. A live Three object must never cross.
- Freeze the two canonical IDs `foundry-r12-t300` and `adv-helios-traffic-t800`. Find the first actual hero finish, one common prop, one alpha effect and the final color pass on those frames. Start R1 now. R3 and R4 can work on their input fixtures while the lead wires R2.

**Exit** · Short per-arm output, same geometry counts, first diff if present. Only calibration is complete. Keep the current game playable.

## R1 Make replay comparisons safe and fast

**Lead · after R0 · scripts/engine/world-stills.mjs and world-stills/host.mjs**

- Extend the existing `shootGroup` and `runAll`. Add an explicit scratch-only selection for this experiment plus an output directory under `.devshots/render-port`. Reject unknown shot IDs, empty selections, missing device, loading frames, GPU errors and overwriting an existing reference. Keep default record/check behavior intact. No new game server.
- Reuse the host's start, stepTo, simDigest, popDigest, stage, attach, settle and capture. After staging, capture the actual camera matrices, inputs, view, exposure, render dimensions, logical object IDs with generations, visible material/mesh keys, effect seed, simulation time and animation clock. The existing digest runs before staging. A staged obstacle or bolt storm needs its own post-stage signature. Use canonical sorted keyed values and compact hashes, expanding only the first mismatch.
- Run the same pinned inputs through the reference twice in one serial browser session, resetting state and seeds. Require exact simulation, ordered event and population equality and stable images within CHECKS. Fix time, randomization or loading nondeterminism at the source. Never regenerate the reference to resolve drift.
- Keep the existing `--only` fast path. Reuse one warmed device per arm and step forward for related ticks. Distinct arms get fresh pages. Limit a normal edit to one affected still or two motion samples. Record the backend from the initialized renderer, independent of the requested flag.

**Check** · `test/world-stills-stages.test.mjs`, `test/world-stills-time-bench.test.mjs` plus a small fixture rejecting a swapped view, stale generation, missing draw and uninitialized backend. Exit when a one-pixel-region fault is detectable and two clean references agree. R2 can begin with a fixed frame before the full route is ready.

## R2 Split the device from the game, then draw one real frame

**Lead · after R0 · renderer.js, presentationWorld.js, post/spaceRenderGraph.js and bootstrap only**

- Trace `src/core/renderUpdatePhase.js` through `render.prepareFrame`, VFX update and `drawPreparedFrame`. Keep that order, interpolation alpha, camera origin and the one displayed-frame counter. Preserve `createPresentationWorld` slots and dirty flags. Never advance simulation to make rendering catch up.
- At the existing prepared-draw boundary expose just the frame data consumed by the first migrated meshes. Reuse live typed-array storage and generation-tagged handles. A frame carries tick, camera, viewport and stable object/appearance references. An asset key owns static geometry, material and texture data. Upload changed ranges. Keep the hot loop allocation-free. No JSON scene serialization per frame and no second scene that stays live.
- Start with a thin device owner for initialization, resize, submit, loss and release. Use existing WebGL behavior as the first implementation. Load the candidate only in the isolated host. Select its backend before the canvas acquires a context. Await initialization, identify the actual backend and keep the HUD and input owners unchanged.
- Take one real player hull, one opaque station part and an occluder from the R1 frame through the new path. Maintain transforms, pivot, orientation, clipping, depth order, skin/animation time, material slots and pixel dimensions. Let unknown material IDs fail visibly in the experiment. Never hide or silently replace them. One backend owns the whole frame. Use a fresh reference page for comparison.
- Agree on the minimum handoff with R3–R5. A material family key, texture handles, geometry group, transform slot, tint, effect time and draw flags are enough to begin. Let real consumers drive additions.

**Check** · `test/presentation-world.test.mjs`, `test/worker-mirrored-presentation-receipts.test.mjs`, `test/entity-mesh-visibility.test.mjs`. Exercise old slot → recycled occupant, origin shift, resize and detach. Compare the prepared input signature and selected crop for matched draws. No full-game activation yet.

## R3 Keep the asset pipeline and memory ownership

**Assets builder · in parallel with R2 · assetLoader.js, renderPackageLoader.js, imageSourceDedupe.js, textureBank.js, decodeTasks.js**

- Start at the actual released hull, then a shared-image prop. Use the existing verified GLB bytes, Meshopt decoder, KTX2 selection, image keys and `bodyRange` logic. Keep texture dimensions, color space, sampler, UV channel, flip, normal orientation, mip chain and anisotropy. Compare decoded bytes or format-specific equivalents before lighting enters the picture.
- Separate CPU asset identity from GPU allocations. Share one decode per content key. Device generation, texture view and format belong in the GPU-side identity. A late completion can only attach to the live generation and current occupant. Release stale resources once. Preserve shared owners and the current admission limits.
- Verify the vendored loader patches before switching a production import. The isolated npm loader is a control sample. Reuse the existing patches or port each missing behavior with the original tests. Keep CSP-safe workers, retail paths, cancellation and mobile compressed-format fallback.
- Check `hull-starter`, a package with external KTX2, an uncompressed image and a missing asset. Capture → release → reacquire → release. Do not copy the binary body just to compute an image key.

**Check** · `test/gltf-glb-body-range.test.mjs`, `test/gfx10-image-source-dedupe.test.mjs`, `test/glb-prepass.test.mjs`, `test/render-package-loader.test.mjs`, `test/texture-bank-dedupe-residency.test.mjs`. Choose the closest two per edit. Compare bytes and owner counts. No new decoded copy per instance. R8 owns the long traversal.

## R4 Convert finishes by shared equation

**Materials builder · after R0, integrate with R2/R3 · authoredMaterialProfiles.js, materials, ships, instanceLayer appearance and assigned model factories**

- Read `queue.mjs --ref=<BASE> --lane=models`. Begin with the first visible custom finish from R1. Find its real registration, shader injection, program cache key, uniforms, texture slots and shadow/depth variants. Group by equation and render state. A tint, decal index or wear amount should usually be a parameter.
- Move numerical defaults and buffer layout into a shared plain recipe. Keep the current WebGL evaluator as reference. Express the same operations with TSL/node materials in the isolated candidate. Preserve operation order, precision, units, ranges, masks and linear-to-display conversions. Check the boundaries 0, 0.5 and 1, the emissive peak and any branches such as damage on/off.
- Start with default albedo and packed roughness/metalness/normal. Add tint, heat, decals, emissive, corrosion and damage in the order actually used. Check back faces, tangents, instancing attributes, depth write, alpha test, additive blending and matching shadow silhouettes. Keep a single shared material where only per-instance values differ.
- Compare `ships-read-hitch`, `ships-read-hitch-chase` and `boss-iron-maw-t800`. Compare the hull in shadow and in highlight. An unloaded or simpler model is a failure even if the average color agrees. Do not redesign art.

**Check** · `test/authored-material-profiles.test.mjs`, `test/ship-mesh-identity-diagnostics.test.mjs`, `test/three-shadow-sampler-array.test.mjs`. Require stable program count on repeat, no per-frame material construction and correct change after a real loadout swap. Give the lead a list of supported family keys.

## R5 Preserve post-processing, motion and player cues

**Effects builder · after R1/R2 · post/postPresentation.js, new candidate pass modules, VFX and thruster families. Lead alone wires spaceRenderGraph.js.**

- Reuse current numeric look settings from `resolvePostPresentation`, contrast LUT and `bloomChainWeights`. Compare in dependency order. First raw scene color and depth, then distortion/occlusion, bloom levels, composite, tone and display transfer, edge treatment and overlays. Inspect the first divergent intermediate only. Keep the same internal resolution, samples, exposure, HDR range and alpha convention. Avoid a second gamma transform.
- Port one family at a time starting with `vfx/gpuParticlePool.js`. Keep spawn data, random seed, age clock, world origin, blend state, particle count, lifetime and trail segments identical. Preserve the current closed-form vertex updates for simple effects. A compute rewrite must pay for its dispatch and synchronization.
- Freeze `verb-bolts-r12`, `verb-slowtime-foundry`, `haul-swing-foundry` and `wreck-pileup-foundry`. Compare at onset, peak and decay. Include a source with depth occlusion and a bright object off center. Check both engine trails, contact flashes, tether endpoints, neon fringes and HUD legibility at play size.
- For moving shots use the same ordered inputs and the first 12 submitted pictures around a release, hit or camera change. Match input and event ticks exactly. Compare projected target, muzzle, ship and line anchors and the animation phase. Do not move input, physics or hit resolution to the GPU.

**Check** · `test/bloom-contrast-lut.test.mjs`, `test/bloom-size-table.test.mjs`, `test/space-render-graph-cas-program.test.mjs`, `test/gpu-particle-spark-ember.test.mjs`, `test/gpu-particle-cover-budget.test.mjs`. Pick two relevant tests, one crop and one motion sequence. Watch the changed action once, at normal speed.

## R6 Find the bottleneck before expanding the port

**Lead · late day 1 · comparison host and one measured hot path**

- Use `foundry-r12-t300` and `adv-helios-traffic-t800`. Same geometry, materials, lights, actor IDs, post-processing, camera and quality in each arm. If only a subset works, compare the identical subset both ways, label it partial and use it only to locate costs. Never extrapolate it to full flight.
- Keep `benchTime` for CPU preparation and submission. Keep WebGL disjoint queries in `src/render/gpuTimers.js`. In the candidate host feature-detect timestamp queries, use the installed renderer’s supported timing API or pass timestamps, read asynchronously after several frames and reject dropped or invalid samples. No blocking readback or `onSubmittedWorkDone()` per frame. Missing GPU time is unknown.
- Change one cost per experiment. If preparation dominates, reuse transforms and dirty spans in `presentationWorld`. For submission, group stable opaque instances by geometry, material, LOD and pass using `instanceLayer/instanceLayer.js`. Preserve transparent order and per-object IDs. Try bundles only for unchanged groups with explicit invalidation. For GPU time, start with the most expensive pass and remove redundant reads, clears or equivalent full-screen work. For startup, deduplicate actual pipeline keys before compilation, hold only genuinely visible first-use work behind the veil.
- Start with the current A0 measurement. If simulation or publication is late with GPU headroom, prioritize A1–A3 now. If main preparation dominates, share one A4 implementation. Compare against the improved WebGL path before crediting the new backend.
- Spend at most two cheap matched experiments on the top cost before re-ranking. Keep the faster simple implementation with parity. Drop losing variants. If plain WebGL benefits from the data layout, apply that improvement first and measure the incremental benefit from WebGPU against that stronger baseline.

**Exit** · Identify which phase changed and which remained expensive. Only expand device-specific code for a demonstrated win or a small remaining barrier to a valid comparison. If the GPU is unavailable, improve portable code and retain a runnable candidate. No backend switch on inconclusive data.

## R7 Finish every reached graphics family

**Builders split by lane · after R3–R6 · assigned files only**

- Freeze path order with `--ref=<BASE>`. The lead assigns each path to one person. Start with the families actually drawn in R1 and keep idle feature code off the startup path. `device` and entry points stay with the lead. `models` and `world` cover scene objects. `effects` and `post` cover motion and compositing. Check `other` for previews, title-only or editor uses. Split large files by shared factory before parallel editing. Never port every grep hit in isolation.
- For each six-file page trace each live call to its material family or device operation. Reuse R4/R5. Compare the smallest affected fixture. Clear unreachable code only after verifying consumers. For an uncaptured family, add a real stage to `scripts/engine/world-stills/stages.mjs` or reuse the nearest existing stage. Give it one observable assertion. Unsupported families block a whole-frame switch on that route.
- In the experimental host collect unique encountered material and resource kinds on first use, once per run. Fail on unknown kinds, missing binds, ignored hooks, absent depth/shadow variants, unexplained fallback, shader errors or unsubmitted objects. A zero grep count cannot prove coverage. Reconcile reached keys against the fixed scenes, both openings, title/preview, context recovery and current edited art. Preserve menu, touch and mobile paths.
- Remove duplicate implementations only when no supported route needs them. If the common node path matches through both GPU and forced GL, retire the old live path and its outdated prewarming or compatibility code. Otherwise keep the production path, confine the trial to the development entry and identify the exact remaining gap. No third permanent renderer.

**Exit** · Every encountered family handled with equal coverage. Rerun the inventory on the candidate to catch new sites from concurrent art work. Batches that touch only parameters reuse the existing family checks.

## R8 Cost of first use, transitions and device loss

**Assets builder · after R2/R3 · residencyManager.js, pipelineReadiness.js, load/ and the device lifetime owner with lead coordination**

- Preserve the actual first-picture contract. Gate the ship, visible threats, landing surface, required HUD and their real first draws. Separate optional warm-up. Use existing ready, cancelled and failed states. No second boot gate. Count first-use uploads, unique shader variants and peak bytes on title → Swarm → title → Adventure → Continue.
- Capture the initiating device generation, owner, occupant and sector generation before async work. A loss or retirement invalidates old completions. On WebGPU device loss stop submissions, release device-owned handles once, recreate the owner or choose a supported fallback on a fresh canvas, rebuild from CPU recipes and require a submitted complete frame before release. For a normal intentional dispose do not start recovery. Preserve player state and the same controls.
- Inject delayed decode, loss during upload and a sector exit before publication in focused tests. Check one upload per live resource, no orphaned slot or texture, no old device callback touching the replacement. Restore a lost device and repeat an actual resize before accepting.
- Run `test/asset-residency-traversal.browser.mjs` once on the integrated change. Keep 30 sector rotations, the existing 64 MiB budget, zero pending at the end and the 2 s eviction check. A busy queue is not a stuck upload. Surface the oldest key and stage on failure.

**Check** · `test/asset-residency-refcounts.test.mjs`, `test/renderer-owner-lifetime.test.mjs`, `test/authored-upgrade-queue-lifecycle.test.mjs`, `test/gap-context-loss-recovery.test.mjs`, `test/startup-gpu-residency-owner-inactive.test.mjs`. Use the nearest cases, then the one real traversal. Compare peak and settled usage separately.

## R9 Integrate without breaking controls or distribution

**Lead · day 2 after the first whole scene · app, retail and Electron entry points**

- Require one Three module graph per application instance. Verify `index.html`, `scripts/lib/retailBundleAliases.mjs`, `scripts/test-kit/resolveThree.mjs`, worker URLs, CSP, asset roots, version pin and release package together. Never import the two Three revisions in one realm. Do not replace patched sampler, decoder, context or cache behavior without its equivalent and regression test.
- Candidate selection must occur before constructing a renderer or acquiring the canvas context. Keep the switch development-only until R10. Force adapter unavailable, adapter request rejection, unsupported texture format, module failure and lost device. Select a tested whole-device fallback once, show a useful failure on total loss and never reload a page in a loop. Avoid downloading both engines by default.
- Exercise title → Swarm → thrust, aim, firing, brake, pause and return. Exercise Adventure → tether catch, held spin, release, sector transition, Quick Save, reload and Continue. Include overhead and chase, resize or orient while aiming, controller, keyboard, mouse and touch. Preserve primary/secondary aim independence, pixel tracking, audio/event order, camera shake, first input tick and pause timing. Sample at play size. No teleports or menu bypass for the final run.
- Use the existing `scripts/probe-flight-visual.mjs` and `scripts/probe-player-build.mjs`. Add backend identity to the existing results before drawing conclusions. The current visual probe covers Adventure controls. Add any missing assertions to the nearest existing route. Keep strict warnings. Emulation and software GPUs cannot approve physical-device performance.

**Check** · `test/input-pointer-lock-recovery.test.mjs`, `test/camera-clearance-floor-retain.test.mjs`, `test/sim-worker-channel.test.mjs`, `test/opening-submission-plan.test.mjs`. Verify one real recovery, the portable browser build and Electron. A missing platform remains explicitly unverified.

## R10 Make the decision on equal work

**Lead · final quarter of day 2 · integrated candidate only**

Use A6 and the comparison rules in CHECKS. First measure integrated CPU and loading changes against BASE. Then compare the strongest current WebGL build with the candidate on the same laptop, in serial. Reference and candidate use the same supported quality and power conditions. Keep the exact commit, actual backend and hardware in the result. Throw away mismatched workloads and incomplete timestamp samples. Confirm that a second comparison in reverse order supports any claimed win outside normal noise. Spend the second pair only when it can change the verdict.

1. If visual, behavior, recovery or resource parity fails, fix the first failing layer and recheck the affected case. No blanket waiver.
2. If CPU dominates and the new device adds overhead, retain the smaller passing WebGL improvements. If GPU dominates, target the expensive pass first. Do not migrate for a faster empty scene.
3. If the candidate delivers a repeatable material gain in integrated play and passes the fallback route, switch at the single entry. Retain one route for unsupported devices. If an alternative only wins on a known device tier, require real coverage of that tier and its fallback before using it.
4. If the machine is busy or support is missing, report inconclusive and keep the proven default. Carry the exact command and missing device forward.

**Exit** · Swarm and Adventure before/after for launch, p95 and p99 picture gaps, frames over 50 ms, world pace, image quality and peak memory. Report the result of the frame benchmark separately.

## R11 Remove replaced work and land the outcome

**Lead · after R10 · exact owned paths**

- Remove supplanted runtime branches, duplicate shader variants, test flags and unused dependency edges. Keep one compatibility route for hardware that needs it. Test the absence of candidate downloads on the old default if WebGPU was rejected. Keep the winning CPU and loading work independently of backend selection. No permanent per-frame tracing or screenshot collection.
- Refresh only generated products affected by the actual committed paths. Inspect `node scripts/fresh.mjs --stale-for=src/render/renderer.js` using the actual path list. Use `--head=<checked-SHA>` and narrow `--only=` rows when rebuilding. Preserve other builders’ manifest rows. Run `node scripts/engine/check-arch.mjs --export-commit=<checked-SHA>` once.
- Commit checked work by owned paths on shared local master. Use the integration queue for broad CI and publication. Keep unrelated edits out of your commit. Leave Play and releases alone.
- State which device draws the default frame, which device draws fallback, which work was removed, where the measured improvement came from and what is still slow. Full port requires all reachable production paths, both supported backends or a validated retained fallback, and the integrated results. A successful trial or a faster WebGL build is valuable in its own right.
