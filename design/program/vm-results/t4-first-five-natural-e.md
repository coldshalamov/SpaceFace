# T4 first-five-round natural-route visual and press witness

Source: `8fe5092c8b88251a8c8e196c392abe469e812905` (current clean master at capture time)  
Machine: Windows VM, NVIDIA Tesla T4, 1280x720, `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`  
Primary capture: `.devshots/play-route/t4-first-five-natural-e/`  
Supplemental completed-route capture: `.devshots/play-route/t4-first-five-natural-c/`  
Raw archive: [t4-first-five-natural-e.zip](https://app.devin.ai/attachments/2d419620-8849-421b-94d1-aa00de3c246d/t4-first-five-natural-e.zip)

## What a player now gets

- An ordinary title -> Swarm -> Launch round 1 route can continue naturally through the first five rounds with no round jump and no victim spawn.
- Round 4 opens with the readable instruction `A rushing pack` / `Shove the pack into the press`; the freight/press room and mouth are visually strong when the player is near them.
- The Iron Maw can be reached and killed in the natural route. Its death banner and kill feed fire, and the death frame contains visible debris/scrap violence.
- The exact Round 5 death composition is still weak: in the corrected capture the boss mass is mostly at the left edge while the banner owns center frame; in the completed supplemental capture the exact death frame is replaced by the level-up card screen.

## Input and route disclosure

This is not trusted OS keyboard/mouse input. It uses `?simLane=main` and the `rigger:perfect` pilot bot through in-process lane input so the bot input reaches the same sim lane being measured. The Round 4 press assist uses only ordinary cursor-projection and `Digit2` events. No victim was moved or spawned.

The corrected capture is `t4-first-five-natural-e`. The older `t4-first-five-natural-c` is retained only as completion/visual supplemental evidence: its Round 4 `machine-t*` filenames are invalid because the first probe compared absolute machine elapsed time against round-relative targets.

## Round progression

Corrected capture `e`:

| Round | Result |
| --- | --- |
| 1 | cleared at sim 8.983 s, 10/10 killed |
| 2 | cleared at sim 71.167 s, 10/10 killed |
| 3 | cleared at sim 131.317 s, 13/13 killed |
| 4 | cleared at sim 214.117 s, 16/16 killed |
| 5 | Iron Maw died at sim 275.633 s; round still active at probe end sim 313.050 s with escorts/remaining hostiles unresolved |

Supplemental capture `c` did clear round 5 at sim 382.349 s with 14 kills and zero survivors.

## Round 4 press evidence

The corrected probe records round-relative time separately from the machine clock. The Round 4 active start was machine elapsed about 142.17 s because the hall machine clock starts in round 1 and is not reset when later rounds rearm.

| Round elapsed | Machine elapsed | Press phase | Reading |
| ---: | ---: | ---: | --- |
| 0.00 s | 142.17 s | 6.67 | calm |
| 8.23 s | 150.40 s | 0.90 | warning, earlier than the stated 9.5 s warmup expectation |
| 12.28 s | 154.45 s | 4.95 | calm |
| 16.62 s | 158.78 s | 2.28 | final 0.22 s of surge, not warning |
| 17.53 s | 159.70 s | 3.20 | calm |
| 18.62 s | 160.78 s | 4.28 | calm |
| 19.80 s | 161.97 s | 5.47 | calm |
| 21.07 s | 163.23 s | 6.73 | calm |
| 28.70 s | 170.87 s | 0.37 | next warning |

So the requested natural-route check did not show warning 16.5-18 s followed by surge 18-19 s. In this continuous route those round-relative times were mostly calm because the machine clock had been running since round 1.

Five real Shove presses were attempted during warning/early surge phases. Only the first target was even inside the repulsor radius; none produced a player-attributed press kill:

| Shove | Sim time | Target | Target distance to anvil | Target distance from repulsor center / radius | Outcome |
| ---: | ---: | ---: | ---: | ---: | --- |
| 1 | 156.933 | 299 | 160.8 WU | 146.4 / 170 WU, inside | target later died as a player-caused kinetic kill, not `combat:crushed` |
| 2 | 177.950 | 310 | 52.8 WU | 487.2 / 170 WU, missed | no press credit |
| 3 | 184.950 | 343 | 163.9 WU | 425.9 / 170 WU, missed | no press credit |
| 4 | 193.250 | 343 | 166.9 WU | 189.3 / 170 WU, missed | no press credit |
| 5 | 212.950 | 393 | 13.8 WU | 249.5 / 170 WU, missed | target entered the press anyway |

The important positive machine result: entity 393 was genuinely crushed by `foundry_start_press_ram` at sim 214.116 s / tick 12853. The receipt used fixed ram speed 45 WU/s and dealt 129.375 damage. However the kill receipt attributes the kill to `helios_core`, has `playerCaused: false`, and has no impulse link. Since Swarm rewards exit before kill awards for non-player-owned kills, this is not the requested joined input + `combat:crushed` + 2.5x player room-pay proof.

Relevant frames:

- `round4-round-t0.png` — round instruction and ordinary opening frame.
- `round4-round-t8.png` / `round4-round-t16p5.png` — player-relative views during the measured warning-window mismatch.
- `round4-shove-5.png` — final shove attempt; the target is hundreds of WU away from the player/repulsor center.
- `round4-crushed-t214.12.png` — exact machine-crush tick, partly obscured by the round-clear presentation.
- `round4-contact-sheet.png` — reviewed strip of Round 4 frames.

## Round 5 visual evidence

Corrected capture `e` recorded five `capitalBoss:mawSwallowed` events at sim 239.250, 261.617, 266.817, 268.267, and 275.633 s, then `capitalBoss:mawDeath` at 275.633 s with `scrapCount: 60` and kill feed `Iron Maw · opened for inspection`.

Visual review of `round5-contact-sheet.png` and the periodic frames:

- The dreadnought is visible in several broadside/close-action frames, but it is absent or edge-clipped for long stretches of the fight.
- The exact death frame `round5-boss-death-t275.63.png` is much better than the prior overlay-only outcome: the banner is readable and debris/scrap violence is visible. The boss body is still mostly edge-framed rather than centered.
- In supplemental completed capture `c`, `round5-boss-death-t382.35.png` is dominated by the level-up `Pick one` screen; the exact death visual is not reviewable there.

## Other observations

- The draft resolver now uses the actual `button.pc__card` cards. Corrected capture card picks are recorded in `first-five-natural-report.json` under `draftClicks`.
- The only browser error in the corrected capture was one unidentified resource 404. There were no page errors.
- `round*-contact-sheet.png` files are included in the archive for direct visual review.

## Still wrong or unverified

1. The requested player-attributed Round 4 press kill is unproven. The real press crush happened, but it was room-owned because the shove missed the victim.
2. Round-relative warning 16.5-18 s / surge 18-19 s did not occur in the continuous route. The evidence points at the persistent hall machine clock as the mismatch owner, but this report does not change code.
3. Round 5 did not fully clear in the corrected ten-minute capture even though the boss died; supplemental capture `c` proves a full clear is possible but has the probe labeling caveat above.
4. Exact jaw/feed readability remains weak: the boss is often outside the camera composition at the important events.
