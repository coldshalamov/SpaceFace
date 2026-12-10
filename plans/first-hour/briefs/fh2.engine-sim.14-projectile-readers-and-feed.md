# fh2-engine-sim-14: Gameplay readers of bolts read the table

- **Player gets:** Enemies still dodge incoming fire, stunts still witness near-misses and mines still trigger, now straight from the bolt table.
- **Feel / skill / environment:** Feel: bolts draw the same, cheaper. Skill: enemies still dodge what a good player shoots. Environment: none.
- **Design call:**
  - Readers (git grep -n "projectiles'" -- src, 13 sites): AI sensors and dodge (src/ai/perception.js, tacticalAI sensors), stunt witness and evidence (stuntProjectileEvidence; per-tick sampling stays: critic C item 2 says evidence needs every tick), mines (job 32 later converts mines to the census; here only the bolt read), impulse charges, killcam tape and killReplay. Move each onto `projectileStore` accessors: `forEachInRadius(x, z, r, fn)` (a linear scan of at most 512 live rows, cheaper than the entity-lane walk it replaces), `forEachLive(fn)`, `read(handle, out)`.
  - The presentation feed, audio and the render presenters move in job 14b, so the old entity path still exists after this job; it is deleted in 14b.
  - This is ONE branch and ONE PR (jobs 11, 12, 13, 14, 14b, 14c, one commit each); nothing merges before 14c, so jobs 11-13 are unmerged until then, not default-off code; the lead lands the PR with the plumbing merge. Seat devin-lane2 so the VM lane builds the branch.
  - Ordering: this job edits perception.js and tacticalAI.js, which job 17 also edits, and killReplay.js, which job 07 edits; it runs after both so each file has one writer.
- **Build:**
1. Move the AI, stunt, mine, impulse and killcam readers; test each against the entity path on a scripted fight.
2. Test: an AI dodges a bolt, a stunt witnesses a near-miss, the same observable events as before (counts within the lock tolerance).
- **Files:** src/core/projectileStore.js (created by job 11), src/combat/stuntProjectileEvidence.js, src/systems/mines.js, src/systems/impulseCharges.js, src/ai/perception.js, src/systems/killReplay.js, src/systems/tacticalAI.js, test/projectile-readers.test.mjs (new). **Lane:** sim
- **Deletes:** The entity-lane bolt reads in the moved gameplay readers.
- **Done means on:** Unmerged until 14c (one PR); then Gameplay reads the table on the ordinary route once the PR lands. No flag, no default-off switch.
- **Check:** node --test test/projectile-readers.test.mjs; node scripts/bench-sim-fight.mjs --scene=swarm6 --load=god --profile; the lead re-records the lock after the chain. Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-14), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 80 minutes. **Seat:** devin-lane2
- **Depends on:** fh2-engine-sim-13, fh2-engine-sim-07, fh2-engine-sim-17
- **Wave:** 2

## Bench slot (2026-12-09)

Performance slot 6b in PERFORMANCE-PLAN.md. Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --load=god --profile (through game-lock); the number is the projectile rows and allocation per tick.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
