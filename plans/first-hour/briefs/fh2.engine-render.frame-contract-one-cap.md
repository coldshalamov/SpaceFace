# fh2-engine-render-frame-contract-one-cap: Sharp 60 on the owner's laptop: 720p scene, display-size buffer, CAS, one cap

- **Player gets:** The picture is sharp, not blurry, on a laptop at 60: the scene renders at 720p, the drawing buffer is the display size, a sharpen pass restores edge detail, and nothing quietly changes mode mid-game.
- **Feel / skill / environment:** Feel: crisp and predictable. Skill: you can read small things (a rope end, a tell) at distance. Environment: none.
- **Design call:**
- Dossier 07 open decision 2, owner leans B, no governor (decided here: B). 60 fps on a 720p internal scene; the canvas drawing buffer is display-size so the browser never stretches a small canvas; CAS sharpen runs in every preset; 1080p internal is a Settings choice (`fh2-engine-render-resolution-setting`, screens). R27 and "no runtime adaptive quality" bind: the choice is made once at boot.
- Ownership: the uncommitted blur fix (display-size buffer, CAS) sitting in the shared tree on `renderer.js`, `bloom.js` and `perfRuntime.js` belongs to this job. This builder takes those hunks over, finishes and commits them; no other job edits them. Single writer for `src/core/perfRuntime.js` (a render consumer).
- Since `cadd9d9d30b` every profile is forced to Manual, so the iGPU Auto-30 pick at `renderer.js` 11416-11440 is unreachable: delete it. Keep `slowFrameOffer.js` (a one-time message, not a governor).
- **Build:**
1. Keep and complete the display-size drawing buffer with the scene rendered at 720p internal; the post pass upscales into the display-size buffer.
2. CAS sharpen is on in every preset (Low, Medium, High); `post-graph-default` must keep it.
3. Delete the Auto iGPU branch and its settings key.
4. Test: every profile resolves to a fixed cap; buffer size = display size, scene = 720p, CAS on; nothing changes after boot.
5. Look: two stills at a 1920x1080 display (before: stretched; after: display-size buffer plus CAS) of one ship and HUD text; the builder opens both and confirms edges are crisper.
- **Files:** src/render/renderer.js, src/render/bloom.js, src/core/perfRuntime.js, test/frame-cap-fixed.test.mjs (new), test/pq-165-00-presets.test.mjs. **Lane:** render
- **Deletes:** The unreachable Auto iGPU pick; the stretched small-canvas path.
- **Done means on:** Always; every launch.
- **Check:** `node --test test/frame-cap-fixed.test.mjs test/pq-165-00-presets.test.mjs`; the two stills opened by eye.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-perf-frame-bench
- **Wave:** 1

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
