# fh2-engine-render-post-graph-default: One post pipeline for everyone

- **Player gets:** The picture is the same on a phone, a laptop and the owner's PC, and one fewer full-screen pass runs.
- **Feel / skill / environment:** Feel: sharp, graded, one look. Skill: none. Environment: none.
- **Design call:**
- `render-frame.post-graph-default`: the graph becomes the only route. Delete the bloom composite path, the native route and the setting's old values; keep the quality row.
- `src/render/AGENTS.md` says the graph is opt-in; update that sentence.
- CAS sharpen and the display-size buffer from `fh2-engine-render-frame-contract-one-cap` stay on; this job never flips them. Before/after pair: shoot the Foundry hall still and one open-space flight still at the same seed before and after; the builder opens both PNGs and says in the commit message what changed.
- **Build:**
1. Remove the bloom wrapper's composite and the settings branch that selects it.
2. Move `bloom.js` utilities still used into the graph.
3. Update the AGENTS.md line.
- **Files:** src/render/bloom.js, src/render/post/spaceRenderGraph.js, src/render/renderer.js, src/render/AGENTS.md, test/space-render-graph-gpu.test.mjs. **Lane:** render
- **Deletes:** The bloom composite, the native route and the old selector.
- **Done means on:** Every preset runs the graph.
- **Check:** `node --test test/space-render-graph-gpu.test.mjs`; two world-stills at 720p and 1080p opened by eye.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-post-graph-parity, fh2-perf-frame-bench
- **Wave:** 3

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** Order after parity and its gate. If the gate fails, do not flip: keep the lean route as the one route and delete the graph AO/normal path instead. Deletes the bloom route in the same change when it flips.
- **Depends on:** fh2-engine-render-post-graph-parity, fh2-perf-frame-bench

## Risk tier and checks

Tier 2. Focused tests through the live route and one still for anything visible. One fresh reviewer reads the diff, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs gpu foundry-r12-t300`
- Before number (source): Same as parity.
- Target: No GPU or draw regression.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 90 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.

## Changed approach

Evening run: the graph route and the bloom route measured equal on the iGPU (1080p p50 13.908 vs 13.925 ms). A noise-based revert was wrong: the job exists to leave ONE post pipeline (built-but-off row 12). Equal speed is the reason to delete the bloom route. Make the graph route the only post path, move every caller, delete the bloom route code, keep the Foundry still identical.
