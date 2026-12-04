# T4 Round 12 covered-reply comparison

Lane 2 result for the existing covered-compatibility playback pair.

## What a player now gets

The covered-reply candidate is **not a production-enablement win** on the pinned native T4 Round 12 route. It did defer work for a fresh picture (`deferredForPicture: 1` versus baseline `0`), but coverage was effectively negligible: one reply over the 600-tick fight. The candidate submitted fewer frames per second and had wider p95 and p99 frame gaps. Sample-to-submit and packet age increased at p50 and p95, while the measured p99 values decreased. World pace was higher and only one reply qualified for deferral.

The deterministic output was exact: both arms applied all **161/161** tape commands, reached relative tick 600, and produced the same comparison hash `7bce5a54d500727385754299490a432b468fadc589cf9133aad677f52bc723e7`, same 412 live entities, same 13 live enemy ships, same RNG/weapon draws, and unchanged observed asset revisions (294 common, 0 changed, 0 arm-only).

## What was checked and what it showed

Checkout: `6da7e81af4e572b177bc3f2975ad99667215e4c9` (`master` after PR #1147).

Command:

```sh
node scripts/fleet/game-lock.mjs run -- node scripts/probe-adaptive-combat-pace.mjs --hardware --transfer --delivery-trace --covered-reply-comparison --tape=design/program/vm-fixtures/reference-round12-seed73311-600.json --out=.devshots/vm-lanes/t4-r12-covered-current
```

with `SF_CHROMIUM=C:\devin\chrome\chrome-win64\chrome.exe` because Playwright's own Chromium executable is absent on this VM.

Tape SHA-256: `9ea600db108fc3c3a24612d9d8f2d6751a98fe594a0cebeae1cf27a73c6d455b`. Fixed viewport 1280×720, transfer transport, native `ANGLE (NVIDIA, NVIDIA Tesla T4, Direct3D11)`, unchanged input/settings/population/art.

Raw evidence preserved at `C:\Users\Administrator\repos\SpaceFace\.devshots\vm-lanes\t4-r12-covered-current\report.json`, with `baseline.png` and `candidate.png` beside it.

### Required parity and coverage checks

| Check | Baseline | Candidate | Verdict |
|---|---:|---:|---|
| applied tape commands | 161/161 | 161/161 | exact |
| comparison hash | `7bce5a54…` | `7bce5a54…` | exact |
| live entities / enemy ships | 412 / 13 | 412 / 13 | exact |
| unpublished steps | 0 | 0 | exact |
| arm errors | 0 | 0 | exact |
| asset revision changes | — | 0 | exact |
| `deferredForPicture` | 0 | 1 | nonzero, but very low |
| `deferredToFrame` | 405 | 333 | lower queue pressure |
| `fallbackDrains` | 0 | 0 | exact |

### Cadence and latency

Packet age is measured from the worker packet timestamp to the presented world submission. `sample→submit` is the sampled-transfer read to presented submission portion of that total.

| Arm | Submissions/s | Gap p95 ms | Gap p99 ms | gaps ≥50 ms | world pace | sample→submit p50/p95 ms | total packet age p50/p95 ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| baseline | 12.44 | 160.5 | 365.8 | 126 | 0.707 | 67.2 / 238.7 | 196.3 / 609.7 |
| candidate | 11.11 | 181.2 | 609.9 | 107 | 0.777 | 87.4 / 486.3 | 210.9 / 619.2 |

Additional delivery tails:

| Arm | send→receipt p95 ms | receipt→sample p95 ms | sample→submit p99 ms | total packet age p99/max ms |
|---|---:|---:|---:|---:|
| baseline | 298.0 | 22.7 | 1333.8 | 1609.5 / 1609.5 |
| candidate | 287.4 | 34.1 | 972.4 | 1135.3 / 1135.3 |

Workers exceeded the step budget in most samples in both arms. Baseline complete-step p50/p95/p99 was 14.6/29.8/72.4 ms with 584 over-budget steps; candidate was 15.8/27.4/49.5 ms with 595 over-budget steps. The candidate improved the p99 worker step and sampled packet age while widening the p95 and p99 gaps between displayed submissions.

## Governing barrier

Coverage is low because the candidate only defers a reply when a fresh independent picture already covers that reply's `stateTick` and every row/event in the reply is inside the narrow compatibility subset. On this crowded Round 12 route, almost every reply is at the current authority frontier rather than already covered by a newer fresh picture; anything else — lifecycle rows, aux rows, spawn/vital/domain changes, non-transform journal rows, non-whitelisted events, stale pose data, held plates, or admission/lifecycle mismatch — forces inline playback. The measured result is one deferred reply in the full fight. The first governing barrier is therefore **picture coverage freshness (`stateTick <= picture.coverageTick`) in a continuously advancing crowded fight**, with the strict row/event compatibility subset behind it.

## What is still wrong or unverified

- No production-enablement PR is justified: coverage was one reply, submissions/s fell 10.7%, frame-gap p95/p99 worsened, and median and p95 packet age increased. Sampled p99 packet age decreased.
- The candidate did reduce `deferredToFrame` queue pressure and improved worker-step p99, so the idea is not disproven as architecture; this exact existing candidate just does not win on the tested route.
- The probe records only 85 baseline and 71 candidate presented delivery samples, not a row for every one of the 161 tape commands. Command application itself is exact at 161/161 in both proofs.
- This pair does not measure physical display latency or real human input-to-photon response; packet age at world submission is the captured latency proxy.
