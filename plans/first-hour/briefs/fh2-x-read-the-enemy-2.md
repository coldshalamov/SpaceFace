# The camera never hitches and bolts never strobe; heavy guns keep their weight; hostile engines burn hot

**Player gets.** The chase camera glides when framing, boost and group-fit hand over to each other; bolts read as continuous streaks even when the laptop drops under 60 fps; rail and siege rounds look heavy again; every hostile engine plume reads red or amber, never cool white or blue.

**Design call** (director 12-13, from the read-the-enemy review; the owner suspects over-tight coupling causes hitching):
1. **Damp the composed zoom.** camera.js composeChaseZoom writes max(fit, opening, ...) to _dynamicZoom undamped; where two inputs cross, the zoom *rate* kinks and the player sees a velocity hitch. Run the composed target through one critically damped spring (the framing's existing zoom speed), never the individual inputs.
2. **One floor.** Fold cameraFraming's 22 px lock ceiling (selectionFraming.minHullScreenFraction) into the 28/720 median ceiling in camera.js, and remove tabletopPolicy.tableChaseFraming's sqrt(SWARM_FRAME_AREA) second Swarm widener so the sim lane's derived view and the camera agree at 184. If that moves replays, report which; the director re-records.
3. **Bolts by weapon.** Replace the global 12 WU cap with a per-variant cap scaled by the firer's drawn hull: fighter bolts stay at 60% of a Wasp; RAIL keeps its authored 24 WU and SIEGE its 18 x 4.1 lance.
4. **No strobing.** A bolt's streak covers the distance it travelled since the last drawn frame (prev to curr, plus a short tail), so a 700 WU/s round at 40 fps is a continuous line, not dots; the cap applies to the head glow, not to the swept segment.
5. **Hot engines.** Hostile thruster plumes and cores read red/amber: route the faction branch of paletteFor (partsLibrary.js) and the plume colour/white core (vfx.js, render/thruster/volume) through the hostile warm trim for team 1. Quiet Ghost keeps its cold shimmer (deliberate).
6. Main-lane retry: resetRunState must not drop the Swarm door zoom (syncDoorZoom on run reset, not only on door change).

**Look check:** one short world-still or ui-bench frame of a Swarm fight before/after; open it.

**Rules.** Root AGENTS.md; own-tree for tests; own-commit begin/commit on already-dirty files.

**Check** focused tests through the live chase camera and the bolt renderer · tier 2 · seat Opus

**Files:** src/render/camera.js, src/render/cameraFraming.js, src/render/tabletopPolicy.js, src/render/partsLibrary.js (paletteFor only), src/render/vfx.js, src/render/weapons/pixelFloor.js, src/render/weapons/energyBoltPool.js, src/render/thruster/volume/plumeNoiseVolume.js, test/one-chase-zoom.test.mjs
