# Simulation dormancy — acceptance and baseline failures

**The requested acceptance is not fully green.** The first complete existing-test run reported 891 passed and 44 failed out of 935 tests. Six failures exposed an introduced optional-save defect, now corrected and verified. One failure came from absent tracked assets and passes after exact-byte fixture restoration. The remaining **37 failures across 14 files reproduce on exact master source** and were left unchanged.

Master: `7e6ff3e57efc596f02a633e0ce0fc6079825c501`. Final runtime: `a59877f2059b82d01e5be6c9914d897f8a919c5a`. Source tree: `2179b678679eda9da7c76ba84f94ac99388c8e23`.

## Required gates

| Command or gate | Result |
|---|---|
| `npm ci` | Exit 0; 648 packages installed. Dependency manifests and lockfile unchanged. |
| `npm run check:sim` on master and corrected branch | Exit 0 on both; 20 repeats, reload at tick 600; identical SHA-256 below. |
| `npm run check:sim:long` | Exit 0; 36,120 ticks. |
| `node scripts/check-swarm-causality.mjs --waves=3 --seconds=30` | Exit 0; all three causality scenarios pass. |
| `npm run check:src-imports` | Exit 0; 3,737 modules and 14,971 relative specifiers resolve. |
| `npm run check:src-syntax` | Exit 0; 3,737 modules parse. |
| `node --test --test-concurrency=1 test/pro-dormancy-*.test.mjs` | Exit 0; 68 passed, zero failed across 13 files. |
| All 130 existing matching test files | Initial exit 1; 935 tests, 891 passed, 44 failed; disposition above. |
| Corrected `bounded-autosave` plus ambush tests | Exit 0; 41/41 (25 existing plus 16 ambush). |
| NPC identity after fixture restoration | Exit 0; 7/7 on master and 7/7 on branch. |

Standard replay SHA-256: `1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b`.

Long replay SHA-256: `29e32f9b245ec24a3886437785b2134c0eb7b08059530aa05721d4d5fac5812e`.

`test/47a.telemetry.save-v27.expected.json` is byte-unchanged, including the hash and every `phase0ObservedTraceCounts` value.

All simulation commands used the repository game lock. The new suite, long replay, causality, imports and syntax were rerun after the final save correction. Standard replay also passed on those exact corrected bytes before publication. The full 935-test run preceded that correction; the affected tests were rerun, while the fourteen known baseline-failing files were not rerun on the corrected branch. No aggregate all-pass rerun is claimed.

## Optional save correction

The new optional ambush slot originally left `ambushSignatures: undefined` in the raw canonical object and capture plan; JSON omitted it. Six existing bounded-autosave assertions caught the mismatch. Master passed all 25 tests in that file.

The correction omits the absent slot consistently and retains populated snapshots. If incremental player capture spans ticks, only this optional row is refreshed at the final coherent read boundary. Other reader functions and insertion order are preserved, and the owner is not serialized eagerly or twice. Five added tests cover absent, empty and populated owners plus both presence transitions during a real 513-record player capture. An independent review found no blocker; all 41 focused tests pass.

## Existing failure comparison

The source-only Node load hook substituted exact master blobs for imported `src` modules without profiler probes or other transforms. Existing tests remained byte-identical. Filesystem source reads were checked separately: the worker, performance probe and scenario bytes are unchanged, and six save source-pattern assertions pass against both master and the correction.

| Test file | Initial branch pass/fail | Master pass/fail | Disposition |
|---|---:|---:|---|
| `test/anvil-orchard-activity-partition-handoff.test.mjs` | 0/5 | 0/5 | Same failures on master; left unchanged |
| `test/arena-faction-activity.test.mjs` | 2/12 | 2/12 | Same failures on master; left unchanged |
| `test/bounded-autosave.test.mjs` | 19/6 | 25/0 | Corrected branch 25/0 |
| `test/ceres-activity-ambush-director.test.mjs` | 6/1 | 6/1 | Same failures on master; left unchanged |
| `test/ceres-activity-runtime-lifecycle.test.mjs` | 29/1 | 29/1 | Same failures on master; left unchanged |
| `test/ceres-activity-traffic-cast.test.mjs` | 13/4 | 13/4 | Same failures on master; left unchanged |
| `test/npc-activity-identity.test.mjs` | 6/1 | 7/0 | Branch after fixture restore 7/0 |
| `test/orchard-dormant-frame-continue.test.mjs` | 8/2 | 8/2 | Same failures on master; left unchanged |
| `test/pb-cont-c-save-continuity.test.mjs` | 7/1 | 7/1 | Same failures on master; left unchanged |
| `test/pq146-save-roundtrip.test.mjs` | 1/5 | 1/5 | Same failures on master; left unchanged |
| `test/sedna-activity-pocket-chain.test.mjs` | 4/1 | 4/1 | Same failures on master; left unchanged |
| `test/sker-activity-pocket-chain.test.mjs` | 4/1 | 4/1 | Same failures on master; left unchanged |
| `test/story-campaign47a-embodied-save.test.mjs` | 4/1 | 4/1 | Same failures on master; left unchanged |
| `test/sweep-window-recovery-save.test.mjs` | 0/1 | 0/1 | Same failures on master; left unchanged |
| `test/vesta-activity-pocket-chain.test.mjs` | 4/1 | 4/1 | Same failures on master; left unchanged |
| `test/worker-paused-save-completion.test.mjs` | 9/1 | 9/1 | Same failures on master; left unchanged |

