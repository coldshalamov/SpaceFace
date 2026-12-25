# Input

Keyboard, mouse, gamepad and touch all feed one set of flight verbs. This page is the reference for how a press becomes a verb, what each device does, and where to change it.

## 1. What the player meets

On a desktop the keyboard flies and the mouse fights. The default scheme is `pilot`: A/D (and the arrow keys) turn the nose, W/S thrust, and the mouse aims the guns and the Rope — it never steers the hull. The old `helm-assist` scheme, where the nose followed the cursor, is deleted; `classic` stays selectable in Settings. Left mouse fires. Space rolls: toward the turn key held, otherwise away from the sight. Q opens the context wheel and E interacts (dock, pads, depot). The five powers (Pull, Shove, Pin, Bomb, Plow) sit on the number row. The Rope is on F: tap to latch, tap again to let go. Right mouse is telekinesis once the pilot owns it (`telekinesisOwned`, `src/data/pilotRecord.js`): right-drag a box, left-drag to aim, let go to throw; until then it is locked.

A plugged-in pad works with no setup. It is twin-stick: the left stick drives in screen space and the right stick aims. RT fires, LT is the Rope, RB rolls, a click of the left stick boosts until it centres or is clicked again, the face buttons are the powers, and D-pad down held opens the context wheel. Prompts print the pad glyph while the pad was the last device used and flip back on the next key or mouse move. The pad rumbles on hits, line tension, boosts and throws.

On a phone held sideways, the left 40% of the screen is a floating stick. The right thumb holds Gun (drag to aim) and Rope. Five power keys sit in an arc, with Boost, Dock (only near a berth) and a More key that opens every other verb. Held upright, a plain card says "Turn your phone sideways to fly".

A fight refuses some screens: codex, tech tree, fleet, claim-base, drill and the Ship, Footprint and Range screens do nothing in combat. Pause, Help, the maps, mission log, cargo, comms and find still open. Swarm uses a small fixed key set.

## 2. How it works

**One intent surface.** Every device writes `state.input` (`actions`, axes, `aimWorld`, `aimAngle`, `promptDevice`). No device writes physics. The simulation reads `state.input` each tick and publishes it through `publishInputCommand` in `src/core/authoritativeSimStep.js` (records in `src/core/inputCommandSnapshot.js`: `createInputCommandSnapshotRecord`, `createInputCommandHistory`, `createInputCommandSnapshotQueue`).

**Worker tick order.** On each gameplay tick, the worker runs `core.preStep`, samples input and publishes the command before tick drains and scheduled updates. `core.lifetimeSweep` runs last. Profiling observes this same sequence through an optional recorder. During a freeze, the worker still publishes a command after keepalive services run.

**The owner.** `src/systems/input.js` exports `input` (system `name: 'input'`). It owns the key and button state, hold-to-toggle latches (`HOLD_TO_TOGGLE_ACTIONS`, `_holdToggleLatches`), context-wheel latches (`_wheelLatches`), the Massline grammar (`createMasslineInputGrammar`, `src/systems/masslineInputGrammar.js`), and device arbitration. Arbitration uses deterministic (tick, sequence) stamps compared by `activityStampMoreRecent`, never wall time. Other exports: `applyFlightKeyEvent`, `transitionFlightKeyState`, `projectPilotFlightControls`, `resolveMovementOwner`, `noteFlightPointer`.

**Worker split.** The simulation runs in a worker (`src/core/simLaneMain.js`); the DOM does not. `src/core/inputCapture.js` turns DOM events into descriptors (`flightKeyDownDescriptor`, `flightKeyUpDescriptor`, `flightMouseDownDescriptor`, `bindFlightPointerSurface`, `eventCode`). `input.js` applies them through `domKeyEvent`, `domPointerMoveEvent`, `domMouseDownEvent`, `domMouseUpEvent`. The pad and touch deck are sampled on the main side and arrive as lane descriptors `gamepadFrame` and `touchFrame`. `gamepadFrame` also sets `state.input.promptDevice` (`kbm`, `gamepad` or `touch`). Page reads of sim-owned state use the mirrored state or a lane facade, never `registry.get()` for a sim-owned system with no facade; for example the B drill key reads the mirrored `state.player.miningTargetId` soft-lock target.

