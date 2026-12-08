# fh2-engine-boot-save-input-34-save-no-double-copy: Quick save and Continue stop copying the whole world twice

- **Player gets:** Saving from a big mid-game world and Continue from a live run no longer stall for a visible moment.
- **Feel / skill / environment:** Feel: invisible saves. Skill: none. Environment: none.
- **Design call:**
- Waste 15 F3: the live Quick lane `structuredClone`s an already-detached capture (`saveSystem.js` near 2026) and rollback capture runs `clonePlain` over the whole graph again (near 6320, `_prepareEnvelope`).
- Design call: make the detach contract explicit. A dev-only assertion checks every captured root is not reachable from live state; then remove the `structuredClone` and add `_prepareEnvelope(env, {detached:true})` to skip `clonePlain` for rollback. A section that returns a live reference is fixed in its serializer, not in every save.
- Guard test: capture, mutate a live entity's position and hull, encode, assert the bytes equal the pre-mutation capture.
- **Build:**
1. Detach assertion; remove the extra clone; add the `detached` option.
2. Guard test and `check:sim` exact.
- **Files:** src/save/saveSystem.js, test/save-capture-detached.test.mjs (new). **Lane:** sim
- **Deletes:** The second deep copy on both paths.
- **Done means on:** Every manual save and Continue.
- **Check:** `node --test test/save-capture-detached.test.mjs`; `npm run -s check:sim`.
- **Budget:** 60 minutes. **Seat:** deepseek
- **Depends on:** fh2-engine-boot-save-input-31-save-index-patch-on-write, fh2-engine-sim-25, fh2-engine-boot-save-input-32-save-chain-fixture-ladder, fh2-engine-boot-save-input-33-save-crash-fuzz-gate
- **Wave:** 3
