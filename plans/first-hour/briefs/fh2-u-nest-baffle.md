# fh2-u-nest-baffle: The Reach Nest cargo-module wreck gets its removable bay baffle

- **Player gets:** The Nest visit reads as a place: the cargo-module wreck has a real baffle you can pull out of the bay.
- **Design call:** The encounter works on a damaged-wreck stand-in; the missing asset is one removable baffle part. Build it, register it in the parts library, and have the Nest visit use it in place of the stand-in.
- **Build:**
  1. Author the baffle part and register it in src/render/partsLibrary.js.
  2. Point src/data/nestVisit.js at it as the removable object.
  3. Add test/u-nest-baffle.test.mjs: the part loads and the visit finds it.
- **Files:** src/render/partsLibrary.js, src/data/nestVisit.js, test/u-nest-baffle.test.mjs. **Lane:** assets.
- **Done means on:** The Nest visit shows the baffle, checked by a still. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-nest-baffle.test.mjs through own-tree.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible, one fresh reviewer, one fix round.
- **Budget:** 60 minutes.
- **Depends on:** none