**Key bindings.** `src/data/inputBindingLabels.js`: `VERB_BINDINGS` (shared verbs), `PILOT_BINDINGS`, `DEFAULT_BINDINGS` (classic), `SCHEME_BINDINGS`, `activeScheme(state)`, `binding(state, action)`, `resolveActionLabel`. Resolution order is: player rebind, then the context's stock bindings (`contextStockBindings`), then the scheme table, then classic. `binding()` is the label source and does not gate by context (except Swarm); the tick gates in `input.js` decide what fires.

**Contexts.** `src/data/inputContexts.js`: `inputContextFor` (returns `swarm`, `station`, `map`, `combat` or `flight`), `contextActionAllowed` (ship verbs, used by the tick and the pad), `contextUiAllowed` (UI letter layer, used by `src/ui/input.js`), `contextHelpRows` (the per-context Help card, derived from live bindings). Order of checks: swarm, map, station, combat, flight. The map context also reads the top of `state.ui.screenStack` (`MAP_CONTEXT_SCREEN_IDS`). Combat refuses the verbs outside `COMBAT_ACTIONS` and the interface keys outside `COMBAT_UI_ACTIONS`. `Tab` and `Backspace` (cycle and clear target) are selection-only fixed keys, not gated verbs; docked and map readers keep them (in Swarm, Tab is the scoreboard).

**Edge buffer.** `src/systems/inputEdgeBuffer.js`: `createInputEdgeBuffer` replays a discrete press for `INPUT_EDGE_BUFFER_WINDOW_S` after flight input was briefly neutralized. Only `BUFFERED_FLIGHT_VERBS` are buffered. Its clock is `simTime`.

**Gamepad.** `src/systems/gamepad.js`: `createGamepad` polls `navigator.getGamepads()` once per tick. `GAMEPAD_DEFAULT_BINDINGS` is the table, `resolveGamepadBindings(settings)` merges the player's rebinds, `parseGamepadChord` handles chords like `l1+accept`, `findGamepadBindConflict` and `gamepadShareAllowed` guard conflicts. Stick shaping is `applyRadialDeadzone`, `shapePadAxis`, `shapePadVector` (curves `GAMEPAD_AXIS_CURVES`). Glyphs: `GAMEPAD_BUTTON_GLYPHS`, the face-button set picked by `normalizeGamepadGlyphSet` (`xb`, `ds`, `fh`), `detectGamepadGlyphFamily`, `gamepadGlyphForName`. Menus on the pad use `padFocusTarget`, `listGamepadFocusables` and `stepPadValueControl` in `src/ui/input.js`; focus skips disabled, hidden, inert and aria-hidden controls.

**Rumble.** `computeHapticFrame` (pure) builds the strong and weak motor values from momentum, line load, slam, boost, gyre strain and a one-shot pulse. Pulses come from `HAPTIC_VERB_PULSES`, `HAPTIC_RELEASE_PULSES`, `HAPTIC_WEAPON_FAMILY_PULSES`, `HAPTIC_FIRE_FAMILY_PULSES`, `HAPTIC_MOMENT_PULSE`, chosen by `weaponImpactHaptic` and `weaponFireHaptic`. They play through the pad's `vibrationActuator` `playEffect('dual-rumble')`. A pad with no actuator is silent and the game plays normally.

**Touch deck.** `src/systems/touch.js` `createTouch` builds a slim touch device (trackpad verbs, activity stamps, the action and axis slots `input.js` merges) and hands it to `enhanceMobileTouch` (`src/systems/mobile/bridge.js`), which owns the on-screen deck. It is the only touch system: the old dual-stick overlay is gone. Files in `src/systems/mobile/`: `model.js` (`MobileGestures`, `shapeStick`, `TUNING`, `shouldEnable`, `canFly`, `wheelSlot`), `view.js` (DOM deck, portrait card, `ARC_POWER_IDS`), `catalog.js` (`POWER_PAGES`, `ALL_POWERS`, action ids not key codes), `instrument.js` and `wheel.js` (drawing), `laneTouchSurface.js` (main-side host, ships `touchFrame`) and `laneTouchReducer.js` (sim-side, applies frames in wire order). The deck only expresses intent. `isPhoneLayout()` in `src/ui/phoneLayout.js` (deck on and short side 600 CSS px or less) selects the phone screen compositions. On phone screens the title and pause use a plain single-column composition and the New Game hull yard becomes a row. Phone vibration uses `mobileVibrationPattern` and `navigator.vibrate`.

