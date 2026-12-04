# T4 Round 4 press and Swarm throw proof

## Scope

Native Windows/Tesla T4, Chrome ANGLE/D3D11 (`NVIDIA Tesla T4`), 1280x720, one game lock at a time. Measurement checkout was published master `e7f8df303757ac83ebc246f8c6018b2290f6aee5`; the press repair landed separately in PR #1175 (`c1fa52a05cae27e8c69150efcf6c88d9973b2a35`). Artifacts: https://app.devin.ai/attachments/d3318828-ac66-453a-bb12-11550159a880/t4-round4-throw-artifacts.zip

## Round 4 press approaches

The round-4 cast and arrival timing were preserved. The introspection lane used the real `?swarmRound=4` Foundry fight; no victim was spawned or moved by the probe.

Observed admissions:

- `t=1.5167`: `wasp_swarmer`, gate `diagonal_a`, requested/admitted `4/4`, arrival `(-3004,-1934)`.
- `t=2.8500`: `choir_zealot`, gate `diagonal_a`, requested/admitted `1/1`.
- `t=2.8500`: `wasp_swarmer`, gate `diagonal_b`, requested/admitted `5/5`, arrival `(-796,-1934)`.
- `foundry:machineClock` started at `t=1.5333`.

With the corrected first-warning clock, the first surge is machine-relative 13.5-14.5 s and the second 20.5-21.5 s. The clearest measured approach was hull `351`: it crossed the exact press throat at machine-relative `18.65 s`, only `12.86 WU` from the anvil center at `109.04 WU/s`. That is after the first surge and before the second, so the corrected fixed-speed ram cannot legally bite it. At 13.52 s the visible frame shows the press open with attackers still outside the jaws; at 20.32 s the pack is already leaving/above the throat before the next surge. No `combat:crushed` or `economy:grantCredits` receipt occurred. Enemy count stayed at the authored ten opening hulls, with later stream arrivals increasing the room count rather than replacing omitted attackers.

Conclusion: c47dec8fac3 does bring attackers through the mouth geometry, but the ordinary approach timing misses the authored press windows. The blocker is timing, not the repaired bite law.

## Manual Swarm throw proof

The final manual pass used ordinary Swarm round 1. The production ready submitted mark selected current-life asteroid payload `311`; trusted fresh `F` latched it with `previewMatched: true`. The probe swung with W+D until the payload read `28.47 WU/s` at rest length `146.25 WU`, coasted without holding `F`, then tapped fresh `F`; browser keydown/up timestamps were `75189.90` and `75243.73 ms` (53.84 ms observed, near the requested 65 ms tap).

Receipts on the same attempt:

- `lineActionReceipt`: sequence `4`, tick `471`, phase `throw`, context `0`.
- `tether:releaseRated`: target/generation `311/311`, deliberate `true`, classification `razor`, technique `swing`, releaseScore `0.999729`, tangentialSpeed `96.41 WU/s`, angularSpeed `0.6246`.
- `massline:throw`: release `massline:throw:471:311`, mode `snap-manual`, physicsEarned `true`, payloadGeneration `311`, payloadSpeed/exitSpeed `53.49 WU/s`, `windowOpen:false`, `prediction.onSolution:false`, cut accepted for `att_000001`.

This proves the manual path: no assisted window was open and the release was still a physical swing throw.

## Assisted cadence proof attempt

The assisted pass used a different steady asteroid aim (`306`) while the production-ready current-life ship/asteroid mark latched cleanly. `aimTargetId` matched `306` before the press attempt. Across three W+D/W+A swing and coast cycles the read-only `forecastCadenceWindow` mostly returned `settle_swing`, `slack`, or `no_window`. When it became reliable, the usable entry did not count down through the requested 0.12-0.30 s nomination band: one cycle jumped from `enterS=1.35 s` to `enterS=0`, and another ended at `enterS=0.783 s` after 5.6 s of coast watch. Because the required matching-aim 0.12-0.30 s nomination never occurred, the probe did not make the real assisted press and no assisted throw receipt was produced. This is currently a measured probe/approach failure, not yet proof of a game owner defect.

## Focused press-law verification from PR #1175

`node --test test/foundry-machine-kills.test.mjs test/inf-crusher-bite.test.mjs` passed 11/11 after the repair. Baseline `test/foundry-start-press-motion.test.mjs` reproduced 4 failures on unmodified master; after the repair the two timing/law tests pass and only the two unrelated `toySpecs[0].nocturne.lights` install-capture failures remain.
