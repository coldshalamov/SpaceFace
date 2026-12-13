# You can tell an enemy from a friend, see the whole fight, and bolts read as bolts

**Player today.** Hostile hulls carry cyan trim, the friendly colour. Enemy bolts draw larger than the ships firing them.
Swarm's camera stands at 235 WU (src/ui/crucibleFocus.js:57 SWARM_CAMERA_ZOOM) and five separate wideners plus three default
zooms stack on top of each other, so the framing drifts and ships look like specks. Target picture:
.devshots/ast/imagery/target-swarm-foundry-2.png and enemy-reference.png in the same folder (open both).

**Design call (made).**
1. Hostile = red/amber signal, never cyan. Cyan/teal stays the player's and allies' colour only. Find the one place hull trim
   colour is chosen for hostiles (git grep trim/emissive/faction colour in src/render/partsLibrary.js, src/render/visualFactory.js
   and faction data) and make hostility a single input to it. Engines of hostiles glow red as in enemy-reference.png.
2. A bolt is smaller than the smallest hull that fires it: a short hot streak, length <= 60% of a fighter's length, with the
   colour of its owner (hostile red, player cyan). Find the bolt visual owner (projectile/bolt render in src/render) and scale there.
3. One camera zoom. One default per door (Swarm 184 WU, Adventure keeps its current default) plus one floor rule: never zoom out
   so far that the median hostile hull is under ~28 px tall at 720p. Delete the stacked wideners in src/render/camera.js,
   cameraDirector.js, cameraFraming.js and crucibleFocus.js so exactly one function decides zoom; the mouse wheel still works and
   the player's choice sticks.

**Files:** src/ui/crucibleFocus.js, src/render/camera.js, src/render/cameraDirector.js, src/render/cameraFraming.js, the hostile
trim owner and the bolt visual owner you find (name them in your report; if either is src/render/renderer.js or
src/render/partsLibrary.js keep the edit to the few lines needed — other jobs own those files' structure), and focused tests.
Presentation only: no sim replay may move. Take ONE still with `node scripts/ui-bench.mjs --shot=crucibleHud` (or the nearest
Swarm flight shot id in scripts/ui-bench.mjs) before and after, open both PNGs and judge them. · tier 2 · render · 75 min
