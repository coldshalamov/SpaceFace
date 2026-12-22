# World Sheet — Kepler Scar

```yaml
id: world_kepler
data_sector_id: sector_kepler_scar
primary_faction: faction_reach
signature_landmark: the capsized station (sector-wonders.md)
canon_refs:
  - sector-wonders.md
```


> **22 December 2026.** What is here and what you do is on [the dead canyon](../../../../design/overhaul/world/blocks/kepler.md) now, and that page wins over this section.
## Play · Kepler Scar (DIRECT-SECTOR-PLAY-SHEETS, 21 Dec 2026)

*A market that turned over and kept the till open.* Index: [sector-play.md](sector-play.md).

| Part | The call |
|---|---|
| **Wonder** | **The capsized Scar Bazaar** (`station_kepler_scar`, -520, 720): the whole station drawn upside down, roof toward the void below, its berth lights on what is now its ceiling. Its broken mast hangs down and out toward the radiation scar, its tip swaying ±6° on a 40 s swell; the mast tip is **the Hook**, a fixed rock (radius 30) at (-300, 300). The bazaar's signs read upside down. Seen from the Nyx gate (2365, -3548) as an inverted lit city. |
| **Its verb** | **Swing on the Hook.** The Hook is a fixed anchor like any asteroid: rope it, orbit, let go, and the swing throws the pilot across the radiation scar (centre 200, -300, radius 900) in a few seconds instead of a long, burning crossing. The first time, the bazaar's rigger on radio: "Everybody swings. The scar takes the slow." |
| **Residents** | **RECEIPT / PR-8** (already built, `src/data/receipt.js`): prints a receipt for every hull you retire. **Cass Imre**, ceiling-dock rigger, skiff at (-620, 900). Want: the crane jib that fell off the ceiling (mass 700, drifting at (-900, 1300)) parked within 100 wu of her skiff. Lines: "Crane fell up. Bring it back down." / "Hung right way down. Good." Pays 700 cr. **Toller Grist**, salvage diver at the Tow Marks (-916, 344). Want: one plate (mass 220) from the dead corvette ring inside the scar at (-100, -150), towed to the Tow Marks. Lines: "Ring's still hot. Pull one plate out." / "Hot plate. Cold money." Pays 600 cr. |
| **Law** | Reach, security 0.12: one responder, about 5.4 s dispatch, and it answers to the clans, not to a code. |
| **Danger** | The radiation scar (200, -300), radius 900, and the debris field (-700, 500), radius 700, between the bazaar and the gates. |
| **Jobs** | Overhead: **Ceiling Freight** (900 cr): eight crates (mass 200) float under the capsized hull; rope each up into the ceiling cargo mouth at the berth. Eight crates and an upside-down mouth fit one overhead frame. Chase: **Hook and Go** (1,000 cr): a Reach skiff runs off with a roll of receipts for the Orcus gate (1034, 4137); swing on the Hook to cut across the scar and ram or rope it before it is within 600 wu of the gate. Losing it fails nothing. |
| **Above / below** | Inside the capsized bazaar: the ceiling dock and the inverted halls flown upside down (DIRECT-DEEP-PLACES candidate). |
| **Look** | Scar green-white `#C8FFB0`, rust `#8A3B1E`, bazaar magenta `#FF4FB8`. One light: the scar's radiation glow from below as the key, the bazaar's signs as the fill. Its own mood `scar_capsize`; it stops sharing `forge_heat` with Vesta. |
| **Sound** | Geiger crackle rising toward the scar, the mast groaning on each swell, receipt-printer chatter from the berth. |
| **Sold only here** | **Barb Head**, 18,000 cr at the Scar Bazaar, no Swarm unlock needed here: the Reach's own hook for light ships. |
| **Rumour onward** | Bar, through the Sker gate: "Sker keeps a wall. A plate for every ship the Reach ever killed. Room for yours." |
