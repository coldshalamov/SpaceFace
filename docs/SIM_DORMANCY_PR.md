## Summary

Extend the existing activity scheduler and world activity authority with deterministic Adventure system scopes, dormant cursors, exact reconstruction, and persisted progress.

- [x] S1: opt-in deterministic work counters, required 7200-tick 47a replay, production Adventure/Swarm baseline table
- [x] S2: one scope declaration per canonical registered owner, global fallback, contract tests
- [x] S3: dormant/waking authority, shared per-system replay budgets, optional saved progress, focused tests
- [x] S4: exhausted the eight eligible candidates in measured order; two accepted, six rejected, no more than six conversions
- [x] S5: both conversions pass exact 3600-tick equivalence and dormant-save gates; full save-envelope replay fixture covers mid-catch-up continuation
- [x] S6: all five matched routes rerun on corrected source; target shortfall and full acceptance/baseline results reported

The measured busy-sector reduction is 0.001108753%; the requested 40% target is unmet. Initially eligible sector/near-player owners account for 75,191 of 15,152,157 Adventure visits (0.4962%). Even removing all their work cannot meet 40% on this measured route. The largest remaining owners were audited and retained global/entity-tier because they perform physical, historical-observation, or coupled world work. This PR remains a draft.

## What the player feels

Remote ambush tell timestamps can now sleep and reconstruct exactly before a scan or arrival. The same scan pulse resolves the same labels, and dormant tells survive both same-instance and cold save/load. Remote worked fields also skip recovery visits and recover exactly before mining, regrowth, or scanning reads. Their zero-depletion and rich-seam expiry ticks remain exact. Pirate rumors, trade, fabrication, sensor histories, and factory production retain their original live behavior after failed equivalence attempts. These changes preserve the tested outcomes, but the matched routes show no material overall work reduction and do not verify arrival frame pacing.

## S1 counter table (before)

