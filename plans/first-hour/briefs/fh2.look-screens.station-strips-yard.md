# fh2-look-screens-station-strips-yard: Hub strips are worn steel at yards and outlaw stations

- **Player gets:** At a yard or outlaw station the strips read as soot-stained steel with an amber hazard rule.
- **Feel / skill / environment:** Feel: trouble looks like trouble. Skill: read who runs a place. Environment: matches the worn Foundry look of the yard exteriors.
- **Design call:** Advisor call 2 (yards and outlaws wear the Foundry look) applied to the hub. Branch `[data-station-owner="yard"]` (the civil job sets the attribute). Colours from the Foundry's existing wall steel and hazard-amber tokens (the same ones `fh2-look-bodies-foundry-wall-dark-steel` uses; by token name, no new hex). 1 px scuff edge as an inset box-shadow, amber chevron rule as a repeating-linear-gradient on the strip top edge, bone text.
- **Build:**
1. In `stationStandard.js` add the yard branch rules.
2. Shoot a yard station (the bench's yard fixture) for `station-hub,station-market`; open the PNGs.
- **Files:** `src/ui/orrery/stationStandard.js`, `src/ui/station/stationStyles.js`. **Lane:** screens
- **Deletes:** Nothing further.
- **Done means on:** Every dock at a yard or outlaw station.
- **Check:** `node scripts/ui-bench.mjs --shot=station-hub,station-market --walk` on the yard fixture.
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** fh2-look-screens-station-strips-civil
- **Wave:** 3
