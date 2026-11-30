# MEASURE-SPLIT-1 — the gate says where render time goes (HITCH-AUDIT-1 fixes 3 and 9)

Seat: Ember (muse). Files: src/core/perfRuntime.js, src/core/presentationRunner.js (only the frame-sample
read/record seams), src/core/simLaneMain.js (export only), scripts/probe-owner-baseline.mjs, scripts/check-backend*.mjs
(report lines only), and tests. NOT src/render/renderer.js (another lane is editing it) — if a timer must sit in the
renderer, record it through an existing perfRuntime hook the renderer already calls, or list the exact one-line
hook you need in your receipt instead of editing renderer.js.

## Why
HITCH-AUDIT-1 (receipt `.devshots/fleet/runs/HITCH-AUDIT-1.ember.2026-11-30T13-20-27/RECEIPT.md`, read it) found the
frame's ordinary work is too large for the 33.3 ms slot so bursts tip it over, but `renderMs` is one number and the
slow sim-reply applies stay in memory, so fixes cannot be ranked. Measurement only — no behaviour change.

## Do
1. Fix 3: split `renderMs` into prepare (scene/entity sync before draw), draw (renderer.render / bloom render),
   post (post chain) in frameTruth and the tier-1 frame sample (src/core/perfRuntime.js:889–944 recordSimFrame /
   recordPhase, :981–984 readFrameSample; consumed at src/core/presentationRunner.js:1926–1932). The split sums to
   renderMs within 0.5 ms. Zero per-frame allocation (reuse the existing sample object/ring).
2. Fix 9: export the simLane slow-apply ring and per-reply apply split (src/core/simLaneMain.js:3819–3842) into the
   capture so every apply > 10 ms names its event type/listener.
3. The probe (scripts/probe-owner-baseline.mjs) copies both into report.json and summary.txt prints one line each
   (p50/p95 of prepare/draw/post; top 5 slow-apply types with counts and worst ms).

## Check (all required)
- Focused tests for the new fields (allocation-free: reuse objects; numbers present and consistent).
- `npm run check:sim`: top-level "sha256" equals "baselineSha256" (measurement must not move the sim).
- `npm run check:backend` once (takes the game lock itself — do not wrap): the new lines print; every budget line no
  worse than noise (cbP50 budget 22.2 ± 3.3). Exit 2 = machine busy → rerun later.
- Commit by exact paths (`git commit -m "..." -- <paths>`).
Receipt: the new report lines from your capture, the checks.

## Continue from the first attempt (2026-11-30 10:05)
The first run ran out of muse allowance before finishing. Its probe-side edits already landed (they were committed
inside 703f248c0a, scripts/probe-owner-baseline.mjs: renderSplit, slowApply). Its unfinished edits to the six core files
were saved and the files restored to HEAD: `.devshots/fleet/runs/MEASURE-SPLIT-1.ember.2026-11-30T13-27-48//MEASURE-SPLIT-1.partial.patch` (apply it with `git apply` as your
starting point) and the test at `.devshots/fleet/runs/MEASURE-SPLIT-1.ember.2026-11-30T13-27-48//perf-render-split.test.mjs`. That partial state made
`test/hitch-recorder.test.mjs` "frame truth ring ... allocation-free" fail (+134 KB over 20k pushes) — the finished
change must keep it green.
