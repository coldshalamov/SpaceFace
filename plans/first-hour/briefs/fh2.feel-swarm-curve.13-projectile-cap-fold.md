# fh2-feel-swarm-curve-13: Hundreds of bolts, capped and folded into damage at spawn

- **Rebased on b5d7be239e3:** Evidence added by b5d7be239e3: +1 Shot rank 3 with Bounce 3 and Pierce 3 tripled kills and moved physics from 11.8 to 21.8 ms on a loaded machine, so the cost is the death-burst work, not the live bolt count. Capping bolts alone will not buy rank 3 of +1 Shot back: the fix that does is the engine death-burst pooling or allocation job (advisor call 4, hitches first). Add one acceptance run: bench-sim-fight --profile with Shot 2, Bounce 3, Pierce 3 at 400 projectiles and 30 hulls. +1 Shot stays at SWARM_RANK_SHOT_MAX = 2 until job 26b.
- **Player gets:** The screen can fill with your shots and the game keeps its frame rate.
- **Feel / skill / environment:** Feel: more shots, never lag. Skill: n/a. Environment: n/a.
- **Design call:**
  - Advisor density target: at most 400 live player projectiles, 30 hulls, 40 chunks, 6,000 GPU particles, sim at 12 ms a tick or less at that load. Stated up front: the check is bench-sim-fight --profile at 400 projectiles and 30 hulls and it must show mean tick 12 ms or less.
  - Premise corrected (critic accepted): bullets already are rows, not entities, and src/core/projectileFlight.js is parity-locked to the wasm crowd core (flyBatch, cc_fly_batch); do not edit it or any kernel file. The cap and fold live at SPAWN in weapons.js, reading the live count from the row store accessor.
  - Fold rule (critic correction accepted): past 400, a new shot folds into the YOUNGEST live row of the same weapon and the same lane: add the new shot damage, widen its width scalar +10% (cap +50%) and bump its foldCount; the renderer reads foldCount to draw it fatter. The oldest row is never the target, because its damage dies when it times out.
- **Build:**
1. weapons.js spawn path: count live player rows, fold past the cap, set foldCount.
2. Test: 500 spawns leave 400 rows and the damage total is conserved; determinism.
3. Run bench-sim-fight --profile at 400 projectiles and 30 hulls and put the number in the report.
4. Golden: moves Swarm replays; record only into a private folder through own-tree and tell job 38 (or the lead) which goldens moved.
- **Files:** src/systems/weapons.js, test/projectile-cap-fold.test.mjs. **Lane:** sim
- **Deletes:** Uncapped spawn.
- **Done means on:** Always on in every fight. No flag; wired into the ordinary route.
- **Check:** node --test test/projectile-cap-fold.test.mjs; node scripts/bench-sim-fight.mjs --profile (400 projectiles, 30 hulls, 12 ms or less); npm run -s check:sim through own-tree
- **Budget:** 80 minutes. **Seat:** zcode
- **Depends on:** fh2-feel-swarm-curve-38
- **Wave:** 2

## Lead addendum, 12-08 20:05 (gate 26m on 15e243420c9 / a0ae7bdfa79): keep the volley's visual mass at god mode
The landed fold suppresses the NEWEST muzzle bolts past 400, while bolts up to 16 s old, mostly off-frame, keep flying. At god mode the stream near the ship thins to the expiry rate, about 25 a second. That is the opposite of the power fantasy. Build the follow-up:
1. **Retire far misses first.**
   - Past the cap, a new shot first retires the OLDEST live player row whose distance to the player is beyond the view edge (1.2 x the camera's half-diagonal in world units, from the sim's own view radius constant).
   - The retired row deals no damage: it is a miss leaving the screen. Use row-store order and no randomness, so the step stays deterministic.
   - Only when no such far row exists does the shot fold into the youngest same-weapon row, as now.
2. **A fold carries all of its shots' force.**
   - Apply the same `scale` to `packet.impulse.magnitude`, `packet.tumbleTorque` and `packet.source.environmentImpulse` when they are present.
   - Add the folded shot's status stacks to the row's statuses.
   - Flat armor counts once per folded shot, not once per row.
   - With Knockback ranks, a folded volley must push as hard as the shots it replaces.
3. **A folded bolt draws fatter on the real route.**
   - foldCount never reaches the presenter today: both live routes hand it draw-view entities.
   - Add a FOLD column to COMBAT_DRAW_ROW and bump COMBAT_DRAW_PACKET_SCHEMA.
   - Write `entity.data?.foldCount | 0` in createProjectileDrawWriter and in the render-table projectile group writer (src/core/renderTable.js).
   - Set track.entity.foldCount in apply().
   - Have the presenter's foldBoost read `entity.foldCount ?? entity.data?.foldCount`.
4. **Tests.**
   - 500 spawns with 100 far rows: the far rows retire and the near stream stays full.
   - A folded row's impulse equals the sum of its shots' impulses.
   - The FOLD column round-trips through both routes.
   - Rerun bench-sim-fight --profile at the god load (12 ms or less a tick).
   - Run check:sim and behaviour-lock through game-lock. Re-record a golden only if a replay passes 400 player bolts, and say which.
- **Files:** src/systems/weapons.js, the combat draw packet writer, src/core/renderTable.js, src/render/weapons/presenter.js, and tests.
- **Seat:** Sonnet builder after the show (not zcode: the job crosses sim, runtime and render).
