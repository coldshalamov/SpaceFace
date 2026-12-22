# World Sheet — S1 Helios Prime

```yaml
id: world_helios
story_band: S1
canon_place: Helios Prime
data_sector_id: sector_helios_prime
primary_faction: faction_scn   # Concord; Vale's Logistics Oversight offices here
air_smell_line: "Vale's Breath — warm, full-spectrum, perfectly scrubbed air. The clean core."
temperature: 22°C
spectrum: 100%
maintenance_cycle: 48 hours — graffiti painted over before the reader can copy it down
signature_landmark: Memorial Array (poi_memorial) — the one place inner-sector grief is allowed to stay visible; licensed mourning
placement_id: place_station_trade_hub   # see design/world-identity/sectors/sector_helios_prime.md
dostoyevsky_layer:
  theme: the_double   # inverted
  expression: |
    The clean core as the player's possible future. The corruption is invisible
    because the surfaces are maintained. The men in clean stations sign the
    orders and sleep well because the orders were authorized and the paperwork
    was filed correctly. Helios is what the Pit would look like if it could
    afford the paint.
  where_it_lands: B4 (the player can nearly touch this), B7 (Choice A becomes it)
canon_refs:
  - ../../story/SECTOR-GRADIENT.md#s1-helios-prime
  - ../../story/PLACE-IDENTITY-GAP-FILL.md#s1-helios-prime
  - ../../../../design/world-identity/sectors/sector_helios_prime.md   # render/palette/GLB
appears_in_chapters: [B0, B3, B4, B7]
```

## Notes

- Helios Prime is where the grid *arrived* in year 3 — and it was the wrong grid, shelved in bay 7, gathering dust for fourteen years. The maintenance ticket ("smells faintly of machine oil") is the only record at the destination. Forty thousand people went gray, and the only record is a smell complaint.
- Vale's Logistics Oversight offices are here. The door looks like every other door. The org chart doesn't list Atmospheric Logistics Allocation. It lists Logistics Oversight.
- The star Helios is never referenced in the game text. Intentional — the star predates everything, will outlast everything, has nothing to say about what happens in its gravity well. The player starts orbiting something they never see.


> **22 December 2026.** What is here and what you do is on [the city](../../../../design/overhaul/world/blocks/helios.md) now, and that page wins over this section.
## Play · Helios Prime (DIRECT-SECTOR-PLAY-SHEETS, 21 Dec 2026)

*The clean core that files you.* Index and shared calls: [sector-play.md](sector-play.md).

| Part | The call |
|---|---|
| **Wonder** | **The Directorate Tower.** A white glass spire sunk just under the lane, root at sector-local (-1650, 2350), tip at (-1000, 1650): 955 wu long, 90 wu wide, pointing at Coalition HQ. Its roof rail runs 30 wu below the play plane, so ships fly over it; the windows glow up through the lane. 48 window rows cross its width. **Motion:** the rows light one after another root to tip, one row every 0.25 s (a 12 s sweep), each step a soft clack heard inside 600 wu; on every shift bell (sim time a multiple of 120 s) the whole tower goes dark for 1 s and relights from the root. Seen from the Ceres and Vesta gates in the first minute. |
| **Its verb** | **The Rope, at Wanted 2.** When the pilot's Wanted reaches 2 anywhere in Helios, the tip row turns Concord yellow and the **Post Lift** (a car, radius 22, mass 900) leaves the root and runs the roof rail to the tip in 40 s carrying the pilot's file; the car rides in the play plane. Rope the car and drag it 140 wu off the rail: the rail clamp snaps, the car tumbles free and spills 12 file canisters (mass 6, ropeable, throwable), and Wanted drops one level. Once per Wanted episode; the car is back at the root on the next shift bell. A light hull swings round the 900-mass car; a Pelican or heavier drags it. |
| **Lines** | Helios patrol desk, radio, first time: "Your file is lost. These things happen. Rarely twice." Second time in a save: "Lost again. We've opened a file on that." |
| **Residents** | Staged scenes, not plants. Orla is built by PLAY-DROPPED-POD and Dace by CONTENT-DACE-HOLM-TOLL; CONTENT-HELIOS-WANTS is the dockmaster's own job, "Bring me three"; nobody has built Ketty yet. **Orla Fenn** of the Lark (wants her dropped pod roped to the dock arm; 200 cr), **Dace Holm**, the miner at the far rock field (wants the Reach skiff's toll stopped), **Ketty Brask**, the salvor (wants the first wreck before you). |
| **Law** | Concord, security 0.98. The outlaw-hour ladder (PLAY-OUTLAW-HOUR): first offence a hail, second a patrol, third the full answer, three responders in 1.25 s. The Tower is the law you can see: your Wanted is a yellow row. |
| **Danger** | The law itself. The cleanest sector is the worst place to be Wanted. |
| **Jobs** | Overhead: "Glass freight — be the wall" (starter_mule step 2, 800 cr): the convoy and both raiders fit one overhead frame. Chase: "Catch Joss on the blind side" (starter_wasp step 2, 720 cr): the blind side reads from behind the ship. Both already built. |
| **Above / below** | Inside the Tower: the shaft flown upward past lit desks, the Post Lift's counterweight forty floors up (DIRECT-DEEP-PLACES). |
| **Look** | Civic white `#F4F1EA`, Concord yellow `#FFD23A`, glass cyan `#7FD6FF`. One light: a warm-white star key from the play side that makes the Tower's glass flare along its length. |
| **Sound** | Dock clamps and tug radio (FX-ROOM-SOUND-IDENTITY); when a file spills off the Post Lift, a paper-and-tin clatter. |
| **Sold only here** | Coupler Head at 4,200 cr and Twin Mount I at 1,200 cr: the cheapest shelf in the game (unchanged). |
| **Rumour onward** | Bar, through the Ceres gate: "Ceres hollowed a rock into a church. Six halves of it grind round the door. Take the Ceres gate." |
