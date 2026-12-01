# Simulation hotpath acceptance and equivalence

**The selected suite is not green.** This report preserves failures, environment limits and source-pinned reproduction evidence.

Status: **FINAL_REPORT_WITH_FAILURES**. Candidate `a570f2b8039d4007c73be3ff0d52f61d31fab5a4`, runtime tree `8aa930a10f8face1442558610fc41405b210ef8a`. Master `7e6ff3e57efc596f02a633e0ce0fc6079825c501`.

Required replay SHA256: **`1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b`**, unchanged. **24/24 focused tests pass.** The corrected acceptance result retains **179 failure events across 114 files reproduced on master**, plus **3 browser blockers**.

## Required command gates

| Command | Outcome | Log SHA256 |
|---|---|---|
| `npm ci` | exit 0; 648 packages | Original install log retained; package and lock unchanged |
| `npm run check:sim` | exit 0 | `00bb97de68457a7bfa6b3f9438e36d7b00ffa3b774354bd8e2c7e8980702807f` |
| `npm run check:sim:long` | exit 0 | `80a4e08f1c0da9b6f3388d742bd35006dc97f8f1018db9f3f4bb057933b06723` |
| `/opt/codex/runtimes/codex-primary-runtime/dependencies/node/bin/node scripts/check-swarm-causality.mjs --waves=3 --seconds=30` | exit 0 | `39b0a3ebb5fa03077ef6824c5d5bf43a2d03179f596b16431aaf9cb7883f7aea` |
| `npm run check:src-imports` | exit 1; byte-identical tracked-input hydration followed by exit 0 | `7fe24f1f37b81b0d3c26c14ab343def2c0cbec35aac39c5340e4b02357d61b4c` |
| `npm run check:src-syntax` | exit 0 | `8138b1628dce73a5d22bce0a215bfe6c4695f16e273459068cb82413fd597bfd` |

The import-check resolution log has SHA256 `c26554b5c370fe2177b143102708fc7c523fd5e2c147933bf4dec9eb949949d1`. Its original exit 1 and the exact hydration receipt remain in the JSON.

The standard replay retains the master golden SHA256 `1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b` over 720 ticks, 20 repetitions and the save/reload boundary at tick 600. The 36,120-tick long replay exits 0 with SHA256 `29e32f9b245ec24a3886437785b2134c0eb7b08059530aa05721d4d5fac5812e`. The long-run result has no golden expectation; no new long-run golden was recorded.

## Selected-test coverage

The literal selection contains **694 files: 684 existing files and 10 hotpath files**. All 694 files were attempted across the original run and continuation; missing selected paths: 0. The original process was interrupted at the missing-browser/open-server case. Its partial summary is not treated as a complete aggregate.

| Run | Exit | Files with observed outcomes | Per-file summaries | Explicit terminal file events without summary | Native aggregate available |
|---|---:|---:|---:|---:|---|
| candidate-initial | 130 | 451 | 430 | 20 | no |
| candidate-continuation | 1 | 243 | 228 | 15 | yes |
| master-reproduction | 1 | 134 | 115 | 19 | yes |
| candidate-repaired | 1 | 30 | 29 | 1 | yes |

The original/continuation streams contain **209 failed events across 137 existing files**. There are 658 per-file summaries, 35 explicit terminal file events without summaries, and 1 interrupted file lifecycle. Module-load failures are retained. Parent aggregate failures are not treated as additional independent assertions.

The JSON keeps complete per-file summary counts, raw event counts and any native final aggregate separately. It does not invent a complete first-process aggregate. The original TAP/JSONL bytes, interruption/owned-lock cleanup record, and continuation are retained losslessly.

## Focused hotpath proof

**24/24 tests pass across all 10 hotpath files**, with 0 failures.

| File | Passed | Failed | Test-source SHA256 |
|---|---:|---:|---|
| `test/pro-hotpath-aiPorts.test.mjs` | 1 | 0 | `113ba02ea3630e7d8488d79f624e653f3be688e36250f815d135f1c126566cb5` |
| `test/pro-hotpath-fields-index.test.mjs` | 5 | 0 | `6fd32f6ef56fbdb33d4158854a244a62d0e6642c0a628bfa2ddc6fb4887c5fb4` |
| `test/pro-hotpath-fields.test.mjs` | 1 | 0 | `451e5e10f8187b1d855dbce5a5ef187db25a2c253b88f85b98272e70b34df852` |
| `test/pro-hotpath-perception.test.mjs` | 1 | 0 | `ddf0b2c38f9cde9f0ec2a8c1a58070dc2f7902782203998cc75787c1ed611428` |
| `test/pro-hotpath-physics.test.mjs` | 6 | 0 | `225d959b63726650cbd2d822342fab9ed88bf7ab3878ccf4319395008275b4c2` |
| `test/pro-hotpath-profile.test.mjs` | 3 | 0 | `38b96f1fc917ce98d468f01adfba814ac4fa5f962d41139f6293b91360582046` |
| `test/pro-hotpath-report.test.mjs` | 2 | 0 | `c06e48d2abfe588a86308d3028a39011b50f1e54efe539314d8efd00c2e4da76` |
| `test/pro-hotpath-spatial.test.mjs` | 3 | 0 | `5e8de41ec7ff548a8c5f924b6537b0425e96b51a454b2868db39351a1ab2f84b` |
| `test/pro-hotpath-stunt.test.mjs` | 1 | 0 | `f15f5290fb055e8367fe795ba88a64835e0f294f11e9b334d1e1e117e800aa31` |
| `test/pro-hotpath-tactical-ai.test.mjs` | 1 | 0 | `f0dcbe8870c94791ded40c0fece631b3d8fc838392bd95fa430ec2b2afd27934` |

The owner equivalence drivers compare every owned-state frame over 3,600 ticks against immutable original-source fixtures. Physics covers both custom and native backends. Profiling/report tests verify the measurement and invalid-evidence boundaries. Existing golden files and replay inputs were not changed.

## Per-change H6 gates

| Change | Pinned tree | check:sim | Default Swarm | Round 20 |
|---|---|---|---|---|
| h3-stunt | `f1499531922541ff2093ff3609de3ac51051551a` | exact SHA; exit 0 | `32f7f5dc` | `76464842` |
| h3-ai-fields | `3508e922b2092c0c34a4e74cc022fa2e4b945cc9` | exact SHA; exit 0 | `32f7f5dc` | `76464842` |
| h4-spatial | `f0af913dffffd9346d19274e9323f6891caecec1` | exact SHA; exit 0 | `32f7f5dc` | `76464842` |
| h5-ai | `fede3b8134354e33fc61f4805f7325039906a652` | exact SHA; exit 0 | `32f7f5dc` | `76464842` |
| h5-physics | `770fef2a66e70d684309ebef986ee332828f0ed0` | exact SHA; exit 0 | `32f7f5dc` | `76464842` |
| h5-fields | `5d20ff3d173a4b92cd0fd47a44dfc68ddaae6f24` | exact SHA; exit 0 | `32f7f5dc` | `76464842` |

Every listed change produced SHA256 `1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b`. The complete compared default-round and round-20 outcome groups are identical across all six changes, not merely their fingerprints. Full receipts, commands, source trees, logs and artifact hashes are in the JSON.

The default Swarm capture retains 900 spawns, 859 deaths, 15,352 sensor frames, 76,652 accepted maneuvers and fingerprint `32f7f5dc`. The round-20 capture retains 1,011 spawns, 895 deaths, 7,733 sensor frames, 45,876 accepted maneuvers and fingerprint `76464842`. These gameplay outcome counters agree with their original before captures. Syntax-sensitive H1 collection-visit counts are a separate work audit and are not substituted for these outcome checks.

## Failure classification

| Category | Files |
|---|---:|
| passed | 577 |
| baseline_assertion | 114 |
| environment_blocker | 3 |
| inconclusive | 0 |
| confirmed_regression | 0 |

After the 30 files were rerun with restored inputs, **577 selected files pass, 114 files retain 179 failure events reproduced exactly on master, and 3 files remain blocked by the unavailable browser**. Twenty restored-input files pass on both arms; ten retain 14 matching failure events. Current inconclusive comparisons: 0; confirmed introduced failures: 0. The selected suite still exits 1; reproduced baseline failures remain failures.

Baseline classification requires exact master evidence for the same failure names and underlying error/assertion fields. A master pass after hydration does not establish a regression until the candidate is compared with the same inputs. Three browser-launch blockers establish no browser assertion result. The earlier 37-failure report used a different selection and is not an allowance.

| Existing file with current failure or unresolved outcome | Category | Reason |
|---|---|---|
| `test/ai-fire-committed-run.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/ai-maneuver.review.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/anomaly-whisper-chain.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/anvil-orchard-custody-final-container-contract.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/anvil-orchard-custody-retirement-failure.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/anvil-orchard-forecast-worker-transport.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/anvil-orchard-target-readout-worker.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/anvil-outbound-field-arrival.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/anvil-worker-residency-integration.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/ceres-causal-chain.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/chain-reaction-determinism.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/claim-defense.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/claim-specializations.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/combat-armory-ui-worker.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/combat-capacitor-drain.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/comms-hail-lifecycle.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/component-selection-worker-bridge.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/contract-47a-worker-guidance.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/cr-chain-1-the-wake.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/crucible-field-readout.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/crucible-plate-theft-ai.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/culture-portraits.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/d245-worker-drill-charge.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/deep-field-browser.mjs` | environment_blocker | Installed Chromium unavailable before browser assertions ran |
| `test/dev-sim-worker-bundle.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/domain-market-live-projection.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/domain-mirror-profile.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/fauna-machine-worker-visuals.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/fb-variant-pairs.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/field-regrowth-heartbeat.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/fields-runtime-profile.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/finish-e3-mode-scoped-sim-and-lod.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/first-flight-cook-coverage.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/first-flight-gpu-hold.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/first-flight-hold-exempt.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/fix-r4a-worker-presentation.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/fix-r4d-worker-presentation.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/fleet-panel-worker-mine.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/flight-start-residency-program.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/freight-raider-escape-bark.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/fun-bench-flight-scenarios.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/helios-campaign-handoff.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/helios-campaign-ui.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/helios-claim-opening.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/help-flight-verbs.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/hud-flight-attention.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/inf-061-raid-discovery.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/inf-detail-ear-4242.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/inf-detail-world-4242.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/inf-lance-aim.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/inf-p04-i013-bomb-rail-refusal.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/inference-swarm-brood-repair.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/inst-05-resting-flight-sheet.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/lg-air-sentences.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/main-menu-attract.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/maintenance-deck-surface.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/modular-hull-texture-repair.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/new-feedback-worker.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/opening-raid-physical-escape.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/ore-container-surface.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/pallet-jack-ai-pursuit.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/paused-drill-input-worker.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/physics-sandbox-emergent.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/physics-sandbox-materials.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/physics-sandbox-routes.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/physics-spectacle-cause-vfx.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/playable-flight-readiness.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/post-processing-restraint.test.mjs` | environment_blocker | Installed Chromium unavailable before browser assertions ran |
| `test/pq-140-01-heavy-terrain.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/pq-169-00-daily-seed.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/pq-174-02-physics-kit-wins.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/pq-193-06-corsair-body.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/pq024-survey-claim.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/pq146-field-routes.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/praudit-flight-readouts.test.mjs` | environment_blocker | Installed Chromium unavailable before browser assertions ran |
| `test/prospector-field-report.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/r2-air-02.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/salvage-tail-cargo-custody-native.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/sedna-activity-pocket-chain.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/seeker-tell-worker-consumer.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/sf-230-field-loop-direction.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/sfq-art-trail-anchor.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/shipworks-worker-unfit.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/sim-gameplay-fact-channel.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/sim-lifecycle-receipts.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/sim-worker-local-clock.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/sker-activity-pocket-chain.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/starter-world-opening-raid-real-path.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/station-field-hardware.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/story-campaign47a-embodied-save.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/story-campaign47a-live.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/swarm-again-session-recook.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/swarm-opening-terrain.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/sync-entity-lod-retain.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/tactical-ai-id-reuse.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/tally-three-claims.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/tally-three-hail-native.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/terrain-damage-law.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/terrain-slam.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/tether-control-raider.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/third-person-aim.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/traffic-sector-causal-chain.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/traits-ui-relative-scale.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/triton-field-lab-dressing.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/used-up-field-opportunity.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/verb-02-opening-raid-already-live.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/vesta-activity-pocket-chain.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/wave-b11-physics-lab.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/wave-f10-starter-air.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/worker-api-bridge.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/worker-crucible-preparation.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/worker-delayed-consumer.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/worker-draft-shelf.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/worker-lane-main-presentation-systems.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/worker-line-travel-view.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/worker-paused-save-completion.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |
| `test/x02-raid-wing-live-fire-4242.test.mjs` | baseline_assertion | Exact failure multisets match on master: names, nesting and underlying assertion/error fields |

## Input hydration and source boundaries

The final pre-hydration audit identified 161 missing tracked inputs, each with identical master/tip blob identity. That snapshot is preserved; it is not rewritten after hydration. The final hydration receipt verifies 47,534,476 bytes across the 161 paths. Every restored blob is identical on master and candidate. The partial 20-path hydration receipt is retained as history, not counted as another repository change.

The validation preload substitutes imported ESM `src/**/*.js` bytes. It does not substitute raw filesystem reads, JSON, HTTP/browser inputs or build-tool disk reads. The failing existing test files and audited raw-read dependencies are unchanged between master and candidate; zero changed-source raw-read targets remain in the final triage.

The separate script-boundary audit inspected 3,755 source modules reachable from the 137 initially failing files. It found no literal dependency route to the eight changed script modules. The one reachable changed-script name was an unchanged comment, and two conservative unresolved paths belonged to generated fixture strings. This supports using the source overlay for these reproductions; it does not claim arbitrary dynamic process launches are intercepted. The complete receipt and its source-read method are retained with SHA256 `d50ffe544087cc7aef33eddb970270deb26548b8c099439bf96ea1c41a154e79`.

A separate proof confirms that the default Worker arguments/environment inherit the master preload: both realms loaded the original SpatialHash class, SHA256 `679daa930ede644cc51d8ae6773c77e2e560da07be1c63ecfa5cba9b9565f613`, from tree `7b6234261909b5f538d61b762f88a4314dc95b42`. This proof is limited to inherited default arguments/environment. Custom child settings need their own boundary evidence.

The isolated force-exit proof retains an intentional failing assertion, executes the next file, and exits 1 despite an open handle. It supports only the narrowly scoped browser-blocker reproduction policy; it does not convert blocked browser checks into passes.

## Scope and limits

The final scope audit found no protected-path changes, existing-test modifications, golden changes, line-ending mismatches or unexpected runtime paths. Added runtime lines contain no ambient randomness, wall-clock calls, Three.js import or DOM access. The byte-level audit and exact command hashes are preserved.

No GPU or owner-laptop frame-pacing verification was available. Incidental durations in acceptance logs are not performance evidence; H7 uses its separate prescribed interleaved measurements.

## Complete failure messages

Each captured failure remains below with its full underlying message. The JSON additionally retains full Error/cause objects, stacks, actual/expected values, event-line provenance and exact raw TAP/JSONL bytes. Repeated errors are retained as separate receipts rather than silently deduplicated. Existing restricted text is explicitly redacted for display and preserved as exact encoded bytes.

<details><summary>candidate-initial:63 — test/ai-fire-committed-run.test.mjs — interceptor_flyby: delayed arrival fire cannot re-anchor an escaped warning</summary>

```text
The expression evaluated to a falsy value:

  assert.ok(run.fireWindow)

