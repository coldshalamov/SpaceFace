# fh2-converge-camera-shake-event-delete: The dead camera:shake event name leaves the sim and the bridge

- **Player gets:** Nothing changes; the screen still never shakes for impacts.
- **Feel / skill / environment:** n/a (backend). Impact still shows on the thing hit.
- **Design call:** Sim half split out of the render-probe job so each file has one lane writer. After `fh2-converge-render-probe-arms-delete` removes the renderer subscriber, delete the `camera:shake` event name (Grep `camera:shake` in `src/core/eventTrace.js`, `src/core/mainToSimEventSurface.js`, `src/core/simLaneMain.js`, `src/runtime/laneSimulationService.js`) and the comment in `src/systems/survivalAnnounce.js`. KEEP `shakeAdmission.js`. Delete only if no publisher or subscriber remains; if the sim still emits it, delete the emit too.
- **Build:**
  1. Grep `camera:shake`.
  2. Delete the names and the dead publisher.
  3. node --check each file. Several of these files are dirty in the tree from other agents: edit and stage only your own hunks, commit by path, never restore or checkout a file.
- **Files:** `src/core/eventTrace.js`, `src/core/mainToSimEventSurface.js`, `src/core/simLaneMain.js`, `src/runtime/laneSimulationService.js`, `src/systems/survivalAnnounce.js`. **Lane:** sim
- **Deletes:** The `camera:shake` event name and dead publishers.
- **Done means on:** No `camera:shake` remains in `src`.
- **Check:** node --check; npm run -s check:sim (exact unless it was emitted: then judged plays-the-same and said so).
- **Budget:** 25 minutes. **Seat:** deepseek
- **Depends on:** fh2-converge-render-probe-arms-delete, fh2-converge-legacy-backends-delete, fh2-engine-render-facade-copy-delete, fh2-engine-boot-save-input-06a-worker-urls-to-core
- **Wave:** 4
