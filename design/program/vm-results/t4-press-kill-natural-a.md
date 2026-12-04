# T4 natural Round 4 press-kill attempt

Candidate source: `eef240fbc9ce5eb6ed6a7e54c90d280b5e1d8eab` (PR #1214)  
Machine: Windows VM, NVIDIA Tesla T4, 1280x720, ANGLE/D3D11  
Capture: `.devshots/play-route/t4-press-kill-natural-a/`  
Raw archive: [t4-press-kill-natural-a.zip](https://app.devin.ai/attachments/a485be77-10a5-4361-a050-d9ae109a9d4f/t4-press-kill-natural-a.zip)

## Result

The continuous-route press clock remains fixed: machine clocks started at 0.02, 15.97, 84.52, and 177.52 s for rounds 1-4. Round 4 warning/surge timing was again round-relative:

| Round elapsed | Machine elapsed | Phase value | Meaning |
| ---: | ---: | ---: | --- |
| 16.82 | 16.93 | 0.43 | warning |
| 17.63 | 17.75 | 1.25 | warning |
| 19.17 | 19.28 | 2.78 | just after surge |
| 21.00 | 21.12 | 4.62 | calm |

No legitimate shove was fired. The stricter ordinary-victim filter from the successful direct proof required the nearest target to be within 125 WU of the anvil, within 150 WU of the player, and north of the player. At machine elapsed 17.35 s the best target (entity 373, `diagonal_a`) was only 37.7 WU from the anvil but 445.1 WU from the player; the player could not lawfully shove it. Later targets were also outside the 150 WU player range during the useful windows.

The press did crush that same naturally approaching hull without assistance: entity 373 received `combat:crushed` from `foundry_start_press_ram` at sim 196.067 s, fixed speed 45 WU/s, damage 129.375. Its kill was owned by `helios_core`, `playerCaused: false`, with no impact link. Therefore the requested joined input + crush + 2.5x player room-pay chain is still unproven.

## Disclosure and errors

The capture uses `?simLane=main` and the `rigger:perfect` pilot bot through in-process lane input; it is not trusted OS keyboard/mouse input. No victim was moved or spawned. The probe stopped at round-relative 32 s. The only browser error was one unidentified resource 404.

## Next owner evidence

The natural route now presents the correct timing, but the ordinary player position is hundreds of WU from the natural ram victim during the first window. The next evidence job should use a real throw or position the player earlier through ordinary flight before the pack reaches the mouth; simply firing Shove from the observed position would be impossible because the victim is outside the repulsor radius.
