# T4 CX-019 camera strip

## What a player now gets

This is evidence only; no game code changed. The ordinary Swarm 720p frame kept the player hull visible through the opening run, a verified latch/throw sequence, and a wall run out and back. I did not find a concrete camera-loss, shake, panel-overlap, or minimap-overlap miss in these captures.

## What I checked and what it showed

- Checkout measured: `6da7e81af4e572b177bc3f2975ad99667215e4c9` (same public master base used for the Lane 1 cold-entry PR measurement tree).
- Route: ordinary Swarm title door, Launch round 1, native Chrome ANGLE/D3D11 on the Tesla T4 at 1280 × 720, one instance under `scripts/fleet/game-lock.mjs`.
- Captures: 10 opening frames, 8 latch/swing/throw frames, 5 wall-run-out frames, and 5 wall-run-back frames. The line strip contains visible `LATCHED` and `THROWN` receipts.
- Review strips: [opening](https://app.devin.ai/attachments/152a92aa-254c-42ef-93de-9c58e290e2fd/opening-strip.png#w=3200&h=720), [line swing and throw](https://app.devin.ai/attachments/dd544adf-e65f-4f7a-85e9-12c38f71b287/line-swing-strip.png#w=2560&h=720), [wall run out](https://app.devin.ai/attachments/d4fb0506-e473-4ba3-898c-768665729da4/wall-out-strip.png#w=3200&h=360), [wall run back](https://app.devin.ai/attachments/6b840e31-274d-4cd4-97f7-0532189acf3b/wall-back-strip.png#w=3200&h=360).
- Raw artifact bundle: [cx019-camera-c-artifacts.tar.gz](https://app.devin.ai/attachments/1a225df3-4d02-4ba9-ada5-6349a240bd71/cx019-camera-c-artifacts.tar.gz); machine-readable capture list: [camera-strip-report.json](https://app.devin.ai/attachments/9fa19923-09c3-46ce-935d-b300d7ab55d7/camera-strip-report.json).

Visual review notes:

- Opening strip: the hull remains findable as speed rises; travel lead offsets the frame without hiding the hull in the instrument panel or minimap.
- Line strip: the latch target, both ends of the Line, the swing, and the throw receipt remain readable. The player moves toward the edge during the swing but stays visible and outside the HUD boxes.
- Wall strips: the hull stays visible through the approach, turn, and return; no impact shake or camera jump is visible in the still sequence.

## What is still wrong or unverified

- This is a visual strip, not the full CX-019 quantitative harness: it does not measure the central-70% invariant, imminent-attacker coverage, hull-height percentage, or a HEAD-versus-rewrite comparison.
- The scripted latch used the nearest on-screen attachable body; it proves Line framing for one ordinary swing/throw, not every enemy class or throw length.
- The strip is still-frame evidence. It can show offsets and framing but cannot by itself prove the exact spring damping or timing.
