# fh2-look-bodies-helios-berth-fixtures-numerals: Helios berths get lamp masts, lane beacon posts and stencilled numbers 1 to 4

- **Player gets:** Four numbered berths, each with a floodlight mast and a stencilled berth number on the apron plate, and the station's name stencilled on its hull; the numbered berth reads as your berth from the approach.
- **Feel / skill / environment:** Feel: a lawful, watched harbour. Skill: the number tells a new pilot which berth is theirs. Environment: the fixtures are the nodes the berth work lights job turns into real pooled light.
- **Design call:**
  - Advisor call 2: Helios's look includes "berth floodlights, lane beacons, stencilled berth numbers"; "Tags stay in the service bays." This job authors the fixtures; fh2-look-world-helios-berth-work-lights makes them light the world and binds the node names below, so those names are fixed: `Light_Berth_1..4` (mast-head lamp housing, emissive amber 0xffc890) and `Beacon_Lane_1..4` (post with a green lens).
  - Numerals: stencilled berth numbers 1 to 4 on the apron plate beside each mast through tools/blender/forge stencil.stamp, bone 0xe8e2cc at 0.9, 4 WU tall. Station name: one stencilled word on the hull near the livery band, same stencil face.
  - The berth flip (fh2-content-first-hour-helios-berth-window) lands first; berth numerals and floodlights only land after it, as the board ruled.
  - Triangle budget: the four masts and four beacon posts add no more than 600 triangles to LOD0 and none to LOD1 (LOD1 carries the lamp heads as emissive quads only).
- **Build:**
1. Edit tools/blender/forge/places/trade_hub.py: the eight fixture nodes, the numerals and the name stencil.
2. Publish LOD0 and LOD1; extend test/helios-station-values.test.mjs to assert the eight node names exist and the triangle caps hold.
3. Open adv-helios-station-t500 and confirm numerals and masts read.
- **Files:** tools/blender/forge/places/trade_hub.py, assets/ships/release/parts/places/place_station_trade_hub.glb, assets/ships/release/parts/places/place_station_trade_hub_lod1.glb, test/helios-station-values.test.mjs. **Lane:** assets
- **Deletes:** Nothing.
- **Done means on:** Always on for Helios.
- **Check:** node --test test/helios-station-values.test.mjs; world-stills show adv-helios-station-t500, opened.
- **Budget:** 70 minutes. **Seat:** lane (assets lane)
- **Depends on:** fh2-look-bodies-helios-civil-paint, fh2-content-first-hour-helios-berth-window
- **Wave:** 1
