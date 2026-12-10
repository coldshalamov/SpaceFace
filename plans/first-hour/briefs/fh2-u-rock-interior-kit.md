# fh2-u-rock-interior-kit: A rock-interior art kit: manufactured terrain inside asteroids as reusable parts

- **Player gets:** Inside a mined rock you see bays, baffles and cut faces: a made place, not a hole.
- **Design call:** Asteroid works happen inside rocks and the interior must read as manufactured: bays, baffles, cut faces, rails, lamps. One kit of ten parts shared by site interiors and the Nest.
- **Build:**
  1. Author ten parts and register them in src/render/partsLibrary.js.
  2. List them in src/data/everydaySpaceKitDressing.js.
  3. Add test/u-rock-interior-kit.test.mjs: parts load with colliders.
- **Files:** src/render/partsLibrary.js, src/data/everydaySpaceKitDressing.js, test/u-rock-interior-kit.test.mjs. **Lane:** assets.
- **Done means on:** Every part loads and one interior uses it, checked by a still. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-rock-interior-kit.test.mjs through own-tree.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible, one fresh reviewer, one fix round.
- **Budget:** 90 minutes.
- **Depends on:** none
