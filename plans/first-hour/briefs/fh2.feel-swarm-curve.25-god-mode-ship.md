# fh2-feel-swarm-curve-25: At god rank the ship itself shows it: a long trail, hot barrels, bright lights

- **Rebased on b5d7be239e3:** Read GOD_RANK_TOTAL from src/data/swarmRanks.js (job 01 adds it); there is no swarmPrimitives.js. Total ranks come from swarmRankTotal(run).
- **Player gets:** As your ranks climb the ship earns it: the engine trail lengthens, gun barrels glow hot, running lights brighten, and at 12 total ranks it is unmistakable.
- **Feel / skill / environment:** Feel: you look like what you built. Skill: other players can read your rank from the ship. Environment: every glow has a source on the hull; no aura and no screen shake.
- **Design call:**
  - Three sources only, scaled by totalRanks / GOD_RANK_TOTAL (imported from swarmRanks.js): engine trail length x1 to x2.5, barrel heat glow from none to white-orange, running-light intensity x1 to x2. At total 12 the three sit at max. No aura, no ring, no shake.
  - Render owner: src/render/shipShot.js is the render utility for stills; the live ship look is in the player ship presentation (find with git grep "engineTrail" in src/render) and shipShot.js reads the same params so stills match.
- **Build:**
1. Add rank params to the player ship presentation; shipShot.js passes them for stills.
2. Stills at rank 0, 6 and 12 via world-stills; open the PNGs.
- **Files:** src/render/shipShot.js, src/render/shipMicroMotion.js, scripts/engine/world-stills.mjs. **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Any run past rank 1. No flag.
- **Check:** node scripts/engine/world-stills.mjs ranks 0, 6, 12; open the PNGs
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-08, fh2-feel-swarm-curve-07
- **Wave:** 3
