# fh2-engine-render-post-chain-preset-plan: The one post pipeline costs what the preset says, and the neon glow stays on every preset

- **Player gets:** When every preset runs the one render graph, Low, phone, integrated and the 75% igpu preset do not suddenly pay High's ambient occlusion, a four-level bloom pyramid and a half-resolution distortion buffer. Bloom (the neon glow the whole look rests on) stays on every preset; the passes behind it scale by a fixed table chosen once at load.
- **Feel / skill / environment:** Feel: the same neon glow everywhere, a smooth frame on weak GPUs. Skill: none. Environment: none.
- **Lane:** render (shader and post: Sonnet only). **Risk tier:** 2.
- **Design call:**
  - After `fh2-engine-render-post-graph-default` the graph is the only route. Today it ignores the preset's cost fields: `src/core/videoSettingsDefaults.js` gives Low, Balanced, igpu60, phone and integrated `renderGraph: false` and `bloomLevels` of 2, 2, 2, 1, 1, but `spaceRenderGraph.js` always builds four bloom levels from half resolution (the loops at about lines 412-418 and 1006-1012), always allocates a half-res HDR distortion target (line about 1018), and runs ambient occlusion at `aoScale` 0.5 whenever `ao` is on. Only High was ever tuned for the graph's cost.
  - One data table, resolved once at load from the preset, never changed during play (owner rule: no runtime adaptive quality): `src/render/post/postChainPlan.js` exports `POST_CHAIN_BY_PRESET`:
    - High: `ao` on at 0.5, bloom 4 levels from 1/2, atmosphere on, distortion half-res. Unchanged: High is the look reference.
    - Balanced and Low: `ao` on at 0.35 (the blur is low-frequency; the look holds), bloom 3 levels from 1/2, atmosphere on, distortion at 1/4.
    - igpu60 (75% scale), phone and integrated: `ao` off, bloom 2 levels with the first level at 1/4 of the scene target (a 13-tap dual-filter first downsample keeps the glow wide and clean; the bright-pass threshold is already fused into the first downsample, `bloomDownsampleMaterial`), atmosphere at 1/2 scale, distortion at 1/4 and skipped entirely in scenes with no live distortion producers (`_distortionLive` already tracks it; skipping is content-driven, not frame-time).
    - Bloom is never off on any preset (the performance doc forbids silent bloom-off as a default fix); the `bloomLevels` preset field becomes the plan's level count and the graph reads it.
  - The graph reads the table in one place at construction; delete the hardcoded 4-level loops, the `aoScale` default scatter and the preset branches that lived in the old bloom wrapper (gone when `post-graph-default` lands).
  - Do not touch High's look. Look gate: one open-space flight still and one Foundry still on Low and on integrated, before and after. Pass rule: the neon trims and engine glows bloom the same width at 100% zoom (compare the trim halo), shadows and grade unchanged; on integrated the loss may only be softer ambient occlusion and subtler atmosphere, never the glow.
- **Build:**
  1. Add `postChainPlan.js` with the table and a `planForPreset(id)` that returns a frozen object; unknown ids get Balanced.
  2. `SpaceRenderGraph` reads the plan: bloom level count and first-level scale, AO on/scale, atmosphere scale, distortion scale and the skip rule; targets are allocated from the plan only.
  3. Test through the live graph: construct the real graph with the mock GL used by `test/space-render-graph-gpu.test.mjs` for each preset id and assert the allocated target sizes and counts match the table, that bloom exists for every preset, and that the High plan equals the pre-change allocation byte for byte.
  4. Four stills (Low and integrated, open space and Foundry), opened by eye.
- **Files:** src/render/post/postChainPlan.js (new), src/render/post/spaceRenderGraph.js, src/render/renderer.js, src/core/videoSettingsDefaults.js, test/space-render-graph-gpu.test.mjs, test/space-render-graph-cas-program.test.mjs, test/bloom-quality-tier-resize.test.mjs.
- **Deletes:** The hardcoded four-level bloom allocation loops and the always-on distortion allocation in the graph.
- **Done means on:** Every preset, default launch.
- **Check:** see Risk tier and checks.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-post-graph-default, fh2-engine-render-gpu-frame-split
- **Wave:** 4

## Risk tier and checks
Tier 2 (post-pass allocation and one table; no sim). Checks: `node --test test/space-render-graph-gpu.test.mjs test/space-render-graph-cas-program.test.mjs test/bloom-quality-tier-resize.test.mjs test/bloom-ladder.test.mjs test/bloom-packed-hdr.test.mjs test/w-bloom-low-remains.test.mjs test/mach-04-software-bloom.test.mjs`. `check:sim` does not run. Four stills from `scripts/engine/world-stills.mjs` (Low and integrated, open space and Foundry) opened by eye.

## Done when
- On Low, phone and integrated the neon trims and engine glows still bloom, same visible halo width as before the graph became the only route.
- On High nothing changes.
- Switching preset in settings applies the new plan once (a settings change, not during play).
- Number: summed `ao`, `atmosphere`, `bloom`, `composite` and `distortion` GPU milliseconds in the gpu-frame-split record on the integrated preset at 1080p; before: the all-passes-on read taken once with the graph as the only route; target: at least 35% lower on integrated with bloom still on.

## Stop rules
- Budget 70 minutes is hard: at the budget commit what is green and wired in, or revert, and write two lines.
- A moved sim golden you did not intend: note the hash and replay, stop; the lead re-records.
- Edge cases off the ordinary route (debug flags, windows under 1280x720, saves from builds nobody has) get a note, not a fix, unless they crash, lose input or corrupt a save.
- A test red before you started is not yours: name it and move on. One review fix round, then land or revert.
- Test through the live producer, never by setting the field by hand.
