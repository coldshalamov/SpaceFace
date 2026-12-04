# T4 Adventure GPU recovery blocker

Date: 2026-12-04
Source SHA: `8fe5092c8b88251a8c8e196c392abe469e812905`
Machine/route: native Windows/T4 Chromium, one game lock, 1280x720
Raw report kept on VM disk: `.devshots/vm-lanes/t4-adventure-gpu-recovery/report.json`

## Verdict

The Adventure GPU-recovery job is blocked before its first measurement by probe setup, not by a proven production recovery defect.

The existing `probe-context-loss-frame-pacing.mjs` does not implement the lane requirement itself: it mounts a synthetic Kestrel/trade-hub fixture rather than selecting a visible dormant Adventure asteroid, restoring the context, promoting that same rock, and checking the retained root through the handoff. I tried it as the closest existing recovery witness anyway. At the correct 1280x720 invocation it still never reached its own pre-loss fixture.

## Exact failure

Command shape:

```sh
node scripts/fleet/game-lock.mjs run -- node scripts/probe-context-loss-frame-pacing.mjs --width 1280 --height 720 --warmup 3000 --window 5000 --out .devshots/vm-lanes/t4-adventure-gpu-recovery/report.json
```

Observed:

- browser: Chromium `156.0.8078.47` at `C:\devin\chrome\chrome-win64\chrome.exe`
- renderer log: `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`, discrete tier, 1280x720 buffer
- failure: `page.waitForFunction: Timeout 150000ms exceeded` at `scripts/probe-context-loss-frame-pacing.mjs:549`
- the wait requires the injected synthetic fixture to reach `authoredShips >= 1`, `authoredPlaces >= 1`, and `visibleRenderables > 0`
- the game booted only to the main menu; repeated browser messages say rendering occurred in a subtree hidden by `content-visibility`
- no context loss was triggered: `lostEvent=false`, `restoredEvent=false`, `recovered=false`
- no timing windows exist; GPU fields in the report envelope remain empty because the probe stopped before its GPU snapshot
- incidental noise: one `HTTP 404 /__spaceface_player_store` and one aborted blob request; neither is proven causal

An earlier invocation using `--width=1280`/`--height=720` was invalid because this script's parser expects separated values; the preserved retry above used the correct separated arguments and reproduced the same blocker.

## Owner boundary

The concrete blocker is harness ownership. `probe-context-loss-frame-pacing.mjs` predates the current route/render visibility behavior: it injects entities while still at the main menu, then waits for visible mesh roots that never reconcile. It also does not cover the lane's dormant-asteroid/promotion case even when that setup works.

Before the lane measurement can run, the asteroid continuity probe needs a narrow deliberate-loss arm: choose an already visible dormant rock, trigger WebGL loss/restore, verify the same current-life rock's first accepted recovered draw, then use the existing ram/promotion leg to verify root continuity through the handoff. That is a measurement-harness addition, not a compatibility shim and not evidence of a production recovery bug.

## What this does not prove

- It does not prove GPU recovery is broken in ordinary play.
- It does not measure recovered context generation, first accepted recovered picture, first flight-control frame, or asteroid root continuity.
- It should not be mixed into ordinary cadence or Adventure continuity measurements.
