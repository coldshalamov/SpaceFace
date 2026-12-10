# fh2-feel-swarm-curve-24: Tidal Engine gets its own hull

- **Player gets:** The Lagrange boss is a ring-and-core engine you can read as a gravity well, not a renamed dreadnought.
- **Feel / skill / environment:** Feel: a machine with a hole in the middle. Skill: the ring light is the pull tell, readable at play zoom. Environment: the core is the target for the thrown mass in job 23.
- **Design call:**
  - Silhouette: a thick toroidal ring about 1.4x the iron kraken hull length, with an open core cage and four radial spokes carrying running lights; ring light is the tell emitter (job 23). 2 LODs plus the base, ring panel in worn Foundry steel with a hazard band.
- **Build:**
1. Use the forge-graphics skill and the Blender route (docs/visual-assets/README.md): author assets/ships/parts/wholeships/tidal_engine.glb plus _lod1 and _lod2, add the entry to assets/ships/parts/parts_manifest.json and the render package, point the bossDressing id tidal_engine (src/render/lawArenaDressing.js) at it.
2. Open two stills: play zoom and close.
- **Files:** assets/ships/parts/wholeships/tidal_engine.glb, assets/ships/parts/parts_manifest.json, src/render/lawArenaDressing.js. **Lane:** assets
- **Deletes:** The renamed dreadnought stand-in for this boss.
- **Done means on:** The Lagrange boss. No flag.
- **Check:** world-stills of the boss at play zoom and close; open the PNGs
- **Lead amendment (12-09, verified at HEAD — overrides wiring mechanism above):**
  1. **Seat: deepseek 3D route** (`opencode run -m opencode/deepseek-v4.1-flash-free`, Forge/Blender authoring, iterate several rounds on stills). Audit reprioritizes playerValue 3->2.
  2. **Mechanism corrected:** `bossDressing` is NOT a GLB pointer — tidal_engine today is a procedural overlay (`buildTidalVanes`, lawArenaDressing.js:994, BOSS_BUILDERS:1532) on shared dreadnought hull resolved via `hullId:'dreadnought_boss'` (lagrangeLevel.js:180, lagrangeCrucible.js:18-21) -> enemy def dreadnought_boss (enemies.js:228-231, collisionRadius 60) -> cooked archetype leviathan_production_v1.glb. Repointing lawArenaDressing alone changes nothing visible. Required outcome: a per-boss hull swap for the Lagrange boss ONLY — new hullId/archetype record resolving to tidal_engine.glb, other bosses keep their hulls; sim collision radius stays 60 (visual hull sized to match, report actual radius vs sim). Expanded files as traced: lagrangeLevel.js, lagrangeCrucible.js, enemies.js, cooked archetype tables, manifest/release/package/census via publish — name every file you touch in report.
  3. **Authoring:** tidal_engine.glb + _lod1 + _lod2 (thick torus ring, genuinely open core cage readable as hole at play zoom, four spokes with running lights, worn Foundry steel + hazard band, ring light is job-23 tell emitter — geometry emissive seat only, job 23 wires behaviour). "1.4x iron kraken" is unverifiable (no kraken GLB) — size ring to sim radius 60 instead (~120 WU diameter class, report yours).
  4. **Checks:** `node tools/blender/forge/publish.mjs tidal_engine`; `npm run perf:assets`; `npm run check:asset-census`; `npm run check:render-package-encoding`; `node scripts/fleet-look.mjs --file=<release glb> --views=close,top`; PLUS live Lagrange boss still (world-stills, game-lock) proving swap reached game. Iterate until: open core reads as hole, spokes/lights visible, no floating/clipped/z-fight, silhouette holds beside fleet best at close zoom.
  5. lawArenaDressing.js dirty is line-ending flip only — preserve endings, never commit the flip.
- **Budget:** 90 minutes. **Seat:** deepseek (amended)
- **Depends on:** none
- **Wave:** 3
