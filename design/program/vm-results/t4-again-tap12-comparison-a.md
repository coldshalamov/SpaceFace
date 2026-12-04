# T4 Again Tap reuse comparison: `fc16e0f1` versus `12ea5724`

## What a player now gets

The `12ea5724` candidate improves this matched ordinary Windows/T4 Again sample, but it still does **not** reuse the prior Tap preparation. Both slurry-tank pads publish before the first visible frame and complete native attached draws. The remaining strict-proof decline is now concrete: one diagnostic run fails only on `program` object identity while the strict input key matches; a second fails in the strict input key's `materials` field because texture versions increment under the same material object/version.

Because neither Tap emitted `reused-native-preparation`, I did **not** proceed to the ordinary ten-Again latency run.

## New matched ordinary pair

Route: ordinary 720p native Chrome, ANGLE D3D11 on the Tesla T4, one game lock, one Again cycle:

```sh
node scripts/fleet/game-lock.mjs run -- node scripts/probe-player-build.mjs --route-only --swarm-again-only --again-cycles=1 --chromium-hardware --again-pad-trace --label=<label>
```

| arm | source | click to submitted thrust | click to reveal | click to first playable frame | console/page/request errors |
|---|---:|---:|---:|---:|---:|
| baseline | `fc16e0f10f27300e748626d5cb2f3dca4b9d8827` | 3861.290 ms | 3719.440 ms | 3030.465 ms | 0 / 0 / 0 |
| candidate | `12ea5724f9ae3b2c7acb21d6b1fa7c4b09ea2c21` | 3567.170 ms | 3480.810 ms | 2899.940 ms | 0 / 0 / 0 |

This is one matched pair, so the 294 ms improvement is a useful signal but not a distribution claim.

## Per-Tap publication and draw receipts

| arm | Tap | reuse receipt | detached renderer preparation | publication after click | publication before first playable frame | attached native draw |
|---|---|---|---:|---:|---:|---|
| baseline | west | no | 1228 ms | 2270.900 ms | 759.565 ms | ok, 9/9 leaves, `nativeDrawObserved` |
| baseline | east | no | 1228 ms | 2271.035 ms | 759.430 ms | ok, 9/9 leaves, `nativeDrawObserved` |
| candidate | west | no | 211 ms | 1092.010 ms | 1807.930 ms | ok, 9/9 leaves, `nativeDrawObserved` |
| candidate | east | no | 619 ms | 1539.760 ms | 1360.180 ms | ok, 9/9 leaves, `nativeDrawObserved` |

The candidate's lower detached renderer preparation does **not** count as reuse: there is no `reused-native-preparation` pad phase in either candidate Tap trace.

## Exact decline evidence

The production pair was run without diagnostic source edits. I then added temporary local diagnostics to the candidate only and ran two more matched candidate traces; those diagnostics are not part of the measured production pair and are not proposed as source changes.

Both diagnostic runs had `requiredOpening: true`, matching sector/cooked id `sector_helios_prime`, same target/GL/scene/record/settings, no released or evicted proof record, valid collection, and 9 current vs 9 proof leaves for each Tap.

First diagnostic candidate run:

- both Taps: first mismatch at leaf 0;
- geometry same, material same, strict `input` same;
- `programSame: false`;
- therefore the strict key itself was stable in that run, but the proof's additional exact program-object identity guard declined.

Second diagnostic candidate run:

- both Taps: first mismatch at leaf 6;
- geometry same, material same, program same;
- `inputSame: false` in the `materials` field;
- material object identity and version were unchanged (`010ce569-55fd-4b3a-a69e-83c5cbaffe1f`, version 5);
- the divergent material texture-version entries included `00ce67a7-40fc-464c-9aa0-3b57a3e4e8bc:2` vs `:1`, `fa32b5c1-8b43-40c9-89b7-1f93258c1af0:2` vs `:1`, and `0f973e74-fda5-4c54-b72c-47ec64058bce:2` vs `:1`.

Thus the candidate fixes the earlier `requiredOpening` blocker, but reuse is still not active. The remaining decline is not a cache lifetime, target, record, scene, settings, release, or eviction mismatch. It is exact texture-version mutation and, in another run, exact program-object identity despite a stable strict input key.

## First visible frame / active wave inspection

The baseline and candidate controlled frames both show the same Round 1 active scene: hull and HUD visible, doors open, ten enemies remaining, the ordinary latch prompt present, and incoming Wasps visible on the minimap. I did not observe a missing actor or surface in either controlled frame.

![Baseline Again controlled frame](https://app.devin.ai/attachments/9664b7ee-8e96-4156-92e2-e06d8682bb05/04c-again-controlled.png#w=1280&h=720)

![Candidate Again controlled frame](https://app.devin.ai/attachments/dbc4b3a8-b6b2-4d76-8258-6113ebbd8e41/04c-again-controlled.png#w=1280&h=720)

## Prior paired result, kept separate

The already reported `369790276ae` versus `fc16e0f10f2` pair is context only, not a new claim from this run. In that pair neither Tap reused preparation; the decline included `requiredOpening: false` and a strict input mismatch. The new result above supersedes only the `requiredOpening` part: `12ea5724` reaches `requiredOpening: true`, but still declines reuse for the exact proof reasons listed here.

## Raw evidence

[Raw matched reports, diagnostic reports, controlled frames, and smoke traces](https://app.devin.ai/attachments/8508738b-a26b-4903-8aae-705df60566bb/t4-again-tap12-comparison.zip)

Relevant files inside the archive:

- `t4-again-tap12-base/report.json`
- `t4-again-tap12-cand/report.json`
- `t4-again-tap12-cand-diag/report.json`
- `t4-again-tap12-cand-diag2/report.json`
- `*/04c-again-controlled.png`
