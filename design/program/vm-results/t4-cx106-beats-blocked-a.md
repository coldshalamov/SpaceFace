# T4 CX-106 first-four-round beats — blocked evidence handback

## What a player now gets

This is evidence only; no game code changed. The VM could not produce the CX-106 first-four-round beat proof on the ordinary current route because the measurement entry point named by the plan does not exist in the checkout.

## What I checked and what it showed

- Checkout inspected: `6da7e81af4e572b177bc3f2975ad99667215e4c9`.
- Exact stage: before capture, while resolving the plan's required harness command.
- Concrete error: `scripts/beat-sheet.mjs` is absent. `ls scripts/beat-sheet.mjs` returns `No such file or directory`.
- CX-106 requires `node scripts/beat-sheet.mjs --door=swarm` for the beat rows and one 12-frame filmstrip per round. No committed harness or ordinary debug route was found that advances directly to rounds 2-4 for a matched capture.
- The adjacent CX-019 round-one strip in [PR #1151](https://github.com/coldshalamov/SpaceFace/pull/1151) provides ordinary round-one visual evidence, including opening motion, a verified latch/throw, and wall-run framing, but it is not a CX-106 beat-sheet result and does not cover rounds 2-4.

## What is still wrong or unverified

- Rounds 1-4 beat thresholds are unmeasured: first latch/release, room kill, thrown-mass kill, round clear time, shop purchase, pile-up, power cast, press kill, room-or-throw kill share, and death timing.
- Round 2-4 filmstrips are uncaptured.
- The missing beat harness is known code work, not a VM/tool timeout. Per the lane rule this handback records the blocker instead of treating it as a failed capture.
