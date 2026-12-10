# fh2-perf-audio-pcm-check: Sector beds and barks stop rendering sample by sample on the main thread in play, if the render exceeds 4 ms

- **Player gets:** No audio render stall on sector entry or a new bark, if there is one.
- **Design call:** renderComposedSectorBedPcm (bandBeds.js:238) and renderBarkUtterancePcm (barkPcmCache.js:13) run on the main thread. Measure both first; if the bed render exceeds 4 ms, render the closed set of sector beds behind the veil into the audio buffer cache and move barks to a worker; otherwise record two lines and drop the job.
- **Build:**
1. Measure longest bed and a 3 s line.
2. If above 4 ms: move to load time and worker; delete the main-thread calls.
- **Files:** src/audio/bandBeds.js, src/audio/barkPcmCache.js, src/audio/sectorScoreBeds.js, src/audio/audioSystem.js, test/audio-pcm-render-budget.test.mjs. **Lane:** sim
- **Deletes:** Main-thread PCM rendering in play (if built).
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 4 (performance stage 6, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 1. node --check and the job own tests; no review. No game boots.

## Done when

- Bench: `node --test test/audio-pcm-render-budget.test.mjs`
- Before number (source): Same test, bed render wall time.
- Target: Under 4 ms means drop; otherwise no in-play render over 1 ms.
- The job lands wired in and switched on, with the old path deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 50 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.
