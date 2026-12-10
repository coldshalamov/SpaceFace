# fh2-engine-sim-23: The enemy brain thinks on the clock, not on the frame, so a slow frame does not change the fight

- **Player gets:** On an overloaded frame enemies keep thinking at the same pace, so the world never goes soft or lets enemies coast; the fight is the same whatever your frame rate.
- **Feel / skill / environment:** Feel: consistent difficulty on every machine. Skill: patterns are learnable because they do not depend on your hardware. Environment: none.
- **Design call:**
  - Critic fix 2: `aiSlot` runs only on the first step of a frame (NEAR_CLOCK_IDS, authoritativeSystemManifest.js:615-617) and `aiPorts` runs every step to replay controls; the owner's laptop runs catch-up steps normally (1,562 of 1,800 ticks over budget), so decisions are paced by frame grouping, which makes results depend on frame rate and makes replays single-step only.
  - Design call: decisions run on the table clock every step, sliced per row by `(tick + row.slot) % thinkPeriod` (the period comes from the behaviour table, 6 for ordinary rows, damage interrupts early); steering and write run every step in the aiPorts slot (job PR 1365). Remove `aiSlot` and `aiEncounter` decisions from NEAR_CLOCK_IDS for rows. The sim is then a function of ticks, not frames, for the AI.
  - Docs: note in the report which other NEAR_CLOCK_IDS owners remain frame-grouped; job 42 (pace gate) pins them with a ratchet.
  - Replay-moving (think phase moves from frame-primary to slot); judged by job 15's gate.
  - Cost on catch-up frames: decisions now run on every step, so a 3-step frame thinks 3 times per slot where it used to think once; with ordinary rows on a 6-tick period each row thinks once in six steps regardless of frames, so the extra cost is zero on average and bounded by the slot count per step. Stated here so the lead does not read it as a regression.
  - Pace accounting (critic): the pace scale of fh2-engine-render-pace-assist (hostile-density trigger, floor 0.88, one min rule with telekinesis slow time) changes how many 60 Hz steps run per wall second, never what a tick does. Because decisions are sliced by tick count here, the same fixture at pace 1.0 and 0.88 must give identical decisions, and the test asserts it.
- **Build:**
1. Slot assignment at admission (stable, from row index order); think gating by slot; damage interrupt.
2. Manifest: aiSlot clock to the table clock; delete the frame-primary dependency for rows.
3. Test: the same Swarm fixture run with steps grouped 1,1,1 and 3,3,3 yields identical AI decisions (target, doctrine phase, fire) and identical written controls for every row at every tick. Whole-state hash equality is NOT asserted here: other near-clock owners remain frame-grouped until job 42.
- **Files:** src/ai/core/brain.js (from fh2-engine-sim-16b), src/runtime/authoritativeSystemManifest.js, src/systems/tacticalAI.js, src/systems/aiPorts.js, test/ai-core-pace.test.mjs (new). **Lane:** sim
- **Deletes:** The frame-primary gating of AI decisions.
- **Done means on:** On: AI decisions are tick-sliced on the default route. No flag, no default-off switch.
- **Check:** node --test test/ai-core-pace.test.mjs (compares AI decisions and written controls only); node scripts/engine/ai-event-gate.mjs. Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-23), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 80 minutes. **Seat:** devin-lane1
- **Depends on:** fh2-engine-sim-22b, fh2-engine-sim-31, fh2-engine-render-pace-assist
- **Wave:** 2

## Bench slot (2026-12-09)

Performance slot 6a in PERFORMANCE-PLAN.md. Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock); the number is the tacticalAI or schedule row this job removes (named in its Design call), plus the systems-visited counter.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
