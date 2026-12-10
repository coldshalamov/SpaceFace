# fh2-engine-sim-42: The fight is the same on a slow frame and a fast one, and a test says so

- **Player gets:** The game plays the same on the owner's laptop and on a fast PC: difficulty and enemy behaviour do not depend on frame rate.
- **Feel / skill / environment:** Feel: fairness across machines. Skill: mastery transfers between machines. Environment: none.
- **Design call:**
  - Today the near-clock owners (NEAR_CLOCK_IDS: aiSlot, aiEncounter, combatOutcome, wingmen, stationServices, traffic, titles, cargo and more, authoritativeSystemManifest.js:615-640) run only on the first step of a frame, so catch-up frames change results (catchupPolicy.js header: "Near owners run on the primary tick, not catch-up"). Replays are single-step, so nothing tests it.
  - Add `test/pace-independence.test.mjs`: run the swarm-r1 and swarm-chain fixtures twice, once one step per frame and once with steps grouped 1,2,3,1,2,3, and assert the authoritative hash of the Swarm-route state is equal. Job 23 already puts AI on tick slots; this job moves the Swarm-route remaining near owners (aiEncounter, combatOutcome, wingmen) onto cadence rows (schedule.js, job 37) so the test passes, and records a RATCHET: the set of near owners still frame-grouped (Adventure-only ones) may only shrink.
  - Replay-moving; judged by the test and the lock.
  - Pace accounting: the test also runs the grouped-step fixture at pace scale 0.88 and asserts the Swarm-route state hash equals the 1.0 run for the same tick count, because pace changes steps per wall second only.
- **Build:**
1. Write the grouped-step runner in the test kit; move the three owners; add the ratchet to scripts/engine/ratchets.json.
2. Test passes for both groupings on both fixtures.
- **Files:** test/pace-independence.test.mjs (new), src/runtime/authoritativeSystemManifest.js, src/sim/schedule.js (created by job 37), src/systems/combatOutcome.js, src/systems/wingmen.js, scripts/engine/ratchets.json. **Lane:** sim
- **Deletes:** Frame-primary gating of the three owners.
- **Done means on:** On. No flag, no default-off switch.
- **Check:** node --test test/pace-independence.test.mjs; lock into a private dir. Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-42), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-23, fh2-engine-sim-37, fh2-engine-sim-38, fh2-engine-render-pace-assist
- **Wave:** 3

## Bench slot (2026-12-09)

Performance slot 6a in PERFORMANCE-PLAN.md. Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock); the number is the tacticalAI or schedule row this job removes (named in its Design call), plus the systems-visited counter.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
