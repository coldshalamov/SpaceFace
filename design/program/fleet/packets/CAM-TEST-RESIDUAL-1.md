# CAM-TEST-RESIDUAL-1 — finish the two residual live-test repairs

Surface: (retired-seat implementation — see CLEANUP-1). Do not commit. This is narrow grunt work on already-started residuals, not a new feature lane.

Own only:
- test/infer-p05-patrol-hostility-live.test.mjs
- test/pq-163-03-sentence.test.mjs
- the smallest source file needed if a real game bug is proven

Current failures in the shared tree:
1. `infer-p05`: after a warrant lapses, patrol distance goes 142.2 -> 139.0 WU in one second, so it is still approaching instead of settling at its post. First determine whether this is a real patrol behavior bug or an overstrict fixture. If real, fix the patrol/post logic minimally; if the patrol is physically braking/oscillating correctly, make the test measure a truthful settled state over a justified horizon rather than weakening the intended rule.
2. `pq-163`: the updated production-order fixture fails because the raid lesson does not stage its raider. Inspect current onboarding beat order and event requirements. Repair the fixture to drive the real public route, or fix onboarding if the public route truly cannot stage the raid. Do not merely delete assertions.

Verification: both files green, plus any narrow adjacent test you touch. Report whether each failure was fixture error or real game bug. Do not boot the game. Do not commit.
