# fh2-engine-boot-save-input-25-input-device-robustness: Unplugging a pad, alt-tabbing or dragging off the window never leaves a stuck key or a lost release

- **Player gets:** Alt-tab mid-hold, unplug your controller mid-flight or let go of the mouse outside the window, and the ship simply stops holding that verb; plug the pad back in and it works again with one line saying so.
- **Feel / skill / environment:** Feel: the controls forgive real life. Skill: a skilled player alt-tabbing or swapping devices never gets a phantom throw or stuck boost. Environment: none.
- **Design call:**
- Facts at HEAD: keys are already read by physical code (`e.code`, `src/core/inputCapture.js` near 50), so non-QWERTY layouts already bind by position; window blur and `pointercancel` already send a `blur` descriptor (`simLaneMain.js` 3332-3369). The gaps are controller hot-plug (only `src/ui/orrery/helpRig.js` listens to `gamepadconnected`) and a mouse button released outside the window.
- Design call: after the ring lands (20 and 21), a device sample carries a `connected` bit per device. `gamepaddisconnected` writes one sample that clears every pad-held verb and the aim axes and shows one toast: Controller disconnected. `gamepadconnected` re-enables it and shows Controller connected; the first button press after reconnect, not the connect event, switches the on-screen button glyphs to pad.
- Mouse: `setPointerCapture` on the flight surface at `pointerdown` so a release outside the window still delivers `pointerup`; `lostpointercapture` and `mouseleave` with buttons held write a release for every held mouse verb.
- Key names in help and the rebind screen use `navigator.keyboard.getLayoutMap()` where present so a French player sees the letter on their key; absent API falls back to the code label. Physical-code binding does not change.
- **Build:**
1. Add the connected bit to the device sample layout and the hot-plug listeners next to the sampler.
2. Add pointer capture and the lost-capture release.
3. Layout-aware key labels in the one key-label helper the help screen already uses.
4. Tests: a disconnect clears held verbs and aim; a release outside the window delivers once; a reconnect needs a press before glyphs flip.
- **Files:** src/core/inputRingLayout.js, src/core/simLaneMain.js, src/systems/gamepad.js, src/systems/input.js, src/ui/toasts.js, test/input-device-robustness.test.mjs (new). **Lane:** sim
- **Deletes:** The pad-only connect listener left in helpRig is not deleted; it is moved under the same device-sample path if it duplicates the new listener.
- **Done means on:** Every session, any device.
- **Check:** `node --test test/input-device-robustness.test.mjs test/input-ring-pad-touch.test.mjs`; `npm run -s check:sim` exact.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-21-input-ring-pad-touch
- **Wave:** 4
