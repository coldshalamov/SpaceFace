# H5 owner selection after H3/H4

Master runtime: `7e6ff3e57efc596f02a633e0ce0fc6079825c501`. Candidate runtime: `b0c6513cd027832813975ad14e2837ccce1be6de`. Node: `v24.22.3`.

Each workload uses ten alternating master/branch CPU runs in one serial session. Owner ranking uses the median of ten elapsed owner-cost means. Whole-step throughput uses process CPU means. Collection probes and forced-GC allocation passes are absent. No standalone timing sample is used to choose an owner.

## swarm20

Measured ticks per run: 3600. Selected owners: **physics, tacticalAI, fields**. Fingerprint: `76464842`.

| Arm | Median process CPU ms/tick | IQR process CPU ms/tick |
|---|---:|---:|
| master | 12.333090 | 0.366803 |
| branch | 12.819629 | 0.255626 |

Paired branch-minus-master process CPU difference: median 0.698240 ms/tick, IQR 0.563703 ms/tick; median relative difference 5.776473%, IQR 4.694871%. The branch uses more CPU in 8 of ten adjacent pairs. These paired differences are a diagnostic alongside the arm medians, not a separate acceptance metric.

| Pair | Master CPU ms/tick | Branch CPU ms/tick | Branch minus master ms/tick | Difference % |
|---|---:|---:|---:|---:|
| 1 | 12.200981 | 12.854179 | 0.653198 | 5.353654 |
| 2 | 12.456846 | 12.819412 | 0.362567 | 2.910582 |
| 3 | 12.840028 | 12.714116 | -0.125912 | -0.980620 |
| 4 | 12.582398 | 12.817783 | 0.235385 | 1.870748 |
| 5 | 12.191501 | 13.175619 | 0.984119 | 8.072169 |
| 6 | 12.053618 | 12.819845 | 0.766227 | 6.356821 |
| 7 | 12.495502 | 14.665040 | 2.169538 | 17.362550 |
| 8 | 12.209334 | 13.061769 | 0.852435 | 6.981830 |
| 9 | 13.444663 | 12.416743 | -1.027921 | -7.645566 |
| 10 | 11.989785 | 12.733067 | 0.743282 | 6.199291 |

### Candidate owner ranking

| System | Invocations | Median elapsed ms/tick | IQR elapsed ms/tick |
|---|---:|---:|---:|
| physics | 3600 | 3.488839 | 0.137450 |
| tacticalAI | 3600 | 2.715802 | 0.116467 |
| fields | 3600 | 0.747674 | 0.029311 |
| weapons | 3600 | 0.426062 | 0.016950 |
| flight | 3600 | 0.425161 | 0.016251 |
| core | 7200 | 0.320348 | 0.013269 |
| tetherGameplay | 3600 | 0.191360 | 0.010258 |
| stuntGrammar | 3600 | 0.166287 | 0.009908 |
| swarmArena | 3600 | 0.160551 | 0.004431 |
| actions | 3600 | 0.137472 | 0.010633 |
| plants | 3600 | 0.108972 | 0.006990 |
| lineHeads | 3600 | 0.090757 | 0.007102 |
| survivalArena | 3600 | 0.084357 | 0.003027 |
| swarmElites | 3600 | 0.082566 | 0.006099 |
| input | 3600 | 0.078261 | 0.004500 |

## Reproduction

```sh
node scripts/fleet/game-lock.mjs run -- node scripts/profile-sim-hotpath.mjs --baseline-ref=7e6ff3e57efc596f02a633e0ce0fc6079825c501 --candidate-ref=b0c6513cd027832813975ad14e2837ccce1be6de --scenarios=swarm20 --pass=cpu --runs=10 --outdir=<output-dir>
node scripts/report-sim-hotpath-rank.mjs --manifest=<output-dir>/manifest-cpu.json --out=docs/SIM_HOTPATH_H5_RANKING.md
```
