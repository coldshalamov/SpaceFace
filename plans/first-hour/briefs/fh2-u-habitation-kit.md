# fh2-u-habitation-kit: A habitation and garrison art kit: civic machinery and inhabited-wreck dressing as reusable place parts

- **Player gets:** Places that are meant to be lived in or garrisoned read that way: lit windows, bunks, gantries, guard posts, drying lines in a wreck.
- **Design call:** One kit with a short list of reusable parts shared by the Switchyard, the Bastion and wreck settlements, built on the existing everyday-space dressing (house style: neon clockwork, never steam). The part list is fixed first: twelve parts, each with a collider id.
- **Build:**
  1. Author the twelve parts and register them in src/render/partsLibrary.js with colliders.
  2. List them in src/data/everydaySpaceKitDressing.js with their classes.
  3. Add test/u-habitation-kit.test.mjs: every part loads and has a collider.
- **Files:** src/render/partsLibrary.js, src/data/everydaySpaceKitDressing.js, test/u-habitation-kit.test.mjs. **Lane:** assets.
- **Done means on:** Every part loads and one place uses it, checked by a still. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-habitation-kit.test.mjs through own-tree.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible, one fresh reviewer, one fix round.
- **Budget:** 90 minutes.
- **Depends on:** none
