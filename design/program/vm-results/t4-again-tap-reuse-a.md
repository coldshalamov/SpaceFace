# T4 Again Tap preparation reuse comparison

## What a player now gets

The Tap proof-reuse candidate improves this isolated native Again sample but does not meet the 3 s target: click to first submitted thrust fell from **5531.9 ms** on baseline `369790276ae` to **3873.5 ms** on `fc16e0f10f2` at 1280x720, Windows T4 Chrome ANGLE/D3D11, one game lock. Reveal fell 5406.3 → 3808.2 ms and first playable frame 4720.0 → 3213.5 ms. The candidate controlled active-wave picture was inspected: Round 1 hull/HUD, opened door, incoming Wasp warnings, latch prompt, and 20 m/s player motion were intact. Both runs had zero console/page/request errors.

## Tap pad receipts

Neither exact production run emitted `reused-native-preparation` for either slurry-tank pad. Both candidate pads completed a full attached native draw before publication and first picture: `ok: true`, `nativeDrawObserved: true`, nine drawn leaves, `reason: null`; publication preceded first playable frame. No fallback error or dropped pad receipt appeared.

| arm | tap renderer preparation | attached draw | total click → thrust |
|---|---:|---:|---:|
| baseline `369790276ae` | 282 ms per Tap | 5.6–6.1 ms | 5531.9 ms |
| candidate `fc16e0f10f2` | 1215 ms per Tap | 20.8–21.1 ms | 3873.5 ms |

The longer candidate total is still better because the baseline run paid additional work outside these rows; this is one matched pair, not a distribution.

## Why the proof declined

A diagnostic candidate run with read-only trace instrumentation reproduced the same result in **3593 ms** and exposed two independent mismatches:

1. **Required-target mismatch:** both Taps had `tapOwner: true`, `mode: 'loading'`, matching cooked sector `sector_helios_prime`, available exact touch, and no deferred publication, but `requiredOpening: false`. The reuse predicate therefore could not select them.
2. **Proof leaf-input mismatch:** a reusable proof did exist and its target, GL context, scene, package record, settings, and record lifetime all matched (`sameRecord: true`, not released or evicted). Both current boundaries had nine valid leaves matching the proof count. At leaf index 6, geometry, material object, material version 5, and program all matched exactly, but the strict prepared-leaf input string did not (`inputSame: false`). Thus this was not cache expiration or package-record loss; it was a strict input identity mismatch even where the visible material object/version matched.

No rewrite was attempted. The local instrumentation was diagnostic only and is not part of this report PR.

[Raw capture archive](https://app.devin.ai/attachments/b2f74acd-7d22-44bc-bba4-ba50adeedb2a/t4-again-tap-reuse.zip)
