# Two-door controls and recovery — T4 native D3D11

Lane 1 result for the ordinary Swarm/Adventure controls and recovery check.

## What a player now gets

Both title doors reached ordinary flight on native T4 D3D11. Thrust, fire, pause/resume, and minimize/restore all produced live receipts in both doors. Swarm also latched a light hostile. The check did **not** prove a throw in either door: Swarm's scripted swing/release produced no `massline:throw`, cut, or cancel event, while Adventure never brought its loose-rock objective into an on-screen latch position, so Adventure latch/throw remains unverified rather than a confirmed game failure.

## What was checked and what it showed

- Checkout measured: `4fe0768fc3d97680f651863f9cdf55c3ec45f6af`.
- Report branch base: `144405dc965299a2f7beb96da62b9a9c8f15467b`.
- Backend: `ANGLE (NVIDIA, NVIDIA Tesla T4, Direct3D11)`, 1280×720, game lock.
- Baseline ordinary two-door probe: `node scripts/probe-player-build.mjs --route-only --chromium-hardware --label=t4-two-door-base`.
- Supplemental control probe: real keyboard/mouse input and browser-window minimize/restore in headed Chromium; raw output preserved under `.devshots/play-route/t4-two-door-controls/` on the VM.
- Baseline probe had zero console errors, zero page errors, and zero failed requests.

| Door | Thrust | Fire | Latch | Throw | Pause/resume | Minimize/restore |
|---|---|---|---|---|---|---|
| Swarm | passed: moved 43.158 WU, speed 0.25→135.67, frames 51→74 | passed: 1 `combat:fire` | passed: 1 `tether:latched` | **not observed**: 0 throw / 0 cut / 0 cancel after scripted swing and release | passed: pause visible, Esc resumed, post-resume sim advanced 0.817 s in 0.7 s wall | passed: 1 frame during 1 s minimized, 16 frames in 1 s after restore |
| Adventure | passed: moved 28.662 WU, speed 0→88.02, frames 63→72 | passed: 1 `combat:fire` | **not tested to a target**: no asteroid/loose rock projected into the central screen area | not observed because latch was never armed | passed: pause visible, Esc resumed, post-resume sim advanced 0.667 s in 0.7 s wall | passed: 2 frames during 1 s minimized, 15 frames in 1 s after restore |

The baseline two-door probe independently passed the ordinary flight checks: Swarm moved 138.99 WU with speed 0.3→192.6 and 1.000× sim pacing; Adventure moved 41.74 WU with speed 0→121.0 and 0.990× sim pacing. Both pause screens opened in flight.

### Visual evidence

Swarm after the attempted throw input. The line/fight scene is live, but the event log contains no throw receipt:

![Swarm attempted throw frame](https://app.devin.ai/attachments/f480fc96-310d-4692-bde8-668f66655e9a/swarm-05-throw.png#w=1280&h=720)

Adventure at the latch attempt boundary. The objective still says to latch the loose rock; the target is about 179–183 m away and no rock is in the central screen area, so this is a probe acquisition limit rather than a verified latch rejection:

![Adventure latch acquisition boundary](https://app.devin.ai/attachments/a485bb07-29a1-4550-b2f3-760d2ef07e59/adventure-04-latch.png#w=1280&h=720)

## What is still wrong or unverified

- Swarm throw is unproven and suspicious in this sample: a latch was witnessed, but the scripted swing/release produced no throw, cut, or cancel event. Because the target and fight were moving, this needs a tighter ordinary-player reproduction before calling it a shipping bug.
- Adventure latch/throw is unverified. The supplemental probe did not navigate 180 m to the loose-rock objective; it only attempted targets already projected into the central playfield. This is probe evidence missing, not a game failure.
- Pause timing was tested as open/resume recovery, not as a pure post-open freeze audit. The recorded pre/post deltas include the transition interval, so they are not evidence of sim leakage.
- Minimize/restore used real headed Chromium window bounds through CDP. Rendering nearly stopped while minimized and resumed after restore, but display scanout was not measured.
- These are T4/D3D11 VM results only, not owner-laptop or Intel-iGPU verdicts.

## Artifacts

- [Raw capture bundle](https://app.devin.ai/attachments/7d3b70ae-e808-4f73-a59a-73cc0a9ccfa5/t4-two-door-controls-artifacts.tar.gz) — supplemental report JSON, control screenshots, baseline report JSON, and key baseline frames.
- VM raw supplemental report path: `C:\Users\Administrator\repos\spaceface-current\.devshots\play-route\t4-two-door-controls\controls-report.json`
- VM baseline report path: `C:\Users\Administrator\repos\spaceface-current\.devshots\play-route\t4-two-door-base\report.json`
