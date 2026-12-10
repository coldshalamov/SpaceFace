# fh2-engine-sim-31: Swarm stops stepping systems that only exist for Adventure or the DOM

- **Player gets:** A leaner per-tick system list in Swarm, so the 6.4 ms spread of small systems shrinks.
- **Feel / skill / environment:** Feel: more headroom per tick. Skill: none. Environment: Swarm arenas.
- **Design call:**
  - Advisor call 4 item 2 ("one per-mode system set in the manifest... verify first that the manifest lacks one"): VERIFIED, it does not lack one. `SYSTEM_MODE_DECLARATIONS` (authoritativeSystemManifest.js:~840-1000) already scopes systems to SWARM_ONLY, ADVENTURE, FLIGHT_ONLY, COMBAT_FLIGHT or ALWAYS, and `catchupPolicy.partition` pre-builds one queue per mode at host init. The remaining spread is systems still scoped ALWAYS or COMBAT_FLIGHT that do nothing in Swarm or in the worker host. So this job is a TRIM, not a new set.
  - Trim list by rule, each checked with git grep at HEAD before moving: (a) systems in MODE_SCOPE_ALWAYS that are DOM-guarded and return at their first line in the worker host (the Hud/Glass rows listed under "HUD and Glass (DOM-guarded)": masslineHud, massSeedHud, fieldHud, gyreHud, pylonHud, planetHud, miningHud, survivalHud, swarmJuiceHud, crucibleFocus) leave the worker partition entirely, with their DOM work kept on the presentation side; (b) `plants` (0.209 ms) keeps one schedule group for the plants Swarm uses and drops Adventure-only plants from the Swarm queue; (c) owners still scoped ALWAYS with no Swarm work (`titles`, `chronicler`, `voiceArbiter`; `stationServices` is already ADVENTURE and is not touched) scope to ADVENTURE only if the no-op proof passes.
  - Rule: a system leaves a mode only if a test proves its update is a no-op there (return at first line or no state read). Anything that fails the proof stays and is named in the report.
- **Build:**
1. Per-system proof test that update is a no-op in SWARM (run each for 120 ticks and assert no state change and no event).
2. Rescope the proven systems in SYSTEM_MODE_DECLARATIONS; update the queue-shape test.
3. Plants group split for Swarm.
- **Files:** src/runtime/authoritativeSystemManifest.js, src/core/catchupPolicy.js, src/systems/plants/plantsRuntime.js, test/swarm-scope-noop.test.mjs (new). **Lane:** sim
- **Deletes:** No-op system updates in the Swarm queue.
- **Done means on:** On: the Swarm queue is the trimmed one. No flag, no default-off switch.
- **Check:** node --test test/swarm-scope-noop.test.mjs and the manifest tests; check:sim and lock through own-tree (replay-exact). Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Lead correction (12-09, verified at HEAD):**
  1. **Drop `gyreHud`** — phantom: no file/declaration at HEAD (stale inventory/comment only).
  2. **Plants (b) already landed** (door lists, sector activation, 6Hz stride: 658b833/ea2aef/1cae9a7) — verify/prove only in test, do not rebuild plantsRuntime.
  3. **Item (c) mostly stays ALWAYS** (expected, name in report): titles stunt-witness sweep (titles.js:691), chronicler ingests/publishes in Swarm (chronicler.js:219), voiceArbiter steps queue (voiceArbiter.js:995) all do Swarm work — rescope only if per-system 120-tick no-op proof actually passes.
  4. **30/30b pattern governs:** SYSTEM_IDLE/hasWork landed; five faction owners stay COMBAT_FLIGHT+sleep (manifest:935-942) — do not rescope them. Swarm presentation owners (survivalHud, swarmJuiceHud, crucibleFocus — presentationRegistry:62) must NOT blanket-rescope to ADVENTURE; exclude via worker partition/hasWork path instead (their DOM work stays presentation-side, worker queue drops them).
  5. Replay-exact stands (jobs-v2 movesSim:true is stale): moved hash = bug, revert that rescope. Own files clean; neighbouring dirty HUDs are unrelated ensureStyle refactor — own-tree serves HEAD, never adopt.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-30, fh2-engine-sim-30b
- **Wave:** 2
