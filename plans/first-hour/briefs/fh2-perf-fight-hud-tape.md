# fh2-perf-fight-hud-tape: ui-bench gains a time mode over a recorded 600-frame swarm6 fight tape

- **Player gets:** Nothing directly. The HUD gets a one-command before and after on a real fight frame.
- **Design call:** Extend ui-bench.mjs with a time mode: mount the real HUD over a recorded swarm6 fight state tape (600 frames) in real Chromium with the real CSS. Report ui.frame ms p50/p95, DOM writes per frame and forced-layout reads per frame. This job is one piece of fh2-perf-fight-hud-bench, split on 2026-12-09 so that no job exceeds the 90-minute budget; the full design and the numbers it serves are in plans/first-hour/briefs/fh2-perf-fight-hud-bench.md. Do only this piece's steps; the other pieces are separate jobs.
- **Build:**
1. Record the fight tape and build the time mode.
2. Run once at HEAD and record the baseline in PERFORMANCE-PLAN.md section 2.
- **Files:** scripts/ui-bench.mjs. **Lane:** screens
- **Deletes:** Nothing.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-gpu-frame-split
- **Wave:** 3 (performance stage 5, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 2. Focused tests through the live route and one still for anything visible. One fresh reviewer reads the diff, one fix round. No game boots.

## Done when

- Bench: `node scripts/ui-bench.mjs --time=flight-hud-fight`
- Before number (source): None exists; the 11-07 ledger said ui.frame p95 11-18 ms (stale), once before.
- Target: Prints ui.frame p50/p95, DOM writes and forced-layout reads per frame; two runs agree within 15 percent.
- The job lands wired in and switched on, with the old path it replaces deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 60 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.
