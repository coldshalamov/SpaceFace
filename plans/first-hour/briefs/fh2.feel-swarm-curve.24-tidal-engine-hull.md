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
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 3