Full sorted tables: [docs/SIM_WORK_COUNTERS.md](https://github.com/coldshalamov/SpaceFace/blob/pro/sim-dormancy/docs/SIM_WORK_COUNTERS.md). Machine-readable baseline: docs/SIM_WORK_COUNTERS_BASELINE.json.

| Route | Ticks | Record visits/tick | Total visits |
|---|---:|---:|---:|
| Required 47a input tape | 7200 | 434.189 | 3,126,164 |
| Production Adventure, Helios, seed 4242 | 720 | 21,044.662 | 15,152,157 |
| Production Swarm 6, seed 73311 | 720 | 16,217.900 | 11,676,888 |
| Empty-sector fixture | 720 | 1,673.317 | 1,204,788 |
| Multi-sector entry fixture, 25 sectors / 149 stops | 720 | 63,703.726 | 45,866,683 |

The 47a CLI is a curated 14-owner runtime; the production baseline includes all 267 registered simulation owners, including explicit zero rows. The additional fixtures use exact S1 source reference 6f0e6c906d0e2931fe38c2d4f5023062c9797555, with all 2,534 loaded UTF-8 source hashes verified. The empty fixture starts without authored stations/fields; production owners still create records. The multi-sector adapter reuses the existing graphical route's pure directed-edge tour and calls the production world entry API. Details and per-system figures are in docs/SIM_WORK_COUNTERS_ROUTES_BASELINE.json.

## Scope decisions

297 canonical manifest declarations; aliases share one declaration. Unknown IDs stay global. Existing authored radii are preserved, otherwise R=3000 WU. Swarm bypasses spatial dormancy. Declarations alone do not suppress updates.

Initially eligible order: asteroidSites, economy, massSignature, ambushSignatures, automation, crafting, fieldDepletion, pirateRumor. Counter table and source audit explain the high-work global owners. Input, flight, weapons, collisions, physics, clock, and save remain global. Existing entity-tier owners keep their S0–S4 authority.

## Conversions (each: closed-form or catch-up, U, equivalence result)

asteroidSites, economy, massSignature, automation, crafting, and pirateRumor were rejected after two equivalent failures each and remain global. ambushSignatures and fieldDepletion passed their exactness and save gates. All eight initially eligible candidates have been resolved; two conversions remain.

- [x] ambushSignatures: closed form; U=0. Rebuild lastSeenAt from the exact prior scheduled owner time, with pending-plan mutation wakes and synchronous scan preparation. Sixteen tests pass, including N=3600 at cadence 1 and 30, pending additions/removals, same-pulse event order, dormant owner saves, real warm/cold envelopes, invalid/absent schema migration, optional-slot omission, and both presence transitions during incremental player capture. No positive-work replay or mid-replay state exists for this owner.
- [x] fieldDepletion: closed form; U=0. The existing recovery cadence maintains cumulative integer micro-depletion; a sleeping field subtracts the difference at wake. Exact zero crossings and rich-seam deadlines wake at their original boundary. Twelve tests pass, including N=3600 nonempty fields, unchanged raw sleeping records, targeted mining/reservation events, same-tick notification reads, prepared-save transitions, old/invalid clocks, and real warm/cold dormant envelopes at tick 1700. No positive-work replay or mid-replay state exists for this owner.
- pirateRumor: rejected after two calendar/save-boundary equivalence failures; global. Its isolated exact arithmetic passed, but the whole owner did not. No runtime codec or calendar-provenance hook remains.

For each currently eligible system, the busiest-sector median is 0 records/tick when zero-work ticks are included. Thus U = 0.10 × 0 = 0. Positive-work replay is unavailable for these candidates. No rounding up or nonzero-tick-only median is used.

A synchronous gameplay read can prepare the historical boundary through tick-1 without consuming the normal current owner grant. Prepared progress and its shared budget survive saves. The shared mechanism targets the live tick, carries partial-record cursors and same-tick spent budget across saves, and publishes readiness only after the normal current rule commits. Tests prove a small partition catches a moving target when replay capacity exceeds its ongoing work. Converted owners must retain one-shot targeted requests while unavailable.

The optional world.systemActivity bag has its own version and explicit absent/invalid-state migration tests. The envelope stays at version 26 because a version-only hash change would violate this task's golden restriction. No snapshot exclusions or expected hash were changed.

## S6 counters (after)

Full before/after tables for all 267 production owners and 14 legacy owners: [docs/SIM_WORK_COUNTERS_AFTER.md](https://github.com/coldshalamov/SpaceFace/blob/pro/sim-dormancy/docs/SIM_WORK_COUNTERS_AFTER.md). Exact figures, benchmark groups, provenance and entry maxima: [docs/SIM_WORK_COUNTERS_AFTER.json](https://github.com/coldshalamov/SpaceFace/blob/pro/sim-dormancy/docs/SIM_WORK_COUNTERS_AFTER.json).

| Matched route | Before visits/tick | After visits/tick | Total visit change |
|---|---:|---:|---:|
| Busy Adventure, 720 ticks | 21,044.662 | 21,044.429 | -168 / 15,152,157 (-0.001108753%) |
| Empty Adventure fixture, 720 ticks | 1,673.317 | 1,673.317 | 0 |
| Multi-sector fixture, 720 ticks | 63,703.726 | 63,703.842 | +83 / 45,866,683 |
| Required 47a replay, 7200 ticks | 434.189 | 434.189 | 0 |
| Swarm round 6, 720 ticks | 16,217.900 | 16,217.900 | 0 |

The 168 avoided visits are repeated inspections of seven non-tell-producing pending plans over 24 ambush-owner calls; the converted owner reuses an empty partition cache prepared before measurement. The encounter director's pending queue still receives the same 84 visits. This is cached filtering, with no measured populated remote-tell workload. Rebuilding these partitions over repeated sector entries adds the 83 multi-sector visits. fieldDepletion has zero record visits in these routes, so its nonempty equivalence tests establish correctness but these counters establish no field throughput gain.

Swarm retains exactly 11,676,888 visits, 39,984 invocations and FNV `f9801135`; all 267 owner totals, invocation counts, medians, maxima and deterministic benchmark counter groups match. Busy Adventure FNV stays `c04d011f`. The 7200-tick 47a SHA-256 stays `5bb5e69eb90c8e7ba1c69c1e48f0001ac35af274f4ded7cd0aca13227e8649e0`.

Largest observed historical catch-up: 0 records per system per tick, including first ticks after all 149 multi-sector entries. This meets the derived U=0 replay limit. It does not bound synchronous sector materialization or closed-form arrival work outside registered updates. The 40% work target fails; Swarm equality passes; real arrival pacing remains unverified.

All five after commands exited 0 after the optional save-slot correction. Every one of the 2,537 distinct captured source-text hashes matches final runtime commit `a59877f2059b82d01e5be6c9914d897f8a919c5a` (source tree `2179b678679eda9da7c76ba84f94ac99388c8e23`); the profiler and route-adapter bytes match baseline. The refreshed per-tick/benchmark counter data matches the earlier captures exactly.

## Tests and commands run (with output summaries)

- npm ci: exit 0, 648 packages installed.
- Master npm run check:sim: exit 0, 20 repeats, reload at tick 600.
- Profiled check:sim-equivalent command: exit 0 with the same SHA-256, 20 repeats and reload at tick 600.
- Required 47a 7200-tick work-counter run: exit 0.
- Production Adventure and Swarm 720-tick counter runs: exit 0.
- New counter, scope, reconstruction, and synchronous-preparation tests: 28 passed, 0 failed.
- Existing activity scheduler tests plus initial scope tests: 17 passed, 0 failed.
- Real world/save-envelope integration: 2 passed. A nonlinear authority fixture reaches the same value at tick 7199 with no save, a dormant save at tick 1800, or a mid-replay save at tick 4200; same-tick budget cannot be replenished. Old envelopes clear the optional bag, and invalid future cursors are rejected before adoption. This is infrastructure coverage, not a claimed fieldDepletion conversion.
- automation rejection witness plus existing production/offline suites: 35 passed, 0 failed.
- massSignature rejection witness plus existing sensor suites: 39 passed, 0 failed.
- ambushSignatures conversion: 11/11 new tests pass; integrated check:sim exits 0 with the original SHA-256. Relevant existing suites: 56/57 pass. The Ceres plan-row assertion also fails on the original encounterDirector source with the same two extra existing DUST rows.
- fieldDepletion conversion: 12/12 new tests pass; integrated check:sim exits 0 with the original SHA-256. Review caught and fixed notification-before-readiness and prepared-save return-to-dormancy edges.
- pirateRumor rejection witness: 3/3 normal tests pass; opt-in equality gate exits 1 with both calendar/save failures.
- Complete final new suite: node --test --test-concurrency=1 test/pro-dormancy-*.test.mjs — 68 passed, 0 failed across 13 files. Rejected-candidate witness passes are explicitly not conversion equivalence passes.
- Final npm run check:sim after the save correction: exit 0, 20 repeats, reload 600; SHA-256 remains 1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b.
- Final npm run check:sim:long: exit 0, 36120 ticks; SHA-256 29e32f9b245ec24a3886437785b2134c0eb7b08059530aa05721d4d5fac5812e.
- Final node scripts/check-swarm-causality.mjs --waves=3 --seconds=30: exit 0, ALL SWARM CAUSALITY CONTRACTS PASSED.
- Final npm run check:src-imports: exit 0, 3737 modules / 14971 relative specifiers. The first attempt found three tracked files absent from the sparse checkout; materializing their exact committed bytes resolved it without source edits.
- Final npm run check:src-syntax: exit 0, 3737 modules parse cleanly.
- Initial full run of 130 existing matching test files: 935 tests, 891 passed, 44 failed. Six failures identified an introduced optional-save defect: the raw snapshot retained `ambushSignatures: undefined` while JSON omitted it. Exact master passes all 25 bounded-autosave tests. The correction omits the absent key in both paths and refreshes only that optional plan row when incremental player capture completes; no eager duplicate serialization is added. The corrected branch passes all 25 bounded-autosave tests and all 16 ambush tests (41/41), with independent review.
- All 37 remaining code/assertion failures reproduce against exact master source: 26 activity-related and 11 save-related. The initial NPC identity failure was a missing tracked fixture; restoring exact committed bytes makes all seven tests pass on both revisions. No unrelated source or test fixes were made. The full 935-test run preceded the optional-slot correction; the affected tests and final gates above were rerun after it. The fourteen baseline-failing files were not rerun on the corrected branch; no aggregate all-pass run is claimed.

Full failure output summaries, source-comparison method, exact test selection and fingerprints: [docs/SIM_DORMANCY_ACCEPTANCE.md](https://github.com/coldshalamov/SpaceFace/blob/pro/sim-dormancy/docs/SIM_DORMANCY_ACCEPTANCE.md) and [structured results](https://github.com/coldshalamov/SpaceFace/blob/pro/sim-dormancy/docs/SIM_DORMANCY_ACCEPTANCE.json).

| Existing file | Matching failures on branch and master | Output summary |
|---|---:|---|
| anvil-orchard-activity-partition-handoff | 5 | Initial handoff assertion: 0 versus 4. |
| arena-faction-activity | 12 | Same missing spawn/head/deadline/cleanup outcomes and weld/lien values. |
| ceres-activity-ambush-director | 1 | Same two additional DUST schedule rows. |
| ceres-activity-runtime-lifecycle | 1 | Same iterable fixture `.filter is not a function`. |
| ceres-activity-traffic-cast | 4 | Same authored pose and extra traffic repair assertions. |
| sedna / sker / vesta activity-pocket-chain | 3 total | Each registry count is 10 versus 8. |
| orchard-dormant-frame-continue | 2 | Same Continue boolean and absent rollback mutation. |
| pb-cont-c-save-continuity | 1 | Same additional legacy `lanternWard: null` default. |
| pq146-save-roundtrip | 5 | Same missing native collision damage and projectile evidence. |
| story-campaign47a-embodied-save | 1 | Same b0 recovery contract versus expected b2 cinder. |
| sweep-window-recovery-save | 1 | Same missing Eris receipt: 0 versus 1. |
| worker-paused-save-completion | 1 | Same extracted function's missing `postErrorToMain` binding. |

## check:sim (master vs branch)

Master: 7e6ff3e57efc596f02a633e0ce0fc6079825c501.
Master runtime SHA-256: 1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b.
The fully profiled 20-repeat run matches. The expected file is unchanged. Both accepted conversion checkpoints pass the same 20-repeat/reload gate with that exact hash. The expected file, including every phase0ObservedTraceCounts value, remains unchanged.

## Not converted

| Owner | Two-attempt failure and disposition |
|---|---|
| asteroidSites | Both 3600-tick gates exited 1 with `AssertionError [ERR_ASSERTION]: asteroidSites rejected: one elapsed-time step differs from 3600 awake ticks`. Connected fabricator job progress: candidate 0 versus awake 35.88749999999998 seconds; material stores and heat also differ. U=0 prohibits replay of the sixty real production steps. No runtime conversion remains; scope is global. |
| economy | Both 3600-tick gates (seeds 9021 and 4242) exited 1 after the same eleven market sweeps. Awake iron stock 40.13059612617295 versus reconstructed 39.64745600401404. Each original small industry pressure dent falls below the 0.25 pruning threshold, while one accumulated dent of -0.4831401221589049 survives. U=0 prohibits exact sweep replay. The attempted runtime change was fully reverted; scope is global. |
| massSignature | Both 3600-tick equality gates exited 1: wake-time scanning loses the historical signature `{resolvedBy: remote_scanner, profile: scale_barge, massT: 55, heat: 0.34, atS: 1.5166666666666666}`. Two remote-motion histories end with identical external inputs but different earned signatures; the endpoint candidate returns null. Authored scanner radii remain intact. U=0 prohibits historical scans. No runtime change was installed; scope is global. |
| automation | Both 3600-tick equality gates exited 1: wake-time quotes produce a no-spread receipt with 0 credited versus the awake 480-credit receipt; wallet 9982 versus 10462, and two market-pressure events disappear. Both paths complete one real remote-trader cycle and consume the same loss RNG. A real owner serialize/deserialize at dormant tick 1800 preserves the rejected candidate, but cannot restore historical quotes. U=0 prohibits replay; source unchanged and scope global. |
| crafting | Both strict equality runs exited 1 for two real 20-second module recipes: `crafting rejected: mi_1203_1 became mi_3601_2; delayed completion reorders the shared inventory authority`. The original product completes at tick 1203 before a separate real ships reward at 1800; deferred completion at 3601 changes both persisted IDs and mint order. Actual awake and dormant owner saves at tick 873 each match their unsaved counterpart, but the candidate still differs from the awake run. U=0 prohibits replay. No runtime conversion remains; scope is global. |
| pirateRumor | Two docked-save equality checks failed for the same calendar-boundary reason. Original resumed heat 9.99665; elapsed restoration produced 9.9962, and captured-mode gating produced 9.9967. At tick 3600: original 9.821649999999995 versus 9.821199999999994 and 9.821699999999995. The retained opt-in gate reproduces both failures (1 arithmetic test passes, 2 equality tests fail). Exact arithmetic passed 16,672 independent review cases after a bin-boundary correction, but that did not establish whole-owner equivalence. All candidate runtime changes and temporary save/calendar hooks were reverted; the published ambush pending-change notice remains. Scope is global. |

The retained tests normally assert these rejections. `SF_DORMANCY_REQUIRE_EQUIVALENCE=1 node --test test/pro-dormancy-asteroidSites.test.mjs` reproduces the failed equality gate. No dormant-save or mid-catch-up equivalence is claimed for a rejected conversion.

Dominant physics, weapons, historical witness, and coupled world owners remain outside the eligible scope; details are in the S1 audit.

## Not verified (real frame pacing: no GPU)

Real GPU frame pacing, presentation quality, and graphical sector travel are unverified on this VM. Shared VM elapsed timings are not performance evidence. The multi-sector route is a labeled headless diagnostic. Registered per-tick counters do not capture synchronous entry/materialization callbacks outside their attribution window; the reported catch-up maximum measures replay work, not a complete arrival cost.

## Follow-ups

- Resolve the 37 pre-existing acceptance failures in separate work; they were reproduced and left untouched here.
- Existing test/field-regrowth-heartbeat.test.mjs:189 expects a second regrown batch but receives one; the same failure reproduces with all simulation sources pinned to master. No unrelated change was made.
- Existing test/ceres-activity-ambush-director.test.mjs:217 fails its exact generic-row assertion because the original planner also adds two DUST rows; reproduced against original source. No unrelated planner or test change was made.
- Reaching 40% requires work on the dominant global/entity-tier owners or a broader architectural change; the accepted conversions cannot supply that reduction. Broad indexing/physics refactors are outside this request.
- An extra save-schema check found a pre-existing missing generated row for settings.accessibility.slowMotionInHeavyFights. No unrelated schema update was made.
- The existing game-lock wrapper duplicates arguments for non-Node executables on this host. npm checks use a Node child-process wrapper under the same lock; the wrapper itself is unchanged.