### Matching failure output

Names and concise output excerpts follow. The structured report retains exact comparison messages and values.

#### test/anvil-orchard-activity-partition-handoff.test.mjs

- **fixed-to-dynamic handoff wakes warmed parked activity partitions** — `Expected values to be strictly equal: 0 !== 4`

- **fixed-to-dynamic handoff wakes warmed flying activity partitions** — `Expected values to be strictly equal: 0 !== 4`

- **handoff refuses readonly partition storage before native retirement** — `Expected values to be strictly equal: 0 !== 4`

- **handoff refuses accessor partition storage before native retirement** — `Expected values to be strictly equal: 0 !== 4`

- **partition change after preparation refuses commit without overwriting the new value** — `Expected values to be strictly equal: 0 !== 4`

#### test/arena-faction-activity.test.mjs

- **real run transitions resume Adventure field clocks and preserve pending casts in Survival** — `The expression evaluated to a falsy value: assert.ok(f.state.entityList.some((e) => e.data?.censorFrigate === true))`

- **Survival retains equipped head_index work and revokes a dead target** — `Expected values to be strictly equal: 0 !== 1`

- **Survival retains equipped head_override work and revokes a dead target** — `Expected values to be strictly equal: 0 !== 1`

- **Survival retains equipped head_weld work and revokes a dead target** — `Expected values to be strictly equal: 0 !== 1`

- **Survival retains equipped head_spore work and revokes a dead target** — `Expected values to be strictly equal: 0 !== 1`

- **an existing weld rides its joint and releases a recycled occupant without an equipped head** — `Expected values to be strictly equal: 200 !== 330`

- **Survival retains censor pulses, page-drone motion, and orphaned redaction healing** — `Expected values to be strictly equal: + actual - expected + undefined - true`

- **Survival heals a disappeared lien even on an otherwise untagged host** — `Expected values to be strictly equal: 29 !== 24`

- **Survival retains bodyless mark, invoice, lead and drop deadlines** — `Expected values to be strictly equal: + actual - expected + undefined - true`

- **Survival still retires expired field casts and orphaned raiders with no book rows** — `The expression evaluated to a falsy value: assert.ok(!f.state.entities.has(cast.id) || cast.alive === false)`

- **Survival retains actual reefs, orphan-cache cleanup, and quiet notice decay** — `Expected values to be strictly equal: + actual - expected + undefined - true`

- **Survival retains either machine contract and bodyless permit expiry** — `Expected values to be strictly equal: undefined !== 2`

#### test/ceres-activity-ambush-director.test.mjs

- **only the exact generic Ceres ambush row is suppressed and non-Ceres planning remains identical** — `non-Ceres planner output and ordering are untouched + actual - expected ... Skipped lines [ { bark: undefined, deck: 'civilian', defers: 0, ... }, + { + bark: undefined, + deck: 'civilian', + defers: 0, + delay: 126.9928165152669, + dueAt: 126.9928165152669, + dustLane: true, + encounterId: 'dust:enc_sector_tethys_junction_0_lived_planetary_mass_distress_patrol_lawman_none_0', + engagementTrigger: 'hailed', + factionId: 'faction_free', + levelBand: [ + 2, + 5 + ], + motive: 'lane_courtesy', + predation: null, + script: 'whisper', + sectorId: 'sector_tethys_junction', + shapeId: 'lived_planetary_mass_distress_patrol_lawman_none', + ships: [], + squadId: 'dust:enc_sector_tethys_junction_0_live [excerpt truncated]`

#### test/ceres-activity-runtime-lifecycle.test.mjs

- **the five admitted Ceres target tuples bind once and drive without a steady entity scan** — `(owner.state.entityList || [(...((intermediate value) || []))]).filter is not a function`

#### test/ceres-activity-traffic-cast.test.mjs

