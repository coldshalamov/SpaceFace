# fh2-engine-render-far-hull-cheap-shader: Small hulls shade with a cheaper surface, because fragments are where the GPU time goes

- **Player gets:** The same fight on a laptop GPU holds its frame rate because the many small ships stop running the full lit-hull shader on every pixel; up close nothing changes, and at their on-screen size nobody can see what was dropped.
- **Feel / skill / environment:** Feel: dense fights stay smooth and sharp. Skill: none. Environment: none.
- **Lane:** render (3D/shader work: Sonnet only). **Risk tier:** 2.
- **Design call:**
  - The best split on file says the scene colour pass is 19.8 ms on the owner's integrated GPU at 1080p High. Instancing and LOD cut vertex and submission cost; they do not cut fragment cost. Shader LOD does: a current game gives distant or small objects a cheaper material, not only fewer triangles.
  - Two material tiers for hull archetypes, chosen by LOD level, never per frame by frame time: tier A (lod0) is today's lit hull. Tier B (lod1 and lod2): no normal map sample, no clearcoat or sheen term, no per-fragment emissive-mask multiply beyond one lookup, the pooled lights evaluated per vertex for hulls under 90 px (a hull that small shows a handful of pixels per light; per-vertex light is indistinguishable), keep the lit trim emission and the faction tint exactly (neon trims are the identity, per house style and the hostile-warm-trims job).
  - Implementation: the instance layer already builds one shared material per hull archetype and per LOD (`bodyArchetypes.js` collapses materials and "signature"s). Add a `farTier` derivation in that one builder: a clone of the archetype material compiled with the tier-B defines (`SF_FAR_HULL`), keyed by the existing signature so it is one extra program per hull material family, not per hull. Count it against `fh2-engine-boot-save-input-12-program-budget-ratchet` (the ratchet is raised by the exact program delta in the same commit, named in the message).
  - Because LOD swaps already move a member between resident archetype keys without building (`instance-table-feed` design), tier B rides the lod1/lod2 keys: no new swap path, no pop beyond what a LOD swap already has. The tier-B material is resident behind the load veil with the LOD it belongs to.
  - Per-entity (non-instanced) hulls that still exist until the instance flip lands use the same material builder through `applyRealtimeCanopyPolicy`-style material policy in `partsLibrary.js`; if a family has not moved to instances yet, it keeps tier A and this job names it in the commit message.
  - Look gate: still of 12 mixed hulls, six of them at 80-110 px, before and after at the same seed. Pass rule: silhouettes, trim colour and tint unchanged at 100% zoom; any visible loss of shape or a trim going dark fails the job.
- **Build:**
  1. Add the tier-B variant derivation and the `SF_FAR_HULL` shader define in the archetype builder; wire it to lod1 and lod2 parts only.
  2. Raise the program-budget ratchet by the number of new programs the tier adds (the test counts them); assert in the test that tier-A programs are unchanged.
  3. Test: build an archetype with the real builder, assert lod0 parts use tier A, lod1 and lod2 use tier B, trim emissive and tint uniforms are identical across tiers.
  4. Still before and after, opened by eye.
- **Files:** src/render/instanceLayer/bodyArchetypes.js, src/render/instanceLayer/instanceLayer.js, src/render/partsLibrary.js, scripts/engine/ratchets.json, test/instance-layer.test.mjs, test/far-hull-material-tier.test.mjs (new).
- **Deletes:** Nothing; far hulls stop sharing the near-hull material.
- **Done means on:** Default launch, every preset.
- **Check:** see Risk tier and checks.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-ship-lod-all-hulls, fh2-engine-render-instance-ships-crowd, fh2-perf-program-table-gate, fh2-perf-frame-bench, fh2-perf-frame-bench-gpu
- **Wave:** 5

## Risk tier and checks
Tier 2 (a render look change with a program-count ratchet; no sim). Checks: `node --test test/instance-layer.test.mjs test/far-hull-material-tier.test.mjs test/wholeship-lod-quality-all.test.mjs test/bloom-instancing-readiness.test.mjs`, plus `node scripts/engine/budget-check.mjs` for the program ratchet. `check:sim` does not run. One before/after still from `scripts/engine/world-stills.mjs` opened by eye.

## Done when
- At 80-110 px, hulls look the same on glass: same silhouette, same lit trim, same tint.
- Up close (lod0) the hull shader is untouched.
- Loading adds one program per hull material family at most, inside the ratchet.
- Number: the `world` pass milliseconds in the gpu-frame-split record at the swarm12 scene on the integrated GPU; before: the recorded value from the first split read; target: at least 10% lower with no look change (a single read by the lead; if it does not drop, the lead makes the next call; the builder does not re-run).

## Stop rules
- Budget 80 minutes is hard: at the budget commit what is green and wired in, or revert, and write two lines.
- A moved sim golden you did not intend: note the hash and replay, stop; the lead re-records.
- Edge cases off the ordinary route (debug flags, windows under 1280x720, saves from builds nobody has) get a note, not a fix, unless they crash, lose input or corrupt a save.
- A test red before you started is not yours: name it and move on. One review fix round, then land or revert.
- Test through the live producer, never by setting the field by hand.

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** One program with a per-instance far-tier bit in the appearance channel, branching in the fragment shader (skip normal map, clearcoat and per-fragment lights for small hulls). No second SF_FAR_HULL program family: it would add program switches and warm compiles.
- **Depends on:** fh2-engine-render-ship-lod-all-hulls, fh2-engine-render-instance-ships-crowd, fh2-perf-program-table-gate, fh2-perf-frame-bench, fh2-perf-frame-bench-gpu

## Risk tier and checks

Tier 2. Focused tests through the live route and one still for anything visible. One fresh reviewer reads the diff, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs gpu foundry-r12-t300 (12+ hulls)`
- Before number (source): Actor group ms at Balanced.
- Target: Lands only if the actor group is above 2 ms at Balanced; else dropped with two lines.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 80 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-frame-bench-gpu: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
