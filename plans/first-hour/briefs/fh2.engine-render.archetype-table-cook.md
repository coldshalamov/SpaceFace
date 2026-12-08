# fh2-engine-render-archetype-table-cook: The release cook emits one archetype table per level, so no look is composed in flight

- **Player gets:** Ships, wrecks, cargo and props arrive in the world already finished; the plain stand-in that later swaps to the authored hull is gone.
- **Feel / skill / environment:** Feel: bodies are present, never assembled in front of you. Skill: none. Environment: none.
- **Design call:**
- Critic of rebuild.E (binding fix 1): `visualFactory.build` returns the procedural stand-in for authored bodies (`wrapShipWithAuthoredParts`, `partsLibrary.js:3150`; `bodyArchetypes.js` refuses such roots as `authored-pending`). So the load step must not call it. Instead the release cook writes the table.
- Record per key: whole-ship file by def id and traffic role, cargo, props, wreck fragments, the procedural rock, chip and mine variants baked offline; part geometry reference, material variant, local matrix, bank, roles (mount, plume, nav, driven), LOD set (LOD1/LOD2 from `render-frame.cook-lods`) and the per-key budget from the manifest (most a wave table can field at once, times 2).
- Output `assets/cooked/archetypes.<levelTier>.json` plus an index entry in the existing build-time asset index (`scripts/build-asset-index.mjs`). A guard fails the build when a manifest cast member has no record or a record references a missing file.
- The runtime reader is `fh2-engine-render-archetype-load-step`; this job ships data and the guard only.
- Lane purity: the cook only emits the table data file; the `contentManifest.js` reader is owned by `fh2-engine-render-archetype-load-step` (render).
- **Build:**
1. Add `scripts/build-archetype-table.mjs`: walks `contentManifest.js` cast per level tier (read through the same module the game uses), resolves each key to its cooked package, writes the table.
2. Wire it into the release build beside `build-asset-index.mjs`.
3. Add the guard and `test/archetype-table.test.mjs`: every Swarm 1-30 and Helios cast key has a record; no record is a stand-in.
- **Files:** scripts/build-archetype-table.mjs (new), scripts/build-asset-index.mjs, test/archetype-table.test.mjs (new). **Lane:** assets
- **Deletes:** Nothing yet; the recording-proxy inference in `leanBodies.js` goes in `fh2-engine-render-instance-flip-delete`.
- **Done means on:** The release build runs it every time; the table ships with every package.
- **Check:** `node --test test/archetype-table.test.mjs`; `node scripts/build-archetype-table.mjs --check`.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
