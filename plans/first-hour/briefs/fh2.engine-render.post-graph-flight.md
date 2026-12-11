# fh2-engine-render-post-graph-flight: Flight draws through the graph only; bloom/native/composite routes are deleted

- **Player gets:** One post path in every fight and in Helios (same look, no preset-dependent second route; built-but-off row 12).
- **Design call:** The asteroid work screen (02727f99b03) and slow-time mask (3d78d86a401) already ride the graph. Remaining: remove flight's route selection in renderer.js so SpaceRenderGraph is the only path, delete the bloom/native/composite route code in bloom.js and their settings branches, fix or rewrite tests that pin dead routes (test/bloom-packed-hdr.test.mjs RGBFormat assertion; slow-time-mask import of activityRuntime export is not yours unless caused by you). Do not run the GPU bench.
- **Files:** src/render/bloom.js, src/render/post/spaceRenderGraph.js, src/render/renderer.js, src/render/AGENTS.md, test/space-render-graph-gpu.test.mjs, test/bloom-packed-hdr.test.mjs. **Lane:** render
- **Deletes:** bloom route, native route, composite selector.
- **Budget:** 90 minutes. **Seat:** terra
- **Depends on:** fh2-engine-render-post-graph-sole
- **Wave:** 2 (performance stage 7)

## Risk tier and checks

Tier 2. Focused graph tests via own-tree; one world-still of Foundry opened and looked at.

## Done when

- git grep finds one post route; the Foundry still looks the same as before.

## Changed approach (2)

Terra stopped after a first attempt: 16+ test files and 4 scripts import createBloom, and Nocturne atmosphere is created in nocturne/runtime.js attachPost(bloom). Order of work: (1) make attachPost take the graph and own atmosphere init there; (2) renderer builds the graph only and the route selection goes; (3) delete the legacy composite/native route code, keep only what the graph itself uses from bloom.js (if createBloom remains as the graph pass factory, rename nothing - just remove the dead routes); (4) migrate or delete every test and script that pinned a dead route (test/bloom-*.test.mjs, cas-sharpen, draw-census, dynres-target-pool, fresh-webgl-canvas-native, nocturne-atmosphere-graph, post-processing-restraint, render-active-resolution-reconstruction, render-target-pipeline-warmup, slow-time-mask; scripts/nocturne-*.mjs, scripts/combat-feel/bench.js, scripts/wf-polish.js, scripts/vfx-gameplay-demo.html). File scope is EXPANDED to all of these plus src/render/nocturne/runtime.js. Land (1)+(2) first as their own commit if (3)-(4) do not fit.