```

</details>

<details><summary>candidate-initial:64 — test/ai-fire-committed-run.test.mjs — interceptor_flyby: a recycled target cannot inherit a run, but a newly announced run can fire</summary>

```text
Expected values to be strictly equal:

false !== true

```

</details>

<details><summary>candidate-initial:66 — test/ai-fire-committed-run.test.mjs — interceptor_flyby: a recycled shooter cannot carry an old firing window</summary>

```text
Expected values to be strictly equal:

false !== true

```

</details>

<details><summary>candidate-initial:67 — test/ai-fire-committed-run.test.mjs — brawler_commit: delayed arrival fire cannot re-anchor an escaped warning</summary>

```text
The expression evaluated to a falsy value:

  assert.ok(run.fireWindow)

```

</details>

<details><summary>candidate-initial:68 — test/ai-fire-committed-run.test.mjs — brawler_commit: a recycled target cannot inherit a run, but a newly announced run can fire</summary>

```text
Expected values to be strictly equal:

false !== true

```

</details>

<details><summary>candidate-initial:70 — test/ai-fire-committed-run.test.mjs — brawler_commit: a recycled shooter cannot carry an old firing window</summary>

```text
Expected values to be strictly equal:

false !== true

```

</details>

<details><summary>candidate-initial:86 — test/ai-maneuver.review.test.mjs — tracking pilots avoid hard contact on opposing approach legs</summary>

```text
no contact should resolve through a native collision impulse

6 !== 0

```

</details>

<details><summary>candidate-initial:183 — test/anomaly-whisper-chain.test.mjs — ignore and deadline end the encounter silently</summary>

```text
quiet exits carry no receipt

2 !== 0

```

</details>

<details><summary>candidate-initial:186 — test/anvil-orchard-custody-final-container-contract.test.mjs — final native observation handles map-size through its declared callback-free container contract</summary>

```text
Expected values to be strictly equal:

0 !== 4

```

</details>

<details><summary>candidate-initial:187 — test/anvil-orchard-custody-final-container-contract.test.mjs — final native observation handles peer-collider-index through its declared callback-free container contract</summary>

```text
Expected values to be strictly equal:

0 !== 4

```

</details>

<details><summary>candidate-initial:189 — test/anvil-orchard-custody-retirement-failure.test.mjs — pod: throw before first native retirement must preserve same-life return</summary>

```text
Expected values to be strictly equal:

0 !== 4

```

</details>

<details><summary>candidate-initial:190 — test/anvil-orchard-custody-retirement-failure.test.mjs — frame: throw before first native retirement must preserve same-life return</summary>

```text
Expected values to be strictly equal:

0 !== 4

```

</details>

<details><summary>candidate-initial:192 — test/anvil-orchard-forecast-worker-transport.test.mjs — production host forecast transport preserves phase, force, clock and life guards</summary>

```text
Expected values to be strictly equal:

0 !== 4

```

</details>

<details><summary>candidate-initial:194 — test/anvil-orchard-target-readout-worker.test.mjs — real Orchard production reaches the worker target card throughout release and collection</summary>

```text
Expected values to be strictly equal:

0 !== 4

```

</details>

<details><summary>candidate-initial:197 — test/anvil-outbound-field-arrival.test.mjs — field capacity admission governs the collector compensation</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ -21.12536370658591
- -12.675218223951548

```

</details>

<details><summary>candidate-initial:200 — test/anvil-worker-residency-integration.test.mjs — stationary orchard visitor gets the original worker and a real finite first pod</summary>

```text
Cannot read properties of undefined (reading 'step')
```

</details>

<details><summary>candidate-initial:262 — test/asset-physics-inventory.test.mjs — canonical ship inventory joins measured proxy, derived mass, package identity, and stable shards</summary>

```text
ENOENT: no such file or directory, open '/workspace/scratch/271884182f49/SpaceFace/assets/ships/parts/parts_manifest.json'
```

</details>

<details><summary>candidate-initial:523 — test/ceres-causal-chain.test.mjs — calving coda re-arms the rich-seam window as the fresh-face aftermath</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ 'FRESH SEAM · +12 units · OPEN'
- 'FRESH SEAM · +12u · OPEN'
                   ^

```

</details>

<details><summary>candidate-initial:573 — test/chain-reaction-determinism.test.mjs — feel.chain_reaction: the well converges craft into the authored band and primes what it grinds</summary>

```text
a well converges ships to 30-60 WU/s relative; measured 190.44308683444316
```

</details>

<details><summary>candidate-initial:657 — test/claim-defense.test.mjs — a defense receipt names the goods actually taken and saved (NXI-140)</summary>

```text
The input did not match the regular expression /10u ore iron, 2u ore copper, 2u refined metals taken/. Input:

'Claim defense partial — 14u lost (10u Iron Ore, 2u Copper Ore, 2u Refined Metals taken); 30u Iron Ore, 8u Copper Ore, 6u Refined Metals held; repair crews assigned.'

```

</details>

<details><summary>candidate-initial:669 — test/claim-specializations.test.mjs — specializations are behaviorally distinct: refinery converts, relay sells, bastion defends</summary>

```text
relay sold through a convoy
```

</details>

<details><summary>candidate-initial:673 — test/claim-specializations.test.mjs — fifteen authored claim sites are distributed and reachable across the 24-region graph</summary>

```text
site reuses a shipped place asset: place_rock_metallic_ore_boulder
```

</details>

<details><summary>candidate-initial:676 — test/claim-specializations.test.mjs — relay dispatches deterministic convoys and only realizes real market prices</summary>

```text
one convoy cycle completed

0 !== 1

```

</details>

<details><summary>candidate-initial:684 — test/claim-specializations.test.mjs — legacy abstract outposts migrate through the F6 path exactly once with no duplicate production</summary>

```text
legacy outpost builds

false !== true

```

</details>

<details><summary>candidate-initial:689 — test/claim-specializations.test.mjs — local-map ownership markers make all three jobs distinct and actionable</summary>

```text
The input did not match the regular expression /48\/240u ore/i. Input:

'48/240 units ore · 12/120 units ready · 0.5 ore/s'

```

</details>

<details><summary>candidate-initial:795 — test/combat-armory-ui-worker.test.mjs — test/combat-armory-ui-worker.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-initial:796 — test/combat-capacitor-drain.test.mjs — a powered fit recharges the capacitor at regen minus fitted continuous drain</summary>

```text
Expected values to be strictly equal:

16 !== 12

```

</details>

<details><summary>candidate-initial:819 — test/comms-hail-lifecycle.test.mjs — a toll hail resolves when the whole squad dies mid-demand</summary>

```text
toll demand surfaced
```

</details>

<details><summary>candidate-initial:822 — test/component-selection-worker-bridge.test.mjs — real UI socket choice crosses ordered input folds into the production release consumer</summary>

```text
Expected values to be strictly equal:

0 !== 1

```

</details>

<details><summary>candidate-initial:851 — test/contact-hail-route-detail.test.mjs — detail CSS wraps long tokens and bounds scrolling to narrow or short viewport without changing compact rows</summary>

```text
ENOENT: no such file or directory, open '/workspace/scratch/271884182f49/SpaceFace/styles/ui.css'
```

</details>

<details><summary>candidate-initial:860 — test/contract-47a-worker-guidance.test.mjs — scene preparation and fresh flight both bind 47-A to the authored rim boulder</summary>

```text
Expected values to be strictly equal:

undefined !== 48

```

</details>

<details><summary>candidate-initial:909 — test/cr-chain-1-the-wake.test.mjs — the braid materializes: a loaded mule mid-leg, a drop pocket at the end, shadows holding off the line</summary>

```text
the shadow holds off the line
```

</details>

<details><summary>candidate-initial:914 — test/crucible-field-readout.test.mjs — an enemy clearing cone cannot claim the player is projecting a cone</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ ''
- 'REPULSOR — ENGAGED 6s'

```

</details>

<details><summary>candidate-initial:917 — test/crucible-plate-theft-ai.test.mjs — ordinary escort movement tows the bank out through the gate in helios_core</summary>

```text
{"result":{"status":"towing","plateId":4,"plateGeneration":4,"actorIds":[16,15],"links":0,"towing":0,"exit":{"gate":{"x":-320,"z":0},"dir":{"x":-1,"z":0}}},"out":-1986.06591796875,"startOut":-234.99556732177734,"tick":5509,"escorts":[{"pos":{"x":-1900.23681640625,"y":0,"z":-659.9730224609375},"act":{"kind":"attack_run","reason":"survival_pursuit","anchor":null,"leashRadius":2200,"preferredRange":240,"startedTick":0,"deadlineTick":null,"targetId":1,"routeId":null,"encounterId":null}},{"pos":{"x":-1390.482666015625,"y":0,"z":-647.3052978515625},"act":{"kind":"attack_run","reason":"survival_pursuit","anchor":null,"leashRadius":2200,"preferredRange":240,"startedTick":0,"deadlineTick":null,"targetId":1,"routeId":null,"encounterId":null}}]}

'towing' !== 'stolen'

```

</details>

<details><summary>candidate-initial:918 — test/crucible-plate-theft-ai.test.mjs — ordinary escort movement tows the bank out through the gate in cinder_sluice</summary>

```text
{"towing":{"status":"hauling","plateId":2,"plateGeneration":2,"actorIds":[10,11],"links":0,"towing":0,"exit":{"gate":{"x":260,"z":0},"dir":{"x":1,"z":0}}},"displacement":1585.817467678407,"tick":2400}
+ actual - expected

+ 'hauling'
- 'towing'

```

</details>

<details><summary>candidate-initial:931 — test/crusher-module-flight-instance.test.mjs — crusher flight instance retains the authored socket anchors and static primitives</summary>

```text
ENOENT: no such file or directory, open 'assets/ships/release/render-packages/crusher-module/render-package.json'
```

</details>

<details><summary>candidate-initial:933 — test/culture-portraits.test.mjs — culture face flag and files agree: the flag flips in the same commit as the 64 faces</summary>

```text
ENOENT: no such file or directory, open '/workspace/scratch/271884182f49/SpaceFace/assets/portraits/cultures/manifest.json'
```

</details>

<details><summary>candidate-initial:934 — test/culture-portraits.test.mjs — until the culture art ships every station draws an existing role-pool face</summary>

```text
assets/portraits/locals/barkeep_16.jpg must exist on disk — no 404, no placeholder
```

</details>

<details><summary>candidate-initial:939 — test/culture-portraits.test.mjs — every new face sits at its canon station, even where several share one bar</summary>

```text
station_depot3 must seat cantor_lise — it is the station their canon ties them to
```

</details>

<details><summary>candidate-initial:966 — test/d245-worker-drill-charge.test.mjs — test/d245-worker-drill-charge.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-initial:977 — test/deep-field-browser.mjs — test/deep-field-browser.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-initial:1022 — test/dev-sim-worker-bundle.test.mjs — dev worker bundle rejects an import map changed while its old resolution is building</summary>

```text
Missing expected rejection.
```

</details>

<details><summary>candidate-initial:1023 — test/dev-sim-worker-bundle.test.mjs — dev worker bundle rejects a JSON input changed after esbuild consumed it</summary>

```text
Missing expected rejection.
```

</details>

<details><summary>candidate-initial:1044 — test/domain-market-live-projection.test.mjs — station marketLive projection keeps live fields and explicit 60-pass cadence</summary>

```text
Cannot read properties of undefined (reading 'station_helios')
```

</details>

<details><summary>candidate-initial:1050 — test/domain-mirror-profile.test.mjs — worker facade mirrors the selected Frag, preview readiness and loaded count without repeat transfers</summary>

```text
The input did not match the regular expression /Frag cassette ×3 loaded/. Input:

'Sticks a charge. Press again to detonate'

```

</details>

<details><summary>candidate-initial:1099 — test/electron-domain-profile-preload.test.mjs — test/electron-domain-profile-preload.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-initial:1126 — test/fauna-machine-worker-visuals.test.mjs — test/fauna-machine-worker-visuals.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-initial:1155 — test/fb-variant-pairs.test.mjs — FB-017: the zealot is a guardian — escort_screen on the row plus a prow plate</summary>

```text
inside a swarm wave the zealot still joins the pack rush
+ actual - expected

+ null
- 'pack_pursuit'

```

</details>

<details><summary>candidate-initial:1187 — test/field-regrowth-heartbeat.test.mjs — a worked field reopens real rocks on the slow clock and announces the seam</summary>

```text
Expected values to be strictly equal:

1 !== 2

```

</details>

<details><summary>candidate-initial:1289 — test/fields-runtime-profile.test.mjs — test/fields-runtime-profile.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-initial:1298 — test/finish-e3-mode-scoped-sim-and-lod.test.mjs — E3: a frozen or unknown mode has one policy — no queue and every system skipped</summary>

```text
Expected values to be strictly equal:

false !== true

```

</details>

<details><summary>candidate-initial:1303 — test/first-flight-cook-coverage.test.mjs — test/first-flight-cook-coverage.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-initial:1304 — test/first-flight-gpu-hold.test.mjs — test/first-flight-gpu-hold.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-initial:1305 — test/first-flight-hold-exempt.test.mjs — test/first-flight-hold-exempt.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-initial:1324 — test/fix-r4a-worker-presentation.test.mjs — post-spawn boost-thrown decoy reaches retained VFX, follows cloned bait positions, and expires</summary>

```text
the public deploy key reaches the registered countermeasure owner
```

</details>

<details><summary>candidate-initial:1326 — test/fix-r4d-worker-presentation.test.mjs — test/fix-r4d-worker-presentation.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-initial:1327 — test/fleet-panel-worker-mine.test.mjs — panel Mine drives a real worker wingman and survives save; Recall interrupts</summary>

```text
the live wingman cuts the marked rock

null !== 4

```

</details>

<details><summary>candidate-initial:1522 — test/flight-start-residency-program.test.mjs — real readiness path does not join an open cook batch that has not drained</summary>

```text
private program readiness must settle without the cook batch drain

false !== true

```

</details>

<details><summary>candidate-initial:1547 — test/freight-raider-escape-bark.test.mjs — SF-157: freight:raiderEscaped names the theft on the comms ribbon</summary>

```text
the bounded clue keeps the last bearing
```

</details>

<details><summary>candidate-initial:1569 — test/fun-bench-flight-scenarios.test.mjs — B3 real-path clauses all meet their FEEL_CONTRACT thresholds</summary>

```text
"Zip around, stay in control of the combat area" — At cruise the hull needs ≥ 1.2 s scaled by (95 ÷ cruise) to cross the visible depth. Above the cap the camera opens with speed: visible depth grows monotonically, reaches ≥ 1.5× the at-cruise depth at 2× cruise and ≥ 2.5× at 3× cruise, and the starter hull never falls below 4 % of frame width. — visible depth at 2x cruise, as a multiple of the at-cruise depth, Hitch (starter) must meet (got 1.4259241444712016 x at-cruise depth)

false !== true

```

