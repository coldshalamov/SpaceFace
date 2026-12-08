# fh2-look-bodies-swarm-base-zoom: Swarm frames a little tighter so every hull reads bigger

- **Player gets:** Enemies, the Hitch and the grin on its deck are about 15 percent larger on screen in Swarm, so hulls read as ships and not as specks; the fight still fits the horde.
- **Feel / skill / environment:** Feel: closer to the brawl. Skill: reading a Wasp's heading at a glance. Environment: rocks and wrecks you throw are bigger targets.
- **Design call:**
  - Advisor call 1: "Enemy readability: try a tighter Swarm base zoom first (render only, two stills)." Advisor call 2: "Zoom: a tighter Swarm base zoom, as call 1 ruled." Today `swarmFrame = Math.sqrt(1.6)` in src/render/tabletopPolicy.js:1578 widens the Swarm view to 1.6 times the Adventure area (linear 1.265). New value: area 1.2 times, linear `Math.sqrt(1.2)` = 1.095, so hulls grow by 1.265 / 1.095 = 1.155 (a 35 px Wasp becomes 40 px, the 90 px Hitch about 104 px). The 28 px hull floor of the lock fit is not touched. If the two stills show the Wasp still under 36 px, step the area to 1.1 (linear 1.049) in the same job; do not go below that.
  - This job owns the number: the zoom clause carried by fh2-feel-environment-foundry-first-frame defers to it.
  - Render only: the camera framing, not the sim. No golden moves.
- **Build:**
1. tabletopPolicy.js:1578: replace `Math.sqrt(1.6)` with a named exported constant `SWARM_FRAME_AREA = 1.2` and `Math.sqrt(SWARM_FRAME_AREA)`.
2. Fix any test pinning 1.6 (git grep -n "1.6" test/crucible-swarm-program.test.mjs test/feel-feedback.test.mjs; their message names this ruling).
3. world-stills foundry-r1-t900 and foundry-r12-t700 before and after; open both pairs; measure the Wasp and Hitch width.
- **Files:** src/render/tabletopPolicy.js, test/crucible-swarm-program.test.mjs, test/feel-feedback.test.mjs. **Lane:** render
- **Deletes:** The sqrt(1.6) literal.
- **Done means on:** Always on in every Swarm run.
- **Check:** node --test on the touched tests through own-tree; world-stills foundry-r1-t900 and foundry-r12-t700 opened.
- **Budget:** 35 minutes. **Seat:** lane
- **Depends on:** nothing
- **Wave:** 1
