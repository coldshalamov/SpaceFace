# fh2-u-sector-landmarks: Four named wreck zones get their own hero landmark instead of the shared dead hulk

- **Player gets:** A zone whose name promises something shows it: four named zones each gain a unique landmark you can recognise in a screenshot.
- **Design call:** Only four place landmarks exist; the other wreck zones reuse one shared hulk and buoy set. First slice: four zones, one landmark each, chosen from the zones whose names already promise a shape. Each landmark is a part with a collider.
- **Build:**
  1. Author four landmark parts and register them in src/render/partsLibrary.js.
  2. Assign them in src/data/sectorVisualProfiles.js.
  3. Add test/u-sector-landmarks.test.mjs: each zone resolves its own landmark.
- **Files:** src/render/partsLibrary.js, src/data/sectorVisualProfiles.js, test/u-sector-landmarks.test.mjs. **Lane:** assets.
- **Done means on:** Four zones show their landmark, checked by one still each. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-sector-landmarks.test.mjs through own-tree.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible, one fresh reviewer, one fix round.
- **Budget:** 90 minutes.
- **Depends on:** none
