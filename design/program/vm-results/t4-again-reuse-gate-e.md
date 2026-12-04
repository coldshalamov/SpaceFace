# Again Tap reuse-decline evidence — native Windows/T4

Measured source: `65019682bc312b379b6c98816382f0e34da09868` (`devin/1796400900-tap-reuse-trace`, the diagnostic branch in PR #1231). Base public master was `8fe5092c8b88251a8c8e196c392abe469e812905`.

Route: one ordinary 1280x720 Swarm/Foundry Again boot under `scripts/fleet/game-lock.mjs`, native Chrome ANGLE/D3D11, `--again-pad-trace`, label `t4-again-reuse-gate-e`. Artifact zip: https://app.devin.ai/attachments/1235dc19-f4bf-4d4f-b683-bf38eda22392/t4-again-reuse-gate-e.zip

## Player-visible result

Again still does not reuse either slurry-tank Tap preparation. Both pads complete their own native attached draws before first playability, but first accepted thrust remains late at **3843 ms** after Again (target 3000 ms). No console errors or page errors were observed; the probe exit is the expected latency-target failure.

## Exact reuse verdict

Both `foundry-tap-west` and `foundry-tap-east` passed every upstream reuse gate: mode `loading`, cooked sector `sector_helios_prime` matching current sector, required opening entity, exact touch armed, and no deferred boundary publication. Both then declined strict proof reuse as `proof-leaf-mismatch` on leaf `LOD0_Mechanical`.

For both pads:

- `geometrySame: true`
- `materialSame: true`
- `programOwned: true`
- `inputSame: false`
- first divergent `openingPreparedLeafKey` field: `material`
- exact texture row: `normalMap`, texture `forge_machinery_normal`, compressed texture, version **1 → 3**
- texture detach state at the reuse check: `detached: false`

Thus the current blocker is not program ownership, object identity, geometry identity, material identity, or an upstream sector/opening gate. It is a real texture-version mutation in the strict upload-input key: the forge machinery normal map was re-versioned after the remembered proof and before Again reuse. Because the texture was no longer detached, that version mutation means the strict key is observing a re-upload-affecting input change rather than a harmless object mismatch. This evidence does not yet prove whether the re-versioning itself is necessary; it only proves the exact first invalidating field.

## Draw/preparation behavior

Both pads still performed detached preparation and completed attached native draws. Prior instrumented runs in this series measured the repeated detached renderer chains at about **105 ms per Tap**; this run's conclusion is that those chains remain necessary under the current strict proof because the normal-map input version changed. No ordinary fallback or null receipt appeared in the decisive gate rows.

## Consequence

The ten-restart latency series remains unauthorized: neither Tap reused its remembered native preparation. The next narrow implementation question is why `forge_machinery_normal` is refilled/re-versioned across the restart even though program ownership and object identities survive. A speculative Tap coordination rewrite is not justified by this evidence.
