# Rescue-rock color-pass layer witness

## Verdict

Inside the real texture color pass before the repeated rescue-rock draw loss, the authored boundary and both visible `LOD1` leaves were camera-eligible: root mask `1`, camera mask `1`, leaf masks `1`, and every root/leaf layer test was true. This establishes layer eligibility on the last sampled pass before the gap. The first missed frame still lacks a matching color-pass sample.

The same bounded ordinary Adventure route still reproduced the same-life loss: entity `317` generation `70` drew at probe frame 25 and then missed at frame 26, with 223 recorded undrawn blink frames and one late episode of 6.022 s. The first miss still had `sfAdmittedOnce=true`, no geometry/pipeline pendings, authored state, and visible `LOD1_Stone`/`LOD1_Stone_strata` meshes.

## Evidence boundary

The color-pass hook proves the pre-loss pass state inside Bloom's temporary-mask window rather than using the invalid post-frame trace. It did not capture a transition snapshot in which the leaves became layer-ineligible, and it did not log detached upload readiness; the exact transition still needs a narrower hook because the loss pass did not produce a rescue-root color-pass snapshot after the last eligible pass.

Raw report: `.devshots/asteroid-appear/2026-12-04T02-17-18-794Z.json` on the VM. Probe-only change; no production visibility, pooling, admission, input, art, fog, or culling behavior changed.