</details>

<details><summary>candidate-initial:1627 — test/helios-campaign-handoff.test.mjs — only actual source recovery and Helios settlement expose the next real preloaded alloy posting</summary>

```text
existing B0 story stipend is separate from withheld freight payment

870 !== 820

```

</details>

<details><summary>candidate-initial:1636 — test/helios-campaign-ui.test.mjs — mounted Kessler hides the 47-A file until the paid shift, then hands off through real clicks</summary>

```text
getComputedStyle is not defined
```

</details>

<details><summary>candidate-initial:1637 — test/helios-campaign-ui.test.mjs — the alloy posting accepts through the mounted offer panel, not through the reply text</summary>

```text
getComputedStyle is not defined
```

</details>

<details><summary>candidate-initial:1638 — test/helios-campaign-ui.test.mjs — the original-number choice records through the contact owner and the file answers differently after</summary>

```text
getComputedStyle is not defined
```

</details>

<details><summary>candidate-initial:1639 — test/helios-campaign-ui.test.mjs — a hand-off minted for one record does not fire after the record moves on</summary>

```text
getComputedStyle is not defined
```

</details>

<details><summary>candidate-initial:1645 — test/helios-claim-opening.test.mjs — player must physically finish clast: partial cut pays ordinary ore; finish releases eight real bonus units exactly once</summary>

```text
prospectorSeamRampCap is not defined
```

</details>

<details><summary>candidate-initial:1648 — test/helios-claim-opening.test.mjs — miss persists across JSON save and later chain cycles; ordinary ore stays mineable</summary>

```text
prospectorSeamRampCap is not defined
```

</details>

<details><summary>candidate-initial:1649 — test/helios-claim-opening.test.mjs — worked return retains claimant and cannot re-arm; no offscreen clock reset</summary>

```text
prospectorSeamRampCap is not defined
```

</details>

<details><summary>candidate-initial:1650 — test/helios-claim-opening.test.mjs — Ceres negative control: opening stages nothing; existing player extraction still pays its own rich face</summary>

```text
prospectorSeamRampCap is not defined
```

</details>

<details><summary>candidate-initial:1651 — test/helios-claim-opening.test.mjs — ordinary player and unrelated NPC mining without an opportunity retain ordinary yield</summary>

```text
prospectorSeamRampCap is not defined
```

</details>

<details><summary>candidate-initial:1653 — test/helios-claim-opening.test.mjs — real fieldDepletion save owner retains terminal state and New Game releases old suppression</summary>

```text
prospectorSeamRampCap is not defined
```

</details>

<details><summary>candidate-initial:1654 — test/helios-claim-opening.test.mjs — early player may lawfully cut ordinary face: no bonus and no phantom first opportunity</summary>

```text
prospectorSeamRampCap is not defined
```

</details>

<details><summary>candidate-initial:1656 — test/helios-claim-opening.test.mjs — ordinary world materializer binds exactly one of 42 budgeted rocks; real spawn carries slot into mining</summary>

```text
markFieldRockAtRest is not defined
```

</details>

<details><summary>candidate-initial:1657 — test/helios-claim-opening.test.mjs — production NPC picker/current target/beam reselect other real work before witness, admit face after arming</summary>

```text
heliosFaceBinding is not defined
```

</details>

<details><summary>candidate-initial:1676 — test/help-flight-verbs.test.mjs — flight help lists travel burn and the five powers from the live binding map</summary>

```text
The input did not match the regular expression /set off every armed charge and bomb/. Input:

'Shove — Push everything outward from your ship (170 m ring) to clear space or slam light hulls and rocks into obstacles.'

```

</details>

<details><summary>candidate-initial:1685 — test/hud-flight-attention.test.mjs — test/hud-flight-attention.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-initial:1744 — test/inf-061-raid-discovery.test.mjs — the held Raider and its marked rock stay in the Overhead work view as the pilot starts a swing</summary>

```text
100 projects to 427.8733600114491, 726.6989646248944 at zoom 294.45543560105284
```

</details>

<details><summary>candidate-initial:1805 — test/inf-detail-ear-4242.test.mjs — test/inf-detail-ear-4242.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-initial:1806 — test/inf-detail-world-4242.test.mjs — seed 4242 a yard boom says the yard is flush once, and a second flood while it lasts stays quiet</summary>

```text
Expected values to be strictly equal:

0 !== 1

```

</details>

<details><summary>candidate-initial:1849 — test/inf-lance-aim.test.mjs — the decoy drops ahead of the aim line, not a quarter-turn off the nose</summary>

```text
the decoy deploys on the press
```

</details>

<details><summary>candidate-initial:1856 — test/inf-p04-i013-bomb-rail-refusal.test.mjs — SFQ-I013: with deployed &gt;= BOMB_DRIFT.maxActive, rail why and ordnance tip keep bay is full</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ 'Charge armed — press again to detonate'
- 'Bay is full — trigger armed ordnance'

```

</details>

<details><summary>candidate-initial:1857 — test/inf-p04-i013-bomb-rail-refusal.test.mjs — SFQ-I013: when both player bay and world active caps are reached, bay full takes precedence</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ 'Charge armed — press again to detonate'
- 'Bay is full — trigger armed ordnance'

```

</details>

<details><summary>candidate-initial:1858 — test/inf-p04-i013-bomb-rail-refusal.test.mjs — SFQ-I013: quiet/negative branch when neither cap is reached</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ 'Charge armed — press again to detonate'
- 'Ready'

```

</details>

<details><summary>candidate-initial:1962 — test/inference-swarm-brood-repair.test.mjs — native Brood explosion kills open the ordinary scoopable recovery opportunity</summary>

```text
The expression evaluated to a falsy value:

  assert.ok(engine.census().alive >= 20)

```

</details>

<details><summary>candidate-initial:1964 — test/inference-swarm-brood-repair.test.mjs — expired cells free the live supply budget and old/uncredited receipts earn nothing</summary>

```text
Expected values to be strictly equal:

2 !== 3

```

</details>

<details><summary>candidate-initial:1974 — test/inst-02-comms-fan-power-rail.test.mjs — test/inst-02-comms-fan-power-rail.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-initial:1975 — test/inst-04-prompt-deck-flight-cluster.test.mjs — test/inst-04-prompt-deck-flight-cluster.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-initial:1976 — test/inst-05-resting-flight-sheet.test.mjs — test/inst-05-resting-flight-sheet.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-initial:1995 — test/kettle-line-drift-trail.test.mjs — the drift trail is authored geometry: packaged props, unique ids, sector-legal positions, pulse-proof spacing</summary>

```text
place_ceres_grave_shard.glb ships with the game
```

</details>

<details><summary>candidate-initial:2023 — test/last-shift-fairlead-census.test.mjs — runtime census binds actual package fit and measures 17 convexes separately from 30 fallback strips</summary>

```text
ENOENT: no such file or directory, open '/workspace/scratch/271884182f49/SpaceFace/assets/ships/release/render-packages/last-shift-fairlead/render.glb'
```

</details>

<details><summary>candidate-initial:2027 — test/last-shift-fairlead-collision.test.mjs — authored deck footprint follows exact compiled fit, including all LODs and raised lip/roller</summary>

```text
ENOENT: no such file or directory, open 'assets/ships/release/render-packages/last-shift-fairlead/render.glb'
```

</details>

<details><summary>candidate-initial:2082 — test/lg-air-sentences.test.mjs — seed 4242 every module says what it already does</summary>

```text
Expected values to be strictly deep-equal:
+ actual - expected

+ [
+   'unique_kinetic_orbital_magazine',
+   'unique_kinetic_aftershock_core',
+   'unique_kinetic_load_bridge'
+ ]
- []

```

</details>

<details><summary>candidate-initial:2117 — test/local-portraits.test.mjs — every declared pool face ships, and the manifest records each one</summary>

```text
ENOENT: no such file or directory, open '/workspace/scratch/271884182f49/SpaceFace/assets/portraits/locals/manifest.json'
```

</details>

<details><summary>candidate-initial:2162 — test/main-menu-attract.test.mjs — title attract arms after the idle window, resets on input, and tears down its own drift</summary>

```text
6 idle seconds must start the attract drift

false !== true

```

</details>

<details><summary>candidate-initial:2163 — test/main-menu-attract.test.mjs — title attract remains still when reduced motion is active</summary>

```text
turning reduced motion off lets the next idle window arm

false !== true

