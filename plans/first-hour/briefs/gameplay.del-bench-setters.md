# BUILD BRIEF: gameplay.del-bench-setters — Delete ForBench setters and test seams

Lane SIM. Stage 1. First hour: yes. movesSim: NO (check:sim 47a golden must stay exact). Depends on: nothing.
Size: 3 h for Part 1 + Part 2 (they land together). Part 3 (swarmBrood seams) is two further landings of the same job id, 3a (reads) then 3b (kills), about 2 h each: 38 test files use the inspectors and 17 files / 61 call sites use the kill seam (re-counted with git grep; earlier ~100 sites / 27 files was wrong). The job index entry lists only 5 files; it must list all owned files (kernel, stuntFlightEvidence, weapons, wingmen, mining, lootShards, chronicler, fields, flybyFocus, combat, collisionConsequences, swarmBrood). Do Part 1+2 first, land, then Part 3.

## What the player gets
Nothing visible changes. Flight, guns, mining, wingmen, fields behave bit-for-bit the same. What changes is that shipping code stops carrying 23 "A/B switch" exports (11 flags: 4 exports in kernel.js, 1 in stuntFlightEvidence.js, 9 setter/getter pairs elsewhere) that exist only so a bench script could turn an optimisation off. Each optimisation is simply the code now. Fewer paths to drift apart, nothing left half-switched.

## What exists today (read these first)
The pattern, identical in every file: a module-level flag defaulting to true, a `setXForBench(enabled)` and `getXForBench()` pair, and the flag tested as `FLAG !== false` where the "off" arm is the old unoptimised path. Nothing in src/, scripts/ or tools/ calls any of THESE setters (re-verified 2026-12-06 with `git grep`; the only script hits, cx-061-radio-soak.mjs and sim-crowd-stress.mjs, use barkDirector/tacticalAI setters owned by other jobs); only the 8 test files named in Files owned import them. So production never turns any of them off: every `!== false` is always true and every `else`/`=== false` arm is dead.

| Flag (file:line of setter/getter) | Uses to inline (the true arm stays) |
|---|---|
| COMBAT_PREPHYSICS_QUIET_LATCH, COMBAT_POSTPHYSICS_QUIET_SKIP (src/combat/kernel.js:22-40) | kernel.js:266, 320, 340, 341, 357 |
| _quietHistorySkipEnabled (src/combat/stuntFlightEvidence.js:13-16) | stuntFlightEvidence.js:190 |
| WEAPONS_NPC_QUIET_LATCH (src/systems/weapons.js:435-441) | weapons.js:836 |
| WINGMEN_QUIET_LATCH (wingmen.js:107-113) | wingmen.js:211 |
| MINING_QUIET_LATCH (mining.js:247-253) | mining.js:381 |
| CATCH_NETS_EMPTY_QUIET_LATCH (lootShards.js:111-117) | lootShards.js:826 (delete the `else if (this._catchNetsQuiet)` arm at ~836-839), 847, 914 (delete the `=== false return`) |
| CHRONICLER_QUIET_LATCH (chronicler.js:20-26) | chronicler.js:246 |
| FIELDS_IDLE_QUIET_LATCH (fields.js:175-181) | fields.js:1045 |
| FLYBY_FOCUS_EMPTY_QUIET_LATCH (flybyFocus.js:51-57) | flybyFocus.js:478, 506 |
| COMBAT_QUIET_LATCH (combat.js:68-74) | combat.js:1456, 1518 |
| COLLISION_CONSEQUENCES_QUIET_LATCH (collisionConsequences.js:69-75) | collisionConsequences.js:173 |

Also: `__noteLethalBlowForTest` (collisionConsequences.js:1066-1070), and in swarmBrood.js:4592-4614 the engine seams `_setFamilyMirrorForTest`, `_killDirectForTest`, `_killSegDirectForTest`, plus read inspectors `_bodies _machine _bank _beams _lobs _pools _segs _tendril _hive _splitter _mother _reserve _debut _strain` (4547-4590).

