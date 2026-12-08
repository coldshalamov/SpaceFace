# fh2-engine-sim-12: Bolt collision runs over the table

- **Player gets:** A screen of piercing, bouncing bolts hits things without the sim stalling; every hit still gets its spark, sound and score.
- **Feel / skill / environment:** Feel: more hits, same crispness. Skill: positioning so pierce lines up a row of enemies pays off at no cost. Environment: bounce off the Foundry walls and crates.
- **Design call:**
  - Advisor call 4 item 1 follow-up and the production bench: `physics.post.sweepProjectiles` 0.78 ms mean (max 48.7) with `hitPublication` 0.44 and `hitEmit` 0.42 (max 48): the pause-lands-on-whatever-is-running pattern, and the part that triples with the god build. The sweep (physics.js:2094-2300) builds a per-sweep union disc of every segment, then searches rock and actor rows, and emits one `projectile:hit` bus event per hit with a payload object and a surface-contact receipt.
  - Move `sweepProjectiles` to iterate `projectileStore` rows (job 11) for plain bolts, keeping the entity loop only for the non-store classes. The union-disc admit stays; segments come from the columns (prev to current). Hit and bounce/pierce bookkeeping use the row's pierceLeft and bounceLeft columns (these are the data the ranked cards write, so bounce 3 and pierce 3 are column values, not entity data fields).
  - Replay-moving; same chain as job 11.
  - This is ONE branch and ONE PR (jobs 11, 12, 13, 14, 14b, 14c, one commit each); nothing merges before 14c, so jobs 11-13 are unmerged until then, not default-off code; the lead lands the PR with the plumbing merge. Seat devin-lane2 so the VM lane builds the branch.
  - Payload and receipt objects are NOT pooled here: whether committedCombatFrame and the presentation queue copy a payload at emit was not verified, and a shared payload would corrupt a retained hit. The per-hit allocation stays until a later job audits the 12+ `projectile:hit` listeners and adds a `retainsPayload` registration flag; the hit-emit fan-out (physics.sweep.hitEmit 0.42 ms mean, max 48) is read from job 09's sub-rows after this chain lands.
- **Build:**
0. Delete the dual-path parity test of job 11; from here the store is the only bolt path under test.
1. Store-backed sweep for bolts; bounce and pierce on the columns; the entity sweep keeps missiles and the rest.
2. Test: pierce 3 through four targets damages three and stops; bounce 3 reflects three times off a wall; 400 bolts and 30 targets produce the expected hit count.
- **Files:** src/core/physics.js, src/core/projectileStore.js (created by job 11), src/systems/weapons.js, src/systems/combat.js, test/projectile-sweep-store.test.mjs (new). **Lane:** sim
- **Deletes:** The bolt branch of the entity sweep (the non-store branch stays for missiles).
- **Done means on:** Unmerged until 14c (one PR); then Plain bolts hit through the store on the ordinary route. No flag, no default-off switch.
- **Check:** node --test test/projectile-sweep-store.test.mjs; node scripts/bench-sim-fight.mjs --scene=swarm6 --load=god --profile (mean tick at or under 12 ms is the target and a hint; the lead reads it); lock check into a private dir. Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-12), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 90 minutes. **Seat:** devin-lane2
- **Depends on:** fh2-engine-sim-11
- **Wave:** 2
