# T4 Round 4 press input and live Snap proof

## What a player now gets

On published master `6f8b8b7eefe7756c39fe2ea8ebcc6be6c8b5f271`, the Round 4 press timing now catches the natural pack crossing. More importantly, an ordinary shove can join the pack physically and turn the press kill into a player-owned room kill.

## What I checked and what it showed

Native Windows T4, Chrome ANGLE/D3D11, 1280x720, one game lock, ordinary round-4 launch through the dev round jumper.

At machine-relative 16.667 s I pressed the ordinary `2` Shove once. The real repulsor receipt was `fields:deployed` for `field_repulsor_1101_1`, radius 170, centered on the player. The nearest selected diagonal hull was id 351 at 79.71 WU from the anvil and 92.29 WU from the player; after the shove it was moving 185.80 WU/s. The repulsor also drove the rest of the approaching pack physically.

The press kill receipt was:

- `combat:crushed` entity 355, toy `foundry_start_press_ram`, tick 1172, machine-relative 18.000 s
- fixed ram speed 45 WU/s, damage 129.375
- `attackerId: 1` (the player)
- matching `entity:killed` id 355, killer 1, `playerCaused: true`
- matching `run:awardRequested` for the room kill: `xp: 8`, `score: 100`, `causePhrase: "The arena"`; the same shove's later economy receipt included `chip_scooped` for 50 credits

This joins the ordinary input, crusher receipt, player attribution, and the 2.5x room-pay path. No victim was moved or spawned by the probe.

The assisted-throw proof did not produce a legitimate live Snap. Using inert asteroid payload 311 and distinct steady asteroid target 314, the nearest captured live geometry before any maneuver change was errorRad 0.13624 against tolerance 0.08270, `windowOpen: false`, `onSolution: false`, payload speed 8.76 WU/s. Later swing samples never opened the window; the pointer aim was not stable enough to keep target 314 throughout the turn, with aim retargeting to other bodies/none. This is a harness/geometry limitation in the captured attempt, not proof that the production assist is broken.

## Artifacts

[Raw capture archive](https://app.devin.ai/attachments/eb5ef079-62b9-44a7-9b4b-cb56f63e77e6/t4-press-snap-evidence.zip)

## Still wrong or unverified

- No genuine `mode: snap` + `prediction.onSolution: true` release receipt yet.
- The first attempt's broad shove caused several player-owned collisions in addition to the press kill; that is useful machine evidence but not a clean isolated single-victim causality chain.
- One benign 404 resource error appeared in the browser console.