## The design call (already made; do not re-decide)
1. **Setters/getters and flags are deleted. The optimisation bodies stay, always on.** Inline the true arm, delete the false arm, delete the comment lines that say "Bench A/B". The latch logic itself (arming, wake rules, 0.5 s rescan, `publish*Quiet`, `state.*Runtime.quietLatched`) is NOT touched: it is dormancy logic whose owners (mount state, damage, activity scheduler: engine.grid-route-*, meta.scheduler-02) retire it later. Other code reads those published `quietLatched` flags (weapons.js:844-862 reads `state.tacticalAiRuntime.quietLatched`); keep them.
2. **No replacement switch of any kind.** No env var, no options flag, no `state.debug`. If a test needs the unlatched behaviour, it gets it by creating the wake condition (spawn, damage, heat), which is the real input.
3. **Test seams are replaced by real inputs:**
   - `__noteLethalBlowForTest(payload)` → tests (test/hull-overkill-fracture.test.mjs:75,84) emit `combat:damage` on the bus, the real route named in the comment above it (init()'s `combat:damage` subscription), or call routeDamage through the combat helpers. Delete the method and its comment.
   - swarmBrood mutating seams (Part 3): kills go through the public damage inputs below; read inspectors move to the published view.
4. A test that pins the old rule ("bench toggle disables X", "with latch off the output equals latch on") is DELETED, with the reason in the commit message: the off path no longer exists, and equivalence of on-vs-off is exactly what check:sim already proves.

## Invariants respected
I-sim purity: no new imports, no Three/DOM. Determinism: nothing reads clock or Math.random; all branches kept are the ones production already ran, so tick order and RNG draws cannot move. "Prefer one good system to two": the false arms were a second implementation. One owner per state: untouched. Saves: no saved shape changes. Nothing is left behind a switch.

## Checklist items addressed
dup / dead-code censuses: "ForBench toggles (147 matches in 47 files)" from atlas engine.json; this job takes the 11 flags (23 exports) in the sim-gameplay files. The other sites are owned elsewhere: gameplay.del-ai-test-hooks (tacticalAI/aiEncounter), gameplay.del-dead-combat (bark/pirate/salvage/docking/countermeasures/bombs/bountyHunt/difficulty/faction/kilnback/mothlight/lawSecurity/combatOutcome latches), render jobs (camera, presentation*, shadowCaster, shipMicroMotion, thruster), core jobs (activityScheduler, coreSystem, eventTrace), gamepad (input job). Do not touch those files. `gameplay.del-dead-combat` says mining and lootShards are DELETED HERE; do them here.

## Files owned (edit only these)
src/combat/kernel.js, src/combat/stuntFlightEvidence.js, src/systems/weapons.js, wingmen.js, mining.js, lootShards.js, chronicler.js, fields.js, flybyFocus.js, combat.js, collisionConsequences.js, swarmBrood.js.
Tests (rewrite/delete): test/catch-nets-empty-quiet-latch.test.mjs, combat-postphysics-quiet-skip.test.mjs, combat-prephysics-quiet-latch.test.mjs, fb-quiet-latch-five.test.mjs, fields-idle-quiet-latch.test.mjs, flyby-focus-empty-quiet-latch.test.mjs, weapons-npc-quiet-latch.test.mjs, stunt-flight-history-quiet-skip.test.mjs, hull-overkill-fracture.test.mjs; Part 3: the swarm test files listed below. Note the shared checkout has uncommitted edits by others in src/main.js etc.; none of your files, but never `git add -A`; stage exact paths if told to commit (builders do not commit unless the brief says).

## Steps
### Part 1: flags (about 2 h)
1. For each of the 11 rows above, delete the `let FLAG`, the `export function set…ForBench`, the `export function get…ForBench`, and the "Bench A/B" comment lines. Keep the explanatory comment about what the latch skips; reword "Unlatched idle still runs…" style sentences that describe the removed arm (fields.js ~1040, chronicler.js 243-245).
2. At each use, drop `FLAG !== false &&` (or the whole `if (FLAG !== false) {` wrapper, un-indenting its body) and delete the `else` arms. Careful cases: lootShards.js 826-839 (the `else if (this._catchNetsQuiet)` arm resets state only when the flag was off: delete), 914 (`if (FLAG === false) return;` delete), fields.js 1045 (`if (idle) { if (FLAG) {…} }` becomes `if (idle) {…}`; check the `else if (this._fieldsIdleQuiet)` arm at ~1102 belongs to `if (idle)`, NOT to the flag, and stays), kernel.js 340-341 (the post-physics skip also required the pre-physics flag: both conditions drop out, the `quietLatch && membership…` tests stay), stuntFlightEvidence.js 190 (`if (quietNoAmmo && this.tracks.size === 0) return results;`).
3. Run `node --check` on each file. `git grep -n "ForBench" -- src/combat src/systems/{weapons,wingmen,mining,lootShards,chronicler,fields,flybyFocus,combat,collisionConsequences}.js` must return nothing.
4. Rewrite the 8 flag tests: remove the setter/getter imports and calls, remove tests whose only subject is on/off comparison ("bench toggle…", "setXForBench(false)" blocks: combat-postphysics 118-126, combat-prephysics 135-139, catch-nets 117-124, fields-idle 177-190, flyby 105-109, weapons-npc 110-112 and 168-177, fb-quiet-latch-five 128-131, 175, 280 and each `quietOn` loop). Where a test loops `for quietOn of [true,false]` to compare outputs, keep only the single production run and assert the same published state. Keep every wake-path test (membership bump, damage wake, rescan, queued work): those are the real behaviour. In fb-quiet-latch-five, the five owners keep one test each for arm and wake.
### Part 2: __noteLethalBlowForTest (about 30 min)
5. Delete the method (collisionConsequences.js:1066-1070). In hull-overkill-fracture.test.mjs replace the two calls with `bus.emit('combat:damage', payload)` on the same harness bus (read the test's boot to see whether it initialised the system through the registry; if it built `consequences` standalone, call `consequences.init({state, bus, helpers})` first so the subscription exists).
6. Run: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1` with at most 8 files per call: the 9 test files above in two calls. Then `npm run -s check:sim`. Both must be green and the golden hash UNMOVED.
### Part 3: swarmBrood seams (landings 3a then 3b, about 2 h each)
Today: `_killDirectForTest` is used at 61 sites in 17 test files (swarm-brood-families, -debuts, -telegraph-emit, swarm-late-roster-band3, w-bloom-low-remains(-late), swarm-wake-eel-wrap, swarm-machine-families, swarm-bank, seed-sw-35/36/37-4242, swarm-270-room-legendaries-4242, swarm-beam-cover, swarm-brood, swarm-runtime-brood-maturity, telegraph-footprint and others; `git grep -l "_killDirectForTest" -- test`); the read inspectors are used by about 38 test files. Nothing in src/, scripts/ or tools/ reads any of them (verified), so only tests move.
7. Reads: the engine already publishes `engine.view` (swarmBrood.js:626-700, the render contract, same typed arrays: px pz vx vz heading family hp alive phase timer seedPhase, lob*, pool*, seg*, tendril, hive, sacBudget, reserve*, debut). Tests change `engine._bodies.alive[k]` to `engine.view.alive[k]`, `_lobs/_pools/_segs/_tendril/_hive/_reserve/_debut` likewise. Fields that exist only in `_bodies` (liveFamilyId, affix, commandBuff, shielded, linkPartner, channelEntity, squad*, beamState, gluedUntil, birthLeft, serial) plus `_machine/_bank/_beams/_strain/_splitter/_mother` are added as plain read-only fields on the existing `census()` return (the one documented read surface) — one object, no `_` names. Delete the `_`-prefixed members.
8. Kills: add a test helper `test/helpers/swarmBroodKill.js` exporting `killBody(h, i, cause)` and `killSeg(h, i, cause)` built ONLY from public engine inputs: `direct` = `queryProjectileHit({from,to,radius})` aimed at the body then `commitProjectileHit(candidate,{projectileId,ownerId:state.playerId,damage:1e6,...})` with a fixture projectile entity (the function requires a live projectile entity in `state.entities`, run phase 'active', matching wave; see swarmBrood.js:3407-3418); `explosive` = `engine.onExplosion(payload)` (3652); segments = `damageSegment` (3437). `collision`/`terrain`: the real death sources are kill sites at swarmBrood.js:1946, 1973, 2023, 2465, 2538, 3299; most tests only use `terrain` to clear every body except one (e.g. swarm-brood-families.test.mjs:228,232,265). For that use, add a helper that spawns the wave with a one-body plan (`prepareWave/spawnWave`, the real input) instead of killing the rest. Tests that really assert collision/terrain credit rules build the fixture rock/wall the kill site reads and `engine.step(state)`. Real-law caveat: swell families need two strikes and shielded/marked bodies refuse; call the helper twice or remove the shield in the test, as the game would.
9. Delete `_killDirectForTest`, `_killSegDirectForTest`, `_setFamilyMirrorForTest` and the inspectors from the engine object. `setFamilyMirror` itself stays (used at swarmBrood.js:4585 at construction).
10. Order: 3a = step 7 plus deleting the inspectors (mechanical; lands first; check:sim). 3b = steps 8-9 (kills). `_killDirectForTest` zeroes the kill/credit scratch before the kill and flushes, so tests asserting per-kill credit must read what the real input publishes. If a collision/terrain kill needs a disproportionate fixture, build the fixture rock/wall; never re-add a `_` seam. Safe-test the swarm files in batches of 8, then check:sim.

## Checks
Builder: focused node --test via safe-test.ps1 (≤8 files per call), node --check on every edited file, `npm run -s check:sim` (47a golden, about 20 s), and `git grep -n "ForBench\|ForTest" -- <owned files>` empty. No game boot, no captures.
Lead after landing: `node scripts/engine/behaviour-lock.mjs check --jobs=2`. NO replay may move. A moved hash means an arm was mis-inlined (most likely fields.js idle `else`, kernel.js postPhysics, or lootShards): diff against the true arm. Replays re-recorded: none. Stills: none (nothing visible).

## Done means
No `set/get…ForBench` or `…ForTest` export remains in the 12 owned src files (Part 3 done); every caller moved or deleted; tests green through safe-test; check:sim golden unchanged; behaviour-lock all exact; the game plays identically on the default launch. Report: what a player gets (nothing visible), what was checked, and any test deleted with its reason.

## Traps
- Do NOT delete the latch bodies or the `quietLatched` publications; other systems and tests read them (weapons.js:844-862). Only the toggle goes.
- Un-indenting a wrapped block is where mistakes happen: keep brace pairing; run node --check after each file.
- A bare `else` after an inlined `if (FLAG)` may belong to an outer `if`; read the pair before deleting.
- Tests that set a flag to `true` first are harmless noise: remove the call, not the test.
- Never `grep -r` from the repo root; use git grep. Tests run only through safe-test.ps1 (kills above 3 GB).
- Other agents edit nearby files (kernel.js, combat.js are hot); re-read the file right before editing; do not stash/reset.
- Shared state across test files: the old tests restored flags at the end (`…(true)`); with no flags there is no leaked state to worry about.
- Out of scope, report if met: any old doc telling you to hold or wait is void (AGENTS.md); the other ForBench sites listed above belong to other jobs.
