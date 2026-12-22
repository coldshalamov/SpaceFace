# World Sheet — Nyx March

```yaml
id: world_nyx
data_sector_id: sector_nyx_march
primary_faction: faction_quiet
signature_landmark: the Hush (sector-wonders.md)
work_site: The Unwritten Bridge (src/data/sectorWonders.js nyx_unwritten_bridge)
canon_refs:
  - sector-wonders.md
```


> **22 December 2026.** What is here and what you do is on [the dust](../../../../design/overhaul/world/blocks/nyx.md) now, and that page wins over this section.
## Play · Nyx March (DIRECT-SECTOR-PLAY-SHEETS, 21 Dec 2026)

*The Quiet's own country, where nothing is written down.* Index: [sector-play.md](sector-play.md).

| Part | The call |
|---|---|
| **Wonder** | **The Hush.** A violet curtain of nebula around (520, -640), its edge breathing between radius 660 and 900 on a 90 s sine. Inside it every transponder goes quiet at once. Three lamp posts (mass 300, ropeable) stand at the rim at (1420, -640), (70, 139) and (70, -1419), each a warm white light. At the centre, the **Dark Lantern** (`poi_nyx_dark_lantern`, 484, -716) stands unlit. Seen from the Pallas gate (3978, 994) as a slow-breathing violet wall with three lights on its edge. |
| **Its rule** | Inside the Hush: no marks on the glass (no target brackets, no off-screen arrows, no blips on the chart but your own), and Wanted cannot rise. Fly by eye. |
| **Its verb** | **Rope a lamp in.** A lamp post towed inside makes a pool of light (radius 260) around itself where marks come back. Park one within 60 wu of the Dark Lantern and it relights for good: from then on the Hush keeps a lit pool at its heart, and the lamp post returns to the rim. |
| **Residents** | **MOP / CL-5** (already built, `src/data/mop.js`): races you to every wreck. **Ysolde Marr**, lantern-keeper, at the east rim post (1420, -640). Want: the Dark Lantern relit. Lines: "The middle one went out. Carry it a light." / "There. Now it can see you." Pays 500 cr. **Ilse Reye**, at the Runner's Tally Post (1000, 830), where her brother Toma's name is cut. Want: Toma's skiff plate (mass 80) towed out of the Hush from (420, -560). Lines: "Toma's plate is in the quiet. Bring it out." / "He'd have hated the quiet." Pays 300 cr. |
| **Law** | The Quiet, security 0.28: one responder, about 4.6 s dispatch, and none inside the Hush. The Hush Fence crosswind (`src/data/sectorPhysicalLaws.js`) is the March's own law. |
| **Danger** | Flying blind: Reach ambushers wait in the Cut-Runner lane (1120, 760), and inside the Hush you only see what your lights show. |
| **Jobs** | Overhead: **Lamplighter's Grid** (900 cr): six dead buoys drift inside the Hush; rope each to one of six sockets on the rim. With no marks, the overhead view is the only map. Chase: **Dark Running** (1,000 cr): trail a Quiet runner between 120 and 300 wu for 75 s through the Hush, by its exhaust light alone. Losing it fails nothing. |
| **Above / below** | Under the False Gate: the never-spun ring the Nyx Fence station is built into (`station_nyx_march`, `place_nyx_false_gate`); its bore drops below the lane (DIRECT-DEEP-PLACES candidate). |
| **Look** | Hush violet `#6A4CFF`, bone white `#F2EFE6`, void black `#07060C`. One light: none of its own; the only key is the three lamps and whatever the pilot carries. Its own mood `hush_violet`; it stops sharing `neon_noir` with Tethys. |
| **Sound** | Radio hiss that drops to true silence at the curtain; inside, only the pilot's own engine and a slow, low wind. |
| **Sold only here** | **Hush Head**, 28,000 cr at Nyx Fence (`station_nyx_march`): the Quiet's own head; customs scales do not register what it holds. |
| **Rumour onward** | Bar, through the Kepler gate: "Past the March there's a station that rolled over and kept trading. Dock's on the ceiling." |
