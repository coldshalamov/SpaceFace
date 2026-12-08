# fh2-engine-render-in-flight-build-queue-delete: Nothing is built, upgraded or swapped while you fly

- **Player gets:** No ship ever turns from a plain shape into its real hull in front of you; frames stop dropping when a new ship arrives.
- **Feel / skill / environment:** Feel: solidity. Skill: none. Environment: none.
- **Design call:**
- Global plan R2 and call 4 section 1 (hitches first). Rebuild.E stage 4: in flight nothing builds, decodes, uploads, compiles, admits or holds a body. No stand-in, no upgrade, no ready flag.
- Delete the authored upgrade queue (`enqueueBoundaryUpgrade` callers at `partsLibrary.js` 3320, 3495, 4267; `authoredUpgradePolicy.js` `authoredUpgradeConcurrencyLimit`) and the parts-library admission throttles (`render-frame.partslibrary-throttles` is absorbed). `requestAuthoredUpgrade` marks on stand-ins go with it.
- Keep `bodyDrawn(id)` as the one "is it on screen" predicate (a new function in `entityMeshVisibility.js`'s successor); replace every `!!entity.mesh` test of "drawn".
- **Build:**
1. Remove the three `enqueueBoundaryUpgrade` call sites and the wrappers that return stand-ins for ships, cargo capsules, stations and place props; the factory returns the resident template or the archetype instance.
2. Delete `authoredUpgradePolicy.js` and its tests; delete throttle constants in `partsLibrary.js`.
3. Add `bodyDrawn(id)` and move the readers found by `git grep -n "\.mesh\b" -- src/render src/ui`.
4. Rewrite pinned tests with the new rule in the message.
- **Files:** src/render/partsLibrary.js, src/render/authoredUpgradePolicy.js, src/render/visualFactory.js, src/render/entityMeshVisibility.js, src/render/renderer.js, src/render/visualOverrides.js, test/authored-upgrade-policy.test.mjs. **Lane:** render
- **Deletes:** The authored upgrade queue, concurrency limit, throttles and stand-in wrappers.
- **Done means on:** One path; nothing remains behind a flag.
- **Check:** `node --test test/archetype-closure.test.mjs test/ready-packaged-bodies.test.mjs`; `npm run -s check:sim` exact.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-resident-actor-templates, fh2-engine-render-archetype-load-step
- **Wave:** 2
