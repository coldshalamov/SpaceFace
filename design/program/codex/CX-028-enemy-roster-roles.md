# CX-028: An enemy roster where every kind has a job, a silhouette and a counter

**Director's note · 2026-12-02:** the `LEAD-QUESTION`s in this plan are settled in `LEAD-ANSWERS.md`. Where an answer changes a target or a table here, the answer wins.

Chunk: B/C · Wave 3 · Owners: the AI (`src/ai/**`, `combatDoctrine.js`, `pack/packBrain.js`), the enemy data, and the
hull assets

## The rule
R19: composed encounters of distinct kinds. A kind is defined by **what it makes the player do**.

## The roster (the lead's call; keep these names where they exist, and add the missing ones)
| Kind | Job in a fight | Silhouette | The counter it teaches |
|---|---|---|---|
| **Wasp** | swarms and harasses in packs of 3-6 | small, a sharp dart | the Hose, or a thrown rock into the pack |
| **Bruiser** | rams, armoured front | blocky, a wedge | a cannon from the side, or a Pin and then a flank |
| **Raider** | strafes and retreats, the ace that flees (CX-038) | sleek, swept | Pin, or the Line to drag it back |
| **Lancer** | a charged beam from range | long, a spine | cover behind rocks, close the distance |
| **Tender** | repairs and shields others | round, with arms | kill it first: the Line rips it out of the pack |
| **Mine-layer** | seeds mines in your path | bulbous rear | Shove the mines back at it |
| **Hauler** (neutral or pirate) | carries cargo, flees | a box hull | a tow (it is loot) |

## Build
1. **An audit:** map existing enemy kinds to these roles, merge duplicates (CX-081), and build the missing roles with
   the hull kit.
