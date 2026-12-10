# fh2-perf-fight-hud-bench: The top HUD frame owners are fixed: world-anchored marks become one canvas or transform-only writes

- **Player gets:** The HUD is about a quarter of the main thread; a fight frame (speed, heat, hull, marks, floating text changing every frame) costs about 3 ms instead of 11-18.
- **Design call:** Extend ui-bench.mjs with a time mode: mount the real HUD over a recorded swarm6 fight state tape (600 frames) in real Chromium with the real CSS. Report ui.frame ms p50/p95, DOM writes per frame and forced-layout reads per frame. Fix the top owners it names; the structural move for world-anchored marks (brackets, reticle, floating text, damage arcs) is one canvas or transform-only writes at the frame presented pose. The calm-frame zero-write gate stays as a regression test.
- **Split (2026-12-09):** this job is the final piece of a split of the original 120-minute job. Earlier piece: fh2-perf-fight-hud-tape (the tape and time mode). Target tightened to ui plus feel at most 3 ms p95 (stage 5 sized to a 10 ms main-thread total). The design call above is the whole design; do only the Build steps listed here.
- **Build:**
1. Read the top owners from the tape bench.
2. Fix them; the structural move for world-anchored marks (brackets, reticle, floating text, damage arcs) is one canvas or transform-only writes at the frame presented pose; re-run.
- **Files:** src/ui/hud.js, src/ui/hudAvoidRects.js, src/ui/hudSkipUnchanged.js, src/ui/markerCanvas.js, scripts/ui-bench.mjs. **Lane:** screens
- **Deletes:** Per-mark DOM writes replaced by canvas or transform writes.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-gpu-frame-split
- **Wave:** 3 (performance stage 5, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 2. Focused tests through the live route and one still for anything visible. One fresh reviewer reads the diff, one fix round. No game boots.

## Done when

- Bench: `node scripts/ui-bench.mjs --time=flight-hud-fight`
- Before number (source): ui.frame p95 on the tape before (11-18 ms in the 11-07 ledger; re-read).
- Target: ui plus feel at most 3 ms p95.
- The job lands wired in and switched on, with the old path deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 80 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.
