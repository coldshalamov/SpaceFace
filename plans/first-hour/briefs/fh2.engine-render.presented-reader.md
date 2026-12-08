# fh2-engine-render-presented-reader: Every picture element reads one presented pose, so the ring, rope end and HUD bracket sit on the drawn hull

- **Player gets:** The selection circle, rope ends, lock brackets and enemy markers sit exactly on the ship you see, in every frame, even during a stall.
- **Feel / skill / environment:** Feel: the frame is one moment. Skill: precise aim and rope timing read true. Environment: none.
- **Design call:**
- Global plan R2: "The surviving table is chosen first (TARGET's one render table); nothing wires to a table being deleted." The surviving table is the RTB2 render table (`src/core/renderTable.js`; TARGET.md "one shared render table (grows out of simPoseTable.js + committedCombatFrame.js)"). Built-but-off row 1 deletes `simPoseTable.js`. This job is first because every later job reads through it.
- Absorbs `engine.presented-reader`, `F1-PRESENTED` and `render-frame.pose-readers-render` (render half). Add `presented(id, out)`: one reader over RTB2 at the frame record's presented time (`beginFrameRecord` in `presentedFrameRecord.js`, `presentedTimeS`), finds the bracketing slots, interpolates with alpha clamped to [0,1], holds at the newest slot, never extrapolates, never interpolates across an epoch or generation change.
- `presentedAnchor.js` (`presentedAnchorXZ`, `presentedAnchorRot`) becomes a thin wrapper over it. `frameView.js` `presentedXZ` too.
- Lane purity: `src/core/renderTable.js` is written only by the sim jobs `feed-combat-groups` and `archetype-id-column`; the reader accessor lives in `presentedFrameRecord.js` and reads the table without editing it.
- **Build:**
1. Add `presented(id, out)` to `src/render/presentedFrameRecord.js` over `renderTable.js` slot reads.
2. Re-point `presentedAnchor.js` and `frameView.js` onto it; keep their exports.
3. Test: synthetic table with two slots, id churn, generation change and a stall; asserts no extrapolation and no cross-epoch lerp.
4. Add `test/presented-anchor-matches-draw.test.mjs`: drives a recorded 60-frame flight through both the presented reader and the draw submission and asserts the ring, rope end and HUD anchor positions equal the drawn hull matrix translation within 0.01 world units on every frame.
5. Bench still of the summoning ring over a fast ship (nearest existing HUD `ui-bench` still id); the builder opens it and checks the ring is centred on the hull.
- **Files:** src/render/presentedFrameRecord.js, src/render/presentedAnchor.js, src/render/frameView.js, test/presented-reader.test.mjs (new), test/presented-anchor-matches-draw.test.mjs (new). **Lane:** render
- **Deletes:** The second reader paths inside presentedAnchor.js and frameView.js.
- **Done means on:** Every anchor already reads these two modules; they now read the one table.
- **Check:** `node --test test/presented-reader.test.mjs`. Plus `node --test test/presented-anchor-matches-draw.test.mjs`.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
