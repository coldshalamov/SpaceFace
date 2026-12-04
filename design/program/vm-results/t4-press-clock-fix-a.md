# T4 Foundry press clock fix validation

Candidate source: `eef240fbc9ce5eb6ed6a7e54c90d280b5e1d8eab` (`Restart Foundry press clock each round`, PR #1214)  
Base master at capture time: `8fe5092c8b88251a8c8e196c392abe469e812905`  
Machine: Windows VM, NVIDIA Tesla T4, 1280x720, `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`  
Capture: `.devshots/play-route/t4-press-clock-fix-a/`  
Raw archive: [t4-press-clock-fix-a.zip](https://app.devin.ai/attachments/a4ce3a14-b077-4aa7-8a27-1b950203da49/t4-press-clock-fix-a.zip)

## What this validates

The persistent Foundry hall now starts a fresh press machine clock for each rearmed round. In one ordinary continuous title -> Swarm -> Launch route, `foundry:machineClock` fired at:

| Round activation | Machine clock |
| --- | ---: |
| Round 1 | 0.017 s |
| Round 2 | 38.933 s |
| Round 3 | 148.417 s |
| Round 4 | 192.350 s |

Round 4's machine clock exactly matched the probe's round-relative active start. This corrects the defect reported in [PR #1212](https://github.com/coldshalamov/SpaceFace/pull/1212), where Round 4 inherited a machine clock already at about 142 s.

## Round 4 warning/surge timing

The probe stopped at round-relative 20.92 s, after the intended first press window. Round-relative elapsed and machine elapsed stayed identical:

| Round elapsed | Machine elapsed | Press phase value | Meaning |
| ---: | ---: | ---: | --- |
| 0.00 s | 0.00 s | 4.50 | pre-warmup calm |
| 8.03 s | 8.03 s | 5.53 | still pre-warmup calm |
| 12.03 s | 12.03 s | 2.53 | post-warmup calm before first warning |
| 16.83 s | 16.83 s | 0.33 | warning, inside 16.5-18 s |
| 18.82 s | 18.82 s | 2.32 | surge, inside 18-19 s |
| 20.92 s | 20.92 s | 4.42 | calm after surge |

`round4-press-clock-contact-sheet.png` shows the press/mouth and fight framing across those samples. The visual route remains ordinary and readable; no missing room or machine surface was observed.

## Input and kill evidence

One real ordinary Shove was fired at machine elapsed 16.900 s, phase 0.400, during warning. Its target 300 was 149.65 WU from the press anvil. The deployed repulsor receipt at sim 209.267 s had center `(-1793.74, -2127.28)` and radius 238 WU; the target position in the shove sample was within that radius.

The shove did **not** prove a player-attributed press kill. Target 300 died as a player-caused kinetic kill at sim 209.567 s, only 0.317 s after the shove, with no `combat:crushed` receipt. There were zero `combat:crushed` events for `foundry_start_press_ram` before the probe stopped. Other crusher receipts in the window were ordinary room geometry (`foundry_obstacle_123`, `foundry_plate_1`, `foundry_start_ingots_4`, `foundry_start_press`), not the start ram.

## Route disclosure and errors

The capture uses `?simLane=main` and the `rigger:perfect` pilot bot through in-process lane input, as in the prior first-five-round witness; it is not trusted OS keyboard/mouse input. No victim was moved or spawned. The only browser error was one unidentified resource 404.

## Still unverified

- Player-attributed input -> `combat:crushed` -> 2.5x room-pay proof remains open: the timing defect is fixed, but this run did not keep the shoved target alive long enough to reach the ram.
- The probe intentionally stopped after round-relative 20.92 s and did not complete Round 4 or Round 5.
