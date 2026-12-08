# fh2-look-bodies-swarm-base-zoom: Swarm frames a little tighter so every hull reads bigger

- **Player gets:** Enemies, the Hitch and the grin on its deck are about 15 percent larger on screen in Swarm, so hulls read as ships and not as specks; the fight still fits the horde.
- **Feel / skill / environment:** Feel: closer to the brawl. Skill: reading a Wasp's heading at a glance. Environment: rocks and wrecks you throw are bigger targets.
- **Design call:**
  - Advisor call 1: "Enemy readability: try a tighter Swarm base zoom first (render only, two stills)." Advisor call 2: "Zoom: a tighter Swarm base zoom, as call 1 ruled." Today `swarmFrame = Math.sqrt(1.6)` in src/render/tabletopPolicy.js:1578 widens the Swarm view to 1.6 times the Adventure area (linear 1.265). New value: area 1.2 times, linear `Math.sqrt(1.2)` = 1.095, so hulls grow by 1.265 / 1.095 = 1.155 (a 35 px Wasp becomes 40 px, the 90 px Hitch about 104 px). The 28 px hull floor of the lock fit is not touched. If the two stills show the Wasp still under 36 px, step the area to 1.1 (linear 1.049) in the same job; do not go below that.
  - This job owns the number: the zoom clause carried by fh2-feel-environment-foundry-first-frame defers to it.
  - Camera framing plus the arrival constants that are measured in screens. Goldens are re-recorded, see the changed approach.
  - **Changed approach (lead, 12-08, after revert):** The first build put the number in `SWARM_FRAME_AREA`, which is read only by `tableChaseFraming` (the sim lane's visibility projector). The camera the player sees takes its Swarm distance from `SWARM_CAMERA_ZOOM = 235` in src/ui/crucibleFocus.js:57, sent through `camera:zoom` (renderer.js:20883 into `cam.applyZoomCommand`), so no hull grew (gate 24b). The root is now one Swarm distance, the one the camera reads:
    1. src/ui/crucibleFocus.js: `SWARM_CAMERA_ZOOM` 235 -> 204 (about 15 percent larger hulls; 144 default chase stays below it, so the "further back than the campaign chase" test still holds). If the still shows the Wasp under 36 px, step to 190 and no lower.
    2. src/render/tabletopPolicy.js: delete `SWARM_FRAME_AREA` (line 64) and the `swarmFrame` multiplier at ~1581-1582; `baseZoom = resolveChaseBaseZoom(camera.zoom, video.chaseClose)`. The projector then follows the shipped camera zoom (`camera.zoom` / displayedZoom) and cannot disagree with it. Delete the comment above it.
    3. src/data/swarmMode.js: keep `SWARM_SPAWN_DISTANCE` 220 so arrival time is unchanged. Scale `SWARM_SCREEN_EDGE_WU` 165 -> 144 (165 * 204/235) and `SWARM_LAST_THREE_OFFSCREEN_WU` 240 -> 208, so stragglers are still pulled into the smaller frame; update the "zoom 235" comment at line 336. `SWARM_MIN_ARRIVAL_WU` follows from the edge (188), which stays under the 220 ring.
    4. test/crucible-focus.test.mjs:83: the "spawn < camera zoom" rule becomes "the spawn ring stays outside the visible edge" (assert `SWARM_SPAWN_DISTANCE > SWARM_SCREEN_EDGE_WU` and `>= SWARM_MIN_ARRIVAL_WU`), with the ruling named in the message. Fix test/foundry-opening-camera.test.mjs, test/foundry-tally-board.test.mjs and test/swarm-round-shape.test.mjs only where a number pins 235/165/240 (they import the constants, so most need nothing).
    5. Sim constants move (spawn pacing inputs), so re-record the Swarm behaviour-lock replays privately (`--dir=.devshots/lock/swarm-base-zoom`) and copy them in when committing, per AGENTS.md.
    6. Judged by stills: world-stills `foundry-r1-t900` and `foundry-r12-t700` at 1280x720, before and after, opened by the builder. Must be visible: the Hitch about 104 px wide, a Wasp 36 px or more, the horde still inside the frame, and the off-screen arrows for stragglers reading. No new switch; always on in Swarm.
- **Build:**
1. Superseded by the changed approach above: edit `SWARM_CAMERA_ZOOM` in crucibleFocus.js and delete the `SWARM_FRAME_AREA` multiplier.
2. Fix tests that pin the old numbers (crucible-focus, foundry-opening-camera, foundry-tally-board, swarm-round-shape); messages name this ruling.
3. world-stills foundry-r1-t900 and foundry-r12-t700 before and after; open both pairs; measure the Wasp and Hitch width.
- **Files:** src/ui/crucibleFocus.js, src/render/tabletopPolicy.js, src/data/swarmMode.js, test/crucible-focus.test.mjs, test/foundry-opening-camera.test.mjs, test/foundry-tally-board.test.mjs, test/swarm-round-shape.test.mjs, design/program/engine/replays (Swarm goldens). **Lane:** render
- **Deletes:** The SWARM_FRAME_AREA multiplier and its constant.
- **Done means on:** Always on in every Swarm run.
- **Check:** node --test on the touched tests through own-tree; world-stills foundry-r1-t900 and foundry-r12-t700 opened.
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** nothing
- **Wave:** 1
