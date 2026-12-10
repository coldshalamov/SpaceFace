# fh2-engine-render-wide-receivers-last: The expensive floors and aprons draw after the things that cover them

- **Player gets:** The Foundry deck, the Helios apron and other wide lit surfaces stop being shaded under every hull, rock and wall that sits on top of them. The picture is identical; the GPU just skips the pixels nobody sees.
- **Feel / skill / environment:** Feel: a lit hall that holds frame rate when it is full of ships. Skill: none. Environment: the hall's lit floor.
- **Lane:** render. **Risk tier:** 2.
- **Design call:**
  - The opaque queue is already state-sorted (`src/render/opaqueStateSort.js`): within one `renderOrder` it orders by shader program, then material, then front-to-back distance. Program order is not depth order, so a big deck plate with the expensive floor shader (light bake, light splat, pooled lights) can draw before the props and hulls that will cover half of it, and every covered deck fragment is shaded for nothing. The Foundry already proved the principle by hand for one plane: `foundrySet.js` sets the grout `foundation.renderOrder = 1` so early depth rejects all but the visible joints, with a comment saying why. That is the right idea applied once by hand; this job makes it the rule.
  - Rule, in the sort and nowhere else: a material may carry `userData.sfWideReceiver = true`. In `byState`, the key order becomes `renderOrder`, then `sfWideReceiver` (false before true), then program, material, distance. So within each barrier-free segment every ordinary occluder (hulls, props, walls, rocks) draws first and every flagged wide receiver draws last, still depth-tested `LessEqual`, so it is invisible on screen and early-Z does the rest. Barrier rules are unchanged (depth-only, non-default depth function, stencil and non-depth-writing draws never move).
  - Flag exactly these surfaces and no more: the Foundry deck plates and grout (replacing the hand-set `renderOrder = 1` in `foundrySet.js` and the same hack at `arenaStageSet.js` about line 1283, both deleted), station aprons and the Helios harbour deck, and the lit planet disc. Do not flag the deep field or sky: the deep-field reorder was tried and measured neutral, so it stays untouched.
  - No depth prepass in this job: a prepass doubles vertex work for hulls up to 74,000 triangles and the sort gives most of the win for free. If the lead's one read shows the deck is still a big slice of the `world` pass after this lands, the next job is a depth-only pass over prop occluders using the existing station prepass pattern (`stationDepthPrepassMaterial`, `partsLibrary.js` about line 5847), written then, not now.
  - Instanced hulls use the same sort; no per-feed change. The flag lives on materials, so the instance layer needs nothing.
- **Build:**
  1. Add the flag key to `byState` and a tiny exported `markWideReceiver(material)` helper beside it.
  2. Flag the listed materials where they are made; delete the two hand-set `renderOrder = 1` hacks and their comments (move the explanation to the helper's comment).
  3. Update `test/opaque-state-sort.test.mjs`: a segment with one flagged receiver, three hulls and a barrier draws occluders, then the receiver, and the barrier stays in place; a flagged material never crosses a barrier.
  4. Foundry still with 12 ships over the deck, before and after, opened by eye: pixel identity expected (a diff of the two PNGs is empty or within one level).
- **Files:** src/render/opaqueStateSort.js, src/render/arenaSets/foundrySet.js, src/render/arenaSets/arenaStageSet.js, src/render/renderer.js (only the station apron and planet material flags if they are made there), test/opaque-state-sort.test.mjs.
- **Deletes:** The two hand-set `renderOrder = 1` early-Z hacks for the deck foundation.
- **Done means on:** Default launch, every preset.
- **Check:** see Risk tier and checks.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-gpu-frame-split, fh2-perf-frame-bench, fh2-perf-frame-bench-gpu
- **Wave:** 3

## Risk tier and checks
Tier 2 (draw order only; the picture must not change). Checks: `node --test test/opaque-state-sort.test.mjs test/foundry-render-set.test.mjs test/rigid-opaque-batch.test.mjs`. `check:sim` does not run. One before/after Foundry still pair opened by eye and diffed.

## Done when
- The Foundry hall and Helios apron look exactly as before (pixel-identical stills).
- No flagged surface ever draws over something it should be under, including through glass and additive effects (barriers hold).
- Number: `world` pass milliseconds in the gpu-frame-split record in the Foundry with 12 ships on the integrated preset; before: first split read; target: at least 8% lower. This is the one honest-size job in the set: if the lead's one read shows no drop, the lead reverts the single commit and the deck is not an overdraw problem.

## Stop rules
- Budget 45 minutes is hard: at the budget commit what is green and wired in, or revert, and write two lines.
- A moved sim golden you did not intend: note the hash and replay, stop; the lead re-records.
- Edge cases off the ordinary route (debug flags, windows under 1280x720, saves from builds nobody has) get a note, not a fix, unless they crash, lose input or corrupt a save.
- A test red before you started is not yours: name it and move on. One review fix round, then land or revert.
- Test through the live producer, never by setting the field by hand.

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** Lands only if the world pass on foundry-r12-t300 shows the deck as a measurable slice; otherwise revert with two lines.
- **Depends on:** fh2-engine-render-gpu-frame-split, fh2-perf-frame-bench, fh2-perf-frame-bench-gpu

## Risk tier and checks

Tier 2. Focused tests through the live route and one still for anything visible. One fresh reviewer reads the diff, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs gpu foundry-r12-t300`
- Before number (source): World pass ms, once.
- Target: Deck slice measurable and reduced, or revert.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 45 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-frame-bench-gpu: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
