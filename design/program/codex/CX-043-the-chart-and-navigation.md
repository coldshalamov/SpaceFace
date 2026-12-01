# CX-043: The chart and navigation. A map you can read in a second, and travel that never gets you lost

Chunk: D/I · Wave 4 · Owners: the chart and starmap screens (bench `chart`, `chart-galaxy`, `chart-route`,
`chart-local`, `starmap`), the minimap (HUD), the autopilot and route follower, and memories `chart-map-pass` and
`spaceface-star-chart-art-direction`

## Build
1. **One map language** across the minimap, the local chart and the galaxy chart:
   - the same glyph per thing (station, yard, job target, rival, danger), never a ring (2026-11-28);
   - the same colours as the HUD finish (CX-055).
2. **Read in one second:** the chart opens on the current objective with a route line, your yards lit, and danger
   shaded by area (CX-034's danger levels).
3. **Plot and go:**
   - click or select a destination, `Plot`, and the autopilot flies the lane;
   - any steer takes over (the existing "steer to take over");
   - arrival stops at the berth (the ADV-BERTH-1 behaviour).
4. **No lost player:** the objective tracker always shows the next step with distance and ETA, and updates on arrival
   (ADV-BERTH-1 fixed one stale case: audit every objective kind).

## Targets
| Target | Measure |
|---|---|
| All chart bench shots pass at desktop and phone sizes | the bench |
| The route bot can travel to every first-hour destination with Plot and arrive within its berth range | the bot |
| 0 stale objective distances after arrival across all objective kinds | the bot plus tests |

## Don'ts
- No rings, no spreadsheet lists as the main chart content.
