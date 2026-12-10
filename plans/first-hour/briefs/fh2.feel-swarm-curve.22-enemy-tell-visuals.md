# fh2-feel-swarm-curve-22: Each enemy job lights its own tell, all in the warm family

- **Player gets:** You can tell a rushing pack from a sniper from a carrier by how its lights move, without reading a name.
- **Feel / skill / environment:** Feel: a roster with faces. Skill: tells make reads fast. Environment: lights land on hulls, with the Foundry contact shadows unchanged.
- **Design call:**
  - Per-job tells from job 21 drawn in fleetLook.js: pattern, flicker, pulse and silhouette marker only; hostile trims never leave the warm family (cool is the player and friends).
  - The shared engine_flare presentation for the nine kinds is deleted; incomingMassCue and the AI telegraph recipes that also use the name are different features and stay.
- **Build:**
1. fleetLook.js: tell renderer by job.
2. world-stills line-up of all eight jobs at play zoom (add to scripts/engine/world-stills.mjs); open the PNG.
- **Files:** src/render/fleetLook.js, src/render/vfx/actionEventRecipes.js, scripts/engine/world-stills.mjs. **Lane:** render
- **Deletes:** The shared engine_flare tell for the nine kinds.
- **Done means on:** Always on. No flag.
- **Check:** node scripts/engine/world-stills.mjs line-up of the eight jobs; open the PNG
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-21, fh2-look-bodies-hostile-warm-trims
- **Wave:** 3
