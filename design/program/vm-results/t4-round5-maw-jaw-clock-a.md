# T4 Round 5 Iron Maw jaw and feed proof

## What a player now gets

On the native Windows/T4 1280x720 ANGLE D3D11 route, a physically close Round 5 approach now gives readable jaw evidence: the cyan mouth-aperture cue is visible against the Iron Maw, and two feeding moments are visually distinguishable in ordinary play framing. The clearest feed proof is the husk swallow at sim 22.183 s: the boss is dark at sim 22.15 s and flashes pale across the hull at sim 22.25 s, inside the 0.4 s authored feed cue. The four-payload feed batch at sim 27.383-27.433 s is also visible with the boss, active impact/feed effects, and the mouth-aperture cue in frame.

The death beat is still not proven as an authored close visual in this ordinary player-centered capture. The final live-Dart swallow and `capitalBoss:mawDeath` both occur at sim 30.683 s. At sim 30.45 s the jaw aperture and boss are visible but crowded toward the lower-right/minimap edge; by sim 30.77 s the death banner is up and the boss body/death seam are out of the useful frame. This is a composition/framing miss, not a missing death receipt.

## Method and source

- Measured source: `8fe5092c8b88251a8c8e196c392abe469e812905` (current public master at capture time).
- Renderer: `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`.
- One game lock, native non-headless Chrome, 1280x720.
- Round 5 used `?swarmRound=5&simLane=main`.
- Bot input used `rigger:perfect` through the production `input.ingestLaneDomEvent` path, with a capture-only steering override that kept closing on the live boss/mouth until about 105 WU. This is device-level production input injection, not OS keyboard/mouse input.
- The recorded frames carry a small `SIM` overlay injected by the capture harness so video frames can be tied to event times. It does not write simulation state.
- No compatibility shim, synthetic arena start, victim movement, or victim spawn was used.

## Iron Maw receipts

- `capitalBoss:mawSwallowed`: seven receipts.
  - sim 19.683 s: `liveDart`, 1500 damage.
  - sim 22.183 s: `husk`, 600 damage.
  - sim 27.383-27.433 s: three `slugOrSlag` payloads at 840 damage each and one `palletOrPlate` at 1200 damage.
  - sim 30.683 s: final `liveDart`, 148.607 damage.
- Total reported swallow damage: 5968.607.
- `capitalBoss:mawDeath`: sim 30.683 s, same tick as the final swallow, `scrapCount: 60`, kill feed `Iron Maw · opened for inspection`.
- `swarm:roundClear`: sim 63.150 s, flawless/no hull lost, 23 room kills, best chain 39.
- `run:waveCleared`: wave 5, objective `boss`, 26 requested, 18 admitted, 20 killed, 0 survivors, duration 3600 ticks.
- Final sampled state: wave 5 draft phase, credits 5001.

## Visual review

### Jaw aperture

The mouth aperture is now readable as the cyan `[+]` caliper ahead of the Iron Maw's bow. This frame is sim 20.75 s, after the first feed cue has expired but while the mouth target remains legible:

![Iron Maw jaw aperture](https://app.devin.ai/attachments/58f4f5ad-97eb-4135-bae4-1e68832e32fe/crop-jaw-aperture.png#w=900&h=1008)

### Husk feed flash

The left frame is sim 22.15 s, just before the husk receipt at sim 22.183 s. The right frame is sim 22.25 s, inside the 0.4 s feed-cue window. The close boss visibly flashes pale across the hull:

![Husk feed before and after](https://app.devin.ai/attachments/a3c6eaf2-2833-475c-9056-00f7cb587b96/composite-feed-before-after.png#w=1280&h=360)

### Multi-payload feed batch

At sim 27.47 s, immediately after the four-payload batch, the boss is close but crowded to the right edge. The cyan aperture cue remains visible, with the active feed/impact burst in the same ordinary frame:

![Multi-payload feed batch](https://app.devin.ai/attachments/dde932d6-9936-47d8-b226-ef112ce69b64/crop-multifeed-mouth.png#w=1035&h=780)

### Death composition miss

The left frame is sim 30.45 s, shortly before the fatal live-Dart swallow. The aperture cue is visible, but the boss is already sliding toward the lower-right edge and minimap. The right frame is sim 30.77 s, after the same-tick death receipt: the banner is legible, but the boss body and authored death seam are not usefully visible.

![Iron Maw death composition before and after](https://app.devin.ai/attachments/86fe4933-d229-4f9b-916b-07e81be2bb7a/composite-death-before-after.png#w=1280&h=360)

The first live-Dart feed shows the same framing problem in the other direction: at sim 19.87 s, still inside that feed's cue window, the boss nose/mouth is at or beyond the upper frame edge. The receipt is real, but the exact first feed is not visually readable there.

## What remains wrong or unverified

- The authored death seam/carcass visual remains unverified in ordinary player-centered framing. The receipt and banner are proven; the close authored death visual is not.
- The exact first live-Dart feed is receipt-proven but visually illegible because the mouth is off-frame during the cue.
- The feed flash is visible, but the small firebox rays and keel seam line are not separately legible at normal 720p play distance; they blend into the boss's existing orange/cyan hull lighting.
- One resource 404 console message appeared. No page error was recorded, and the unidentified 404 is not used as game evidence.

## Raw evidence

[Raw video, event report, selected frames, composites, and capture script](https://app.devin.ai/attachments/d2cadb86-f325-41a7-bf1f-2a63a0fbd20d/t4-round5-maw-jaw-clock-a.zip)

The archive includes the full Playwright video, `round5-maw-report.json`, the raw before/after frames, crops, composites, and the throwaway capture script used for this measurement.
