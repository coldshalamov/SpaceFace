# fh2-perf-bloom-size-table: Bloom and atmosphere targets are sized from one per-preset table so native resolution does not pay 2.25x

- **Player gets:** Native resolution keeps its frame time: the bloom and atmosphere passes are no larger than before the flip.
- **Design call:** Bloom pyramid and atmosphere targets size from buffer W,H (bloom.js:4057-4072), 2.25x larger at native. Table by preset, fixed at load: first bloom level at 1/4 of the scene target (13-tap dual-filter), atmosphere at 1/2 with a depth-aware upsample, distortion at 1/4 and skipped with no live producer; AO off and scene samples 0 on every preset but High; High unchanged. Land only if the gpu bench shows the two passes grew; revert with two lines if inside noise.
- **Build:**
1. Add postChainPlan.js table.
2. Apply to bloom and atmosphere sizing.
3. Compare halo width at 100 percent zoom.
- **Files:** src/render/bloom.js, src/render/nocturne/atmosphere.js, src/render/post/postChainPlan.js, src/core/videoSettingsDefaults.js. **Lane:** render
- **Deletes:** Hardcoded full-buffer sizing.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-perf-frame-bench, fh2-perf-frame-bench-gpu
- **Wave:** 2 (performance stage 3, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 2. Focused tests through the live route and one still for anything visible. One fresh reviewer reads the diff, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs gpu foundry-r12-t300 at 1920x1080/1080: bloom and atmosphere pass ms.`
- Before number (source): Same command before.
- Target: Bloom plus atmosphere ms down at least 0.5 ms; halo width not smaller.
- The job lands wired in and switched on, with the old path deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 70 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.
