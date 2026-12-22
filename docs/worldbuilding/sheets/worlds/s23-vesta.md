# World Sheet — S2–S3 Vesta Forge

```yaml
id: world_vesta
story_band: S2–S3
canon_place: Vesta Forge (industrial ring)
data_sector_id: sector_vesta_forge
primary_faction: faction_dmc
air_smell_line: "Slag-radiation signage everyone learns to ignore. Forge cranes and radiator fins."
temperature: 18°C ( forge heat spikes locally)
spectrum: yellow-white, cut with forge glow
maintenance_cycle: 96 hours
signature_landmark: Forge Foundry (station_forge / place_station_fab)
placement_id: place_station_fab
dostoyevsky_layer:
  theme: crime_without_punishment_system_stolen   # the module-craft layer
  expression: |
    Where the modules and ship parts are made — including the double-pass
    welds' legitimate cousins. The forge is the layer where repair and
    sabotage share a torch. Hazard signage everyone learns to ignore is the
    local form of the system-stolen-punishment: the warning is posted, the
    warning is filed, the work continues.
  where_it_lands: B3 (ship purchase context)
canon_refs:
  - ../../story/PLACE-IDENTITY-GAP-FILL.md#s2s3-vesta-forge
  - ../../../../design/world-identity/sectors/sector_vesta_forge.md
appears_in_chapters: [B3]
```

## Notes

Vesta Forge is the module-craft and ship-manufacture band. B3 (Bigger Boat) contexts it: the player buys a tier-2 hull here, sees the ship named VARIANCE ADJUSTMENT in the shipyard (Kessler's terminology), and the B3 comms popup from Vale arrives. The forge's slag-radiation is the local expression of "the work is hard. The work is also not why."


> **22 December 2026.** What is here and what you do is on [the river of metal](../../../../design/overhaul/world/blocks/vesta.md) now, and that page wins over this section.
## Play · Vesta Forge (DIRECT-SECTOR-PLAY-SHEETS, 21 Dec 2026)

*A furnace that sells you the parts that break you.* Index: [sector-play.md](sector-play.md).

| Part | The call |
|---|---|
| **Wonder** | **The Furnace Crown** and **the Pour** off its lip (FX-SECTOR-WONDER, unchanged): a fall of glowing slag dropping below the lane; a body thrown into it is gone. Morrowglass's hatch (min 105) is the first-two-hours door; the Pour is the hours 3+ sight. |
| **Residents** | Already built: **the Blind Welder** (`src/data/encounters/1305-the-blind-welder.js`), **Pallet Jack** (`371-pallet-jack.js`), **Slate** at the Forge Foundry (dir.cast-sheets.md: "your hull back on his bench"). |
| **Law** | Drift Miners Collective, security 0.60: two responders, about 3.25 s dispatch. Inside the yard the Forge's own skiffs answer first. |
| **Danger** | The Pour and the radiation lane; the Slag Bowl's heat lanes make thrown bodies hot. |
| **Jobs** | Chase: **The Needle** (CONTENT-TWO-VIEW-JOBS, 1,100 cr). Overhead: **Crown Feed** (CONTENT-CORE-VIEW-PAIR, 1,000 cr): six ore skips (mass 260 each) drift from the Reject Run (1500, -900) toward the Pour on a slow current; Rope, Shove or throw each into the Crown's intake mouth before it falls; each lost skip costs 150. Six moving bodies and one mouth read in one overhead frame. |
| **Above / below** | Below the Pour, where the slag cools into a floor (DIRECT-DEEP-PLACES); the Morrowglass lower deck is already built (CONTENT-UNDERDECK-*). |
| **Look** | Furnace orange `#FFC98F`, slag red `#E0461E`, cooling teal `#2FE0D0`. One light: the Crown's stacks as the key, orange from below, against teal rim (existing forge_heat mood). |
| **Sound** | Sawtooth forge bed (E phrygian), stack roar from the Crown, a slag hiss where the Pour meets the dark. |
| **Sold only here** | **Weld Head**, 20,000 cr at the Forge Foundry: sticks what you hold where it touches; the Foundry's welders swear by it. |
| **Rumour onward** | Bar, through the Tethys gate: "Tethys, then the Nereid gate. Ice out there melts in the sun. The scale knows." |
