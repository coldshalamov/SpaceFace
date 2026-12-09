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
- **Lead amendment (12-09, verified at HEAD — director decisions overriding stale lines above):**
  1. **Seat: deepseek 3D route.** Per owner instruction, this visual job is built via `opencode run -m opencode/deepseek-v4.1-flash-free` from the repo root, iterated several rounds against stills (fresh wreck hot vs cooled, seams few not lava everywhere, thrown chunk lit metal). Ember subagents do not build it. Reviews stay fresh-agent tier-2.
  2. **Wreck identification:** there is no wreck row class yet. Identify wrecks by the live predicates together: `wrk_` assetId special-case (`authoredMaterialProfiles.js:309`) and/or inferred wreck role (:531) gated by wear-by-class wreck (0.90, `palettes.js:207` via `wearClassFor`). Trace the live wreck profile path first; your test must drive it (real profile application to a wreck asset), not a hand-set role.
  3. **Age owner:** cooling age comes from live wreck presentation data (death/spawn tick already streamed for wreck bodies) — trace it; never wall clock, never new sim state. Per-wreck age must not share one birth uniform across wrecks of different ages: the shared-material dedupe (`:475`) must clone per wreck or store a per-wreck uniform cell — pick the smallest honest mechanism and prove two wrecks of different ages cool independently in the test.
  4. **Seams:** procedural, no asset — thresholded noise bands in shader following the roughness-breakup pattern (`:47`), 3–5 seams. No mask files.
  5. **Dropped:** the pooled-light clause is deleted (glow is emissive uniform only, no lights). `rc.flip-wrecks` does not exist — drop that claim. Cap correction: live cap is `ARENA_WRECK_CAP=8` / `MAX_PER_SECTOR=8` (`aftermathWrecks.js:46,56`), not 40.
  6. Files may grow only along the traced live wreck path (e.g. the caller that applies profiles to wrecks) — name every added file in the report; do not edit sim systems to add ticks.
- **Budget:** 60 minutes. **Seat:** deepseek (amended)
- **Depends on:** fh2-look-bodies-wear-by-class
- **Wave:** 3
