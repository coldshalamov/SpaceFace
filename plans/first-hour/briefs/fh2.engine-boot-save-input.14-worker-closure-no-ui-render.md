# fh2-engine-boot-save-input-14-worker-closure-no-ui-render: The simulation worker loads no screens, pictures or sounds, so it starts sooner and the code is not compiled twice

- **Player gets:** The sim worker is ready sooner on every launch; about 1.7 MB of presentation code stops being parsed in a thread that never draws.
- **Feel / skill / environment:** Feel: faster start. Skill: none. Environment: none.
- **Design call:**
- Dossier 07: 41 MB of JS in 1,078 files, 10.77 MB compiled in both isolates; the worker carries 1.73 MB of presentation code. Critic defects 1 and 2 killed per-door system packs: one full-table host serves both doors, so this is a build rule, not a pack.
- Design call: `test/worker-closure.test.mjs` walks the static import closure of `src/core/wholeSimBrowserWorker.js` and fails if it contains any module under `src/ui/`, `src/audio/` or `src/render/` outside a short allow-list of pure data modules (committed, shrinking). The failure prints the first import edge into each forbidden module. The builder cuts each edge by moving the pure helper it wanted into `src/sim/shared/`, or by making the import dynamic behind the call that needs it, until the test is green.
- The save and world systems keep their `registry.get` literals; nothing about which systems run changes (`check:sim` exact).
- **Build:**
1. Write the closure walker test with today's offenders as the allow-list.
2. Cut edges in order of module size until the allow-list is empty or only data tables remain.
3. `npm run -s check:sim` exact; lock 17/17.
- **Files:** src/core/wholeSimBrowserWorker.js, src/runtime/laneSimulationService.js, src/sim/shared/ (new), test/worker-closure.test.mjs (new), the importing modules the test names (at most 25). **Lane:** sim
- **Deletes:** Every presentation import edge from the worker closure.
- **Done means on:** Every launch.
- **Check:** `node --test test/worker-closure.test.mjs`; `npm run -s check:sim`; `node scripts/engine/behaviour-lock.mjs check`.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-13-worker-imports-into-src, fh2-engine-render-archetype-id-column
- **Wave:** 3
