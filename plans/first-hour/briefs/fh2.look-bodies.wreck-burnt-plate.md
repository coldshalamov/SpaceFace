# fh2-look-bodies-wreck-burnt-plate: Wrecks read as burnt-out plate with hot seams, and the pieces you throw are lit

- **Player gets:** A killed hull's wreck is scorched dark plate with a few glowing seams that cool over a few seconds, and the chunk you rope and throw is clearly lit metal, not a flat silhouette.
- **Feel / skill / environment:** Feel: you made this; it is still hot. Skill: a fresh glowing wreck is the one worth grabbing before it cools. Environment: wrecks are the second most thrown mass in Swarm.
- **Design call:**
  - Advisor call 2: wreck wear is the heaviest (0.90 from wear-by-class); this job carries the title wreck's material language (the best-lit body in the frames) to Swarm wrecks and hulk fragments.
  - Surface: albedo scaled to 0.55 of the source hull, toward 0x2a2622 by wear; 3 to 5 seam masks per wreck glow ember 0xff6a2a at HDR 1.8 and cool to 0.2 over 6 s of presentation time from the wreck's spawn tick (a uniform driven by age, no sim state). Under reducedFlash the glow is a steady 0.8.
  - Wrecks and pods are look rows now (rc.flip-wrecks: the runtime geometry merge is gone), so this is a material profile on the wreck class in authoredMaterialProfiles.js, not a mesh build; colliders and wreck qualification are untouched.
  - Cap: the existing 40-chunk cap holds; the glow is a per-instance uniform, not a light (at most 4 nearest fresh wrecks request a pooled light of range 40).
- **Build:**
1. In authoredMaterialProfiles.js add the wreck class profile (find the wreck rows with git grep -n -i wreck src/render/authoredMaterialProfiles.js) and the age-cooled emissive uniform.
2. Test (test/wreck-burnt-plate.test.mjs): the glow at age 0 is 1.8 and at age 6 s is 0.2; the reducedFlash value is steady.
3. Open foundry-r12-t300 and foundry-r12-t700 stills and find a fresh wreck.
- **Files:** src/render/authoredMaterialProfiles.js, test/wreck-burnt-plate.test.mjs. **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Always on for every Swarm and Adventure wreck.
- **Check:** node --test test/wreck-burnt-plate.test.mjs; world-stills foundry-r12-t300 opened.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-look-bodies-wear-by-class
- **Wave:** 3