```

</details>

<details><summary>candidate-initial:2165 — test/maintenance-deck-surface.test.mjs — maintenance decks share their compressed grate texture without altering light or glass materials</summary>

```text
ENOENT: no such file or directory, open '/workspace/scratch/271884182f49/SpaceFace/assets/ships/release/render-packages/repair-scaffold/render.glb'
```

</details>

<details><summary>candidate-initial:2272 — test/modular-hull-texture-repair.test.mjs — modular hull finalizer dry-run removes hard texture findings without changing geometry</summary>

```text
Command failed: /opt/codex/runtimes/codex-primary-runtime/dependencies/node/bin/node tools/art/repair_modular_hull_texture_roles.mjs --id=hull_fighter --force
node:internal/modules/esm/resolve:272
    throw new ERR_MODULE_NOT_FOUND(
          ^

Error [ERR_MODULE_NOT_FOUND]: Cannot find module '/workspace/scratch/271884182f49/SpaceFace/tools/art/repair_modular_hull_texture_roles.mjs' imported from /workspace/scratch/271884182f49/SpaceFace/
    at finalizeResolution (node:internal/modules/esm/resolve:272:11)
    at moduleResolve (node:internal/modules/esm/resolve:879:10)
    at defaultResolve (node:internal/modules/esm/resolve:1006:11)
    at #cachedDefaultResolve (node:internal/modules/esm/loader:705:20)
    at #resolveAndMaybeBlockOnLoaderThread (node:internal/modules/esm/loader:725:38)
    at ModuleLoader.resolveSync (node:internal/modules/esm/loader:763:56)
    at #resolve (node:internal/modules/esm/loader:687:17)
    at ModuleLoader.getOrCreateModuleJob (node:internal/modules/esm/loader:607:35)
    at node:internal/modules/esm/loader:636:32
    at TracingChannel.tracePromise (node:diagnostics_channel:370:14) {
  code: 'ERR_MODULE_NOT_FOUND',
  url: 'file:///workspace/scratch/271884182f49/SpaceFace/tools/art/repair_modular_hull_texture_roles.mjs'
}

Node.js v24.22.3

```

</details>

<details><summary>candidate-initial:2273 — test/modular-hull-texture-repair.test.mjs — an external already-finalized input with different bytes remains a publication candidate</summary>

```text
ENOENT: no such file or directory, open '/workspace/scratch/271884182f49/SpaceFace/assets/ships/parts/hulls/hull_fighter.glb'
```

</details>

<details><summary>candidate-initial:2284 — test/new-feedback-worker.test.mjs — production market RPC exposes observed points only and the PA reads their supported interval</summary>

```text
econ.recordLivePriceHistory is not a function
```

</details>

<details><summary>candidate-initial:2358 — test/opening-raid-physical-escape.test.mjs — the light attacker is staged on the player side without overlapping the real carrier</summary>

```text
the light hull is within reach on the player flank
```

</details>

<details><summary>candidate-initial:2420 — test/ore-container-surface.test.mjs — ore container gives its mapped surfaces UVs and keeps its five packed primitives</summary>

```text
ENOENT: no such file or directory, open '/workspace/scratch/271884182f49/SpaceFace/assets/ships/release/render-packages/ore-bulk-container/render.glb'
```

</details>

<details><summary>candidate-initial:2422 — test/ore-sorter-flight-instance.test.mjs — ore sorter flight instance retains the authored socket anchors and static primitives</summary>

```text
ENOENT: no such file or directory, open 'assets/ships/release/render-packages/ore-sorter/render-package.json'
```

</details>

<details><summary>candidate-initial:2453 — test/painted-planets-second-atlas.test.mjs — the second atlas and ring ship beside the first</summary>

```text
/assets/background/quiet-planets.png is missing

false !== true

```

</details>

<details><summary>candidate-initial:2469 — test/pallet-jack-ai-pursuit.test.mjs — Pallet Jack production AI captures the original drifting jettisoned load through its native clamp</summary>

```text
Expected "actual" to be reference-equal to "expected":
+ actual - expected
... Skipped lines

  {
    _flightFrame: undefined,
    _indexActivityActorSlotId: undefined,
    _indexActivityObjectSlotId: undefined,
    _indexSectorKey: null,
...
    alive: true,
+   angVel: 0,
-   angVel: -0.000035848872357746586,
    armorFlat: 0,
    armorHp: 0,
    armorMax: 0,
    bank: 0,
    bankFactor: undefined,
...
    data: {
+     amount: 3,
-     amount: 1,
      cargoIdentity: {
+       commodityId: 'cmdty_electronics',
-       commodityId: 'cmdty_ore_iron',
        destinationId: null,
        originId: null,
+       ownerId: '1',
+       ownerName: null
-       ownerId: '358',
-       ownerName: 'LANE'
      },
+     commodityId: 'cmdty_electronics',
-     commodityId: 'cmdty_ore_iron',
      factionId: 'player',
      jettisonedCargo: true,
      kind: 'cargo',
      legality: 'legal',
+     litter: true,
+     ownerId: 1,
-     masslineTetherable: true,
-     ownerId: 358,
-     ownerName: 'LANE',
      ownership: {
        factionId: 'player',
+       ownerId: 1
-       ownerId: 358
      },
      payloadType: 'jettisoned_cargo',
+     pickupEmbargoUntil: 122,
+     playerJettisonOrigin: {
+       ownerId: 1,
+       version: 1
-     plants: {
-       pl220: {
-         role: 'stalled_container'
-       }
      },
      salvagePool: {
+       cmdty_electronics: 3
-       cmdty_ore_iron: 1
      },
      transientSector: false,
      worldRecordId: null
    },
    drag: 0,
...
    hullMax: 100,
+   id: 373,
-   id: 359,
    isPlayer: undefined,
    lastDamageT: -1000000000,
    mass: 20,
    maxSpeed: 0,
    ownerId: null,
...
      dynamic: true,
+     inertiaY: 90,
-     inertiaY: 360,
      mass: 20,
      material: 'payload',
+     radius: 3,
-     radius: 6,
      revision: 0,
      schemaVersion: 1,
      shape: 'ball',
      thrusters: []
    },
+   physicsIslandId: 1.48539705387e-313,
-   physicsIslandId: 1.7e-322,
    physicsSleeping: false,
    physicsTelemetryRequested: undefined,
    pitch: 0,
    pos: SimVector3 {
+     x: -12688,
-     x: -12398.4760055542,
      y: 0,
+     z: 5933.9697265625
-     z: 5686.0484619140625
    },
    presentationAdmission: undefined,
    prevBank: 0,
    prevPitch: 0,
    prevPos: SimVector3 {
+     x: -12688,
-     x: -12398.458839416504,
      y: 0,
+     z: 5932.969970703125
-     z: 5685.8726806640625
    },
+   prevRot: 0,
-   prevRot: -0.0000490685779565411,
    propulsion: undefined,
+   radius: 3,
+   rot: 0,
-   radius: 6,
-   rot: -0.00004966755661594345,
    shield: 0,
    shieldMax: 0,
    shieldRegenDelay: 3,
    shieldRegenRate: 0,
    team: 0,
...
    vel: SimVector3 {
+     x: -3.673940187178589e-15,
-     x: -1.0311405658721924,
      y: 0,
+     z: 60
-     z: 10.541227340698242
    }
  }

```

</details>

<details><summary>candidate-initial:2471 — test/part-output-path-containment.test.mjs — test/part-output-path-containment.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-initial:2472 — test/paused-drill-input-worker.test.mjs — test/paused-drill-input-worker.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-initial:2601 — test/physics-sandbox-emergent.test.mjs — Sticky Detonator throws a radius-30 rock rather than delivering a fighter-sized twitch</summary>

```text
The expression evaluated to a falsy value:

  assert.ok(Math.hypot(rock.vel.x, rock.vel.z) >= 40)

```

</details>

<details><summary>candidate-initial:2608 — test/physics-sandbox-materials.test.mjs — old material tags infer the five families and mining RNG is independent of material pockets</summary>

```text
material stamping consumes no extra geology RNG
+ actual - expected

+ 0.32268093479797244
- 0.37231695535592735
     ^

```

</details>

<details><summary>candidate-initial:2612 — test/physics-sandbox-materials.test.mjs — eight-job limit and material save/restore retain partial heat and pending stable identities</summary>

```text
Expected values to be strictly equal:

2 !== 8

```

</details>

<details><summary>candidate-initial:2622 — test/physics-sandbox-routes.test.mjs — crucible route: the generated arena debris field covers every family the arena rolls</summary>

```text
every material family occurs among generated arena scenery (missing rock)
```

</details>

<details><summary>candidate-initial:2626 — test/physics-sandbox-routes.test.mjs — crucible route: plasma splash delivers exactly once per generated body</summary>

```text
the generated arena field carries a fracturable (calcite) body
```

</details>

<details><summary>candidate-initial:2647 — test/physics-spectacle-cause-vfx.test.mjs — unoriented SG-02 contact normals are sign-invariant and bilateral in normal and reduced modes</summary>

```text
scene.add is not a function
```

</details>

<details><summary>candidate-initial:2648 — test/physics-spectacle-cause-vfx.test.mjs — collision rungs keep low contact, real medium consequence, and catastrophic kill ownership separate</summary>

```text
scene.add is not a function
```

</details>

<details><summary>candidate-initial:2649 — test/physics-spectacle-cause-vfx.test.mjs — physics impact admission requires a production receipt and starts a new epoch on tick rollback</summary>

```text
scene.add is not a function
```

</details>

<details><summary>candidate-initial:2650 — test/physics-spectacle-cause-vfx.test.mjs — custom station impacts retain one low cue while ordinary custom collision pairs deduplicate</summary>

```text
scene.add is not a function
```

</details>

<details><summary>candidate-initial:2653 — test/physics-spectacle-cause-vfx.test.mjs — real pooled medium collision applies reduced-flash size, opacity, and light scaling once</summary>

```text
The expression evaluated to a falsy value:

  assert.ok(Math.abs(system._combatContactVfx.batch.attributes[2].getX(0) - slot.radius * .24 * .68) < 1e-5)

```

</details>

<details><summary>candidate-initial:2668 — test/planet-detail-library.test.mjs — every tile ships and every planet type has one</summary>

```text
rock is missing

false !== true

```

</details>

<details><summary>candidate-initial:2679 — test/playable-flight-readiness.test.mjs — flight mode waits for the real first-picture hold and an advancing simulation</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ undefined
- 30000

```

</details>

<details><summary>candidate-initial:2680 — test/playable-flight-readiness.test.mjs — a separate pause remains a failure to resume after the first world paint</summary>

```text
poll is not a function
```

</details>

<details><summary>candidate-initial:2681 — test/playable-flight-readiness.test.mjs — a refused first picture retains the timeout and bounded startup diagnostics</summary>

```text
refuse is not a function
```

</details>

<details><summary>candidate-initial:2734 — test/portrait-registry.test.mjs — every authored recurring person owns one stable portrait identity</summary>

```text
ENOENT: no such file or directory, access '/workspace/scratch/271884182f49/SpaceFace/assets/portraits/portrait_kessler.jpg'
```

</details>

<details><summary>candidate-initial:2752 — test/post-processing-restraint.test.mjs — SwiftShader pixel matrix keeps canonical base presentation within one byte across routes</summary>

```text
browserType.launch: Executable doesn't exist at /home/agent/.cache/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell
╔════════════════════════════════════════════════════════════╗
║ Looks like Playwright was just installed or updated.       ║
║ Please run the following command to download new browsers: ║
║                                                            ║
║     npx playwright install                                 ║
║                                                            ║
║ <3 Playwright Team                                         ║
╚════════════════════════════════════════════════════════════╝
```

</details>

<details><summary>candidate-initial:2797 — test/pq-140-01-heavy-terrain.test.mjs — Hitch stays the light ship_kestrel and every mass-150+ hull is authored heavy</summary>

```text
each heavy hull carries a turn-carry profile
```

</details>

<details><summary>candidate-initial:2798 — test/pq-140-01-heavy-terrain.test.mjs — a Pulse hit is small on every heavy compared with a Wasp</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ 7.636363636363637
- 5.25

```

</details>

<details><summary>candidate-initial:2848 — test/pq-169-00-daily-seed.test.mjs — Daily overrides a checkpoint and Retry keeps the original board date across midnight</summary>

```text
the public control must be mounted
```

</details>

<details><summary>candidate-initial:2851 — test/pq-174-02-physics-kit-wins.test.mjs — room kills earn cash but no personal score; a boss pays like a boss, independent of level</summary>

```text
Expected values to be strictly equal:

1000 !== 1010

```

</details>

<details><summary>candidate-initial:2852 — test/pq-174-02-physics-kit-wins.test.mjs — one physical pickup, destroyed pickup and missing spawn all settle the same entitlement exactly once</summary>

```text
Expected values to be strictly equal:

0 !== 10

```

</details>

<details><summary>candidate-initial:2861 — test/pq-193-06-corsair-body.test.mjs — test/pq-193-06-corsair-body.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-initial:2869 — test/pq024-asteroid-claim-manifest.test.mjs — PQ-024 committed-transition manifest is a distinct one-shot broker candidate</summary>

```text
ENOENT: no such file or directory, open '/workspace/scratch/271884182f49/SpaceFace/styles/asteroid-ops.css'
```

</details>

<details><summary>candidate-initial:2897 — test/pq024-survey-claim.test.mjs — legacy anchored site without a survey converges at its first real output</summary>

```text
reconstruction is byte-identical to the frozen field
+ actual - expected

+ 'frm_1kpv6lh'
- 'frm_dhc7vj'
       ^

```

</details>

<details><summary>candidate-initial:2908 — test/pq146-field-routes.test.mjs — Well Golf negatives: an untouched pass through the field, or a path that already entered it, earns nothing even with a terrain kill</summary>

```text
the field still flings the untouched hull into the rock

true !== false

```

</details>

<details><summary>candidate-initial:2935 — test/praudit-flight-readouts.test.mjs — flight instruments retain their text nodes when the reading changes</summary>

```text
browserType.launch: Executable doesn't exist at /home/agent/.cache/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell
╔════════════════════════════════════════════════════════════╗
║ Looks like Playwright was just installed or updated.       ║
║ Please run the following command to download new browsers: ║
║                                                            ║
║     npx playwright install                                 ║
║                                                            ║
║ <3 Playwright Team                                         ║
╚════════════════════════════════════════════════════════════╝
```

</details>

<details><summary>candidate-continuation:112 — test/prospector-field-report.test.mjs — prospector flies to its real face, measures, and Hail reports the dated field snapshot</summary>

```text
should physically complete work: {"pos":{"x":-118.2855224609375,"y":0,"z":0.3840862214565277},"vel":{"x":0.00016820928431116045,"y":0,"z":0.015615728683769703},"rot":-0.002986892897524473,"phase":"commission","progress":0,"intent":{"moveX":0,"moveZ":0.16803587111538382,"boost":false,"fire":false,"fireGroup":null,"aimAngle":-0.0017583645862932074,"brake":false}}

0 !== 1

```

</details>

<details><summary>candidate-continuation:146 — test/r2-air-02.test.mjs — Quiet Numbers is noise outside the cathedral shadow and names the freighter inside it</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ 'SECTOR WEATHER: ION STORM — scope blackout; follow your engine and the radio. Front arrives in 28 s.'
- '···· the count breaks ····'

```

</details>

<details><summary>candidate-continuation:309 — test/salvage-tail-cargo-custody-native.test.mjs — test/salvage-tail-cargo-custody-native.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-continuation:388 — test/sedna-activity-pocket-chain.test.mjs — the activity-pocket registry includes Sedna Dark, and the older sectors are unchanged</summary>

```text
Expected values to be strictly equal:

10 !== 8

```

</details>

<details><summary>candidate-continuation:394 — test/seed-sc-13-nereid-claim-4242.test.mjs — Nereid claim draws a claim outpost and the waystation stays a trade hub, seed 4242</summary>

```text
Expected values to be strictly equal:

false !== true

```

</details>

<details><summary>candidate-continuation:405 — test/seeker-tell-worker-consumer.test.mjs — retiring the final seeker publishes an empty instanced draw immediately</summary>

```text
the actual instanced publisher contains the warning

0 !== 1

```

</details>

<details><summary>candidate-continuation:422 — test/sf-230-field-loop-direction.test.mjs — winding fields start quiet; dissipating fields sag before expiry — strength is the envelope</summary>

```text
winding envelope 1 should sit below 1
```

</details>

<details><summary>candidate-continuation:442 — test/sfq-art-trail-anchor.test.mjs — conventional hulls wake from the trail station just aft of the bell mouth</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ 'SOCKET_Engine_Port'
- 'SOCKET_Engine_Main'
                 ^

```

</details>

<details><summary>candidate-continuation:521 — test/shipworks-worker-unfit.test.mjs — worker Shipworks Remove waits for owner and preserves the exact fitting</summary>

```text
Expected values to be strictly equal:

240 !== 260

```

</details>

<details><summary>candidate-continuation:550 — test/sim-gameplay-fact-channel.test.mjs — gameplay fact ring preserves order and reports overwrite loss honestly</summary>

```text
Expected values to be strictly equal:

20 !== 16

```

</details>

<details><summary>candidate-continuation:611 — test/sim-lifecycle-receipts.test.mjs — test/sim-lifecycle-receipts.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-continuation:714 — test/sim-worker-local-clock.test.mjs — worker-local completed metadata coalesces a blocked presentation without losing rebuild boundaries</summary>

```text
Expected values to be strictly equal:

0 !== 1

```

</details>

<details><summary>candidate-continuation:774 — test/sker-activity-pocket-chain.test.mjs — the activity-pocket registry includes Sker Haven, and the older sectors are unchanged</summary>

```text
Expected values to be strictly equal:

10 !== 8

```

</details>

<details><summary>candidate-continuation:855 — test/starter-world-opening-raid-real-path.test.mjs — production seed 4242: the opening raid hits the Helios ore barge and names its hold</summary>

```text
seed 4242: the raid adopts the working barge instead of spawning the mule
```

</details>

<details><summary>candidate-continuation:878 — test/station-field-hardware.test.mjs — docked station stands on the Field Hardware berth stage, not a word list on black</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ undefined
- 'berth'

```

</details>

<details><summary>candidate-continuation:881 — test/station-field-hardware.test.mjs — station chrome is printed, not stretched bitmaps and not CSS pretending to be metal</summary>

```text
ENOENT: no such file or directory, open '/workspace/scratch/271884182f49/SpaceFace/styles/station.css'
```

</details>

<details><summary>candidate-continuation:882 — test/station-field-hardware.test.mjs — the Field Hardware kit layer states the printed doctrine</summary>

```text
ENOENT: no such file or directory, open '/workspace/scratch/271884182f49/SpaceFace/assets/ui/kit/kit/fh.css'
```

</details>

<details><summary>candidate-continuation:883 — test/station-field-hardware.test.mjs — orbital overlay does not dim the live berth or flatten the kit grid</summary>

```text
ENOENT: no such file or directory, open '/workspace/scratch/271884182f49/SpaceFace/styles/orbital.css'
```

</details>

<details><summary>candidate-continuation:884 — test/station-field-hardware.test.mjs — systems-board chip field stays inside its stage so the berth header cannot eat clicks</summary>

```text
ENOENT: no such file or directory, open '/workspace/scratch/271884182f49/SpaceFace/styles/station.css'
```

</details>

<details><summary>candidate-continuation:900 — test/stormshift-collector-collision.test.mjs — collector authored authority is bounded, source-fit, and never substitutes Mule measured skin</summary>

```text
ENOENT: no such file or directory, open '/workspace/scratch/271884182f49/SpaceFace/assets/ships/parts/parts_manifest.json'
```

</details>

<details><summary>candidate-continuation:916 — test/story-campaign47a-embodied-save.test.mjs — B2 cinder-board contract survives Continue</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ 'campaign47a:b0:recovery'
- 'campaign47a:b2:cinder'
                ^

```

</details>

<details><summary>candidate-continuation:921 — test/story-campaign47a-live.test.mjs — test/story-campaign47a-live.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-continuation:927 — test/swarm-again-session-recook.test.mjs — test/swarm-again-session-recook.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-continuation:957 — test/swarm-opening-terrain.test.mjs — ordinary Foundry refill stock covers the ladder tiers a wave can enter</summary>

```text
Expected values to be strictly equal:

6 !== 18

```

</details>

<details><summary>candidate-continuation:961 — test/swarm-opening-terrain.test.mjs — ordinary wavePlanned event installs visible physical assets, extends the court, never duplicates</summary>

```text
Unexpected string
```

</details>

<details><summary>candidate-continuation:962 — test/swarm-opening-terrain.test.mjs — native clearance denial never receives a random fallback or invisible body</summary>

```text
Unexpected string
```

</details>

<details><summary>candidate-continuation:963 — test/swarm-opening-terrain.test.mjs — surviving launch pocket does not spend the next room expansion allowance</summary>

```text
Unexpected string
```

</details>

<details><summary>candidate-continuation:964 — test/swarm-opening-terrain.test.mjs — first-run lesson keeps its hold/release seam and its rock does not suppress expansion</summary>

```text
Unexpected string
```

</details>

<details><summary>candidate-continuation:965 — test/swarm-opening-terrain.test.mjs — negative control: removing production planner wiring removes the authored experience</summary>

```text
Unexpected string
```

</details>

<details><summary>candidate-continuation:1007 — test/sync-entity-lod-retain.test.mjs — test/sync-entity-lod-retain.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-continuation:1026 — test/tactical-ai-id-reuse.test.mjs — recycled tactical AI ids do not inherit the prior actor decision or fire revalidation</summary>

```text
the replacement must not receive A's skipped-tick maneuver
+ actual - expected

+ [
+   {
+     entityId: 2,
+     kind: 'formation',
+     targetHeading: 0,
+     tick: 2
+   }
+ ]
- []

```

</details>

<details><summary>candidate-continuation:1065 — test/tally-three-claims.test.mjs — Ceres production source is a real claim crate; towing and receiver proximity do not sell it</summary>

```text
The input did not match the regular expression /OWNED.*4u.*cr/. Input:

'TALLY-3 · OWNED · 4 units / 140 cr Ceres Refinery · CERES-RECOVERY-03 · Ceres receiver'

```

</details>

<details><summary>candidate-continuation:1073 — test/tally-three-claims.test.mjs — registered production owners preserve the native claim crate through Continue and accept an explicit refinery return</summary>

```text
The expression evaluated to a falsy value:

  assert.ok(restored)

```

</details>

<details><summary>candidate-continuation:1075 — test/tally-three-hail-native.test.mjs — stock original Tally native hail shows effective class warning across both realms</summary>

```text
The input did not match the regular expression /4u \/ 140 cr/. Input:

'TALLY-3 · OWNED · 4 units / 120 cr'

```

</details>

<details><summary>candidate-continuation:1079 — test/tangent-accessor-repair.test.mjs — test/tangent-accessor-repair.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-continuation:1119 — test/terrain-damage-law.test.mjs — real Rapier terrain crumple is deterministic and meets every B6 clause</summary>

```text
light hostile hull lost at 50 % of cruise closing must be met

false !== true

```

</details>

<details><summary>candidate-continuation:1122 — test/terrain-slam.test.mjs — the Atlas flies the light case&#x27;s same absolute speed, not 0.76 of Atlas cruise</summary>

```text
Slam them into asteroids. A heavy at the same speed — same WU/s, not a fraction of its own cruise.

false !== true

```

</details>

<details><summary>candidate-continuation:1124 — test/terrain-slam.test.mjs — B6 terrain-is-lethal clauses computed by the scenario meet the contract</summary>

```text
A light hostile meeting rock at ≥ 50 % of cruise loses ≥ 60 % of hull and its helm; at ≥ 75 % of cruise it dies. A heavy at the same speed loses ≤ 15 % and keeps its helm. — clause "light hostile hull lost at 50 % of cruise closing" measured 0 fraction

false !== true

```

</details>

<details><summary>candidate-continuation:1130 — test/tether-control-raider.test.mjs — telegraph stays legible under reduced motion and reduced flash</summary>

```text
The input did not match the regular expression /Enemy Massline/. Input:

'Enemy line spool'

```

</details>

<details><summary>candidate-continuation:1139 — test/third-person-aim.test.mjs — test/third-person-aim.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-continuation:1203 — test/traffic-sector-causal-chain.test.mjs — seed 4242: the swap drops three real pickups in the gap; the jettison sprays three off the runner</summary>

```text
the piece lies in the meet gap (74.4 wu)
```

</details>

<details><summary>candidate-continuation:1228 — test/traits-ui-relative-scale.test.mjs — each of the six traits gets the trio’s own 2–9 band, and a shared trait stays level</summary>

```text
The expression evaluated to a falsy value:

  assert.ok(views.every((view) => view.stats.find((stat) => stat.id === 'muscle').level))

```

</details>

<details><summary>candidate-continuation:1231 — test/traits-ui-relative-scale.test.mjs — the rendered sheet prints the comparison caption and the strength line under the bars</summary>

```text
the Adventure trio shares a trait
```

</details>

<details><summary>candidate-continuation:1245 — test/triton-field-lab-dressing.test.mjs — actual released envelopes fit conservative radii and leave the west approach and watch stop open</summary>

```text
ENOENT: no such file or directory, open '/workspace/scratch/271884182f49/SpaceFace/assets/ships/release/parts/places/place_freight_platform.glb'
```

</details>

<details><summary>candidate-continuation:1351 — test/used-up-field-opportunity.test.mjs — a used-up starter field gains a nearer minable field with rocks on the way</summary>

```text
seed 4242: one opportunity event

0 !== 1

```

</details>

<details><summary>candidate-continuation:1352 — test/used-up-field-opportunity.test.mjs — the onward seam re-materializes after sector eviction; a mined rock stays mined</summary>

```text
seed 4242: the seam places rocks
```

</details>

<details><summary>candidate-continuation:1380 — test/velocity-rail.test.mjs — one stylesheet per document, with safe server-side import and production asset path</summary>

```text
The expression evaluated to a falsy value:

  assert.ok(existsSync(new URL('../' + asset, import.meta.url)))

```

</details>

<details><summary>candidate-continuation:1397 — test/verb-02-opening-raid-already-live.test.mjs — fire spawns the raid with no offer and every raider already committed to the hauler</summary>

```text
the raid must fire
```

</details>

<details><summary>candidate-continuation:1398 — test/verb-02-opening-raid-already-live.test.mjs — the deadline resolves raid_over with no pass choice and leaves the cast in the world</summary>

```text
the raid must fire
```

</details>

<details><summary>candidate-continuation:1400 — test/vesta-activity-pocket-chain.test.mjs — the activity-pocket registry includes Vesta Forge, and the older sectors are unchanged</summary>

```text
Expected values to be strictly equal:

10 !== 8

```

</details>

<details><summary>candidate-continuation:1483 — test/wave-b11-physics-lab.test.mjs — Wave B11: Physics lab / Sandbox screen mounts on default route without dev flag</summary>

```text
wrap.style.setProperty is not a function
```

</details>

<details><summary>candidate-continuation:1484 — test/wave-b11-physics-lab.test.mjs — hidden Sandbox telemetry sleeps until shown and owns only one visible refresh timer</summary>

```text
wrap.style.setProperty is not a function
```

</details>

<details><summary>candidate-continuation:1489 — test/wave-f10-starter-air.test.mjs — each starter sentence matches that hull derived mass, thrust, and line load</summary>

```text
Cannot read properties of undefined (reading 'length')
```

</details>

<details><summary>candidate-continuation:1490 — test/wave-f10-starter-air.test.mjs — selecting a starter equips that hull</summary>

```text
Cannot read properties of null (reading 'shipId')
```

</details>

<details><summary>candidate-continuation:1507 — test/worker-api-bridge.test.mjs — worker save facade treats unknown shared-store status as pending and unhealthy</summary>

```text
The requested module './visualOverrides.js' does not provide an export named 'setStandInUploadRenderer'
```

</details>

<details><summary>candidate-continuation:1517 — test/worker-api-bridge.test.mjs — presentation registry facades guard generations and unwrap native asteroid reads and actions</summary>

```text
The requested module './visualOverrides.js' does not provide an export named 'setStandInUploadRenderer'
```

</details>

<details><summary>candidate-continuation:1546 — test/worker-crucible-preparation.test.mjs — ordinary Swarm, including a shared v2 opening, offers one permanent gun or a manual bare launch</summary>

```text
the arena still installs its five fixtures and twelve rim solids

263 !== 17

```

</details>

<details><summary>candidate-continuation:1550 — test/worker-delayed-consumer.test.mjs — delayed consumer keeps cheap worker ticking with one latest scalar row per body and ordered events</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>candidate-continuation:1551 — test/worker-delayed-consumer.test.mjs — continuous production heartbeats keep worker congestion as honest catch-up debt</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>candidate-continuation:1552 — test/worker-delayed-consumer.test.mjs — true one-shot backlog remains bounded and its pressure is reported before ACK recovery</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>candidate-continuation:1553 — test/worker-delayed-consumer.test.mjs — a heartbeat recovers a lost reply credit without waiting for a journal rebuild</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>candidate-continuation:1554 — test/worker-delayed-consumer.test.mjs — delayed reply respects reused entity lives and ancestor domain reset order</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>candidate-continuation:1555 — test/worker-delayed-consumer.test.mjs — a retained spawn omitted by a later full rebuild cannot resurrect after the rebuild</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>candidate-continuation:1556 — test/worker-delayed-consumer.test.mjs — recoverable late worker wakes retain debt and catch up through bounded yielded batches</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>candidate-continuation:1557 — test/worker-delayed-consumer.test.mjs — intrinsically overloaded worker carries bounded debt without growing a timer queue or claiming 60 Hz</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>candidate-continuation:1558 — test/worker-delayed-consumer.test.mjs — pause discards whole old debt and resume does not charge the hidden wall interval</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>candidate-continuation:1559 — test/worker-delayed-consumer.test.mjs — an overdue timer steps before delayed presentation heartbeats arrive</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>candidate-continuation:1560 — test/worker-delayed-consumer.test.mjs — a late presentation gap is observable without discarding owed simulation time</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>candidate-continuation:1561 — test/worker-delayed-consumer.test.mjs — an explicit pause discards hidden wall time before the clock reactivates</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>candidate-continuation:1562 — test/worker-delayed-consumer.test.mjs — a receipt-only heartbeat clears the incompatible diagnostic timestamp</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>candidate-continuation:1563 — test/worker-delayed-consumer.test.mjs — missing presentation heartbeats leave active fixed-step flight running</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>candidate-continuation:1565 — test/worker-draft-shelf.test.mjs — test/worker-draft-shelf.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-continuation:1571 — test/worker-lane-main-presentation-systems.test.mjs — test/worker-lane-main-presentation-systems.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>candidate-continuation:1575 — test/worker-line-travel-view.test.mjs — worker throw producer reaches the mounted release mark and cadence, refreshes, then clears on loss/reset</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ {
+   entity: {
+     alive: true,
+     angVel: 0,
+     data: {
+       combat: {},
+       weapons: []
+     },
+     flags: {},
+     id: 2,
+     mass: 16,
+     pos: {
+       x: 0,
+       z: 140
+     },
+     radius: 12,
+     rot: 0,
+     team: 0,
+     type: 'ship',
+     vel: {
+       x: 90,
+       z: 0
+     }
+   },
+   huge: 'privateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivatepriv'... 60000 more characters,
+   native: undefined
+ }
- undefined

```

</details>

<details><summary>candidate-continuation:1576 — test/worker-line-travel-view.test.mjs — worker self-sling and ability producers reach their existing main HUD surfaces</summary>

```text
Expected values to be strictly equal:

false !== true

```

</details>

<details><summary>candidate-continuation:1583 — test/worker-paused-save-completion.test.mjs — a failed paused save drain reports once without retrying still-pending durable data</summary>

```text
postErrorToMain is not defined
```

</details>

<details><summary>candidate-continuation:1651 — test/x02-raid-wing-live-fire-4242.test.mjs — X-02 v4: the wing fires, hits only the player, opens no law case, and exits on its own terms</summary>

```text
the wing fired at least one live shot
```

</details>

<details><summary>master-reproduction:1 — test/ai-fire-committed-run.test.mjs — interceptor_flyby: delayed arrival fire cannot re-anchor an escaped warning</summary>

```text
The expression evaluated to a falsy value:

  assert.ok(run.fireWindow)

```

</details>

<details><summary>master-reproduction:2 — test/ai-fire-committed-run.test.mjs — interceptor_flyby: a recycled target cannot inherit a run, but a newly announced run can fire</summary>

```text
Expected values to be strictly equal:

false !== true

```

</details>

<details><summary>master-reproduction:4 — test/ai-fire-committed-run.test.mjs — interceptor_flyby: a recycled shooter cannot carry an old firing window</summary>

```text
Expected values to be strictly equal:

false !== true

```

</details>

<details><summary>master-reproduction:5 — test/ai-fire-committed-run.test.mjs — brawler_commit: delayed arrival fire cannot re-anchor an escaped warning</summary>

```text
The expression evaluated to a falsy value:

  assert.ok(run.fireWindow)

```

</details>

<details><summary>master-reproduction:6 — test/ai-fire-committed-run.test.mjs — brawler_commit: a recycled target cannot inherit a run, but a newly announced run can fire</summary>

```text
Expected values to be strictly equal:

false !== true

```

</details>

<details><summary>master-reproduction:8 — test/ai-fire-committed-run.test.mjs — brawler_commit: a recycled shooter cannot carry an old firing window</summary>

```text
Expected values to be strictly equal:

false !== true

```

</details>

<details><summary>master-reproduction:10 — test/ai-maneuver.review.test.mjs — tracking pilots avoid hard contact on opposing approach legs</summary>

```text
no contact should resolve through a native collision impulse

6 !== 0

```

</details>

<details><summary>master-reproduction:23 — test/anomaly-whisper-chain.test.mjs — ignore and deadline end the encounter silently</summary>

```text
quiet exits carry no receipt

2 !== 0

```

</details>

<details><summary>master-reproduction:26 — test/anvil-orchard-custody-final-container-contract.test.mjs — final native observation handles map-size through its declared callback-free container contract</summary>

```text
Expected values to be strictly equal:

0 !== 4

```

</details>

<details><summary>master-reproduction:27 — test/anvil-orchard-custody-final-container-contract.test.mjs — final native observation handles peer-collider-index through its declared callback-free container contract</summary>

```text
Expected values to be strictly equal:

0 !== 4

```

</details>

<details><summary>master-reproduction:29 — test/anvil-orchard-custody-retirement-failure.test.mjs — pod: throw before first native retirement must preserve same-life return</summary>

```text
Expected values to be strictly equal:

0 !== 4

```

</details>

<details><summary>master-reproduction:30 — test/anvil-orchard-custody-retirement-failure.test.mjs — frame: throw before first native retirement must preserve same-life return</summary>

```text
Expected values to be strictly equal:

0 !== 4

```

</details>

<details><summary>master-reproduction:32 — test/anvil-orchard-forecast-worker-transport.test.mjs — production host forecast transport preserves phase, force, clock and life guards</summary>

```text
Expected values to be strictly equal:

0 !== 4

```

</details>

<details><summary>master-reproduction:34 — test/anvil-orchard-target-readout-worker.test.mjs — real Orchard production reaches the worker target card throughout release and collection</summary>

```text
Expected values to be strictly equal:

0 !== 4

```

</details>

<details><summary>master-reproduction:37 — test/anvil-outbound-field-arrival.test.mjs — field capacity admission governs the collector compensation</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ -21.12536370658591
- -12.675218223951548

```

</details>

<details><summary>master-reproduction:40 — test/anvil-worker-residency-integration.test.mjs — stationary orchard visitor gets the original worker and a real finite first pod</summary>

```text
Cannot read properties of undefined (reading 'step')
```

</details>

<details><summary>master-reproduction:60 — test/ceres-causal-chain.test.mjs — calving coda re-arms the rich-seam window as the fresh-face aftermath</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ 'FRESH SEAM · +12 units · OPEN'
- 'FRESH SEAM · +12u · OPEN'
                   ^

```

</details>

<details><summary>master-reproduction:87 — test/chain-reaction-determinism.test.mjs — feel.chain_reaction: the well converges craft into the authored band and primes what it grinds</summary>

```text
a well converges ships to 30-60 WU/s relative; measured 190.44308683444316
```

</details>

<details><summary>master-reproduction:101 — test/claim-defense.test.mjs — a defense receipt names the goods actually taken and saved (NXI-140)</summary>

```text
The input did not match the regular expression /10u ore iron, 2u ore copper, 2u refined metals taken/. Input:

'Claim defense partial — 14u lost (10u Iron Ore, 2u Copper Ore, 2u Refined Metals taken); 30u Iron Ore, 8u Copper Ore, 6u Refined Metals held; repair crews assigned.'

```

</details>

<details><summary>master-reproduction:106 — test/claim-specializations.test.mjs — specializations are behaviorally distinct: refinery converts, relay sells, bastion defends</summary>

```text
relay sold through a convoy
```

</details>

<details><summary>master-reproduction:113 — test/claim-specializations.test.mjs — relay dispatches deterministic convoys and only realizes real market prices</summary>

```text
one convoy cycle completed

0 !== 1

```

</details>

<details><summary>master-reproduction:121 — test/claim-specializations.test.mjs — legacy abstract outposts migrate through the F6 path exactly once with no duplicate production</summary>

```text
legacy outpost builds

false !== true

```

</details>

<details><summary>master-reproduction:126 — test/claim-specializations.test.mjs — local-map ownership markers make all three jobs distinct and actionable</summary>

```text
The input did not match the regular expression /48\/240u ore/i. Input:

'48/240 units ore · 12/120 units ready · 0.5 ore/s'

```

</details>

<details><summary>master-reproduction:134 — test/combat-armory-ui-worker.test.mjs — test/combat-armory-ui-worker.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>master-reproduction:135 — test/combat-capacitor-drain.test.mjs — a powered fit recharges the capacitor at regen minus fitted continuous drain</summary>

```text
Expected values to be strictly equal:

16 !== 12

```

</details>

<details><summary>master-reproduction:143 — test/comms-hail-lifecycle.test.mjs — a toll hail resolves when the whole squad dies mid-demand</summary>

```text
toll demand surfaced
```

</details>

<details><summary>master-reproduction:146 — test/component-selection-worker-bridge.test.mjs — real UI socket choice crosses ordered input folds into the production release consumer</summary>

```text
Expected values to be strictly equal:

0 !== 1

```

</details>

<details><summary>master-reproduction:158 — test/contract-47a-worker-guidance.test.mjs — scene preparation and fresh flight both bind 47-A to the authored rim boulder</summary>

```text
Expected values to be strictly equal:

undefined !== 48

```

</details>

<details><summary>master-reproduction:162 — test/cr-chain-1-the-wake.test.mjs — the braid materializes: a loaded mule mid-leg, a drop pocket at the end, shadows holding off the line</summary>

```text
the shadow holds off the line
```

</details>

<details><summary>master-reproduction:167 — test/crucible-field-readout.test.mjs — an enemy clearing cone cannot claim the player is projecting a cone</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ ''
- 'REPULSOR — ENGAGED 6s'

```

</details>

<details><summary>master-reproduction:170 — test/crucible-plate-theft-ai.test.mjs — ordinary escort movement tows the bank out through the gate in helios_core</summary>

```text
{"result":{"status":"towing","plateId":4,"plateGeneration":4,"actorIds":[16,15],"links":0,"towing":0,"exit":{"gate":{"x":-320,"z":0},"dir":{"x":-1,"z":0}}},"out":-1986.06591796875,"startOut":-234.99556732177734,"tick":5509,"escorts":[{"pos":{"x":-1900.23681640625,"y":0,"z":-659.9730224609375},"act":{"kind":"attack_run","reason":"survival_pursuit","anchor":null,"leashRadius":2200,"preferredRange":240,"startedTick":0,"deadlineTick":null,"targetId":1,"routeId":null,"encounterId":null}},{"pos":{"x":-1390.482666015625,"y":0,"z":-647.3052978515625},"act":{"kind":"attack_run","reason":"survival_pursuit","anchor":null,"leashRadius":2200,"preferredRange":240,"startedTick":0,"deadlineTick":null,"targetId":1,"routeId":null,"encounterId":null}}]}

'towing' !== 'stolen'

```

</details>

<details><summary>master-reproduction:171 — test/crucible-plate-theft-ai.test.mjs — ordinary escort movement tows the bank out through the gate in cinder_sluice</summary>

```text
{"towing":{"status":"hauling","plateId":2,"plateGeneration":2,"actorIds":[10,11],"links":0,"towing":0,"exit":{"gate":{"x":260,"z":0},"dir":{"x":1,"z":0}}},"displacement":1585.817467678407,"tick":2400}
+ actual - expected

+ 'hauling'
- 'towing'

```

</details>

<details><summary>master-reproduction:181 — test/culture-portraits.test.mjs — every new face sits at its canon station, even where several share one bar</summary>

```text
station_depot3 must seat cantor_lise — it is the station their canon ties them to
```

</details>

<details><summary>master-reproduction:183 — test/d245-worker-drill-charge.test.mjs — test/d245-worker-drill-charge.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>master-reproduction:185 — test/dev-sim-worker-bundle.test.mjs — dev worker bundle rejects an import map changed while its old resolution is building</summary>

```text
Missing expected rejection.
```

</details>

<details><summary>master-reproduction:186 — test/dev-sim-worker-bundle.test.mjs — dev worker bundle rejects a JSON input changed after esbuild consumed it</summary>

```text
Missing expected rejection.
```

</details>

<details><summary>master-reproduction:189 — test/domain-market-live-projection.test.mjs — station marketLive projection keeps live fields and explicit 60-pass cadence</summary>

```text
Cannot read properties of undefined (reading 'station_helios')
```

</details>

<details><summary>master-reproduction:195 — test/domain-mirror-profile.test.mjs — worker facade mirrors the selected Frag, preview readiness and loaded count without repeat transfers</summary>

```text
The input did not match the regular expression /Frag cassette ×3 loaded/. Input:

'Sticks a charge. Press again to detonate'

```

</details>

<details><summary>master-reproduction:201 — test/fauna-machine-worker-visuals.test.mjs — test/fauna-machine-worker-visuals.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>master-reproduction:203 — test/fb-variant-pairs.test.mjs — FB-017: the zealot is a guardian — escort_screen on the row plus a prow plate</summary>

```text
inside a swarm wave the zealot still joins the pack rush
+ actual - expected

+ null
- 'pack_pursuit'

```

</details>

<details><summary>master-reproduction:212 — test/field-regrowth-heartbeat.test.mjs — a worked field reopens real rocks on the slow clock and announces the seam</summary>

```text
Expected values to be strictly equal:

1 !== 2

```

</details>

<details><summary>master-reproduction:216 — test/fields-runtime-profile.test.mjs — test/fields-runtime-profile.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>master-reproduction:225 — test/finish-e3-mode-scoped-sim-and-lod.test.mjs — E3: a frozen or unknown mode has one policy — no queue and every system skipped</summary>

```text
Expected values to be strictly equal:

false !== true

```

</details>

<details><summary>master-reproduction:230 — test/first-flight-cook-coverage.test.mjs — test/first-flight-cook-coverage.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>master-reproduction:231 — test/first-flight-gpu-hold.test.mjs — test/first-flight-gpu-hold.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>master-reproduction:232 — test/first-flight-hold-exempt.test.mjs — test/first-flight-hold-exempt.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>master-reproduction:234 — test/fix-r4a-worker-presentation.test.mjs — post-spawn boost-thrown decoy reaches retained VFX, follows cloned bait positions, and expires</summary>

```text
the public deploy key reaches the registered countermeasure owner
```

</details>

<details><summary>master-reproduction:236 — test/fix-r4d-worker-presentation.test.mjs — test/fix-r4d-worker-presentation.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>master-reproduction:237 — test/fleet-panel-worker-mine.test.mjs — panel Mine drives a real worker wingman and survives save; Recall interrupts</summary>

```text
the live wingman cuts the marked rock

null !== 4

```

</details>

<details><summary>master-reproduction:243 — test/flight-start-residency-program.test.mjs — real readiness path does not join an open cook batch that has not drained</summary>

```text
private program readiness must settle without the cook batch drain

false !== true

```

</details>

<details><summary>master-reproduction:245 — test/freight-raider-escape-bark.test.mjs — SF-157: freight:raiderEscaped names the theft on the comms ribbon</summary>

```text
the bounded clue keeps the last bearing
```

</details>

<details><summary>master-reproduction:256 — test/fun-bench-flight-scenarios.test.mjs — B3 real-path clauses all meet their FEEL_CONTRACT thresholds</summary>

```text
"Zip around, stay in control of the combat area" — At cruise the hull needs ≥ 1.2 s scaled by (95 ÷ cruise) to cross the visible depth. Above the cap the camera opens with speed: visible depth grows monotonically, reaches ≥ 1.5× the at-cruise depth at 2× cruise and ≥ 2.5× at 3× cruise, and the starter hull never falls below 4 % of frame width. — visible depth at 2x cruise, as a multiple of the at-cruise depth, Hitch (starter) must meet (got 1.4259241444712016 x at-cruise depth)

false !== true

```

</details>

<details><summary>master-reproduction:259 — test/helios-campaign-handoff.test.mjs — only actual source recovery and Helios settlement expose the next real preloaded alloy posting</summary>

```text
existing B0 story stipend is separate from withheld freight payment

870 !== 820

```

</details>

<details><summary>master-reproduction:268 — test/helios-campaign-ui.test.mjs — mounted Kessler hides the 47-A file until the paid shift, then hands off through real clicks</summary>

```text
getComputedStyle is not defined
```

</details>

<details><summary>master-reproduction:269 — test/helios-campaign-ui.test.mjs — the alloy posting accepts through the mounted offer panel, not through the reply text</summary>

```text
getComputedStyle is not defined
```

</details>

<details><summary>master-reproduction:270 — test/helios-campaign-ui.test.mjs — the original-number choice records through the contact owner and the file answers differently after</summary>

```text
getComputedStyle is not defined
```

</details>

<details><summary>master-reproduction:271 — test/helios-campaign-ui.test.mjs — a hand-off minted for one record does not fire after the record moves on</summary>

```text
getComputedStyle is not defined
```

</details>

<details><summary>master-reproduction:277 — test/helios-claim-opening.test.mjs — player must physically finish clast: partial cut pays ordinary ore; finish releases eight real bonus units exactly once</summary>

```text
prospectorSeamRampCap is not defined
```

</details>

<details><summary>master-reproduction:280 — test/helios-claim-opening.test.mjs — miss persists across JSON save and later chain cycles; ordinary ore stays mineable</summary>

```text
prospectorSeamRampCap is not defined
```

</details>

<details><summary>master-reproduction:281 — test/helios-claim-opening.test.mjs — worked return retains claimant and cannot re-arm; no offscreen clock reset</summary>

```text
prospectorSeamRampCap is not defined
```

</details>

<details><summary>master-reproduction:282 — test/helios-claim-opening.test.mjs — Ceres negative control: opening stages nothing; existing player extraction still pays its own rich face</summary>

```text
prospectorSeamRampCap is not defined
```

</details>

<details><summary>master-reproduction:283 — test/helios-claim-opening.test.mjs — ordinary player and unrelated NPC mining without an opportunity retain ordinary yield</summary>

```text
prospectorSeamRampCap is not defined
```

</details>

<details><summary>master-reproduction:285 — test/helios-claim-opening.test.mjs — real fieldDepletion save owner retains terminal state and New Game releases old suppression</summary>

```text
prospectorSeamRampCap is not defined
```

</details>

<details><summary>master-reproduction:286 — test/helios-claim-opening.test.mjs — early player may lawfully cut ordinary face: no bonus and no phantom first opportunity</summary>

```text
prospectorSeamRampCap is not defined
```

</details>

<details><summary>master-reproduction:288 — test/helios-claim-opening.test.mjs — ordinary world materializer binds exactly one of 42 budgeted rocks; real spawn carries slot into mining</summary>

```text
markFieldRockAtRest is not defined
```

</details>

<details><summary>master-reproduction:289 — test/helios-claim-opening.test.mjs — production NPC picker/current target/beam reselect other real work before witness, admit face after arming</summary>

```text
heliosFaceBinding is not defined
```

</details>

<details><summary>master-reproduction:297 — test/help-flight-verbs.test.mjs — flight help lists travel burn and the five powers from the live binding map</summary>

```text
The input did not match the regular expression /set off every armed charge and bomb/. Input:

'Shove — Push everything outward from your ship (170 m ring) to clear space or slam light hulls and rocks into obstacles.'

```

</details>

<details><summary>master-reproduction:306 — test/hud-flight-attention.test.mjs — receipt placement handles visible and hidden captions with external flight captions</summary>

```text
publishSwarmReceiptTop is not defined
```

</details>

<details><summary>master-reproduction:326 — test/hud-flight-attention.test.mjs — the law paragraph retires during the opening while live incidents still surface</summary>

```text
a live authority incident outranks the quiet window

false !== true

```

</details>

<details><summary>master-reproduction:333 — test/inf-061-raid-discovery.test.mjs — the held Raider and its marked rock stay in the Overhead work view as the pilot starts a swing</summary>

```text
100 projects to 427.8733600114491, 726.6989646248944 at zoom 294.45543560105284
```

</details>

<details><summary>master-reproduction:336 — test/inf-detail-ear-4242.test.mjs — test/inf-detail-ear-4242.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>master-reproduction:337 — test/inf-detail-world-4242.test.mjs — seed 4242 a yard boom says the yard is flush once, and a second flood while it lasts stays quiet</summary>

```text
Expected values to be strictly equal:

0 !== 1

```

</details>

<details><summary>master-reproduction:348 — test/inf-lance-aim.test.mjs — the decoy drops ahead of the aim line, not a quarter-turn off the nose</summary>

```text
the decoy deploys on the press
```

</details>

<details><summary>master-reproduction:351 — test/inf-p04-i013-bomb-rail-refusal.test.mjs — SFQ-I013: with deployed &gt;= BOMB_DRIFT.maxActive, rail why and ordnance tip keep bay is full</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ 'Charge armed — press again to detonate'
- 'Bay is full — trigger armed ordnance'

```

</details>

<details><summary>master-reproduction:352 — test/inf-p04-i013-bomb-rail-refusal.test.mjs — SFQ-I013: when both player bay and world active caps are reached, bay full takes precedence</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ 'Charge armed — press again to detonate'
- 'Bay is full — trigger armed ordnance'

```

</details>

<details><summary>master-reproduction:353 — test/inf-p04-i013-bomb-rail-refusal.test.mjs — SFQ-I013: quiet/negative branch when neither cap is reached</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ 'Charge armed — press again to detonate'
- 'Ready'

```

</details>

<details><summary>master-reproduction:355 — test/inference-swarm-brood-repair.test.mjs — native Brood explosion kills open the ordinary scoopable recovery opportunity</summary>

```text
The expression evaluated to a falsy value:

  assert.ok(engine.census().alive >= 20)

```

</details>

<details><summary>master-reproduction:357 — test/inference-swarm-brood-repair.test.mjs — expired cells free the live supply budget and old/uncredited receipts earn nothing</summary>

```text
Expected values to be strictly equal:

2 !== 3

```

</details>

<details><summary>master-reproduction:369 — test/inst-05-resting-flight-sheet.test.mjs — INST-05 the EMP jitter rides the glitch class, never the resting #hud</summary>

```text
the jitter keyframes must be carried by #hud.sf-hud--glitch
```

</details>

<details><summary>master-reproduction:392 — test/lg-air-sentences.test.mjs — seed 4242 every module says what it already does</summary>

```text
Expected values to be strictly deep-equal:
+ actual - expected

+ [
+   'unique_kinetic_orbital_magazine',
+   'unique_kinetic_aftershock_core',
+   'unique_kinetic_load_bridge'
+ ]
- []

```

</details>

<details><summary>master-reproduction:402 — test/main-menu-attract.test.mjs — title attract arms after the idle window, resets on input, and tears down its own drift</summary>

```text
6 idle seconds must start the attract drift

false !== true

```

</details>

<details><summary>master-reproduction:403 — test/main-menu-attract.test.mjs — title attract remains still when reduced motion is active</summary>

```text
turning reduced motion off lets the next idle window arm

false !== true

```

</details>

<details><summary>master-reproduction:405 — test/maintenance-deck-surface.test.mjs — maintenance decks share their compressed grate texture without altering light or glass materials</summary>

```text
The "string" argument must be of type string. Received type undefined (undefined)
```

</details>

<details><summary>master-reproduction:408 — test/modular-hull-texture-repair.test.mjs — an external already-finalized input with different bytes remains a publication candidate</summary>

```text
Expected values to be strictly equal:

1 !== 0

```

</details>

<details><summary>master-reproduction:412 — test/new-feedback-worker.test.mjs — production market RPC exposes observed points only and the PA reads their supported interval</summary>

```text
econ.recordLivePriceHistory is not a function
```

</details>

<details><summary>master-reproduction:418 — test/opening-raid-physical-escape.test.mjs — the light attacker is staged on the player side without overlapping the real carrier</summary>

```text
the light hull is within reach on the player flank
```

</details>

<details><summary>master-reproduction:430 — test/ore-container-surface.test.mjs — ore container gives its mapped surfaces UVs and keeps its five packed primitives</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ {
+   index: 1
+ }
- undefined

```

</details>

<details><summary>master-reproduction:444 — test/pallet-jack-ai-pursuit.test.mjs — Pallet Jack production AI captures the original drifting jettisoned load through its native clamp</summary>

```text
Expected "actual" to be reference-equal to "expected":
+ actual - expected
... Skipped lines

  {
    _flightFrame: undefined,
    _indexActivityActorSlotId: undefined,
    _indexActivityObjectSlotId: undefined,
    _indexSectorKey: null,
...
    alive: true,
+   angVel: 0,
-   angVel: -0.000035848872357746586,
    armorFlat: 0,
    armorHp: 0,
    armorMax: 0,
    bank: 0,
    bankFactor: undefined,
...
    data: {
+     amount: 3,
-     amount: 1,
      cargoIdentity: {
+       commodityId: 'cmdty_electronics',
-       commodityId: 'cmdty_ore_iron',
        destinationId: null,
        originId: null,
+       ownerId: '1',
+       ownerName: null
-       ownerId: '358',
-       ownerName: 'LANE'
      },
+     commodityId: 'cmdty_electronics',
-     commodityId: 'cmdty_ore_iron',
      factionId: 'player',
      jettisonedCargo: true,
      kind: 'cargo',
      legality: 'legal',
+     litter: true,
+     ownerId: 1,
-     masslineTetherable: true,
-     ownerId: 358,
-     ownerName: 'LANE',
      ownership: {
        factionId: 'player',
+       ownerId: 1
-       ownerId: 358
      },
      payloadType: 'jettisoned_cargo',
+     pickupEmbargoUntil: 122,
+     playerJettisonOrigin: {
+       ownerId: 1,
+       version: 1
-     plants: {
-       pl220: {
-         role: 'stalled_container'
-       }
      },
      salvagePool: {
+       cmdty_electronics: 3
-       cmdty_ore_iron: 1
      },
      transientSector: false,
      worldRecordId: null
    },
    drag: 0,
...
    hullMax: 100,
+   id: 373,
-   id: 359,
    isPlayer: undefined,
    lastDamageT: -1000000000,
    mass: 20,
    maxSpeed: 0,
    ownerId: null,
...
      dynamic: true,
+     inertiaY: 90,
-     inertiaY: 360,
      mass: 20,
      material: 'payload',
+     radius: 3,
-     radius: 6,
      revision: 0,
      schemaVersion: 1,
      shape: 'ball',
      thrusters: []
    },
+   physicsIslandId: 1.48539705387e-313,
-   physicsIslandId: 1.7e-322,
    physicsSleeping: false,
    physicsTelemetryRequested: undefined,
    pitch: 0,
    pos: SimVector3 {
+     x: -12688,
-     x: -12398.4760055542,
      y: 0,
+     z: 5933.9697265625
-     z: 5686.0484619140625
    },
    presentationAdmission: undefined,
    prevBank: 0,
    prevPitch: 0,
    prevPos: SimVector3 {
+     x: -12688,
-     x: -12398.458839416504,
      y: 0,
+     z: 5932.969970703125
-     z: 5685.8726806640625
    },
+   prevRot: 0,
-   prevRot: -0.0000490685779565411,
    propulsion: undefined,
+   radius: 3,
+   rot: 0,
-   radius: 6,
-   rot: -0.00004966755661594345,
    shield: 0,
    shieldMax: 0,
    shieldRegenDelay: 3,
    shieldRegenRate: 0,
    team: 0,
...
    vel: SimVector3 {
+     x: -3.673940187178589e-15,
-     x: -1.0311405658721924,
      y: 0,
+     z: 60
-     z: 10.541227340698242
    }
  }

```

</details>

<details><summary>master-reproduction:447 — test/paused-drill-input-worker.test.mjs — test/paused-drill-input-worker.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>master-reproduction:451 — test/physics-sandbox-emergent.test.mjs — Sticky Detonator throws a radius-30 rock rather than delivering a fighter-sized twitch</summary>

```text
The expression evaluated to a falsy value:

  assert.ok(Math.hypot(rock.vel.x, rock.vel.z) >= 40)

```

</details>

<details><summary>master-reproduction:458 — test/physics-sandbox-materials.test.mjs — old material tags infer the five families and mining RNG is independent of material pockets</summary>

```text
material stamping consumes no extra geology RNG
+ actual - expected

+ 0.32268093479797244
- 0.37231695535592735
     ^

```

</details>

<details><summary>master-reproduction:462 — test/physics-sandbox-materials.test.mjs — eight-job limit and material save/restore retain partial heat and pending stable identities</summary>

```text
Expected values to be strictly equal:

2 !== 8

```

</details>

<details><summary>master-reproduction:466 — test/physics-sandbox-routes.test.mjs — crucible route: the generated arena debris field covers every family the arena rolls</summary>

```text
every material family occurs among generated arena scenery (missing rock)
```

</details>

<details><summary>master-reproduction:470 — test/physics-sandbox-routes.test.mjs — crucible route: plasma splash delivers exactly once per generated body</summary>

```text
the generated arena field carries a fracturable (calcite) body
```

</details>

<details><summary>master-reproduction:481 — test/physics-spectacle-cause-vfx.test.mjs — unoriented SG-02 contact normals are sign-invariant and bilateral in normal and reduced modes</summary>

```text
scene.add is not a function
```

</details>

<details><summary>master-reproduction:482 — test/physics-spectacle-cause-vfx.test.mjs — collision rungs keep low contact, real medium consequence, and catastrophic kill ownership separate</summary>

```text
scene.add is not a function
```

</details>

<details><summary>master-reproduction:483 — test/physics-spectacle-cause-vfx.test.mjs — physics impact admission requires a production receipt and starts a new epoch on tick rollback</summary>

```text
scene.add is not a function
```

</details>

<details><summary>master-reproduction:484 — test/physics-spectacle-cause-vfx.test.mjs — custom station impacts retain one low cue while ordinary custom collision pairs deduplicate</summary>

```text
scene.add is not a function
```

</details>

<details><summary>master-reproduction:487 — test/physics-spectacle-cause-vfx.test.mjs — real pooled medium collision applies reduced-flash size, opacity, and light scaling once</summary>

```text
The expression evaluated to a falsy value:

  assert.ok(Math.abs(system._combatContactVfx.batch.attributes[2].getX(0) - slot.radius * .24 * .68) < 1e-5)

```

</details>

<details><summary>master-reproduction:500 — test/playable-flight-readiness.test.mjs — flight mode waits for the real first-picture hold and an advancing simulation</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ undefined
- 30000

```

</details>

<details><summary>master-reproduction:501 — test/playable-flight-readiness.test.mjs — a separate pause remains a failure to resume after the first world paint</summary>

```text
poll is not a function
```

</details>

<details><summary>master-reproduction:502 — test/playable-flight-readiness.test.mjs — a refused first picture retains the timeout and bounded startup diagnostics</summary>

```text
refuse is not a function
```

</details>

<details><summary>master-reproduction:511 — test/pq-140-01-heavy-terrain.test.mjs — Hitch stays the light ship_kestrel and every mass-150+ hull is authored heavy</summary>

```text
each heavy hull carries a turn-carry profile
```

</details>

<details><summary>master-reproduction:512 — test/pq-140-01-heavy-terrain.test.mjs — a Pulse hit is small on every heavy compared with a Wasp</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ 7.636363636363637
- 5.25

```

</details>

<details><summary>master-reproduction:523 — test/pq-169-00-daily-seed.test.mjs — Daily overrides a checkpoint and Retry keeps the original board date across midnight</summary>

```text
the public control must be mounted
```

</details>

<details><summary>master-reproduction:526 — test/pq-174-02-physics-kit-wins.test.mjs — room kills earn cash but no personal score; a boss pays like a boss, independent of level</summary>

```text
Expected values to be strictly equal:

1000 !== 1010

```

</details>

<details><summary>master-reproduction:527 — test/pq-174-02-physics-kit-wins.test.mjs — one physical pickup, destroyed pickup and missing spawn all settle the same entitlement exactly once</summary>

```text
Expected values to be strictly equal:

0 !== 10

```

</details>

<details><summary>master-reproduction:533 — test/pq-193-06-corsair-body.test.mjs — corsair raiders publish a distinct packaged body, not the pirate Rig</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ 'wholeships/swarm_jackal.glb'
- 'wholeships/ashline_rig.glb'
              ^

```

</details>

<details><summary>master-reproduction:566 — test/pq024-survey-claim.test.mjs — legacy anchored site without a survey converges at its first real output</summary>

```text
reconstruction is byte-identical to the frozen field
+ actual - expected

+ 'frm_1kpv6lh'
- 'frm_dhc7vj'
       ^

```

</details>

<details><summary>master-reproduction:577 — test/pq146-field-routes.test.mjs — Well Golf negatives: an untouched pass through the field, or a path that already entered it, earns nothing even with a terrain kill</summary>

```text
the field still flings the untouched hull into the rock

true !== false

```

</details>

<details><summary>master-reproduction:582 — test/prospector-field-report.test.mjs — prospector flies to its real face, measures, and Hail reports the dated field snapshot</summary>

```text
should physically complete work: {"pos":{"x":-118.2855224609375,"y":0,"z":0.3840862214565277},"vel":{"x":0.00016820928431116045,"y":0,"z":0.015615728683769703},"rot":-0.002986892897524473,"phase":"commission","progress":0,"intent":{"moveX":0,"moveZ":0.16803587111538382,"boost":false,"fire":false,"fireGroup":null,"aimAngle":-0.0017583645862932074,"brake":false}}

0 !== 1

```

</details>

<details><summary>master-reproduction:587 — test/r2-air-02.test.mjs — Quiet Numbers is noise outside the cathedral shadow and names the freighter inside it</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ 'SECTOR WEATHER: ION STORM — scope blackout; follow your engine and the radio. Front arrives in 28 s.'
- '···· the count breaks ····'

```

</details>

<details><summary>master-reproduction:590 — test/salvage-tail-cargo-custody-native.test.mjs — test/salvage-tail-cargo-custody-native.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>master-reproduction:591 — test/sedna-activity-pocket-chain.test.mjs — the activity-pocket registry includes Sedna Dark, and the older sectors are unchanged</summary>

```text
Expected values to be strictly equal:

10 !== 8

```

</details>

<details><summary>master-reproduction:601 — test/seeker-tell-worker-consumer.test.mjs — retiring the final seeker publishes an empty instanced draw immediately</summary>

```text
the actual instanced publisher contains the warning

0 !== 1

```

</details>

<details><summary>master-reproduction:605 — test/sf-230-field-loop-direction.test.mjs — winding fields start quiet; dissipating fields sag before expiry — strength is the envelope</summary>

```text
winding envelope 1 should sit below 1
```

</details>

<details><summary>master-reproduction:613 — test/sfq-art-trail-anchor.test.mjs — conventional hulls wake from the trail station just aft of the bell mouth</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ 'SOCKET_Engine_Port'
- 'SOCKET_Engine_Main'
                 ^

```

</details>

<details><summary>master-reproduction:615 — test/shipworks-worker-unfit.test.mjs — worker Shipworks Remove waits for owner and preserves the exact fitting</summary>

```text
Expected values to be strictly equal:

240 !== 260

```

</details>

<details><summary>master-reproduction:617 — test/sim-gameplay-fact-channel.test.mjs — gameplay fact ring preserves order and reports overwrite loss honestly</summary>

```text
Expected values to be strictly equal:

20 !== 16

```

</details>

<details><summary>master-reproduction:619 — test/sim-lifecycle-receipts.test.mjs — test/sim-lifecycle-receipts.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>master-reproduction:653 — test/sim-worker-local-clock.test.mjs — worker-local completed metadata coalesces a blocked presentation without losing rebuild boundaries</summary>

```text
Expected values to be strictly equal:

0 !== 1

```

</details>

<details><summary>master-reproduction:666 — test/sker-activity-pocket-chain.test.mjs — the activity-pocket registry includes Sker Haven, and the older sectors are unchanged</summary>

```text
Expected values to be strictly equal:

10 !== 8

```

</details>

<details><summary>master-reproduction:672 — test/starter-world-opening-raid-real-path.test.mjs — production seed 4242: the opening raid hits the Helios ore barge and names its hold</summary>

```text
seed 4242: the raid adopts the working barge instead of spawning the mule
```

</details>

<details><summary>master-reproduction:674 — test/station-field-hardware.test.mjs — docked station stands on the Field Hardware berth stage, not a word list on black</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ undefined
- 'berth'

```

</details>

<details><summary>master-reproduction:696 — test/story-campaign47a-embodied-save.test.mjs — B2 cinder-board contract survives Continue</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ 'campaign47a:b0:recovery'
- 'campaign47a:b2:cinder'
                ^

```

</details>

<details><summary>master-reproduction:701 — test/story-campaign47a-live.test.mjs — test/story-campaign47a-live.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>master-reproduction:702 — test/swarm-again-session-recook.test.mjs — test/swarm-again-session-recook.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>master-reproduction:703 — test/swarm-opening-terrain.test.mjs — ordinary Foundry refill stock covers the ladder tiers a wave can enter</summary>

```text
Expected values to be strictly equal:

6 !== 18

```

</details>

<details><summary>master-reproduction:707 — test/swarm-opening-terrain.test.mjs — ordinary wavePlanned event installs visible physical assets, extends the court, never duplicates</summary>

```text
Unexpected string
```

</details>

<details><summary>master-reproduction:708 — test/swarm-opening-terrain.test.mjs — native clearance denial never receives a random fallback or invisible body</summary>

```text
Unexpected string
```

</details>

<details><summary>master-reproduction:709 — test/swarm-opening-terrain.test.mjs — surviving launch pocket does not spend the next room expansion allowance</summary>

```text
Unexpected string
```

</details>

<details><summary>master-reproduction:710 — test/swarm-opening-terrain.test.mjs — first-run lesson keeps its hold/release seam and its rock does not suppress expansion</summary>

```text
Unexpected string
```

</details>

<details><summary>master-reproduction:711 — test/swarm-opening-terrain.test.mjs — negative control: removing production planner wiring removes the authored experience</summary>

```text
Unexpected string
```

</details>

<details><summary>master-reproduction:713 — test/sync-entity-lod-retain.test.mjs — test/sync-entity-lod-retain.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>master-reproduction:714 — test/tactical-ai-id-reuse.test.mjs — recycled tactical AI ids do not inherit the prior actor decision or fire revalidation</summary>

```text
the replacement must not receive A's skipped-tick maneuver
+ actual - expected

+ [
+   {
+     entityId: 2,
+     kind: 'formation',
+     targetHeading: 0,
+     tick: 2
+   }
+ ]
- []

```

</details>

<details><summary>master-reproduction:718 — test/tally-three-claims.test.mjs — Ceres production source is a real claim crate; towing and receiver proximity do not sell it</summary>

```text
The input did not match the regular expression /OWNED.*4u.*cr/. Input:

'TALLY-3 · OWNED · 4 units / 140 cr Ceres Refinery · CERES-RECOVERY-03 · Ceres receiver'

```

</details>

<details><summary>master-reproduction:726 — test/tally-three-claims.test.mjs — registered production owners preserve the native claim crate through Continue and accept an explicit refinery return</summary>

```text
The expression evaluated to a falsy value:

  assert.ok(restored)

```

</details>

<details><summary>master-reproduction:728 — test/tally-three-hail-native.test.mjs — stock original Tally native hail shows effective class warning across both realms</summary>

```text
The input did not match the regular expression /4u \/ 140 cr/. Input:

'TALLY-3 · OWNED · 4 units / 120 cr'

```

</details>

<details><summary>master-reproduction:737 — test/terrain-damage-law.test.mjs — real Rapier terrain crumple is deterministic and meets every B6 clause</summary>

```text
light hostile hull lost at 50 % of cruise closing must be met

false !== true

```

</details>

<details><summary>master-reproduction:740 — test/terrain-slam.test.mjs — the Atlas flies the light case&#x27;s same absolute speed, not 0.76 of Atlas cruise</summary>

```text
Slam them into asteroids. A heavy at the same speed — same WU/s, not a fraction of its own cruise.

false !== true

```

</details>

<details><summary>master-reproduction:742 — test/terrain-slam.test.mjs — B6 terrain-is-lethal clauses computed by the scenario meet the contract</summary>

```text
A light hostile meeting rock at ≥ 50 % of cruise loses ≥ 60 % of hull and its helm; at ≥ 75 % of cruise it dies. A heavy at the same speed loses ≤ 15 % and keeps its helm. — clause "light hostile hull lost at 50 % of cruise closing" measured 0 fraction

false !== true

```

</details>

<details><summary>master-reproduction:748 — test/tether-control-raider.test.mjs — telegraph stays legible under reduced motion and reduced flash</summary>

```text
The input did not match the regular expression /Enemy Massline/. Input:

'Enemy line spool'

```

</details>

<details><summary>master-reproduction:751 — test/third-person-aim.test.mjs — test/third-person-aim.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>master-reproduction:768 — test/traffic-sector-causal-chain.test.mjs — seed 4242: the swap drops three real pickups in the gap; the jettison sprays three off the runner</summary>

```text
the piece lies in the meet gap (74.4 wu)
```

</details>

<details><summary>master-reproduction:781 — test/traits-ui-relative-scale.test.mjs — each of the six traits gets the trio’s own 2–9 band, and a shared trait stays level</summary>

```text
The expression evaluated to a falsy value:

  assert.ok(views.every((view) => view.stats.find((stat) => stat.id === 'muscle').level))

```

</details>

<details><summary>master-reproduction:784 — test/traits-ui-relative-scale.test.mjs — the rendered sheet prints the comparison caption and the strength line under the bars</summary>

```text
the Adventure trio shares a trait
```

</details>

<details><summary>master-reproduction:792 — test/triton-field-lab-dressing.test.mjs — actual released envelopes fit conservative radii and leave the west approach and watch stop open</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ 'c26a52160cb3e6bbfaab94f692fb1291e725e83e07ccb35f79ae2c3ee6c8ad9b'
- 'ee6144968f40fbbe27ad6ad438be351aa8d55d1a4dee35f315cab4c18144cc14'

```

</details>

<details><summary>master-reproduction:797 — test/used-up-field-opportunity.test.mjs — a used-up starter field gains a nearer minable field with rocks on the way</summary>

```text
seed 4242: one opportunity event

0 !== 1

```

</details>

<details><summary>master-reproduction:798 — test/used-up-field-opportunity.test.mjs — the onward seam re-materializes after sector eviction; a mined rock stays mined</summary>

```text
seed 4242: the seam places rocks
```

</details>

<details><summary>master-reproduction:840 — test/verb-02-opening-raid-already-live.test.mjs — fire spawns the raid with no offer and every raider already committed to the hauler</summary>

```text
the raid must fire
```

</details>

<details><summary>master-reproduction:841 — test/verb-02-opening-raid-already-live.test.mjs — the deadline resolves raid_over with no pass choice and leaves the cast in the world</summary>

```text
the raid must fire
```

</details>

<details><summary>master-reproduction:843 — test/vesta-activity-pocket-chain.test.mjs — the activity-pocket registry includes Vesta Forge, and the older sectors are unchanged</summary>

```text
Expected values to be strictly equal:

10 !== 8

```

</details>

<details><summary>master-reproduction:855 — test/wave-b11-physics-lab.test.mjs — Wave B11: Physics lab / Sandbox screen mounts on default route without dev flag</summary>

```text
wrap.style.setProperty is not a function
```

</details>

<details><summary>master-reproduction:856 — test/wave-b11-physics-lab.test.mjs — hidden Sandbox telemetry sleeps until shown and owns only one visible refresh timer</summary>

```text
wrap.style.setProperty is not a function
```

</details>

<details><summary>master-reproduction:861 — test/wave-f10-starter-air.test.mjs — each starter sentence matches that hull derived mass, thrust, and line load</summary>

```text
Cannot read properties of undefined (reading 'length')
```

</details>

<details><summary>master-reproduction:862 — test/wave-f10-starter-air.test.mjs — selecting a starter equips that hull</summary>

```text
Cannot read properties of null (reading 'shipId')
```

</details>

<details><summary>master-reproduction:865 — test/worker-api-bridge.test.mjs — worker save facade treats unknown shared-store status as pending and unhealthy</summary>

```text
The requested module './visualOverrides.js' does not provide an export named 'setStandInUploadRenderer'
```

</details>

<details><summary>master-reproduction:875 — test/worker-api-bridge.test.mjs — presentation registry facades guard generations and unwrap native asteroid reads and actions</summary>

```text
The requested module './visualOverrides.js' does not provide an export named 'setStandInUploadRenderer'
```

</details>

<details><summary>master-reproduction:878 — test/worker-crucible-preparation.test.mjs — ordinary Swarm, including a shared v2 opening, offers one permanent gun or a manual bare launch</summary>

```text
the arena still installs its five fixtures and twelve rim solids

263 !== 17

```

</details>

<details><summary>master-reproduction:882 — test/worker-delayed-consumer.test.mjs — delayed consumer keeps cheap worker ticking with one latest scalar row per body and ordered events</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>master-reproduction:883 — test/worker-delayed-consumer.test.mjs — continuous production heartbeats keep worker congestion as honest catch-up debt</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>master-reproduction:884 — test/worker-delayed-consumer.test.mjs — true one-shot backlog remains bounded and its pressure is reported before ACK recovery</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>master-reproduction:885 — test/worker-delayed-consumer.test.mjs — a heartbeat recovers a lost reply credit without waiting for a journal rebuild</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>master-reproduction:886 — test/worker-delayed-consumer.test.mjs — delayed reply respects reused entity lives and ancestor domain reset order</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>master-reproduction:887 — test/worker-delayed-consumer.test.mjs — a retained spawn omitted by a later full rebuild cannot resurrect after the rebuild</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>master-reproduction:888 — test/worker-delayed-consumer.test.mjs — recoverable late worker wakes retain debt and catch up through bounded yielded batches</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>master-reproduction:889 — test/worker-delayed-consumer.test.mjs — intrinsically overloaded worker carries bounded debt without growing a timer queue or claiming 60 Hz</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>master-reproduction:890 — test/worker-delayed-consumer.test.mjs — pause discards whole old debt and resume does not charge the hidden wall interval</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>master-reproduction:891 — test/worker-delayed-consumer.test.mjs — an overdue timer steps before delayed presentation heartbeats arrive</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>master-reproduction:892 — test/worker-delayed-consumer.test.mjs — a late presentation gap is observable without discarding owed simulation time</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>master-reproduction:893 — test/worker-delayed-consumer.test.mjs — an explicit pause discards hidden wall time before the clock reactivates</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>master-reproduction:894 — test/worker-delayed-consumer.test.mjs — a receipt-only heartbeat clears the incompatible diagnostic timestamp</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>master-reproduction:895 — test/worker-delayed-consumer.test.mjs — missing presentation heartbeats leave active fixed-step flight running</summary>

```text
ACTIVE_COMBAT_BEAM_CAPACITY is not defined
```

</details>

<details><summary>master-reproduction:897 — test/worker-draft-shelf.test.mjs — test/worker-draft-shelf.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>master-reproduction:898 — test/worker-lane-main-presentation-systems.test.mjs — test/worker-lane-main-presentation-systems.test.mjs</summary>

```text
test failed
```

</details>

<details><summary>master-reproduction:899 — test/worker-line-travel-view.test.mjs — worker throw producer reaches the mounted release mark and cadence, refreshes, then clears on loss/reset</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ {
+   entity: {
+     alive: true,
+     angVel: 0,
+     data: {
+       combat: {},
+       weapons: []
+     },
+     flags: {},
+     id: 2,
+     mass: 16,
+     pos: {
+       x: 0,
+       z: 140
+     },
+     radius: 12,
+     rot: 0,
+     team: 0,
+     type: 'ship',
+     vel: {
+       x: 90,
+       z: 0
+     }
+   },
+   huge: 'privateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivateprivatepriv'... 60000 more characters,
+   native: undefined
+ }
- undefined

```

</details>

<details><summary>master-reproduction:900 — test/worker-line-travel-view.test.mjs — worker self-sling and ability producers reach their existing main HUD surfaces</summary>

```text
Expected values to be strictly equal:

false !== true

```

</details>

<details><summary>master-reproduction:903 — test/worker-paused-save-completion.test.mjs — a failed paused save drain reports once without retrying still-pending durable data</summary>

```text
postErrorToMain is not defined
```

</details>

<details><summary>master-reproduction:914 — test/x02-raid-wing-live-fire-4242.test.mjs — X-02 v4: the wing fires, hits only the player, opens no law case, and exits on its own terms</summary>

```text
the wing fired at least one live shot
```

</details>

<details><summary>candidate-repaired:7 — test/claim-specializations.test.mjs — specializations are behaviorally distinct: refinery converts, relay sells, bastion defends</summary>

```text
relay sold through a convoy
```

</details>

<details><summary>candidate-repaired:14 — test/claim-specializations.test.mjs — relay dispatches deterministic convoys and only realizes real market prices</summary>

```text
one convoy cycle completed

0 !== 1

```

</details>

<details><summary>candidate-repaired:22 — test/claim-specializations.test.mjs — legacy abstract outposts migrate through the F6 path exactly once with no duplicate production</summary>

```text
legacy outpost builds

false !== true

```

</details>

<details><summary>candidate-repaired:27 — test/claim-specializations.test.mjs — local-map ownership markers make all three jobs distinct and actionable</summary>

```text
The input did not match the regular expression /48\/240u ore/i. Input:

'48/240 units ore · 12/120 units ready · 0.5 ore/s'

```

</details>

<details><summary>candidate-repaired:53 — test/culture-portraits.test.mjs — every new face sits at its canon station, even where several share one bar</summary>

```text
station_depot3 must seat cantor_lise — it is the station their canon ties them to
```

</details>

<details><summary>candidate-repaired:66 — test/hud-flight-attention.test.mjs — receipt placement handles visible and hidden captions with external flight captions</summary>

```text
publishSwarmReceiptTop is not defined
```

</details>

<details><summary>candidate-repaired:86 — test/hud-flight-attention.test.mjs — the law paragraph retires during the opening while live incidents still surface</summary>

```text
a live authority incident outranks the quiet window

false !== true

```

</details>

<details><summary>candidate-repaired:100 — test/inst-05-resting-flight-sheet.test.mjs — INST-05 the EMP jitter rides the glitch class, never the resting #hud</summary>

```text
the jitter keyframes must be carried by #hud.sf-hud--glitch
```

</details>

<details><summary>candidate-repaired:130 — test/maintenance-deck-surface.test.mjs — maintenance decks share their compressed grate texture without altering light or glass materials</summary>

```text
The "string" argument must be of type string. Received type undefined (undefined)
```

</details>

<details><summary>candidate-repaired:133 — test/modular-hull-texture-repair.test.mjs — an external already-finalized input with different bytes remains a publication candidate</summary>

```text
Expected values to be strictly equal:

1 !== 0

```

</details>

<details><summary>candidate-repaired:135 — test/ore-container-surface.test.mjs — ore container gives its mapped surfaces UVs and keeps its five packed primitives</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ {
+   index: 1
+ }
- undefined

```

</details>

<details><summary>candidate-repaired:165 — test/pq-193-06-corsair-body.test.mjs — corsair raiders publish a distinct packaged body, not the pirate Rig</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ 'wholeships/swarm_jackal.glb'
- 'wholeships/ashline_rig.glb'
              ^

```

</details>

<details><summary>candidate-repaired:187 — test/station-field-hardware.test.mjs — docked station stands on the Field Hardware berth stage, not a word list on black</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ undefined
- 'berth'

```

</details>

<details><summary>candidate-repaired:220 — test/triton-field-lab-dressing.test.mjs — actual released envelopes fit conservative radii and leave the west approach and watch stop open</summary>

```text
Expected values to be strictly equal:
+ actual - expected

+ 'c26a52160cb3e6bbfaab94f692fb1291e725e83e07ccb35f79ae2c3ee6c8ad9b'
- 'ee6144968f40fbbe27ad6ad438be351aa8d55d1a4dee35f315cab4c18144cc14'

```

</details>