**Saved state.** All in `settings`, sanitized by the settings normalizer in `src/save/saveSystem.js` (it calls `normalizeControlBindings`):
- `settings.controls.bindings`: keyboard rebinds; `null` means defaults, only changed actions are stored.
- `settings.controls.gamepad`: `enabled`, `deadzone`, `deadzoneRight`, `invertY`, `scheme` (`twinstick` or `drive`), `curve`, `sensitivityAim`, `sensitivityFly`, `glyphSet`, `bindings`.
- `settings.controls.mouse`: `sensitivity`, `invertY`.
- `settings.controls.touch`: `enabled` (true, false, or null for auto-detect), `scale` (0.8 to 1.6, step 0.05), `layout` (`standard`, `lefty`, `compact`).
- `settings.gameplay.controlScheme`, `settings.accessibility.haptics`, `settings.accessibility.holdToToggle`.
Defaults are in `src/core/defaultSettings.js`. The settings screen is `src/ui/screens/settings.js` (rows) and `src/ui/bindings.js`.

## 3. Rules and numbers in force

- Pad stick deadzone default 0.12 (`deadzone`, `deadzoneRight`); `GAMEPAD_OUTER_DEADZONE` 0.05; sensitivities default 1.
- Rumble level is `settings.accessibility.haptics`: `off` (all zero), `low` (both motors halved), `full` (default). Screen Shake and reduce-motion do not control it.
- `HAPTIC_REF_MOMENTUM` 120; `HAPTIC_SLAM_REF_DP` 8000; `HAPTIC_RUMBLE_MS` 120; `HAPTIC_SLAM_DECAY_TICKS` 18; `HAPTIC_PULSE_MIN_GAP_TICKS` 5 (about 12 pulses a second at most). Rope overload is a low pulse that toggles every 4 ticks.
- `GAMEPAD_LANE_TRANSITION_LIMIT` 16 button transitions per sample; overflow faults the flight actions.
- Edge buffer window `INPUT_EDGE_BUFFER_WINDOW_S` 0.15 s, at most 4 queued.
- Pad defaults: `fire` r2, `massline` l2, `boost` r1, `brake` l3, `pull` accept, `shove` cancel, `pin` action, `bomb` alt, `rig` l1+action, `telekinesis` l1, `dock` dUp, `contextWheel` dDown, `mine` dLeft, `cargo` dRight, `steeringView` r3, `map` view, `pause` menu, `codex` home, `countermeasure` l1+accept, `scanPulse` l1+cancel, `autoTarget` l1+dUp, `cycleTarget` l1+r3, `gyreSnare` r1+alt. Travel burn, bullet time, cloak, cruise, beacon, pylon, jettison, site beam and cycle bomb have no pad button by default (empty list); they are wheel slices and rebindable.
- Touch `TUNING`: `deadzone` 0.12, `exponent` 1.35, `boostEnter` 1.38, `boostExit` 1.16 (of stick radius), `boostDwellMs` 75, `brakeDwellMs` 260, `flickMaxMs` 210, `flickMinRadius` 0.85, `flickMinSpeed` 0.65, `flickStraightness` 0.78, `flickPulseS` 0.065. Stick radius is 19% of the short side, clamped 54 to 86 px, times the scale setting. `PINCH_GESTURE_MIN_PX` 12 (two open-space thumbs pinch the camera). The stick zone is `LEFT_ZONE` 0.4 in `view.js`.
- Touch arc powers: `ARC_POWER_IDS` = pull, shove, pin, bomb, rig. Other verbs sit on the More panel pages (Powers, Gear, Flight, Navigation). `MOBILE_VIBRATE_MIN_GAP_S` 0.08.
- `LOW_HULL_FRACTION` 0.25: below it `travelBurn` is allowed in combat (the flee verb).
- Swarm accepts only its compact action set (`SWARM_FLIGHT_ACTIONS`); Adventure-only verbs are inert there.
- Prompt answer keys are `6 7 8 9 0` (`PROMPT_ANSWER_KEYS`).
- The deck is on when `settings.controls.touch.enabled` is true, or when it is null and the device is coarse-pointer with touch points and the short side is at least 280 px (`shouldEnable`). `canFly` turns it off under modals and live screens.

## 4. Decided, not yet built

