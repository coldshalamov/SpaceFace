# World Sheet — Nereid Shoal

```yaml
id: world_nereid
data_sector_id: sector_nereid_shoal
primary_faction: faction_free   # ice crews under the Independent Flag
signature_landmark: the Shoal (sector-wonders.md)
work_site: The Ship Inside the Ice (src/data/sectorWonders.js nereid_ship_in_ice)
canon_refs:
  - sector-wonders.md
```


> **22 December 2026.** What is here and what you do is on [the town under the ice](../../../../design/overhaul/world/blocks/nereid.md) now, and that page wins over this section.
## Play · Nereid Shoal (DIRECT-SECTOR-PLAY-SHEETS, 21 Dec 2026)

*A shallow sea of ice that the sun eats while you tow it.* Index: [sector-play.md](sector-play.md).

| Part | The call |
|---|---|
| **Wonder** | **The Shoal.** A field of ice floes, 24 simulated (mass 200 to 1,800) and 160 render-only, spread within 900 wu of (-300, -500), riding a tide of 0.6 wu/s that runs +z and reverses every 300 s of sim time. Three bergs anchor it, fixed like asteroids: **the Matron** (-700, -900) radius 150, **the Bishop** (-300, -150) radius 120, **the Ledger** (-150, -420) radius 130. The star sits low in the west (sector-local -x). Each berg throws a **shadow lane** 1,400 wu long toward +x, as wide as the berg. The Ledger's lane runs straight to the waystation's scale pad at (800, -460). The floes glitter in the light and go dull blue in shade: the lanes read from the Tethys gate (-3802, -634) as dark stripes across a bright sheet. |
| **Its verb** | **Tow in the shade.** Any Shoal ice body the pilot holds on the Rope loses 1.2 % of its cut mass per second while in sunlight, down to 40 %, and loses nothing in a shadow lane. Parked within 80 wu of the scale pad below 20 wu/s for 2 s, it is weighed and paid at 1 cr per 2 mass, and the block is gone. The weight reads on the toast in the clerk's voice. A pilot learns the lanes: shade to shade, crossing the sunlit gaps fast. |
| **Lines** | Scale pad, on weighing: "Twelve-forty on the pad. Sun took the rest." (numbers spoken as words; the paid amount is the receipt, not a fight readout). |
| **Residents** | **Nell Dunn**, scale clerk at the pad. Want: one block that arrives with 95 % or more of its cut mass. Lines: "Bring me a block that remembers its weight." / "Ninety-six. Shade run. I'll tell no one." Pays 1,000 cr once. **Pell Odegard**, ice boss, skiff at the claim (-780, 920). Want: a broken-loose calf (mass 1,800) that spawns drifting at (-780, 20), parked within 120 wu of the claim below 20 wu/s within 300 s. Lines: "Calf broke loose. Eighteen hundred of it. Bring her back." / "She's home. Drinks on the Flag." / timeout "Gone to the sun. Next one." Pays 900 cr. **Arn Seddy**, melt gambler, skiff at (300, -1300). Want: a bet. Lines: "Two hundred says your next block lands under half." Then on the next weighing: kept half or more, he pays 400 cr: "Shade runner. Should've known." Under half, nothing is charged: "Sun's my partner. Always was." |
| **Law** | The Independent Flag, security 0.30: one responder, about 4.5 s dispatch; ice crews look after their own. |
| **Danger** | The Shoal Squeeze (`src/data/sectorPhysicalLaws.js`): the dense floe field at (520, -680), radius 720, closes on anything that stops. |
| **Jobs** | Overhead: **The Calving** (120 cr per calf, eight calves): the Matron calves eight blocks (mass 400) over 90 s; each drifts toward the squeeze field; push each into a berg's shade (within 600 wu of the berg) before it comes within 400 wu of the field's centre, where it shatters. Eight blocks and three shade edges fit one overhead frame. Chase: **Cold Run** (1 cr per mass delivered): tow a 1,400-mass block from the Matron to the pad within 150 s; the shade lanes do not join, so the run is shade, sprint across light, shade again; the next shade edge reads from behind the ship. |
| **Above / below** | Under the Shoal: the Ship Inside the Ice's keel hangs below the floe sheet into dark water-blue ice (DIRECT-DEEP-PLACES candidate). |
| **Look** | Ice white `#E8F6FF`, deep shoal teal `#0F3A4A`, low-sun gold `#FFE2A8`. One light: a grazing star key from the west, very low, so every floe throws a long shadow. Its own mood `shoal_glare`; it stops sharing `pale_ice` with Haumea and Eris. |
| **Sound** | Glassy creak of floes, a bright tinkle of melt in sunlight that cuts to silence the moment a tow enters shade. |
| **Sold only here** | **Bell Head**, 30,000 cr at Nereid Waystation (`station_nereid`): a slam throws a shockwave that shatters crystal; the ice crews crack floes with it. |
| **Rumour onward** | Bar, through the Io gate and on to Pallas: "Io gate, then Pallas. There's a loom out there holding a moon that isn't there." |
