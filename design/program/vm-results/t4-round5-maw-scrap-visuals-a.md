# T4 Round 5 Iron Maw and Round 1 scrap-flight visuals

## What a player now gets

On the native Windows/T4 1280x720 ANGLE D3D11 route, authored Round 5 reaches the Iron Maw fight, feeding receipts, and a strong boss-death frame. The first jaw-arrival and feeding frames are weak visual proof because the boss is off-frame or mostly occluded; the death frame is clear.

An ordinary Round 1 round-clear pays five swept chips, creates five flying ghosts, and all five arrive at the moving ship in 0.35-0.45 s. The purse is already settled when the flight begins and does not change again during that flight. A later one-chip `cleanup` sweep is a visual miss in this capture: the draft phase begins immediately, the ghost remains active but frozen, and no arrival cue is emitted.

## Method and source

- Measured source: `f25e610226042d99126475ee2d6c93ee5a3fc12c` (`f25e6102 Queue native verification of Foundry Tap reuse`).
- Renderer: `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`.
- One game lock, native non-headless Chrome, 1280x720.
- Round 5 used `?swarmRound=5&simLane=main`; Round 1 used `?swarmRound=1&simLane=main`.
- Bot input used the exported pilot bot through the production `input.ingestLaneDomEvent` path. Round 5 used `rigger:perfect`; the round-clear scrap inspection used `rigger:ordinary`. This is device-level production input injection, not OS keyboard/mouse input.

## Round 5 Iron Maw receipts

- `capitalBoss:start`: sim 1.517 s, fight `swarm:w5`, boss id 2.
- First `capitalBoss:mawSwallowed`: sim 15.617 s.
- `capitalBoss:mawDeath`: sim 35.483 s, 33.966 s after the start receipt, with `scrapCount: 60` in the death payload.
- The run did not clear Round 5 within the 180 s visual capture. Final state remained wave 5 / `active`; no Round 5 `swarm:scrapSwept` or round-clear receipt is claimed here.

![Round 5 feeding frame](https://app.devin.ai/attachments/517b1254-b234-4b9b-af6a-1e0d1baf34a8/02-maw-feed.png#w=1280&h=720)

![Round 5 Iron Maw death frame](https://app.devin.ai/attachments/9fa26b9a-df90-409a-94cd-0797b9efab72/03-maw-death.png#w=1280&h=720)

Visual review: the death frame is legible and dramatic. The jaw-arrival frame does not show the jaw clearly, and the first feeding frame mostly shows the boss HUD/prompt with the boss obscured, so those two beats still need better camera-aligned proof.

## Round 1 paid scrap flight

The ordinary round-clear receipt occurred at sim 10.533 s:

- `swarm:roundClear`: flawless, cleared in 9 s, 4 room kills, best chain 7.
- `run:waveCleared`: 10 requested, 10 admitted, 10 killed, 0 survivors.
- `swarm:scrapSwept` reason `round_clear`: 5 chip payloads.
- Renderer `beginWaveClearSweep`: 5 input chips, 5 created, 5 active. This is below the 40-ghost cap.
- Sweep credit awards: 25 + 10 + 25 + 25 + 15 = 100 scrap.

The purse was 1 before the sweep because one brood credit had already been awarded. It became 101 with the round-clear sweep and then stayed 101 until after all five first-sweep ghosts had arrived. No additional credit award occurred during the flight itself.

Five rising `sfx_pickup_chime` arrival cues fired at +0.350, +0.384, +0.384, +0.417, and +0.450 s after the sweep. Their positions are the live player-ship positions; the first four exactly match same-time sampled player positions in the raw report. This is direct evidence that the ghosts complete at the ship rather than merely disappearing in the room.

![Round 1 scrap sweep start](https://app.devin.ai/attachments/9ed4ea7b-38e0-43cb-9222-f73058e3a047/02-scrap-sweep-start.png#w=1280&h=720)

![Round 1 draft overlay during post-clear sequence](https://app.devin.ai/attachments/737bbb1d-251a-4cab-bbf4-840900b0e211/03-scrap-sweep-mid.png#w=1280&h=720)

Visual review: much of the first vacuum happens just as the level/draft overlay appears, so the overlay hides part of the authored flight even though the receipts prove completion. This timing should be considered when assembling the full first-four-round filmstrip.

## Cleanup-sweep visual miss

A second `swarm:scrapSwept` fired at sim 11.283 s with reason `cleanup`, one chip, and a 38-scrap award. The renderer created one active ghost, but the run entered `draft` almost immediately. Sampled ghost state then repeated with one active ghost and no progress; no pickup-chime arrival receipt followed. The purse increased from 101 to 139 at the cleanup award and then stayed unchanged.

This is separate from the successful five-chip round-clear flight. It is the concrete unresolved visual defect in this packet: cleanup-paid scrap can be left as a frozen active ghost when the draft phase stops the world clock.

## Raw evidence

[Raw screenshots, event reports, and probe scripts](https://app.devin.ai/attachments/3026cd88-ece6-4431-b188-4b8292182507/t4-round5-maw-scrap-visuals.zip)

The raw archive includes `round5-maw-report.json`, `round1-scrap-report.json`, all captured PNGs, and the two throwaway probe scripts. Both captures show one resource 404 console message; no page error was recorded. The 404 target was not identified by the probe and is not used as game evidence.
