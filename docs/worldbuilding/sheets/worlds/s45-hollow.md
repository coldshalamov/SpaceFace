# World Sheet — S4–S5 Hollow Station

```yaml
id: world_pallas
story_band: S4–S5
canon_place: Hollow Station
data_sector_id: sector_pallas_drift
primary_faction: faction_mts   # Voss territory; MTS-adjacent
air_smell_line: "Sodium light and welded-on hope. Asymmetric scrap terraces. Graffiti layers are the maintenance schedule."
temperature: 12–15°C
spectrum: 70%
maintenance_cycle: every 10 days — graffiti stays up long enough to accumulate layers
signature_landmark: Smuggler Den (station_smuggler / place_station_blackmarket)
placement_id: place_station_blackmarket
dostoyevsky_layer:
  theme: suffering_as_epistemology_redeemed_and_refused   # Voss's map of sealed shafts
  expression: |
    Hollow is where Voss files the exhausted claims and keeps the private map
    of sealed shafts. The graffiti layers — new text over old, some
    contradicting itself — are the maintenance schedule and the historical
    record. The oldest text is about the Pit. The people who came from the
    Pit settled this band first.
  where_it_lands: B1 (Voss's claim filing)
canon_refs:
  - ../../story/SECTOR-GRADIENT.md#s4s5-hollow-station-bourse-contested-sectors
  - ../../story/PLACE-IDENTITY-GAP-FILL.md#s4s5-pallas-drift-hollow-station
  - ../../../../design/world-identity/sectors/sector_pallas_drift.md
appears_in_chapters: [B1, B6]
```

## Notes

Hollow Station is the layer where the graffiti accumulates longest (10-day maintenance). The contested-jurisdiction nature (Concord and Reach both claim Gate 5 in this band) makes it the half-measure sector — "everything is a half-measure that somehow keeps working, the way a bad weld holds until the first pressure spike."


> **22 December 2026.** What is here and what you do is on [the stones](../../../../design/overhaul/world/blocks/pallas.md) now, and that page wins over this section.
## Play · Pallas Drift (DIRECT-SECTOR-PLAY-SHEETS, 21 Dec 2026)

*A trade hub that floats inside a machine nobody built.* Index: [sector-play.md](sector-play.md). Code sector `sector_pallas_drift`.

| Part | The call |
|---|---|
| **Wonder** | **Ravel's loom and its ghost moon.** Around Ravel's anchor (sector-local -940, 620; `poi_ravel`) 24 loom stones (mass 400, radius 22) sit in 25 slots on a ring of radius 520 (one slot stands empty: its stone wandered) at the play plane, and 160 render-only stones make a slow ghost-moon shell (radius 480, turning 0.02 rad/s) above it. **Motion:** one weave pick every 9 s: slot `(floor(simTime / 9) * 7) % 25` swings out from its slot to radius 600 and back over 4 s, trailing a thread of light to the anchor. The shell glows in the first frame from the Ceres gate (2047, -3070). The Quiet's Smuggler Den (-1080, 540) moors inside the ring. |
| **Its verb** | **Rope a stone out and let go.** A stone pulled more than 60 wu from its slot is loose. Released within 300 wu of its slot, it flies home at 120 wu/s on a straight line and hits whatever is between: a skiff, a rock, the pilot. Released farther out, it stays loose where it stops. A pilot learns to fire stones by parking an enemy between a stone and its slot. The 16 loom teeth of the Eye relic (CONTENT-RELIC-SITE-EYE) hang 70 above the same anchor; these stones never touch them. |
| **Residents** | **Odile Varn**, loom-weaver, skiff at (-300, 620). Want: stone 25 wandered to the Off-Books Berth (250, 1350); fly it within 300 of the ring and let go. Lines: on approach "One wandered off to the Berth. It knows the way back." On the stone's return "Twenty-five of twenty-five. Hear that?" Pays 500 cr. **Bram Kettle**, the Den door, skiff at (-900, 420). Want: a sealed crate (mass 300) left in the third Archipelago hulk (`den_arch_c`) towed to within 120 wu of the Den. Lines: "Crate's in the third hulk. Drift Market can't see it." / "Never here. Neither were you." Pays 650 cr. **The Drift Auction** (encounter 1306, already built). |
| **Law** | Meridian Trade Syndicate, security 0.42: one responder, about 4 s dispatch. Inside the loom ring the Den's rule holds: no one shoots at the Den. |
| **Danger** | The nebula at (400, 600), radius 800: sensors fog and the loom stones come home through it unseen. |
| **Jobs** | Overhead: **The Auction Floor** (100 cr per lot, nine lots): nine lot crates (mass 250) drift out of a pen (radius 120) at the Mess Line (900, -1100) while two bidder tugs try to drag them away; box each back into the pen before a tug takes it past 600 wu. Nine lots and two tugs fit one overhead frame. Chase: **The Quiet Bell** (1,100 cr): trail a Quiet courier between 120 and 300 wu for 90 s through the Archipelago hulks; it cuts through hulk gaps that read only from behind the ship. Losing it fails nothing. |
| **Above / below** | The loom's teeth above the anchor: the Eye's relic place (DIRECT-RELIC-CANON). |
| **Look** | Loom silver `#C9D3E6`, thread violet `#9D7BFF`, nebula teal `#1F6F78`. One light: cold blue-white from the far star, the loom's threads the only warm-ish glow. Pallas keeps `cold_drift`. |
| **Sound** | Low drone of the loom, a plucked-string twang on every weave pick, market chatter near the Drift. |
| **Sold only here** | **Index Head**, 46,000 cr at Drift Market (`station_drift`): an Archive head that came through the Drift Auction; reads who owned the body you hold. |
| **Rumour onward** | Bar, through the Nyx gate: "Past the Nyx gate there's a stretch where every transponder dies at once. Locals call it the Hush." |
