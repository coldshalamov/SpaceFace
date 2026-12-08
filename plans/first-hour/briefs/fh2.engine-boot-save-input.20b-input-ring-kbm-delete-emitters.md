# fh2-engine-boot-save-input-20b-input-ring-kbm-delete-emitters: The old keyboard and mouse descriptor forwarding is deleted once the ring carries them

- **Player gets:** Nothing new; the single timer that batched pointer moves is gone, so aim is never held back by a flush.
- **Feel / skill / environment:** Feel: aim and keys have exactly one road to the sim. Skill: none. Environment: none.
- **Design call:**
- Split out of 20 (critic: overloaded). 20 lands the producer, the consumer and `applyDeviceSample`. This job moves the flight key, mouse button and pointer events wholesale: the six descriptor cases in the worker and their emitters leave in the same change so no event travels two ways.
- Cases deleted: `keydown`, `keyup`, `mousedown`, `mouseup`, `mousemove`, `pointermove`, `cursorProjection` (`simLaneMain.js` listener sites near 3312-3365 and `laneDomEvent` callers; `input.js` `ingestLaneDomEvent` branches near 1199). The `DOM_COALESCED_TYPES` set and `domEventFlushTimer` / `scheduleDomEventFlush` (near 2794-2799) are deleted. UI-only descriptors (menus, drill, wheel, blur, resize) stay on the command ring until job 24.
- If SharedArrayBuffer is unavailable (no cross-origin isolation) the player build refuses to start with the plain capability message from job 03; there is no postMessage-ring fallback and no second route. The Electron shell and the hosted build both send the isolation headers (`electron/main.cjs` and `vercel.json`); a browser that lacks them is told so.
- **Build:**
1. Delete the six cases, the emitters, `DOM_COALESCED_TYPES` and the flush timer.
2. Add the isolation check to `src/core/bootCapability.js` (job 03) as one more row if 03 has not already: no SharedArrayBuffer means the cannot-start message.
3. Rewrite the tests that named the deleted cases (`test/sim-lane-dom-interruptions.test.mjs` first).
- **Files:** src/core/simLaneMain.js, src/runtime/laneSimulationService.js, src/systems/input.js, src/core/bootCapability.js, test/sim-lane-dom-interruptions.test.mjs, test/input-ring-wired.test.mjs. **Lane:** sim
- **Deletes:** The seven descriptor cases, their emitters and the pointer coalescing timer.
- **Done means on:** Every flight session, desktop.
- **Check:** `node --test test/input-ring-wired.test.mjs test/sim-lane-dom-interruptions.test.mjs`; `npm run -s check:sim` exact; `node scripts/engine/behaviour-lock.mjs check`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-20-input-ring-kbm-sampler
- **Wave:** 3
