# fh2-engine-sim-33: Flight stops allocating a result tree for every ship every tick

- **Player gets:** Piloting and enemy flight create far less garbage; the largest single allocator in the game goes quiet.
- **Feel / skill / environment:** Feel: steady frames in a crowd. Skill: none. Environment: none.
- **Design call:**
  - Specification: plans/first-hour/briefs/perf.propulsion-result-pool.md (audit K1 and K2, "the single biggest allocator in the game"). Critic C item 1: pooling removes allocation, not arithmetic; the profile resolve is already cached (propulsionCatalog.js:420-460, MERGED_PROFILE_CACHE), so the honest target for the flight row is about 0.98 to 0.55-0.75 ms and the gain that matters is garbage (fewer GC pauses), not milliseconds.
  - One pooled propulsion result tree and one pooled collision frame per craft slot; arithmetic, field values and operation order unchanged, so every replay stays exact (a moved hash means a value changed and is a bug).
  - Builder: the file list and the pooled shapes are in perf.propulsion-result-pool.md section 4; if that brief lists a file not named here, include it and say so in the report.
- **Build:**
1. Implement the pooled result and frame per the brief's section; keep the old shape for external readers via the same field names.
2. Test: results equal the unpooled path for 600 ticks of the 47-A fixture; allocation per tick in the flight row measured by the bench allocation counter drops (reported, not gated).
- **Files:** src/systems/flightV3.js, src/core/flight/propulsionCatalog.js, src/core/physicsAuthority.js, test/propulsion-result-pool.test.mjs (new). **Lane:** sim
- **Deletes:** Per-craft, per-tick result allocation.
- **Done means on:** On. No flag, no default-off switch.
- **Check:** node --test test/propulsion-result-pool.test.mjs; check:sim and lock through own-tree (replay-exact). Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 2

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** No dependencies; run early.
- **Depends on (current):** none

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `npm run -s check:sim-budget`
- Before number (source): allocBytesPerTick swarm6 and swarm12 (1.53 and 1.82 MB).
- Target: At least 100 KB per tick lower, else revert.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 80 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Changed approach

- 12-10 attempt reverted by its builder: per-craft pooled result slots raised allocation (swarm6 +200 KB/tick, swarm12 +91 KB/tick), because the HUD, renderer and tests keep the result across calls and needed copies. Do not pool the result tree; first find which of the K1/K2 allocations is actually the 1.5 MB (allocation-site profile of flightV3 in swarm12), then remove that allocation directly.
- Three focused tests of 47-A frame equality passed; two propulsion authority tests (yaw ceiling 4.2875 vs 2.45, Mule boost 300 vs 260) are red on HEAD.

Manager P design call 12-10 23:20 (supersedes the pool ban): see .devshots/codex-drive/x-33.txt; one persistent flight result record per ship overwritten in place, retaining readers copy what they keep, plus scratch vectors for stepReaction, reactionAssistAcceleration and reactionLimitsUnscaled.
