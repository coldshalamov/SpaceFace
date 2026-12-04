# T4 Again player-warm ten-restart witness

Source: `e8738e893f13ec2ad3c2654a09a5fe10b4ae8556` (`devin/1796410800-again-player-warm`, the PR #1238 candidate).
Backend: 1280×720 native Chromium ANGLE D3D11 on NVIDIA Tesla T4, driver 32.0.15.9686.
Command: `node scripts/run-vm-lane.mjs --job=cx-024-again-soak --backend=d3d11 --label=t4-again-player-warm-ten-b`

## Results

- 10/10 ordinary restarts reached submitted thrust; console/page/request errors were 0.
- Median click-to-first-submitted-thrust: **4612 ms**. Worst: **16709 ms** (first restart). Cycles 2–10 were 5384, 4623, 4601, 4396, 4814, 4089, 4664, 4219, and 4012 ms.
- No cycle met the 3000 ms target. Input-to-submission after reveal stayed low (44–130 ms), so the remaining cost is before accepted control rather than input delivery.
- Shader work fell across the session: cycles 2–8 generally created two programs with four compile calls, and cycles 9–10 created zero programs with zero compile calls.
- Fastest and slowest first controlled frames were opened (`04c-again-controlled-10.png`, `04c-again-controlled-01.png`): both show the textured player Kestrel, intact HUD/minimap, floor and gate materials, with no missing hull or black/untextured surface.

## Evidence

Raw report, smoke trace, summary, and all first-controlled frames: `design/program/vm-results/artifacts/t4-again-player-warm-ten-b/`.

## Follow-up pad trace

A separate one-cycle pad trace (`t4-again-player-warm-pad-a`) reached submitted thrust in 12,583 ms with zero console/page/request errors. Both slurry-tank pads still decline strict reuse on `proof-leaf-mismatch` (`LOD0_Mechanical`, texture versions such as `...ff:1` becoming `...ff:3`), but their detached preparation, attached draw, and publication completed about 7.12–7.22 s after the pad requests. Render-pipelines still held 10.662 s, so after the player-warm fix the remaining blocker is no longer the pads alone; roughly 3.4–3.5 s of other render-pipeline work follows their publication. Raw evidence: `design/program/vm-results/artifacts/t4-again-player-warm-pad-a/`.

## Follow-up wave watch

A separate first-Again watch (`t4-again-player-warm-wave-a`) reached the first playable frame 13,991 ms after the Again click with zero console/page errors. This is the early/worst-case restart, not a comparable submitted-thrust sample: the run was retired immediately after first control, so the deferred broad arena cook was still draining. Its opening ledger shows `exact.current-sector` at 13.073 s, including `live.swarmFirstPicture` 10.218 s, `live.swarmFirstPictureRockPools` 4.134 s, `live.pendingPipelines` timing out after 4.013 s with 39 of 40 captured pipelines still remaining, and `live.foundryFlightReserve` 2.784 s.

The same watch sampled the active wave at 0/10/20/30 s after first playable control. The player mesh stayed present and the three initial Wasp attackers were meshed throughout; opened frames at 20 and 30 s show those nearby attackers with textured hulls, beams, effects, floor and gate materials. Seven later reinforcement Wasp entities remained structurally unmeshed at 20 and 30 s, but the HUD still placed them about 990 m–1.1 km away and no on-screen missing/black hull was witnessed. This is a lazy distant-reinforcement admission observation, not proof of a visible late asset. Raw evidence: `design/program/vm-results/artifacts/t4-again-player-warm-wave-a/`.

## Falsified queue-filter candidate

A scope-bounded candidate made the Swarm first-picture barrier wait only for jobs whose entities belonged to the first-picture cohort, instead of the whole authored-upgrade queue. The focused queue test passed, but the matched native T4 pad-trace comparison falsified it as a latency fix on current master `8fa557f9d512acca6de2d16f6ee7e018c24c462f`: baseline first submitted thrust was **11,741 ms** versus candidate **11,878 ms**, both with zero console/page/request errors. The candidate was therefore discarded rather than shipped. Raw reports: `design/program/vm-results/artifacts/t4-again-queue-filter-base-a/` and `design/program/vm-results/artifacts/t4-again-queue-filter-a/`.
