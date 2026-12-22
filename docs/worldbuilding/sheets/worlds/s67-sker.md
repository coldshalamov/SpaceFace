# World Sheet — S6–S7 Skerris Deep

```yaml
id: world_sker
story_band: S6–S7
canon_place: Skerris Deep
data_sector_id: sector_sker_haven
primary_faction: faction_reach   # pirate haven; gate-camped
air_smell_line: "Container scrap and stolen plates. Air canisters sold alongside everything else; nobody asks the secondary-market question."
temperature: 10–11°C
spectrum: 55%
maintenance_cycle: pirate-haven persistence — graffiti stays until the crew that wrote it moves on
signature_landmark: Skerris Black Market (station_sker / place_station_blackmarket)
placement_id: place_station_blackmarket
dostoyevsky_layer:
  theme: suffering_as_epistemology_redeemed_and_refused   # the air-canister economy
  expression: |
    Skerris is where the Quiet's pressurized canisters sell alongside
    everything else. Nobody asks where the canisters come from. Nobody wants
    to know. The canister economy is the suffering-as-epistemology in
    commerce form — everyone breathing the markup knows, and the knowing
    changes nothing, because the alternative is the Slow Gray.
  where_it_lands: B5 (smuggling context), B6 (the canister trade)
canon_refs:
  - ../../story/SECTOR-GRADIENT.md#s6s7-cinder-skerris-deep-outer-industrial
  - ../../story/PLACE-IDENTITY-GAP-FILL.md#s6s7-skerris-deep
  - ../../../../design/world-identity/sectors/sector_sker_haven.md
appears_in_chapters: [B5, B6]
```

## Notes

Skerris Deep is the pirate-haven sector. The "secondary market in breathable air" (the Quiet's ATMO TOKEN brokerage) is most visible here. The canisters are physical representations of ATMO TOKENS — buying them proves to Vale's allocation system that the sector is solvent. The price on request is always higher than Vale's division charges for the same canister weight. The buyer is paying for anonymity, not the air.


> **22 December 2026.** What is here and what you do is on [the hanging ships](../../../../design/overhaul/world/blocks/sker.md) now, and that page wins over this section.
## Play · Sker Haven (DIRECT-SECTOR-PLAY-SHEETS, 21 Dec 2026)

*A pirate haven that keeps the score in steel.* Index: [sector-play.md](sector-play.md). Code sector `sector_sker_haven`.

| Part | The call |
|---|---|
| **Wonder** | **The Trophy Wall** at Vane's Tally (660, -360): a 600 wu rack of Reach trophy plates hung on chains, 64 plates, each 6 by 3 wu, every one a ship the Reach killed. **Motion:** the plates sway on their chains; a hull passing within 80 wu sets a row clinking, and the whole wall breathes in the gate wind on a 20 s swell. Seen from the Pallas gate (2274, -3411) as a red-lit cliff. |
| **Its verb** | **Your plate, roped off the wall.** When the pilot dies in Sker Haven, a new red plate with the pilot's ship name hangs in the wall's last slot on the next visit. Rope it and pull it 120 wu from its slot: the chain snaps. Reel it within 40 wu of the hull and hold for 1 s: it bolts on. From then on the plate rides the pilot's hull everywhere, and its slot on the wall stays empty. The Reach's line, radio, on the snap: "You're stealing from a museum." Taken once; never hangs again. |
| **Residents** | **BOUNCER / DR-0** (already built, `src/data/bouncer.js`). **Kessa Thorn**, plate-cutter, crane skiff at (760, -260). Want: a fresh plate (mass 70) cut from the Bounty Wrecks (1180, 920) towed within 60 wu of the wall's open slot. Lines: "Every hull the Reach took gets a plate." / "Hung straight. They'll argue about it." Pays 400 cr. **Ma Sprocket**, Pitborn Cull announcer, yard tug at the Bounty Tally (1300, 850). Want: throw a ballast ball (mass 500) between her two hoop posts (120 apart) at 150 wu/s or more. Lines: "Heavy's honest, babies! Count 'em!" / "Ball forty-one's got your name now." Pays 300 cr. |
| **Law** | None. Security 0.08: no responders. The only rule is BOUNCER's ring: no guns within 300 wu of the bazaar; rocks are fine. |
| **Danger** | The Reach itself: gate camps at the Pallas and Kepler gates, and dense rock fields that make every fight a pinball. |
| **Jobs** | Overhead: **Clear the Ring** (800 cr): eight rocks (mass 300 to 900) drift into BOUNCER's ring; Shove or throw each out past 300 wu within 120 s without firing a gun. The ring and all eight rocks fit one overhead frame. Chase: **Plate Run** (1,200 cr): a Reach runner tears a plate off the wall and runs for the Veil gate (4090, 292); rope the plate off his back or ram him before he is within 600 wu of the gate. Losing him fails nothing. |
| **Above / below** | The Trophy Wall's crane well, where the cutters work below the lane (DIRECT-DEEP-PLACES candidate). |
| **Look** | Reach red `#E0312B`, sodium `#FFB347`, plate steel `#4A4F57`. One light: sodium floods from the bazaar as the key; the wall lit from below in red. Sker keeps `sodium_yard`. |
| **Sound** | The Sker bed's gate wind and Cull crowd roar bleeding from the bazaar; a chain snap when a plate comes off the wall. |
| **Sold only here** | **Evidence Clamp**, 52,000 cr at the Sker Bazaar: Concord stock off the Reach's impound shelf. Staples two objects together. |
| **Rumour onward** | Bar, through the Veil gate: "Through the Veil gate the Vael light the nebula like a stage. Curtains wider than this whole haven." |
