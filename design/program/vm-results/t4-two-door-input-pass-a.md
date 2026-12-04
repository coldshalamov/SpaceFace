# T4 two-door production line-mark input pass

Measured 2026-12-04 on the Windows/Tesla-T4 VM at published master `5671393942cc96f4356880786ff4566fe694fbbe`, using ordinary title entry in both doors, trusted `F`, the production submitted line mark, and one game-lock instance. Raw probe output: `.devshots/play-route/t4-two-door-input-pass-b/input-pass-report.json` on the VM. Artifact bundle: https://app.devin.ai/attachments/c1859a36-7c45-4480-b70e-900b603762ff/t4-two-door-input-pass-b.zip

## Player-visible result

Both doors now acquire and latch through the production current-life submitted line mark. No ordinary acquisition owner defect was witnessed, so no source repair PR is opened.

| Door | Acquisition/latch evidence | Physical throw evidence |
|---|---|---|
| Adventure | Canonical loose rock at 75 WU, `rescueRole: rock`; trusted `F` captured ready mark `massline-acquisition:286`, target `326`, generation `70`; `tether:latched` target `326`, same receipt, `previewMatched: true`. | A real physics-earned throw released payload `326` generation `70` at 41.19 WU/s (`mode: snap-manual`). The live-intercept cue stayed enabled but did not open during the 12 s maneuver; `windowOpen: false`. |
| Swarm | The probe aimed at a visible hostile without the old central-screen-only filter. Production acquisition chose hostile `311`; trusted `F` captured its ready submitted mark and `tether:latched` target `311`, same receipt `massline-acquisition:29`, `previewMatched: true`. | No `massline:throw` receipt in the 12 s post-latch maneuver; the live-intercept cue did not open. This is a maneuver/throw-evidence miss, not an acquisition defect. |

## Notes

- First attempt showed why the Swarm filter had to change: the nearest visible hostile was `315`, while production combat-stick/gun-lock acquisition legitimately marked `317`; the corrected pass consumes the actual submitted mark instead of demanding the probe's initial pick.
- The Adventure evidence confirms the already-fixed owner behavior in the real route: a ready current-life submitted mark latches; no stale/empty mark was consumed.
- Screenshots saved on the same attempt include the pre-press HUD mark, latch result, throw cue frame, and post-throw frame.

## Still unresolved

The probe's simple thrust/turn maneuver did not light the intercept release cue in either door. Adventure still produced a physical manual snap throw; Swarm did not produce a throw receipt. A better ordinary swinging maneuver or focused cue-owner investigation is the next input-pass item.
