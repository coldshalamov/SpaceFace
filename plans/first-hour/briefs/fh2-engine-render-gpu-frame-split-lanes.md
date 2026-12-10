# fh2-engine-render-gpu-frame-split-lanes: The always-on proof record carries CPU lanes, a frame-time histogram, world pace and read-proof prints

- **Player gets:** No visible change. One laptop session now says whether the sim, the main thread or the GPU binds, which decides the order of every later stage.
- **Design call:** Widen the always-on proof record (this also carries the additions the landed wave-proof-readout lacks). Add CPU phase columns from the frameTruth fields (renderPrepareMs, renderDrawMs, vfxMs, feelMs, uiMs, applyMs, drawCalls) with p50, p95 and max each; a programSwitches column counted in opaqueStateSort (O(draws), not GL wrapping); a 64-bin frame-time histogram (p50/p95/p99); worldPace (sim ticks per wall second, worst 10 s); simStepP99Ms; wakeLateP99Ms; inputToPhotonP95Ms; autosaveMainMs and an autosave hitch class; drawMisses.hiddenAgain; the preset id and frame cap in the header. read-proof prints all and adds --compare a.json b.json. The first reading is one 5-minute swarm session on the laptop at the default launch, plus reading Settings > Video once for preset and cap. That reading is the stage 1 gate in PERFORMANCE-PLAN.md section 3. This job is one piece of fh2-engine-render-gpu-frame-split, split on 2026-12-09 so that no job exceeds the 90-minute budget; the full design and the numbers it serves are in plans/first-hour/briefs/fh2.engine-render.gpu-frame-split.md. Do only this piece's steps; the other pieces are separate jobs.
- **Build:**
1. Add the CPU lane columns, programSwitches count and histogram to hitchRecorder.js (typed arrays, no allocation per frame).
2. Add worldPace, simStepP99Ms, wakeLateP99Ms, inputToPhotonP95Ms, autosaveMainMs and the header fields.
3. Extend read-proof.mjs to print everything and add --compare; test through the live recorder with 600 synthetic frames.
- **Files:** src/core/hitchRecorder.js, src/render/opaqueStateSort.js, scripts/engine/read-proof.mjs, test/hitch-recorder.test.mjs. **Lane:** render
- **Deletes:** The mean-fps-only summary in read-proof.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 0 (performance stage 1, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 2. Focused tests through the live route and one still for anything visible. One fresh reviewer reads the diff, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/read-proof.mjs on a 5-minute swarm round-6 session at the default preset`
- Before number (source): Today the record has mean fps, frames over 25 ms and worst frame only, once before.
- Target: Prints p50/p95/p99 frame, CPU lane columns, program switches, world pace and sim step p99; zero allocation growth over 600 synthetic frames.
- The job lands wired in and switched on, with the old path it replaces deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 80 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.