- Separate right-thumb aim stick with a 30% auto-fire radius and a 52 px touch pick radius for the Rope (CX-140-phone-and-pad-feel-decided). The code instead has a hold-to-fire GUN key with drag aim.
- A rumble strength slider (CX-140, CX-058). The code has only the three-level `haptics` select; the per-event strengths in CX-140's table differ from the shipped pulse tables, which win.
- Boss-arrival rumble and a "no rumble in menus" rule as a separate switch (CX-140). Not found in the code.
- Minimap caption legibility on a 390 px frame, the Swarm Run Over one-column phone plate, station and map tabs re-checked at 844x390 and 568x320, a real-handset 30 fps check and a notched-device safe-area pass (32_MOBILE_AND_CONTROLLER).
- A live walk of each input context with the Help card open, and a physical-pad check of the combat gate (X5 STATUS).
- One physical-input owner (`DeviceHub`), one focus stack and one gamepad poll. Today
  `src/core/inputCapture.js` feeds descriptors into `src/systems/input.js`; 152 `keydown`/`keyup`
  listener sites remain in `src`, 45 of them on `window` or `document`, and `getGamepads` is called
  from eight files. target: one physical-input owner and one focus stack, TIME-22.
- Global key listeners register with the input router and the listener row locks at 0. target:
  global key listeners register with the input router, TIME-25.
- Pointer aim and press ownership move onto the displayed frame (today aim is read from the camera
  projection on main). target: pointer aim and press ownership on the displayed frame, TIME-28.

## 5. Traps

- `binding()` must stay un-gated by context. Gating it blanks the flight sheet while docked. Gate in the tick (`_held`, `_heldExcept`, `_padEdge`, `_padHeld`) or with `contextActionAllowed`.
- Every device path asks the same gates. A new pad or touch button that opens a screen must call `contextUiAllowed`; a new verb must be in `FLIGHT_ACTIONS` (and `COMBAT_ACTIONS` if a fight may use it).
- Do not use wall time for device arbitration or the edge buffer. Use tick, sequence stamps or `simTime`.
- The pad and touch frames are bounded. Exceeding the lane transition limit faults flight actions, not just drops presses.
- The pad table must list only real `GAMEPAD_DEFAULT_BINDINGS` actions. A keyboard-only binding (for example `raceRestart`, F8) has no pad row.
- Phone and pad share `state.input`; neither may write physics or entities. The touch model files must stay free of DOM, timers and RNG (`model.js` says so in its header).
- The deck is DOM and runs on the main realm; the reducer runs in the worker. Adding a touch field means adding it to the `touchFrame` descriptor and to `laneTouchReducer.js`.
- Settings that are not classified in the profile list fail the settings drift test; add new control settings to the profile list and the sanitizer together.
- `docs/CONTROLS.md` also says rumble follows Screen Shake (silent at 0); the code follows only `accessibility.haptics`. Trust the code.

## 6. Where to change X

- A keyboard default: `PILOT_BINDINGS`, `DEFAULT_BINDINGS` or `VERB_BINDINGS` in `src/data/inputBindingLabels.js`.
- A pad default or chord: `GAMEPAD_DEFAULT_BINDINGS` in `src/systems/gamepad.js`; glyph names in `GAMEPAD_BUTTON_LABELS`.
- What a context allows: `FLIGHT_ACTIONS`, `COMBAT_ACTIONS`, `COMBAT_UI_ACTIONS` in `src/data/inputContexts.js`.
- Rumble strengths: the `HAPTIC_*` tables in `src/systems/gamepad.js`; the settings row is "Controller rumble" in `src/ui/screens/settings.js`.
- Phone look and checks: `node scripts/ui-bench.mjs --phone --shot=mobile-stick,mobile-wheel,title,pause`, and `scripts/probe-mobile-flight.mjs` (a boot, only when asked); tests `test/mobile-flight.test.mjs`, `test/mobile-deck-instrument.test.mjs`.
- Phone stick feel: `TUNING` and `shapeStick` in `src/systems/mobile/model.js`; which powers sit on the arc: `ARC_POWER_IDS` in `view.js`; the More pages: `POWER_PAGES` in `catalog.js`.
- Menu focus on pad: `listGamepadFocusables` and `padFocusTarget` in `src/ui/input.js`.
- Saved control shape or migration: the settings normalizer in `src/save/saveSystem.js` and `src/core/defaultSettings.js`.
