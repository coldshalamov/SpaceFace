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
- **Depends on:** fh2-engine-render-post-graph-parity
- **Wave:** 3