2. **Behaviours:**
   - each kind's AI expresses its job readably (telegraphs on the body, CX-015);
   - calm until engaged (R11);
   - competent flight (no crashing into each other: the owner's old complaint).
3. **Silhouettes:** pairwise distinguishable at the game camera (CX-047's IoU test, ≤ 0.6 for enemies).
4. **Counters:** a scripted test per kind proves its counter works best (e.g. the Tender pulled out of its pack by the
   Line dies in under 4 s; shot with guns inside the pack, it lives over 10 s).

## Targets
| Target | Measure |
|---|---|
| 7 roles exist, each with its counter test passing | `node --test` |
| Friendly-collision crashes among enemies ≤ 1 per minute in round 10 | the bot log |
| Silhouette IoU ≤ 0.6 pairwise | the test |

## Don'ts
- No HP-sponge variants as "new kinds". No enemy without a counter.

## Grounding (DeepSeek, 2026-12-01 night)

**Owners, exact**
- The roster is `src/data/enemies.js` (1,095 lines): `ENEMY_TYPES` :23-1000+, 29 distinct `kind` values. The first rows: `wasp_swarmer` :27, `lancer_sniper` :50, `detonator_dart` :72, `bruiser_brawler` :103, `mule_trader` :124, `corsair_raider` :176, `mine_layer_jackal` :277, `warden_escort` :453, `field_anchor_controller` :475, `tether_control_raider` :425.
- The job taxonomy already exists: `src/data/enemyJobs.js` — `ENEMY_JOB` :13-22 (8 jobs: rush, burst, reach, wall, skirmish, deny, seize, source), `ENEMY_JOB_WORDS` :25-34, `ENEMY_JOBS` one row per fighting id :42-77, `enemyJobFor` :79, `castJobs` :84-90. Every fight is built from these rows by `src/systems/encounterComposer.js` (:17-100) and `src/systems/encounterDirector.js`.
- AI: `src/ai/combatDoctrine.js` (2,351 lines; doctrines and target scoring :343-368, escort ward :300-311, 822+), `src/ai/pack/packBrain.js` (1,055 lines; separation and reciprocal avoidance :667-710), `src/ai/fodderCohort.js` (1,651 lines; flow/separation cohorts), `src/ai/maneuver.js`, `src/ai/squad.js`, `src/ai/mineLayerVerb.js`, `src/ai/enemyMind/**`.
- Telegraphs: each row's `telegraph: { bark, line, cue }` plus `src/render/vfx/doctrineTellVfx.js`; the job words carry the counter in plain language (`ENEMY_JOB_WORDS`).
- Silhouettes: `silhouette` on each row drives `src/render/enemyRoleVariants.js` / `src/render/visualFactory.js` (customer note in `enemies.js:10-13`).

**What already exists**
- Seven of the plan's seven roles are already represented: Wasp = `rush` (several kinds), Bruiser = `wall`, Raider = `skirmish` (`corsair_raider`, `reaver_pirate`, `scissorwake`), Lancer = `reach`, Mine-layer = `deny` (`mine_layer_jackal`, `field_anchor_controller`, `pd_screen_escort`, `warden_escort`), Hauler = `mule_trader` (job null, flees, carries cargo). **Tender is the only missing role.**
- The "one job, one tell, one best answer" law is already encoded in data and printed by the encounter composer; `counterHint` exists per row. `test/combat-ecology-roles.test.mjs` proves three roles end-to-end through `makeEnemySpawnSpec` and the live encounter path (mine-layer, PD screen, Ghost).
- Friendly separation exists in the pack brain (reciprocal avoidance by time-to-closest-approach) and the fodder cohort; it is tested indirectly by the pack tests, not by a crash counter.
- The Warden already does the Tender's *positioning* half (plants a screen between a packmate and the threat, darts only when the ward is breached); it does not repair or restore shields.

**Current numbers**
- 29 enemy kinds; 8 jobs; the largest job groups are `wall` (12 kinds incl. bosses) and `skirmish` (3). `ENEMY_JOBS` maps 34 ids (some rows are the same kind's boss/unique variants).
- Silhouette reuse: `bruiser_armor` 6 kinds, `drone_swarm` 4, `dreadnought_enemy` 4, `corsair_blade` 3, `trader_haul` 2, `sniper_lance` 2, `patrol_interdict` 2. A pairwise IoU test at ≤0.6 would fail today for every shared silhouette unless the builder varies geometry per kind.
- No friendly-collision metric exists: `scripts/converge/metrics.mjs` has `tenSecondTestPercent`, `roomKillShare`, `verbCoverage`, `deadEnds`, `sessionsCompleted`, but no crash count. The bot log has no friendly-crash field.
- The `warden_escort` is 96 t, hull 300, shield 110; `bruiser_brawler` 70 t; `wasp_swarmer` 16 t.

**Contradictions**
- LEAD-QUESTION: the plan gives 7 kinds; the shipped taxonomy has 8 jobs and 29 kinds, including `burst` (Detonator Dart), `seize` (Ghost, Pallet Jack, Tendril) and `source` (carrier/queen/hulk) which the plan's table omits. Is the plan replacing `enemyJobs.js` with 7 kinds, or adding a Tender to the existing 8 jobs? The latter is a one-row change plus one AI behaviour; the former rewrites every encounter.
- LEAD-QUESTION: the plan says "merge duplicates (CX-081)". Duplicates are already merged at the job level; the remaining duplicates are silhouette families. Merging the six `bruiser_armor` kinds would delete authored bosses (Mirrorjaw, Dreadnought, Regent, Yardmaster, Last Argument, Iron Kraken). Is the target job duplication or silhouette duplication?
- The plan's silhouette test ("pairwise distinguishable at the game camera, IoU ≤0.6") has no implementation and no existing test. It also conflicts with the shipped shared-silhouette design (the same family builder with per-kind overrides). State whether the test measures the final rendered mesh or the silhouette family id.
- The plan's counter test for the Tender ("pulled out of its pack by the Line dies in under 4 s; shot with guns inside the pack lives over 10 s") needs a repair/shield AI that does not exist. The Warden's ward is not healing; adding a healer also needs a target-selection rule (who it heals, when, with what tell) and a counter for the player.
- The plan's "friendly-collision crashes among enemies ≤ 1 per minute in round 10" cannot be scored: there is no counter. The bot log records stuck/dead ends, not collisions.

**Risks and order**
- `src/data/enemyJobs.js` is read by the composer, the round cards, contracts and tests; adding a job changes cast words and budget costs. Add `TENDER` as a job with a cost and words, then map a new or existing kind to it.
- The Tender should reuse `combatDoctrine.js`'s ward selection (nearest friendly) for positioning, and a new heal/shield intent through the existing `ships:grantModule`-style routes — not a second AI stack.
- Silhouette work collides with CX-047 (IoU test) and the Blender hull kit. Do not reshape shared families before CX-047 decides the camera and the measurement.
- Order: (1) decide 7 kinds vs 8 jobs; (2) add the Tender job row and AI; (3) add a friendly-crash counter to the bot; (4) then the per-kind counter tests; (5) silhouette measurement last, with CX-047.
