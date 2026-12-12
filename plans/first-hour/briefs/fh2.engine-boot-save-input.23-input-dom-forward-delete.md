# fh2-engine-boot-save-input-23-input-dom-forward-delete: The old keyboard, pointer and pad forwarding is deleted

- **Player gets:** Nothing visible; one input path remains, so a control bug has one place to live.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: none.
- **Design call:**
- One system, never two. Jobs 20 and 21 moved each flight event type onto the ring and removed its descriptor case as they went. This job removes what is left of the forwarding machinery: `DOM_COALESCED_TYPES`, `domEventFlushTimer`, `scheduleDomEventFlush` and `DOM_REPEAT_HEARTBEAT_MS` (`simLaneMain.js` near 2794-2799), the `gamepadFrame` and `touchFrame` cases and emitters if job 21 left any (`input.js` `ingestLaneDomEvent` near 1199; `simLaneMain.js` near 2087), the flight branches of `ingestDomEvent` in `laneSimulationService.js` (near 3136), and the `referenceInputTape` descriptor-only checks that no longer have a caller. UI-only descriptors (`blur`, `resize`, `drillTick`, `drillCall`, `wheelVerb`) stay for the next job.
- `src/sim/runtime/simRehearsal.js` (the boot rehearsal sends `domEvent` keydown and mousedown) is repointed to write ring samples.
- If the test host (`src/testing/simTestHost.js`) feeds descriptors, it feeds samples instead.
- **Build:**
1. Delete the cases, emitters, timer and flush; repoint the rehearsal and test host.
2. Rewrite tests that pinned descriptors with the sample rule in their message.
3. `npm run -s check:sim` exact; lock 17/17.
- **Files:** src/systems/input.js, src/core/simLaneMain.js, src/runtime/laneSimulationService.js, src/sim/runtime/simRehearsal.js, src/testing/simTestHost.js, test/ (the tests that name the deleted cases, at most 15). **Lane:** sim
- **Deletes:** The flight descriptor path, the coalescing timer and the repeat heartbeat.
- **Done means on:** The only route.
- **Check:** `node --test` on the repointed tests; `npm run -s check:sim`; lock check.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-21-input-ring-pad-touch, fh2-engine-boot-save-input-22-input-edge-latch-tape, fh2-engine-boot-save-input-36-save-restore-async-budget, fh2-engine-boot-save-input-37-save-unload-home
- **Wave:** 4
