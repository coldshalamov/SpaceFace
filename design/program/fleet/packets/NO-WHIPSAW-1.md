# NO-WHIPSAW-1 — no quality, resolution or work budget changes itself during play

Seat: the next single writer of src/render/renderer.js (after ONE-WORLD-CLOCK). Owner rule
2026-11-29: "things should just be made to run correctly" — at most Low/Medium/High chosen once
(detected at first launch is fine), and even Low must not look bad. Runtime systems that adjust to
machine load "cause a whipsaw thrashing my CPU flipping back and forth". This packet removes them.

## Inventory (verify; line numbers drift)
- renderer.js ~12665 `_adaptive = createAdaptiveResolution`, ~12678 `_gpuBudget = createGpuBudgetResolution`,
  ~12692 `_smoothDrs = createSmoothDrsGovernor` — three resolution governors (src/render/adaptiveQuality.js
  :623, :822, :1097). Owner's capture: dynres swings 0.6-1.0 in fights.
- `createAutoPresentationGovernor` (adaptiveQuality.js :1029; read by src/core/presentationRunner.js) —
  switches the frame cap between 60 and 30 live.
- renderer.js ~28868 presentation hitch governor — sheds bloom/post under "sustained blocking".
- src/render/pipelineAutoFlushPolicy.js hitch ring; src/render/resourceGovernor.js via assetResidency.js:207;
  the streaming upgrade queue that skips on late frames (`scheduleNextUpgradeFrame`); `nocturneQuality:'auto'`;
  `qualityMode:'auto'` in settings (src/core/gameState.js:53, src/core/graphicsProfileBootstrap.js).
  Grep for anything else that reads measured frame time / hitch history and changes resolution, quality,
  cap, particle density, LOD, or how much work runs.

## Build
1. **One preset, chosen once.** graphicsProfileBootstrap picks Low/Medium/High (+ frame cap) at FIRST
   launch from the detected GPU, stores it in settings, and never changes it again; Settings lets the
   player change it. Until frame-cost work makes 60 hold, an integrated GPU may get a fixed 30 cap chosen
   at boot — fixed for the session, never toggled.
2. **Delete the feedback loops** above (resolution governors, live cap switching, hitch shedding, late-frame
   skipping of required work). Keep pure measurement (hitch histogram, perf counters) — measuring is fine,
   reacting is not. Work that must be paced gets a fixed per-frame slice, not one that shrinks on slow frames.
3. **Settings + saves:** `qualityMode:'auto'` and `dynamicResolution` migrate to the fixed preset; old saves
   keep loading (migration + test). Settings screen shows the preset, no "Auto".
4. **Tests:** rewrite tests that pin governor behaviour to the new rule (say so in the message); add a test
   that no render module changes renderScale / frameCap / bloom from frame timing.

## Check
`node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --start-round=6 --max-min=4 --out=.devshots/director/polish/no-whipsaw-after`:
summary `frameCapSeen` one value, `dynResMin` = the preset's scale for the whole run; frame p95/p99 not
worse than before; open frames and look (bloom present throughout). Stage only your files by exact path.
