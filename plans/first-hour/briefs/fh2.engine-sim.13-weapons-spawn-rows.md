# fh2-engine-sim-13: Guns write bolt rows; no bolt takes an entity id

- **Player gets:** Firing is cheaper at every ship, enemy and player, and the cap rule (400 live, extras fold into damage) is enforced by table capacity.
- **Feel / skill / environment:** Feel: dense fire never throttles. Skill: fire-rate and +1 Shot builds scale. Environment: none.
- **Design call:**
  - weapons.js `_spawnProjectile` (2347-2480) writes a store row for plain bolt classes instead of `helpers.spawnEntity`. `reserveProjectileCapacity` and its retire-oldest behaviour are replaced by the store: at 400 live player rows a new shot folds into the youngest live row of the same weapon and lane (curve-13's rule: add damage, widen +10% capped +50%, bump foldCount); enemy fire is capped by the store capacity of 512 with oldest-first retire.
  - The +1 Shot "parallel side-by-side bolts, not a fan" rule and rank columns (pierceLeft, bounceLeft, flame flag, knockback) are written at spawn from the compiled rank record; the AI and stunt code that read `e.data.damage` etc. on a bolt read the row via the store accessor (job 14).
  - Ordering: curve-13 (fold at spawn) lands first; this job moves its fold from "count rows in the entity lane" to the store's live count. Replay-moving, same chain.
  - This is ONE branch and ONE PR (jobs 11, 12, 13, 14, 14b, 14c, one commit each); nothing merges before 14c, so jobs 11-13 are unmerged until then, not default-off code; the lead lands the PR with the plumbing merge. Seat devin-lane2 so the VM lane builds the branch.
- **Build:**
1. Store-backed spawn for plain bolts and lasers; fold rule on the store; remove reserveProjectileCapacity for those classes.
2. Compiled rank record to row columns.
3. Test: 500 spawns leave 400 player rows with total damage conserved; entity ids are not consumed by bolts; +1 Shot spawns abreast rows.
- **Files:** src/systems/weapons.js, src/core/projectileStore.js (created by job 11), src/data/swarmRanks.js, test/projectile-spawn-rows.test.mjs (new). **Lane:** sim
- **Deletes:** The entity spawn path and reserveProjectileCapacity for plain bolts.
- **Done means on:** Unmerged until 14c (one PR); then Every player and enemy bolt is a row on the default route. No flag, no default-off switch.
- **Check:** node --test test/projectile-spawn-rows.test.mjs test/projectile-cap-fold.test.mjs; lock into a private dir; the lead re-records. Replay-moving: record the lock goldens only into a private folder (--dir=.devshots/lock/fh2-engine-sim-13), name the moved replays in the report, and let the lead re-record; one dependsOn chain of moving jobs follows fh2-feel-swarm-curve-38.
- **Budget:** 80 minutes. **Seat:** devin-lane2
- **Depends on:** fh2-engine-sim-12, fh2-feel-swarm-curve-13
- **Wave:** 2

## Bench slot (2026-12-09)

Performance slot 6b in PERFORMANCE-PLAN.md. Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --load=god --profile (through game-lock); the number is the projectile rows and allocation per tick.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
