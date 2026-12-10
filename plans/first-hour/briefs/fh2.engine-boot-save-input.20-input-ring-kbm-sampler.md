# fh2-engine-boot-save-input-20-input-ring-kbm-sampler: Keyboard, mouse and aim reach the simulation through one shared ring, read fresh at the start of every tick

- **Player gets:** Your aim and your first press of a key land in the very next simulation tick, with no timer and no batching between the click and the sim.
- **Feel / skill / environment:** Feel: the ship answers the moment you move; the reticle is never a tick behind your hand. Skill: fast taps and quick rope releases always register. Environment: none.
- **Design call:**
- INVARIANTS I2 and I24 and README rulings: the input ring is wiring, not a switch (`src/core/inputRing.js` and `inputRingLayout.js` exist with tests and zero runtime importers, converge-queue row 99). This job is 20a: the producer, the consumer and `applyDeviceSample`. Job 20b moves the key and mouse cases over and deletes the old emitters.
- Today: main listeners (`simLaneMain.js` near 3312-3365) build DOM descriptors and `laneDomEvent(d)` pushes them into the command ring; pointer moves are coalesced by `DOM_COALESCED_TYPES` and `domEventFlushTimer` (near 2794-2799); the worker applies each through `inputSystem.ingestLaneDomEvent` (`src/systems/input.js` 1199, called from `laneSimulationService.js` 3136) between ticks.
- Design call: the main-side producer is the existing listener block in `simLaneMain.js` (3312-3365): it samples keyboard, mouse buttons and pointer through the DeviceHub action map into one packed device sample per input batch (layout frozen in `inputRingLayout.js`: verb bitfield, press and release edge bits, i16 axes, pointer world x/z) and writes it with `createInputRingProducer`; only verbs ever cross, never raw key codes. The ring SharedArrayBuffer is allocated by `src/runtime/simWorkerChannel.js` (job 07, the init payload owner) and rides the `init` message.
- The player build is cross-origin isolated (Electron and the hosted build send the headers); a browser that is not gets the cannot-start message from job 03, never a postMessage ring: there is no second route (job 20b adds the isolation row).
- The worker drains the whole ring at the start of each wake with `createInputRingConsumer`, in sequence order, through a new `inputSystem.applyDeviceSample(sample)` that sets held levels and appends flight edges with the same `appendFlightEdge` the descriptor path uses. The aim point is the newest sample's pointer at tick start (late latch). Overrun rule is the ring's own: oldest non-edge samples drop first, edges never drop. No blocking wait, no acknowledgement.
- UI-only descriptors stay on the command ring until job 24. Replays are tape-driven (`referenceInputTape.suppressLiveEvent`), so `check:sim` and the lock stay exact; if either moves, the sampler is wrong.
- **Build:**
1. Producer: write a sample from the existing listener sites for flight keys, mouse buttons and pointer; allocate the ring in the channel and add the SAB to the init message.
2. Consumer: drain at wake start; `applyDeviceSample` on the input system. Jobs 20 and 20b land in one commit, so no event ever travels two ways.
3. Test (`test/input-ring-wired.test.mjs`): a press and release inside one drain both reach the reducer once; a pointer move is visible to the next tick; overrun keeps edges.
4. `npm run -s check:sim` exact; lock 17/17.
- **Files:** src/core/inputRing.js, src/core/inputRingLayout.js, src/core/simLaneMain.js, src/runtime/simWorkerChannel.js, src/runtime/laneSimulationService.js, src/systems/input.js, test/input-ring-wired.test.mjs (new). **Lane:** sim
- **Deletes:** Nothing here; the descriptor cases and the coalescing timer are deleted by 20b in the same landing.
- **Done means on:** Every flight session, desktop.
- **Check:** `node --test test/input-ring.test.mjs test/input-ring-layout.test.mjs test/input-ring-wired.test.mjs`; `npm run -s check:sim`; lock check.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-07-sim-init-at-title, fh2-engine-render-transport-misc-delete, fh2-feel-frame-19-pointer-ray-core
- **Wave:** 3

## Bench slot (2026-12-09)

Performance slot 6g in PERFORMANCE-PLAN.md. Bench: `the bench in this job brief; it runs only if its gate reading (entity-walk counter, audio render ms, inputToPhotonP95Ms above 50) says the work is still needed.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
