# H5 deterministic work and equivalence

The fresh owner selection identified **physics, tacticalAI and fields**. The [selection report](SIM_HOTPATH_H5_RANKING.md) contains the required ten alternating CPU runs per arm. This note records deterministic operation counts and exact state proofs for the first two owners. The fields entry will follow its separate change and proof.

These counts show removed arithmetic on the normal game route. They are not CPU or allocation measurements; the timing fields generated incidentally by the benchmark are excluded from this evidence. Final throughput, allocation and tail claims require H7's separate measurement passes.

## Workload and source boundary

Both fresh Node processes ran the ordinary headless Swarm round 20 benchmark with seed **73311**, **3,600 measured ticks** and `--warm=0`. The existing start-at-round route and pilot behavior were unchanged. The candidate runtime was pinned to tree `770fef2a66e70d684309ebef986ee332828f0ed0`; tactical AI was already published at `cce601665066a39f2c91c3287517d7d85aa1bc95`.

The reference process restored **both** the pre-H5 physics/grid-storage modules and the pre-H5 tactical-AI pack module from exact frozen fixtures at `b0c6513cd027832813975ad14e2837ccce1be6de`. The candidate used the pinned versions of all three. The two owners' focused tests separately establish each change's equivalence; the combined normal-route observation reuses one pair of game runs to count both changes. No simulation source on disk was rewritten for observation.

The Node load hooks count only arithmetic sites in the physics membership checksum and tactical-AI hazard selection. The physics hook enables at the start of the measured benchmark loop and disables immediately after its last iteration; the AI observer reads the same flag. Neither hook is loaded in CPU or allocation passes. The [JSON companion](SIM_HOTPATH_H5_WORK.json) retains raw counts, module hashes, the exact session-only AI observer/preload source text and hashes, hook order, environment, and raw-artifact hashes.

## Physics: reuse the geometry part of the membership checksum

| Normal-route work over 3,600 ticks | Before | After |
|---|---:|---:|
| Membership checksum calls | 7,151 | 7,151 |
| Body records visited | 754,044 | 754,044 |
| Geometry `Math.imul` operations | 3,769,415 | 64,995 |
| Live entity-ID `Math.imul` operations | 753,883 | 753,883 |
| Ordered roster-fold `Math.imul` operations | 754,044 | 754,044 |

The change removes **98.2757%** of the geometry multiplications in this route. The shared span stores a lazy integer token for its four cell bounds and quantized radius. Changed bounds invalidate the token; `(r * 1024) | 0` is checked when the token is read. The entity ID and ordered roster fold remain live, so replacing an entity or changing roster order still changes the same checksum.

Admission is checked once per checksum call against the canonical `SpatialHash._geometrySpan` and `SpatialGridStorage.spanFor` implementation. There is no per-body admission-map lookup. This relies on the engine contract that these private provider identities remain stable during a checksum. Foreign/custom providers retain the original arithmetic path. Numeric cache hits avoid loading the four bounds; ordinary position accessor reads remain in their prior positions. Nonnumeric coordinates or radius retain the original conversion and assignment order, including partially written spans when a conversion throws. Cache data stays in transient spatial storage and does not change the saved format.

`test/pro-hotpath-physics.test.mjs` passed **6/6** tests. It deep-compares every owned-state, ordered-query and event frame over **3,600 ticks per backend** for both custom and Rapier physics against the frozen original modules. The other checks cover changing ordered rosters, same-cell movement, quantized-radius boundaries, ID replacement, different publication phases, storage replacement, custom cell sizes, signed zero, nonfinite inputs, side-effecting accessors, throwing conversions, and foreign/proxy span providers.

## Tactical AI: reuse distances from rounded retained hazard slots

| Normal-route work over 3,600 ticks | Before | After |
|---|---:|---:|
| Hazard refreshes | 7,006 | 7,006 |
| Candidate-gap square roots | 230,537 | 230,537 |
| Retained-slot gap square roots | 1,395,912 | 117,957 |
| Total gap square roots | 1,626,449 | 348,494 |

Retained-slot square roots fall **91.5498%**; total gap square roots fall **78.5733%**. The candidate eligibility work and refresh cadence are unchanged. Cached retained distances are derived from the existing rounded Float32 slots, preserving replacement order and the selected hazard set.

`test/pro-hotpath-tactical-ai.test.mjs` passed its **3,600-tick** deep-equality test for pack-owned state and ordered effects, with identical query cadence. All eight explicit witness categories occurred: all retained gaps are NaN; first-maximum ties; Float32 rounding changes a retained gap; negative/zero gaps; nonfinite values; observer movement between candidates; observer movement at every candidate; and a nested refresh of a different record on the same brain.

## Deterministic results and H6 gates

The combined Swarm20 pair had identical semantic outcome groups and fingerprint **`76464842`**. Both runs finished in active round 20, with **1,011 spawned / 895 deaths**, **383 mean / 448 maximum entities**, and **14 mean / 17 maximum ships**. The report preserves the full impact, activity, AI, domain-mutation, field, census, run and native-physics summaries, not only the fingerprint.

The pinned physics tree also passed `npm run check:sim` with exit 0 and SHA256 **`1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b`**, equal to master. The requested default `node scripts/bench-sim-fight.mjs` passed with **`32f7f5dc`**, **900 spawned / 859 deaths**, and all compared deterministic groups unchanged. These are per-change H6 gates; the full acceptance suite and final performance targets are reported in H7.

## Reproduction

Run the focused physics and tactical-AI tests through the game lock. `test/helpers/hotpathPhysicsWork.mjs` performs the ordinary Swarm20 reference/candidate operation-count pair. To reproduce the combined AI observation, load the preserved conditional AI reference preload and observer after the runtime source pin, set `SF_HOTPATH_AI_USE_PHYSICS_WORK=1`, and use the same measured-window flag. The JSON stores their exact source bytes, original fixture hash and environment. Its absolute session paths identify the captured evidence; equivalent fixture paths can be used in a fresh checkout.

## Fields

Pending the separately verified third-owner change. No fields improvement is asserted here yet.
