# fh2-engine-boot-save-input-24-input-loose-messages: Pause, time scale, focus loss and the other loose control messages become ring state or one durable channel

- **Player gets:** Alt-tabbing, pausing and resizing never leave a key stuck or the sim running when it should not be.
- **Feel / skill / environment:** Feel: no stuck keys after focus loss. Skill: none. Environment: none.
- **Design call:**
- `engine.wire-input-ring-messages`: the control messages from main to the worker (pause, time scale, focus loss, resize, settings patch, device change, viewport, keepalive and the rest named in `CALLMAP-INPUT.json` and `CALLMAP-TIME.json`) leave ad-hoc `postMessage`. The command sink in `simLaneCommands.js` sends kinds `inputFold`, `uiFold`, `nav`, `viewport`, `keepalive`, `promote`, `spawn`, `remove`, `busEmit`, `rpc` and `domEvent`.
- Design call: per-tick state (pause, time scale, focus, modal active) becomes ring header words the worker reads at wake start; RPCs and watermarked commands stay on the one durable command ring (`createSimCommandRing`), which never carries per-tick state. `blur` becomes a release-all edge set written by the sampler, so focus loss can never leave a verb held.
- This delivers the "no stuck key" guarantee and deletes the last descriptor emitters.
- **Build:**
1. Header words for pause, scale, focus, modal; worker reads them at wake start.
2. Move `blur`, `resize`, `viewport`, `keepalive` onto header or durable ring; delete their message cases.
3. Test: focus loss mid-hold releases every verb exactly once; pause set and cleared across a wake applies once.
- **Files:** src/core/simLaneCommands.js, src/core/simLaneSharedCommands.js, src/core/mainToSimEventSurface.js, src/core/simLaneMain.js, src/core/wholeSimBrowserWorker.js, test/input-ring-header-state.test.mjs (new). **Lane:** sim
- **Deletes:** The loose control message kinds and their handlers.
- **Done means on:** Every session.
- **Check:** `node --test test/input-ring-header-state.test.mjs`; `npm run -s check:sim`; lock check.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-23-input-dom-forward-delete
- **Wave:** 4
