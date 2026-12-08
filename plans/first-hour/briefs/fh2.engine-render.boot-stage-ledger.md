# fh2-engine-render-boot-stage-ledger: The load card names each stage and every boot records how long each took

- **Player gets:** The loading card shows plain stage names ("Loading ships", "Loading the sector") so the wait is honest; every boot leaves stage times in the session log.
- **Feel / skill / environment:** Feel: honest wait. Skill: none. Environment: none.
- **Design call:**
- Advisor call 4 point 1 and owner "5x boot": boot is about 45 s on the Swarm veil with the worker ready at 23 to 25 s. This job builds the per-stage ledger in the player build: `loadSession.js` stamps each step start and end into the hitch recorder session log under a `boot` section (typed array, strings at write). The 41 MB JS compiled twice and the title imports are owned by `engine.boot-chunk-split` (assets) and `rebuild.D-boot`; not duplicated here.
- **Build:**
1. Stamp step start and end in `loadSession.js`; expose a plain stage label per step.
2. Write the `boot` section with the session log (same triggers as the hitch ring).
3. Show the stage label on the existing load card text.
4. Test: a fake three-step load writes three spans in order.
- **Files:** src/core/loadSession.js, src/core/hitchRecorder.js, src/ui/loadingScreen.js, test/boot-stage-ledger.test.mjs (new). **Lane:** sim
- **Deletes:** None.
- **Done means on:** Every launch.
- **Check:** `node --test test/boot-stage-ledger.test.mjs`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-hitch-ring-player-build, fh2-engine-render-load-step-hooks
- **Wave:** 2
