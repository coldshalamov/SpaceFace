# fh2-perf-frame-bench-gpu: The frame bench gains a gpu mode: GPU milliseconds per pass at Balanced, 720 and 1080

- **Player gets:** Nothing directly. Every GPU and picture job gets a one-command before and after, and the first ever Balanced GPU frame number.
- **Design call:** Add `gpu` to world-stills (EXT_disjoint_timer_query through gpuTimers.js: median and p95 GPU ms per pass, with a --hide=particles|actors|deck|atmosphere group-suppress re-time) at WS_VIEWPORT=1920x1080, Balanced, WS_RESOLUTION=720 and 1080, on foundry-r12-t300 and adv-helios-traffic-t800. Write the baseline numbers into PERFORMANCE-PLAN.md section 2. host.mjs has another writer: use own-commit. This job is one piece of fh2-perf-frame-bench, split on 2026-12-09 so that no job exceeds the 90-minute budget; the full design and the numbers it serves are in plans/first-hour/briefs/fh2-perf-frame-bench.md. Do only this piece's steps; the other pieces are separate jobs.
- **Build:**
1. Add the gpu command and the group suppress re-time.
2. Run once at HEAD at 720 and 1080 and write both baselines into PERFORMANCE-PLAN.md section 2.
- **Files:** scripts/engine/world-stills.mjs, scripts/engine/world-stills/host.mjs, src/render/gpuTimers.js. **Lane:** render
- **Deletes:** Nothing.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-perf-frame-bench
- **Wave:** 0 (performance stage 1, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 2. Focused tests through the live route and one still for anything visible. One fresh reviewer reads the diff, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs gpu foundry-r12-t300`
- Before number (source): None exists; this job records the first Balanced GPU number at 720 and 1080, once before.
- Target: Counters identical run to run; ms within 15 percent best of 3.
- The job lands wired in and switched on, with the old path it replaces deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 60 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.
