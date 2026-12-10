# fh2-engine-boot-save-input-08-program-binary-cache-delete: The shader binary cache that never works is deleted

- **Player gets:** Nothing visible; one dead warm-up path leaves, and Chromium's own shader cache stays the only persistence.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: none.
- **Design call:**
- converge-queue D-R3: `src/render/programBinaryCache.js` needs the `WEBGL_get_program_binary` extension, which Chromium WebGL2 does not expose, so it reports "no-extension" every boot. Chromium's GPU program cache (not disabled anywhere in `electron/main.cjs`) is the real persistence.
- The title warm lanes (`titlePipelineWarm.js`, `registerTitleWarmLanes`, driven by the landed title dwell runner at 4 ms a frame) are LIVE and metered; they stay. Only the binary cache goes (critic defect 8 lists its importers).
- Delete `programBinaryCache.js`; regenerate the game graph (`scripts/gen-game-graph-waves.mjs`) because `gameGraphWaves.js` 45 and `gameGraphModules.js` 1461 import it; fix `test/pq-204-advanced-perf.test.mjs` 30 (static import) and the two script mentions (`scripts/audit-sector-cast.mjs` 302, `scripts/one-world-clock-inventory.mjs` 67); `postTaskAtBackgroundPriority` users shrink by one.
- **Build:**
1. `git grep -n programBinaryCache -- src scripts test` is the work list; remove every use.
2. Run the generator; never hand-edit the generated files.
3. `node --check` every edited file.
- **Files:** src/render/programBinaryCache.js, src/ui/gameGraphWaves.js, src/ui/gameGraphModules.js, test/pq-204-advanced-perf.test.mjs, scripts/audit-sector-cast.mjs, scripts/one-world-clock-inventory.mjs. **Lane:** render
- **Deletes:** The binary cache module and its importers.
- **Done means on:** Always.
- **Check:** `node --test test/pq-204-advanced-perf.test.mjs`; `npm run -s check:sim`.
- **Budget:** 45 minutes. **Seat:** deepseek
- **Depends on:** fh2-look-screens-hud-delete-gyre-cloak-slots, fh2-perf-frame-bench
- **Wave:** 2

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
