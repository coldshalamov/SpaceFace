# fh2-engine-render-post-graph-parity: The render graph can show the same picture as the bloom path

- **Player gets:** Every machine gets the same picture: bloom, grade and sharpening identical whichever quality setting.
- **Feel / skill / environment:** Feel: the look is the look. Skill: none. Environment: none.
- **Design call:**
- Built-but-off row 12 and `render-frame.post-graph-parity`: two post pipelines (render graph only on High; bloom wrapper everywhere else). Choose the graph (`post/spaceRenderGraph.js`) as the survivor: it has the pass-dependency design. Bring it to parity with the bloom path: photo grade, MSAA, packed HDR, combat vignette, CAS sharpen; bloom in linear HDR before the tone map (`render-frame.post-bloom-hdr`).
- Quality tiers inside the graph (ambient occlusion off on Low); the Settings row stays as a quality option. No runtime adaptive quality (owner rule).
- Before/after pair: shoot the Foundry hall still (its own identity: lit floor, hall lights) and one open-space flight still at the same seed before and after; the builder opens both PNGs and says in the commit message what changed. The flight scene lights went from 12 to 6: judge the muzzle and flash light by eye here.
- **Build:**
1. Port each missing pass and uniform from `bloom.js` into the graph with the same parameters.
2. A still comparison test through `scripts/engine/world-stills.mjs` renders both paths on one scene; assert mean colour within tolerance.
- **Files:** src/render/post/spaceRenderGraph.js, src/render/bloom.js, src/render/look.js, src/render/renderer.js, test/space-render-graph-gpu.test.mjs. **Lane:** render
- **Deletes:** Nothing yet.
- **Done means on:** The graph is exercised by the stills test and the next job makes it default.
- **Check:** `node --test test/space-render-graph-gpu.test.mjs`; `node scripts/engine/world-stills.mjs` both paths; open both PNGs.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-lean-gates-delete-render, fh2-perf-graph-no-normal-pass, fh2-perf-bloom-size-table, fh2-perf-frame-bench, fh2-perf-frame-bench-gpu
- **Wave:** 2

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** Absorbs the retired post-chain-preset-plan: AO off and scene samples 0 on every preset but High; bloom levels and first-level scale from one table; packed HDR on integrated carried over from bloom.js. The graph is the one route only if it is no heavier than the bloom route: gate on the frozen bench at 1920x1080 for foundry-r12-t300 and adv-helios-traffic-t800 (graph at the Balanced plan no slower, draw count no higher).
- **Depends on:** fh2-engine-render-lean-gates-delete-render, fh2-perf-graph-no-normal-pass, fh2-perf-bloom-size-table, fh2-perf-frame-bench, fh2-perf-frame-bench-gpu

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs gpu foundry-r12-t300`
- Before number (source): Bloom-route GPU ms and draw count.
- Target: Graph no slower and no more draws, else do not flip.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 90 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-frame-bench-gpu: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