- **fresh Ceres entry replaces random ambient traffic with the exact stable 7+1 authored cast** — `ceres_refinery_hauler uses its pocket-anchor pose + actual - expected { x: -13336, + z: 8870 - z: 8794 }`

- **fresh Ceres bodies use the constructor graph while repeated entry retains full repair** — `Expected values to be strictly deep-equal: + actual - expected { state: 0, + traffic: 1 - traffic: 0 }`

- **active records without bodies and terminal tombstones suppress exact slots without fallback** — `Expected values to be strictly deep-equal: + actual - expected { state: 0, + traffic: 1 - traffic: 0 }`

- **destroying the stable Cinder service slot leaves the hook empty and emits no freight loss** — `Expected values to be strictly deep-equal: + actual - expected { state: 0, + traffic: 1 - traffic: 0 }`

#### test/orchard-dormant-frame-continue.test.mjs

- **ordinary never-native Orchard frame survives ordinary snapshot Continue from raw authoring** — `Expected values to be strictly equal: false !== true`

- **late dormant source mutation rolls normalized mirrors back atomically** — `The expression evaluated to a falsy value: assert.ok(mutations > 0)`

#### test/pb-cont-c-save-continuity.test.mjs

- **a pre-v11 save loads with preserved resources and truthful empty feature defaults** — `Expected values to be strictly deep-equal: + actual - expected { byId: {}, + lanternWard: null }`

#### test/pq146-save-roundtrip.test.mjs

- **a save between release and impact preserves root identity (full-hull nonmaterial wingman)** — `the native wingman collision deals actual damage`

- **a save between release and impact preserves root identity (wounded lethal wingman)** — `the native wingman collision deals actual damage`

- **a save after the first payoff keeps the amendment window: an actually wounded wingman amends the saved incident and a replay pays nothing** — `the struck pursuer is still a loose projectile at the save boundary`

- **uninterrupted and post-payoff Continue retain the same native causal outcome (full-hull)** — `the native wingman collision deals actual damage`

- **uninterrupted and post-payoff Continue retain the same native causal outcome (wounded)** — `the native wingman collision deals actual damage`

#### test/sedna-activity-pocket-chain.test.mjs

- **the activity-pocket registry includes Sedna Dark, and the older sectors are unchanged** — `Expected values to be strictly equal: 10 !== 8`

#### test/sker-activity-pocket-chain.test.mjs

- **the activity-pocket registry includes Sker Haven, and the older sectors are unchanged** — `Expected values to be strictly equal: 10 !== 8`

#### test/story-campaign47a-embodied-save.test.mjs

- **B2 cinder-board contract survives Continue** — `Expected values to be strictly equal: + actual - expected + 'campaign47a:b0:recovery' - 'campaign47a:b2:cinder' ^`

#### test/sweep-window-recovery-save.test.mjs

- **native Eris catch-up keeps beam danger and Save receipts honest** — `Expected values to be strictly equal: 0 !== 1`

#### test/vesta-activity-pocket-chain.test.mjs

- **the activity-pocket registry includes Vesta Forge, and the older sectors are unchanged** — `Expected values to be strictly equal: 10 !== 8`

#### test/worker-paused-save-completion.test.mjs

- **a failed paused save drain reports once without retrying still-pending durable data** — `postErrorToMain is not defined`

## Fixture and supplementary checks

The initial import check found three tracked files absent from the sparse checkout. Restoring their exact committed bytes made the required import check pass. The NPC identity test needed fifteen tracked manifests, hull assets and package metadata files; restoring exact HEAD bytes made all seven identity tests pass on both revisions. There was no source or test change for either environment repair. The structured report records the fixture hashes.

Two additional checks outside the requested filename selection also found baseline issues: `field-regrowth-heartbeat.test.mjs` expects a second regrown batch but receives one with master source; a generated save-schema row for `settings.accessibility.slowMotionInHeavyFights` is stale. Both were left unchanged.

Caught WebGL fallback diagnostics in `save-cold-card-default-facade.test.mjs` are not failures; all six tests in that file passed.

## Reproduction and evidence

The [structured acceptance report](SIM_DORMANCY_ACCEPTANCE.json) contains the exact 130-file selection, final 13-file new suite, per-file comparisons, failure messages, source/fixture hashes and log fingerprints. Existing test selection used tracked master test/spec filenames containing `activity`, `scheduler`, `save` or `dormant`; two matching fixture helpers are not test files. Each selected test was run with Node test isolation and concurrency one.

For performance evidence, see [the matched work report](SIM_WORK_COUNTERS_AFTER.md). Raw elapsed durations from this shared CPU VM are not performance evidence. The 40% busy-sector work target remains unmet, and real arrival frame pacing is unverified; the PR remains a draft.
