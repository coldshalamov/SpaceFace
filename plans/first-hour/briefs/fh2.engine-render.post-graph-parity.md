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
- **Depends on:** fh2-engine-render-lean-gates-delete-render
- **Wave:** 2
