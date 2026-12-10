# fh2-engine-render-gpu-frame-split: Every session's worst frames carry their GPU split

- **Player gets:** No visible change. Every session's quiet worst-frame record now says where the GPU time went (shadow depth, world colour, ambient occlusion, atmosphere, bloom, composite), so every later GPU job starts from a real frame split and the lead stops guessing whether a laptop is sim-bound or render-bound.
- **Feel / skill / environment:** Feel: none directly; it is the instrument the other seven GPU jobs are judged by. Skill: none. Environment: none.
- **Lane:** render. **Risk tier:** 2.
- **Design call:**
- **Split (2026-12-09):** this job is the final piece of a split of the original 110-minute job. The CPU lanes, histogram and world-pace half moved to fh2-engine-render-gpu-frame-split-lanes (it lands first, hour 0-2); this job is the GPU half only (gpuTimers on, splitForSeq, the GPU columns). The design call above is the whole design; do only the Build steps listed here.
  - `src/render/gpuTimers.js` exists (577 lines, `EXT_disjoint_timer_query`, non-blocking readback) but is OFF in the player build: `renderer.js` creates it (about line 10982) and only probe scripts ever call `setEnabled(true)`. Switch it ON at renderer creation for every tier whose context reports the extension, and leave `unavailable` as the silent answer elsewhere (software tier, Safari). No setting, no overlay, no hidden key.
  - One query per pass, never nested (the module already refuses nesting). The render graph already labels its passes (`graphAo`, `graphAtmosphere`, `graphBloom`, `graphComposite`, `graphDistortion`, the shadow label and the world label in `spaceRenderGraph.js` about line 1130). The bloom wrapper keeps its own labels until `fh2-engine-render-post-graph-default` deletes it; this job uses whatever labels the route draws and adds no new pass.
  - The worst-frame record is `src/core/hitchRecorder.js`'s 256-slot ring (landed by `fh2-engine-render-hitch-ring-player-build`; typed arrays, strings only at write time). Add six `Float32Array(HITCH_RING_SIZE)` columns: `gpuShadowMs`, `gpuWorldMs`, `gpuAoMs`, `gpuAtmoMs`, `gpuBloomMs`, `gpuCompositeMs`, plus `gpuTotalMs` and three `Uint16Array` columns `drawCalls`, `triangles` (in thousands) and `programs`.
  - GPU results arrive two to three frames late. The timer module already stamps each frame with a sequence number (`frameTotalSeq`). When the ring accepts a slow frame it stores that frame's sequence in a `Uint32Array` column; the recorder's per-frame hook asks `gpuTimers.splitForSeq(seq)` for each still-unresolved slot (at most 8 outstanding) and fills the columns when the answer lands. A slot whose answer never lands (device lost, disjoint query) writes `-1`.
  - `gpuTimers` gains `splitForSeq(seq)`, a small fixed ring of the last 16 completed frame splits (`Float32Array` rows, one column per label group). No allocation per frame.
  - Draw calls and triangles come from `renderer.info.render` read once at the end of the frame (the renderer already resets it per frame, about line 11482). Programs come from the existing program count the classifier uses.
  - The session log (`worst[]` rows written at `beforeunload` and `visibilitychange`) gains these fields, and the header gains `gpu: { status, vendorTier }` so a log from a machine with no timer extension says so instead of looking like zero.
  - The record also keeps a session-wide GPU summary per label group (avg and max from the module's own rings) so a smooth session still tells the lead the steady split, not just its hitches.
  - Cost bound: the query path is fixed-size and allocation-free; the test asserts zero allocation growth over 600 synthetic frames.
- **Build:**
  1. Add `splitForSeq` and the 16-row split ring to `gpuTimers.js`; keep every existing export (`createGpuTimers`, `GPU_TIMER_LABELS`).
  2. Enable timers at creation in `renderer.js` (both creation sites, the second is the context-restore path about line 10295) and delete the "default OFF" comment and any code path that assumed off.
  3. Add the columns and the backfill hook to `hitchRecorder.js`; extend `buildRingReport` and the header.
  4. Test through the live producer: build a fake timer GL (the one already in `test/gpu-timer-attribution.test.mjs`), drive real `createGpuTimers` begin/end across 300 frames with a few slow ones, feed a real recorder through its real per-frame entry, and read the written report.
- **Files:** src/render/gpuTimers.js, src/render/renderer.js, src/core/hitchRecorder.js, test/gpu-timer-attribution.test.mjs, test/hitch-recorder.test.mjs, test/gpu-frame-split.test.mjs (new).
- **Deletes:** The "default OFF" measurement-only gating of the timers and the comment that says so.
- **Done means on:** The default launch, every tier with the extension.
- **Check:** see Risk tier and checks.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-hitch-ring-player-build
- **Wave:** 2

## Risk tier and checks
Tier 2 (a render-side instrument wired into a session record; no simulation, no save shape). Checks: `node --test test/gpu-timer-attribution.test.mjs test/hitch-recorder.test.mjs test/gpu-frame-split.test.mjs test/hitch-classifier.test.mjs`, plus `node --check` on the three edited files. `check:sim` does not run (nothing in `src/core` that the simulation reads changes; `hitchRecorder.js` is main-thread). Visible check: none (no look change); instead open the JSON a test run writes and read one `worst` row to confirm the columns are named and filled.

## Done when
- A normal session's worst-frame log on a machine with the timer extension lists, for each slow frame, the milliseconds spent in shadow, world, ambient occlusion, atmosphere, bloom and composite, and the draw, triangle and program counts.
- A machine without the extension writes `gpu.status: "unavailable"` and plays exactly as before.
- Nothing on screen changes and no setting or key is added.
- Number: the lead reads one T4 session's hitch log and one local laptop log and can name the biggest GPU pass; before: no GPU split exists anywhere in a player session; target: every `worst` row filled or explicitly `-1`.

## Stop rules
- Budget 70 minutes is hard: at the budget commit what is green and wired in, or revert, and write two lines.
- A moved sim golden you did not intend: note the hash and replay, stop; the lead re-records.
- Edge cases off the ordinary route (debug flags, windows under 1280x720, saves from builds nobody has) get a note, not a fix, unless they crash, lose input or corrupt a save.
- A test red before you started is not yours: name it and move on. One review fix round, then land or revert.
- Test through the live producer, never by setting the field by hand.

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- The CPU phase columns, histogram, world pace and read-proof prints moved to fh2-engine-render-gpu-frame-split-lanes. This job is the GPU half only and depends on it (both edit hitchRecorder.js, so they run in sequence).
- **Depends on (current):** fh2-engine-render-gpu-frame-split-lanes

## Risk tier and checks

Tier 2. Focused tests through the live route and one still for anything visible. One fresh reviewer reads the diff, one fix round. No game boots.

## Done when

- Bench: `node --test test/gpu-frame-split.test.mjs test/gpu-timer-attribution.test.mjs test/hitch-recorder.test.mjs`, then read-proof on one local laptop session
- Before number (source): No GPU split exists anywhere in a player session.
- Target: every worst row filled or explicitly -1; zero allocation growth over 600 synthetic frames.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 70 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.
