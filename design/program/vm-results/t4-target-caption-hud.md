# T4 target-caption HUD visual receipt

Date: 2026-12-04
Source SHA: `8fe5092c8b88251a8c8e196c392abe469e812905`
Route: existing UI bench still capture only; no game boot and no extra graphics-lock boot
Command: `node scripts/ui-bench.mjs --shot=flight-line-target,crucibleHud --viewports=1280x720,1024x640 --out=.devshots/ui-bench/t4-target-caption-hud`
Raw batch report kept on VM disk: `.devshots/ui-bench/t4-target-caption-hud/report.json`

## Verdict

No concrete visual miss found in the existing selected-target and normal Foundry HUD capture list at the measured sizes.

This is composition evidence from the real screen modules over a still. It does not replace player-truth normal play evidence, and it does not prove live target selection behavior.

## Captured receipts

| Shot | Viewport | Result | Receipt |
|---|---:|---|---|
| `flight-line-target` | 1280x720 | ok; HUD coverage 36.7%; zero geometry findings, hidden-HUD findings, inventory/seat findings, or banned words | `evidence/t4-target-caption-hud/flight-line-target-1280x720.png` |
| `flight-line-target` | 1024x640 | ok; HUD coverage 42.1%; zero findings | `evidence/t4-target-caption-hud/flight-line-target-1024x640.png` |
| `crucibleHud` | 1280x720 | ok; HUD coverage 24.0%; zero findings | `evidence/t4-target-caption-hud/crucibleHud-1280x720.png` |
| `crucibleHud` | 1024x640 | ok; HUD coverage 24.4%; zero findings | `evidence/t4-target-caption-hud/crucibleHud-1024x640.png` |

## Direct visual review

- The selected-target evidence keeps the target detail card readable at both sizes. At 1024x640 its `Light ship` class line wraps inside the card rather than clipping or colliding with the radar below.
- The on-glass line-target caption remains short and readable; the card keeps the longer identity/hostility detail out of the center of the fight.
- The normal 720p Foundry HUD frame keeps the round/streak plate, vitals, action rail, radar, and smoke-glass instrument seat separated. I did not see tangled, buried, cut-off, or offscreen type.
- The narrow Foundry frame keeps the same composition; the radar remains inside the lower-right seat and the bottom action rail remains reachable/readable.

## Limits

- The narrow receipt is the existing practical narrow desktop size (1024x640), not a physical phone.
- These are still captures, so animation overlap, moving-target placement, and live target switching remain unmeasured.
