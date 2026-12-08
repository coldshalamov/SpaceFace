# fh2-engine-render-save-worker-one-source: The save worker is one piece of code, not two

- **Player gets:** Saves stay correct and stop doing double work; a save no longer stalls a frame.
- **Feel / skill / environment:** Feel: saving is invisible. Skill: none. Environment: none.
- **Design call:**
- Advisor call 4 section 6: save joins the hitch list only if an autosave fires mid-flight in the first hour; otherwise after the show. This is the after-the-show job (R7). Waste 15: the module half and `SAVE_WORKER_SOURCE` (`saveWorker.js` 575) duplicate 22 functions; three `readSaveVersion`s; four card projections; every save stringifies the payload twice and the worker parses it twice.
- The worker is built from the one module source at build time (not a string copy): `saveWorker.js` exports functions, the worker bundle imports them. Stringify once on the way in, parse once in the worker, post the result.
- Trigger (advisor call 4 point 6): scheduled only if the hitch ring log shows an autosave-class hitch mid-flight; otherwise after the show. Cut to 60 minutes: do steps 1 and 2 only; the card projection merge stays a follow-up.
- **Build:**
1. Make `SAVE_WORKER_SOURCE` a build-time bundle of the module; delete the twin functions.
2. One `readSaveVersion`, one card projection.
3. Test: old saves still load (existing migration fixtures); round trip equal.
- **Files:** src/save/saveWorker.js, src/save/saveSystem.js, test/save-worker-rpc-settlement.test.mjs. **Lane:** sim
- **Deletes:** The duplicate worker source and helpers.
- **Done means on:** Always.
- **Check:** `node --test test/save-worker-rpc-settlement.test.mjs`; the save-round-trip test; `npm run -s check:sim`.
- **Budget:** 60 minutes. **Seat:** deepseek
- **Depends on:** none
- **Wave:** 4
