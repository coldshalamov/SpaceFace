# fh2-feel-swarm-curve-08: Bolts that grow with rank: width, muzzle flare, bounce flash

- **Player gets:** Your volley gets fatter and hotter as you stack ranks, the muzzle flares bigger, and a bounce flashes on the surface it hit.
- **Feel / skill / environment:** Feel: the screen fills with your light. Skill: you tell your shots from theirs instantly (the cool-player, warm-hostile rule already lives in boltHue.js). Environment: bounce flashes land on the rock or wall that was hit.
- **Design call:**
  - Premise corrected (critic accepted): boltHue.js already holds the one hue rule and energyBoltPool.js is already an InstancedMesh pool. This job adds only what is missing: width by total ranks (+10% per rank to a cap of +60%) as a uniform in the existing pool, muzzle flare scale by rank, and a bounce flash driven by the sim event projectile:bounced (job 01b).
  - The additive budget is shared with job 33 (6,000 GPU particles total).
- **Build:**
1. energyBoltPool.js: width uniform by total ranks.
2. Muzzle flare by rank; bounce flash at the event point, oriented by the event normal.
3. Add a strip at total ranks 0, 3 and 12 to scripts/engine/world-stills.mjs; open the PNG.
- **Files:** src/render/weapons/energyBoltPool.js, src/render/weapons/projectileGeometries.js, scripts/engine/world-stills.mjs. **Lane:** render
- **Deletes:** Nothing is replaced; no per-bolt mesh path exists to delete.
- **Done means on:** Seen from the first shot after a rank. No flag; wired into the ordinary route.
- **Check:** node scripts/engine/world-stills.mjs (ranks 0, 3, 12); open the PNG
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-02, fh2-feel-swarm-curve-01b
- **Wave:** 2
