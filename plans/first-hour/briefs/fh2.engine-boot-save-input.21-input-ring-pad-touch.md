# fh2-engine-boot-save-input-21-input-ring-pad-touch: Controller and touch controls ride the same ring, so every device feels equally quick

- **Player gets:** Gamepad sticks and triggers and the phone touch deck answer as fast as the mouse and keyboard.
- **Feel / skill / environment:** Feel: equal responsiveness on every device. Skill: none. Environment: none.
- **Design call:**
- AGENTS rule: input stays reachable by keyboard, mouse, controller and touch. Pads cannot be polled in a worker, so main samples them; touch resolves on main (the mobile deck) into a frame. Both currently ship as `gamepadFrame` and `touchFrame` descriptors (`input.js` `ingestLaneDomEvent` cases), the touch frame coalesced by the timer.
- Design call: the pad sampler writes the same device sample (axes as i16, triggers as verb bits with latched edges, `DEVICE_ID` 1+ the pad index; the prompt device (kbm, gamepad, touch) rides a flag bit). The touch deck writes its resolved axes and action bits as `DEVICE_ID` 255 samples; the quarantine and tether-edge rules in the `touchFrame` case move into `applyDeviceSample` unchanged (same functions, same order) so a quick tap still keeps both edges.
- `uiflight.in-hub-pads`: the hub owns the one gamepad; the second `createGamepad` is deleted in this change.
- **Build:**
1. Pad and touch writers into the ring; extend `applyDeviceSample` for device ids.
2. Move the quarantine and edge code from the descriptor cases to the sample path; keep one copy.
3. Tests: a stick deflection and a trigger tap map to the same verbs as before; a touch quick-tap keeps both edges; a quiet pad does not steal the helm from a held key.
- **Files:** src/systems/gamepad.js, src/systems/input.js, src/systems/mobile/bridge.js, src/core/simLaneMain.js, src/core/inputRingLayout.js, test/input-ring-pad-touch.test.mjs (new). **Lane:** sim
- **Deletes:** The `gamepadFrame` and `touchFrame` descriptor cases and emitters, the second `createGamepad`, and the duplicated touch quarantine copy.
- **Done means on:** Every device, every session.
- **Check:** `node --test test/input-ring-pad-touch.test.mjs test/input-ring.test.mjs`; `npm run -s check:sim`.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-20-input-ring-kbm-sampler
- **Wave:** 3
