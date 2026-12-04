# T4 CX-024 Again root-admission comparison

## What a player now gets

This small matched pair does **not** show a player-visible Again improvement from `71549cc7eb5905bf7a07fcd262b5608f606b1e94`. Both builds remain above the 3 s target at about 3.73 s click-to-first-submitted-thrust on this Windows T4 route.

## Matched result

Native Windows T4, Chrome ANGLE/D3D11, 1280x720, one game lock, same probe (`scripts/probe-player-build.mjs --route-only --swarm-again-only --again-cycles=1 --chromium-hardware`), seed/settings/input/cache route as far as the production probe exposes them.

| arm | click → submitted thrust | click → reveal | input → motion submit | programs / compiles | `exact.seal` | first-picture phase |
|---|---:|---:|---:|---:|---:|---|
| baseline `36776b1774345bfc6399b20e7ec9b82fc310ca31` | 3739.41 ms | 3643.99 ms | 72.71 ms | 4 / 8 | 1301 ms | residency, 115 ms |
| candidate `71549cc7eb5905bf7a07fcd262b5608f606b1e94` | 3730.38 ms | 3626.26 ms | 93.84 ms | 3 / 6 | 1289 ms | residency, 137 ms |

Opening legs were otherwise effectively unchanged: `live.sessionRecookPayloads` 1 ms in both arms and `exact.current-sector` 8 vs 7 ms. `opening.residency` covered 104/103 subjects with the same 27 texture refs and 61 textures. Both first-picture phase receipts were `residency` resolved, and the final controlled captures were written for visual review. Both runs had zero console errors, page errors, or failed requests.

## Still wrong or unverified

- This is only one matched pair; treat the 9 ms total difference as noise, not a verdict in either direction.
- The candidate does reduce observed compile calls 8 → 6 in this pair, but the dominant Again gate remains outside that saving, still centered around the roughly 1.3 s `exact.seal` leg.
- Next-wave visual arrivals were captured in the ordinary probe evidence but not separately quantized in this one-cycle pair.

[Raw capture archive](https://app.devin.ai/attachments/d0298e98-5fcf-4aa7-8a07-0fb1863b9992/t4-cx024-root-compare.zip)
