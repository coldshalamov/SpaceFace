# Two-door controls and first appearance — current master T4

## What a player now gets

Both ordinary title doors reach a correct first visible frame at 720p: Swarm opens in the Foundry with doors open, threat card, player hull, and complete HUD; Adventure opens in flight with the player hull, station/nebula scene, objective, radar, and complete HUD. Thrust, fire, pause/resume, and minimize/restore passed in both doors.

The unresolved control gap is latch/throw acquisition: neither door produced latch or throw receipts in this probe. Adventure explicitly reported **no on-screen target** even though the first frame objective/radar identified the loose-rock objective at 75 m.

## What was checked and what it showed

- Checkout: current master after [PR #1169](https://github.com/coldshalamov/SpaceFace/pull/1169), native Chromium `ANGLE NVIDIA Tesla T4 Direct3D11`, 1280×720, one game lock.
- Swarm: thrust pass (41.329 wu, speed 0.2→132.45), fire pass (3 events), pause/resume pass, minimize/restore pass (3 frames while minimized, 37 after restore).
- Adventure: thrust pass (42.435 wu, speed 0→120.18), fire pass (1 event), pause/resume pass, minimize/restore pass (3 frames while minimized, 20 after restore).
- Swarm latch/throw: no latch events, no throw/cut/cancel receipts.
- Adventure latch/throw: no latch events (`no on-screen target`), no throw/cut/cancel receipts.
- Visual first-appearance review found no missing hull, missing HUD, fallback scene, overlap, or black-frame failure in either door.

## What is still wrong or unverified

- This does not prove latch/throw are broken in the game; it proves this ordinary probe route failed to acquire a legal target/receipt. Adventure target acquisition is the concrete unresolved route failure.
- Results are Windows/T4 D3D11 VM evidence only, not owner-laptop input or frame-pacing verdicts.

## Artifacts

- [Raw capture bundle](https://app.devin.ai/attachments/c1763250-11fc-402b-9510-06e859d40606/t4-two-door-current-artifacts.zip)
- VM raw path: `C:\Users\Administrator\repos\spaceface-current\.devshots\play-route\t4-two-door-current\controls-report.json`
