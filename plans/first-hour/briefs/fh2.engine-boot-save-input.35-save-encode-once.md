# fh2-engine-boot-save-input-35-save-encode-once: A save is written to bytes once, not stringified and parsed four times

- **Player gets:** Saves of a long Adventure finish sooner and use less memory while they run.
- **Feel / skill / environment:** Feel: invisible saves. Skill: none. Environment: none.
- **Design call:**
- Waste 15 F1: `serialize()` stringifies the data only to hash it, the writer stringifies the envelope again (`saveSystem.js` 1258, 2117, 2138, 2232), and the worker stringifies twice and parses twice (`saveWorker.js` 39-42, 115, 120, 192); the quota path walks the bytes once more (2334).
- Design call, after the save worker is one source (`fh2-engine-render-save-worker-one-source`): the writer stringifies the envelope once; the checksum is computed over those same bytes; the worker receives the string, gzips and returns bytes; no `JSON.parse` of its own output (the preflight reads the checksum and the version prefix only). Output bytes are unchanged, so the fixture ladder and old saves still read.
- **Build:**
1. Single stringify and byte-level checksum on the writer lane.
2. Worker takes the string and returns the gzip bytes without re-parse.
3. Test: byte-for-byte equal output to the old encoder on the fixture ladder; a spy counts one `JSON.stringify` of the payload.
- **Files:** src/save/saveSystem.js, src/save/saveWorker.js, test/save-encode-once.test.mjs (new). **Lane:** sim
- **Deletes:** The redundant stringify, parse and byte-scan passes.
- **Done means on:** Every save.
- **Check:** `node --test test/save-encode-once.test.mjs test/save-fixture-ladder.test.mjs`.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-save-worker-one-source, fh2-engine-boot-save-input-34-save-no-double-copy, fh2-engine-boot-save-input-32-save-chain-fixture-ladder, fh2-engine-sim-25, fh2-engine-boot-save-input-36-save-restore-async-budget, fh2-engine-boot-save-input-37-save-unload-home
- **Wave:** 4
