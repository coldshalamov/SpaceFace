# fh2-look-bodies-helios-civil-paint: Helios Station is clean painted plate with a livery band and no cyan tube

- **Player gets:** Approaching Helios, the station reads as a real civil port: ivory painted plate, a livery band in the owner's colours, lit mullioned windows. The giant cyan tube is gone.
- **Feel / skill / environment:** Feel: the one calm, orderly place. Skill: none beyond reading it as safe and civil. Environment: clean plate takes the harbour light that the berth lights job pours on it.
- **Design call:**
  - Advisor call 2: Helios's look is painted plate, livery, berth floodlights, lane beacons, stencilled berth numbers; this job is the first half (values, livery, tube); the second half is fh2-look-bodies-helios-berth-fixtures-numerals. This supersedes rc.helios-station's gunmetal albedo 0.14-0.28 call. Its mullioned windows, lane beacons, silhouette and service-bay shapes stay exactly as authored (keep list).
  - Replacement albedo by surface band (linear albedo, roughness 0.45): main plate sRGB 0xA8A496 (about 0.39), upper deck plate 0x9A9688 (about 0.32), pale cap plate 0xB4B0A2 (about 0.45); dark structure and greebles stay 0x4A4E56 (about 0.07) and are outside the 0.30-0.45 band. Livery band: 6 percent of the station's height, the owner faction's primary from FACTION_PALETTES, 0.30 albedo.
  - Delete the giant cyan tube mesh outright; nothing replaces it.
  - Budget: LOD0 triangle count no more than today's plus 10 percent; LOD1 no more than today's; texture count unchanged (vertex colour plus the existing material set). The builder reads today's counts from test/helios-station-values.test.mjs or the GLB before editing and the test pins them.
  - One X-eyed grin only, inside the service bay interior (existing prop; not moved here).
- **Build:**
1. Edit tools/blender/forge/places/trade_hub.py: plate bands, livery band from the owner palette, remove the cyan tube.
2. Publish LOD0 and LOD1; update test/helios-station-values.test.mjs to the new albedo bands and triangle caps.
3. Open world-stills adv-helios-station-t500 and confirm ivory plate, livery band, no tube.
- **Files:** tools/blender/forge/places/trade_hub.py, assets/ships/release/parts/places/place_station_trade_hub.glb, assets/ships/release/parts/places/place_station_trade_hub_lod1.glb, test/helios-station-values.test.mjs. **Lane:** assets
- **Deletes:** The gunmetal albedo call of rc.helios-station and the giant cyan tube.
- **Done means on:** Always on for Helios.
- **Check:** node --test test/helios-station-values.test.mjs; world-stills show adv-helios-station-t500, opened. Wave 0 only if that still is clean; otherwise it slips to wave 1 unchanged.
- **Budget:** 60 minutes. **Seat:** lane (assets lane)
- **Depends on:** nothing
- **Wave:** 0
