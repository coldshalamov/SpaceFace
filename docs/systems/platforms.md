# Platforms

The shells the game runs in (browser, Electron desktop, phone), the four launchers, the player
bundle, GPU switches in Electron, and the three input families (keyboard and mouse, gamepad, touch).
Swarm and Adventure run the same game in every shell. A shell never changes gameplay.

## 1. What the player meets

On a desktop the player double-clicks **Play SpaceFace**. An Electron window opens full screen
(or in the mode it was closed in), with a dark background colour so no white frame shows, and
no menu bar. A second launch focuses the running game. Quitting from the pause menu or closing the
window waits for the game to finish saving first.

The browser launcher serves the same game on the same address, so saves are shared between the
browser and the desktop app.

On a gamepad the player flies with twin sticks: left stick moves, right stick aims, RT fires, LT is
the Rope, RB rolls, left-stick click boosts, LB opens the telekinesis box and LB+X toggles the Plow, A/B/X/Y are Pull/Shove/Pin/Bomb. Prompts print the
connected pad's face-button letters or PlayStation shapes. Rumble follows impacts, Rope tension and
verbs. Unplugging a pad pauses the flight and shows "Controller disconnected — keyboard and mouse are live."

On a phone, held sideways, the game shows a touch deck: a floating left stick, a right-thumb gun
zone, the Rope button, five power buttons on an arc, a Boost key, Back (hold to back away), and, in
Adventure, Mine (hold to run the mining beam, slide to aim). Held upright, a card says
"Turn your phone sideways to fly". The deck appears on its own on a touch device and the first
touch on any other device can turn it on.

## 2. How it works

**Launchers.** `scripts/launch.mjs` is the one launcher behind the four `.bat` files
(`Play SpaceFace.bat`, `Play SpaceFace in Browser.bat`, `SpaceFace Dev.bat`,
`SpaceFace Dev in Browser.bat`). Flags: `--build=player|dev`, `--shell=desktop|browser`, `--smoke`,
`--web-root=<dir>`, `--no-build`, `--port`, `--no-open`. It shares `scripts/lib/gameServer.cjs`
(static server and headers), `scripts/lib/electronLaunchProtocol.cjs` (launch receipts) and
`scripts/lib/saveFileHost.cjs` (the shared SFS file host) with the launch checks.
The player build rebuilds `build/web` when the stamp in `build/player-build-stamp.json` no longer
matches the source; a desktop release named in `build/player-release.json` wins over that.

**Player bundle.** `scripts/build-bundle.mjs` runs esbuild over `src/ui/bootEntry.js` (plus the
loading art, workers and every screen as dynamic imports) into `build/web.__building`, validates it,
then swaps it into `build/web`. ESM, code-split, minified, no source maps, targets
`RETAIL_BROWSER_TARGETS` (Safari included). Dev-only flags are replaced by the stubs in
`scripts/lib/playerDevModeStub.mjs`. `npm run dist` builds the bundle, then runs electron-builder
(NSIS installer, GitHub publish feed, `build.electronFuses` in `package.json`).

**Source reachability.** `npm run check:src-reachability` runs in the contracts gate.
`scripts/lib/sourceGraph.mjs` starts the player graph at the module script in `index.html`
and the bundle entries. It follows literal imports, dynamic imports and re-exports. It tracks
the runtime worker registry, replay audio worklet URL, stylesheet inputs, authoring pages, tools
and tests separately. Preload links do not count. The player graph excludes diagnostic imports
stripped by the retail build. The raw simulation worker must also load without an import map.

`test/src-reachability.baseline.json` names each existing worker crossing into page or DOM code.
Remove the exact edge when cutting it. Keep files without consumers in `knownOrphans` separate
from `offlineOnly` files with a lab, tool or test consumer. Wiring or deleting a module retires its
exception. Declare computed imports by `file :: expression` in `computedImports` with their local
target paths. An empty list covers external, generated or caller-supplied modules without a fixed
local target. For a fingerprint, `closureOf(entryPath, commit)` returns a Set of repository-relative
paths including the entry and its raw dependencies at that revision.

**Electron shell** (`electron/`). `main.cjs` owns the window, the loopback game server (fixed port
41788 for players, 8123 for the dev browser), and GPU and V8 switches. `preload.cjs` exposes only
`spacefaceShell` (quit, prepare-quit handler, clips, hitch reports, window mode, build info, Steam and
Workshop status), `spacefaceQuit` and `spacefaceLifecycle`; the window runs with `contextIsolation`, `sandbox` and no
Node integration. `windowState.cjs` persists bounds and mode in `window-state.json` under userData
and validates them against current displays. `autoUpdate.cjs` (`configureAutoUpdate`) turns on
electron-updater only for a packaged build, downloads in the background, and installs on quit.
`steamworks.cjs` and `workshopMods.cjs` are optional Steam adapters that return
`{ available: false }` when the binding is absent. `releaseIdentity.cjs` supplies the build id that
crash reports carry. `shipPreview.cjs` is a dev tool shell, not the game.

**Crash and hang recovery** (in `main.cjs`). A renderer that dies is reloaded once automatically;
a second death inside `RENDERER_AUTO_RELOAD_WINDOW_MS` opens a Reload/Quit box. A renderer that stops
answering gets a Wait/Reload box after `UNRESPONSIVE_GRACE_MS`. Crash reports are written to the
crash-dump folder. F11 and Alt+Enter toggle full screen; the window's menu is removed.

**GPU choice.** `decideSafeGraphics` reads `--safe-graphics` and any renderer or GPU-process fault
report from the last ten minutes. `applyGpuHintSwitches` then adds `enable-gpu-rasterization`
always, and `enable-zero-copy` and `force_high_performance_gpu` unless the launch is safe. On Windows
ANGLE is pinned to Direct3D 11 (`SPACEFACE_ANGLE_BACKEND` overrides; `default` leaves it alone).
Isolated evidence launches on Windows use software WebGL unless `SPACEFACE_EVIDENCE_HARDWARE_GPU=1`.

**Cross-origin isolation.** `gameServer.cjs` sends COOP `same-origin` and COEP `require-corp`
(require-corp because WebKit honours only that). `vercel.json` sends the same two headers for the
public web build. Isolation unlocks SharedArrayBuffer and the sim worker transport.

**Worker startup.** The title starts worker imports alongside the scenario fetch only when the
page has cross-origin isolation and SharedArrayBuffer. Before launch the page also probes WebGL2
and retires any early worker if boot fails. After `boot`, each `prepare` gets a `prepared`
acknowledgement. Only `init` builds the simulation and receives its campaign and player ports. The lane adopts
that same worker and its buffered reply, then waits for `ready` before launching either door.

**Worker lifetime.** The page owns one `SimWorkerHost` in `src/runtime/simWorkerChannel.js`.
Presentation keeps the same runner and journal. Their methods and the input sink always use
the current worker. Each channel has a unique incarnation and owns its ports, handlers, timers
and outstanding calls. Retry before readiness replaces the worker in the page and replays the
selected launch or load once. Later failures retain checkpoint recovery. Normal quit drains the save owner
before shutdown. The worker acknowledges shutdown with `bye` and the page closes its ports.
Replacement retires the old connection so late writes cannot update the new session.
A worker accepts one init attempt, including when setup fails. Retry uses a fresh worker.

**Transition fixtures.** In Node, `createSimTransitionHost()` from `src/testing/simTestHost.js`
runs the production worker entry and channel without a game shell. Await `newGame(opts)` or
`load(bytes)` to retire the previous worker and enter flight in a fresh realm. Use `command(...descriptors)`
or `step(count, ...descriptors)` for input, `save()` for envelope bytes and `digest()` for a detached
observation. Read a new digest after each handoff. Await `dispose()` on teardown. Single-world tests
that need direct state or bus access use `createSimTestHost()` in process.

**Bus forwarding.** Each channel binds one `bus.observe` callback on the page and one in
the worker. The record carries the local source (page or worker), bus sequence, current tick,
channel incarnation, request kind, event type and payload. The command and event rings keep
their own wire sequences. An `emit` crosses before its local listeners so nested intents follow
their parent. A `queue` crosses at enqueue time and flushes locally without a second crossing.
The worker captures `save:restoreCommitted` after synchronous listeners settle and keeps
presentation-only impacts out of gameplay. The generated page allow list still gates forwarding.
During replay, an echo of the same type stays local and another allowed intent can cross.
Closing the channel unsubscribes and cancels pending listener slices, including deferred paint.
Controls can retain bus methods across Retry.

**Save worker.** The page creates one save writer through `src/save/pageSaveHost.js`. Each
simulation receives a private MessagePort in its init message. The port carries snapshots,
chunks and results directly between workers. The page assigns each connection a serial,
records accepted requests by serial and local id, and settles each receipt once on the
writer's control channel. Closing a simulation discards unfinished assemblies. Accepted
writes keep running, and quit drains them even if the simulation has already closed.
A writer fault fails pending calls and any outstanding file transport finishes before
another writer starts. Node simulation fixtures use the codecs directly.
Adventure sends a plain snapshot to `src/save/store/saveIoWorker.js` over the simulation port.
The worker chooses a destination in the campaign, serializes the snapshot once and writes a
compressed, hashed SFS file. The host compares the generation under its writer lock before
rotating the previous file to .bak. Each profile or Swarm handle has its own scoped port. The worker binds
`createSaveFileStore` to a request relay and handles SFS encoding and validation.
The page selects Electron preload, loopback HTTP or hosted IndexedDB and checks the
bound scope before forwarding an operation. Only encoded files cross the preload.

**One stepper.** The simulation worker is the only clock owner (`clockOwner: 'worker-local'`); the presentation runner never advances simulation ticks, it only flushes controls and consumes completed ticks. Behind the loading veil the worker clock is held and the page queues at most eight explicit `stepOnce()` warm steps. The worker clock also pulls instant telekinesis edges (`isInstantTelekinesisEdge`).

**Transport.** `buildSimInitParts` in `src/runtime/simWorkerChannel.js` allocates the shared tables at spawn: the RTB2 render table (`src/core/renderTable.js`), the sim event ring (`src/core/simEventRing.js`) and, when requested, one shared 32-bit worker progress counter. Only the production channel mints the separate picture/liveness port; fixtures call it without one. On an isolated page the worker writes poses, vitals, combat actor recipes, bolts, beams and the tether line into one RTB2 slot under one seqlock; the lane's accepted reader reads that newest slot and feeds the presentation world, snapshot fence and committed combat views from the same tick. In a tool fixture without shared memory the worker transfers packed RTB2 slots latest-wins as `poseTable` messages and the lane returns credit with `poseTableAck`; unacknowledged steps are skipped, never queued. Event records ride the shared event ring when present; overflow and spill-only turns post ordered spill batches as transferable buffers on `leanDurable`, and the lane consumes ring and spill in one FIFO sequence no matter their transport.

The worker reuses local journal columns while encoding each live turn. Only the encoded records
leave the worker. A nonempty ready rebuild or explicit tick instead transfers three exact-size
buffers (scalars, kinds and type indices) with its type table and spawn information. The page
retains those columns until acknowledgement, rebuild or close. A new pack cannot overwrite them.

**Simulation recovery.** Each worker has one supervisor in `src/core/simLaneMain.js`.
Boot and Launch share its 180-second window until the worker is ready. After that, ten
seconds without a completed step or operation slice triggers a ping. A matching pong with
unchanged progress, or a second without a reply, ends the lane. Termination ends it
immediately. Pause, the loading veil and restore admission can hold flight without spending
that deadline. Posted RPCs and restores still need to make progress.

Launch numbers the run reset, scene construction, physics preparation and roster batches
within its RPC. An SG-02 wait declares its own timeout (20 seconds on Launch, 60 on Continue,
or the remaining time when joining an existing init). For that stage the supervisor uses the
longer of ten seconds and the declared wait. Physics owns the timeout. The next advance
restores the ordinary window. The worker writes the counter in shared command header word
12 or coalesces transfer updates to four per second. Wait boundaries also travel immediately
over the ping port with the counter and RPC id.
The loading screen watches graphics work separately. Retry preserves the selected game
or save across worker replacement. Back clears that choice.

**Load report.** One page-wide list records every load-stage timer that gave up with its work
unfinished: `getLoadSession(state).report.timedOutStages`, one `{ stage, ms, pending }` row per
timer. It covers the 25 s authored-library prepare race and visual hand-off, the 45 s opening
stall reject, the 60 s flight-program-table and 20 s per-draw shader-link deadlines, the 20 s
exact-touch retry, the 6 s and 8 s
authored-queue settles, the 15 s startup-picture wake and the 500 ms / 3 s reveal drain caps. The
boundary settle writes a `boundary-settle` row (with `boundaryMeshes`) when its upgrade queue is
idle but boundary meshes are still pending, and an `authored-upgrade-queue` row only when the
queue itself was busy; the opening-composition tail writes one `authored-upgrade-queue` row for
its whole budget, not one per wait slice. A row
never fails a load; it names the stage that skipped its work so a probe can find it. Dev builds log
one line per row; `setLoadTimeoutThrows(true)` (tests only) makes a timed-out stage throw instead of
continuing. Each timer is deleted with the stage job that replaces it (LOAD-16, LOAD-17, LOAD-19).

**Phone.** `src/systems/touch.js` `createTouch` builds a slim touch device and hands it to
`enhanceMobileTouch` (`src/systems/mobile/bridge.js`). `shouldEnable` (`mobile/model.js`) turns the
deck on for a coarse pointer with touch points and a short side of at least 280 px, unless
`config.enabled` is set. The bridge sets `data-sf-mobile` on the document, emits `touch:enabled` and
`touch:disabled`, and feeds intents into the existing input instance (no fake key events, no
physics writes). `MobileGestures` and `shapeStick` (`mobile/model.js`) own gesture intent;
`mountMobileView` (`mobile/view.js`) owns the DOM deck, the portrait card and `data-sf-phone`
(short side 600 px or less); `mobile/wheel.js` is the overflow wheel; `mobile/catalog.js` lists
the powers. `src/ui/phoneLayout.js` `isPhoneLayout` lets screens pick a phone composition.
`src/ui/orrery/mobileScreenLayouts.js` holds the phone layouts for menus. `mobileVibrationPattern`
turns a rumble pulse into `navigator.vibrate` durations, scaled by the haptics setting.
`src/render/renderCapabilityProfile.js` `isMobileRenderContext` marks mobile browsers for
first-picture and residency rules. Phone vibration reuses `HAPTIC_VERB_PULSES` on latch, cut, snare,
dash, hit and kill events.

**Gamepad.** `src/systems/gamepad.js` `createGamepad` samples the pad; `GAMEPAD_DEFAULT_BINDINGS`
is the default map and `resolveGamepadBindings` overlays player remaps from
`settings.controls.gamepad.bindings`. Aim assist lives in `src/combat/aimAssist.js`
(`AIM_ASSIST_PROFILES`). Curves are `shapePadAxis` and `shapePadVector`. Glyphs:
`detectGamepadGlyphFamily` reads the pad id (`ds` or `xb`, else none), writes
`settings.controls.gamepad.glyphSet` (`xb`, `ds` or `fh`) on first connect or when a different
family appears (never over `fh`), and `gamepadButtonLabels` and `gamepadFaceButtonLabel` print it.
`src/ui/input.js` keeps the last-used device order (`syncPromptDevice`) so prompts show
keyboard, pad or touch glyphs, and re-emits `dock:range` to repaint a live prompt. `gamepad.js` emits
`gamepad:connected` and `gamepad:disconnected` (with the toast); `input.js` pushes the pause screen
when a pad is lost in flight and nothing else owns the screen. Rumble is `computeHapticFrame` plus the pulse tables
(`HAPTIC_VERB_PULSES`, `HAPTIC_RELEASE_PULSES`, `HAPTIC_WEAPON_FAMILY_PULSES`), played through the
pad's dual-rumble actuator; `settings.accessibility.haptics` is `off`, `low` or `full`.

**Saves.** The browser player launcher uses `/__spaceface_saves` and Electron uses its
preload bridge. Both reach the same save folders on disk. Hosted web uses IndexedDB.
The title reads settings before the first picture. The page hands that generation to
`src/save/store/playerProfile.js`, which opens achievements and Crucible records under
`profile/` and the progress and resume records under `swarm/`. Simulation init receives
a snapshot and a private player port. Changes and quit receipts use that same port in order.
Racing uses its existing two-field view and sends finishes on the player port.
A failed read protects the unread file from replacement.

Before the first title read, `src/save/store/importOnce.js` imports the old `player-saves/`
files, recovered SpaceFace saves in Documents, localStorage and published IndexedDB
generations. It checks pointer hashes and validates each envelope through the load code.
The campaign ID comes from the original identity or seed and creation time. Earlier
autosaves fill the rotation newest first. Rejected files stay in `quarantine/` outside
Continue and Load. The profile marker records completed sources and flight fingerprints
after writes succeed. A later browser can supply its own history without restoring
a deleted mirror. The racing profile tracks imported bests and ghosts per origin.

Gamepad and touch settings live in the profile (`settings.controls.gamepad` and
`settings.accessibility.haptics`).

Each new Adventure gets its own `campaigns/<campaignId>/` folder, three rotating autosaves,
a quicksave and manual slots. Title, Load and Game Over read the current SFS headers.
Continue chooses the newest usable flight across campaigns. A damaged primary can show
its verified earlier copy. Adventure rejects Swarm runs at write and restore. An old
Round 1 label alone can belong to Adventure.

Delete removes the selected file and its backup. Quitting still saves the active flight
to its campaign. Hold Erase all Adventure saves under Settings → Data to remove every
campaign while keeping the profile, achievements and Swarm progress.

The tracked save root for the release journey is `test/fixtures/landing-profile/`.
Copy its `campaigns/` and `profile/` folders into an empty save root. Continue loads
`campaigns/helios/auto.sfs` and F9 loads `quick.sfs` from the same flight. The pilot
has a manual course to Helios Station, a hostile in Tab range and a rock within rope reach.

Rebuild with `npm run generate -- --only=landing-profile`. The generator flies the
`adv-sector-traffic` route to tick 460, plots the course and writes both slots with the
production campaign codec. It captures default settings before flying. The manifest
records the source revision, seed, tick and save version. The generated check rejects
a stale version and verifies each SFS header without starting a simulation.

## 3. Rules and numbers in force

- Ports: `PLAYER_PORT` 41788, `DEV_PORT` 8123, `START_TIMEOUT_MS` 120000 (`launch.mjs`).
- Window: default 1480x920, minimum 1024x640, `backgroundColor` `#05070d`, full screen on a first
  launch; a remembered mode wins.
- Recovery: `RENDERER_AUTO_RELOAD_WINDOW_MS` 2 min, `UNRESPONSIVE_GRACE_MS` 15 s,
  `UNRESPONSIVE_RECHECK_MS` 30 s.
- Safe graphics: `SAFE_GRAPHICS_FRESH_MS` 10 min; it drops zero-copy and the high-performance pin.
- V8: young generation pinned at 64 MB per semi-space (`SPACEFACE_SEMI_SPACE_MB`); disk cache
  1 GB; background networking, component update, domain reliability and media router off.
- Gamepad: stick deadzone 0.12 (`DEFAULT_DEADZONE`), right-stick deadzone 0.12, outer deadzone
  `GAMEPAD_OUTER_DEADZONE` 0.05, curve `linear` or `expo` (expo blends 0.55 cubic), sensitivity 1.
  Aim assist magnetism and friction: pad 0.35 and 0.4, touch 0.55 and 0.4, mouse 1 and 0 (mouse
  only with target lock on).
- Rumble: `HAPTIC_RUMBLE_MS` 120, `HAPTIC_REF_MOMENTUM` 120 WU/s, `HAPTIC_SLAM_REF_DP` 8000,
  `HAPTIC_PULSE_MIN_GAP_TICKS` 5 (at most about 12 pulses a second). Phone vibration gap
  `MOBILE_VIBRATE_MIN_GAP_S` 0.08.
- Pad defaults: fire `r2`, Rope `l2`, boost `r1`, brake `l3`, Pull `accept`, Shove `cancel`,
  Pin `action`, Bomb `alt`, Plow `l1+action`, Telekinesis `l1`, map `view`, camera `r3`, pause `menu`, interact `dUp`,
  overflow wheel `dDown`, mine `dLeft`, cargo `dRight`.
- Touch (`TUNING`, `mobile/model.js`): deadzone 0.12, response exponent 1.35, boost enters at 1.38
  of stick radius and exits at 1.16, flick window 210 ms. Stick radius is 19 percent of the short
  side clamped to 54-86 px. The left thumb zone is the left 40 percent of the screen
  (`LEFT_ZONE`). Touch buttons have a 44 px minimum size. The arc powers are
  `ARC_POWER_IDS` (pull, shove, pin, bomb, rig).
- Phone picture (`videoSettingsDefaults.js`, `phone`): render scale 0.7, pixel ratio cap 1, one
  bloom level at strength 0.32, no sun shadows, low particles, `frameCap` 30, no dynamic
  resolution. It is a fixed picture, chosen in Settings, Video, Hardware preset.
- The default frame cap is `DEFAULT_VIDEO_FRAME_CAP`, 60.
- A frame cap gates presentation only: skipped rAF callbacks still accumulate the presented wall
  interval (`presentElapsedS`). Title film, held death frame, pause, menus, map, the docked station
  stage and the HUD/diagnostics owners all advance on that interval, so UI and overlays keep wall
  speed under the cap; the single-callback `frameDt` is only the headless fallback.

## 4. Decided, not yet built

- A fresh phone profile picks the Phone picture by itself at boot (coarse pointer, short side 600 px
  or less). `isPhoneRenderContext` exists but nothing calls it, and the default preset is `medium`.
- A continuous haptic on the Rope's tension for touch (phones pulse on events only), and an 8 percent
  stick dead zone on touch (the code uses 12 percent).
- Touch Rope pick with a larger screen-pixel radius.
- Rumble silent in menus, and a light pad aim slowdown on enemies, both tunable in Settings. Pad aim
  assist exists but has no Settings row.
- One glyph service for keyboard, pad and touch, and one gamepad sample on the main thread for UI.
- A crashed renderer relaunches and restores the last autosave with a line "SpaceFace restarted
  after a problem." Today the shell reloads the game address and shows no such line.
- A frozen build snapshot for the desktop shortcut; today `--web-root` and `player-release.json`
  carry that choice.
- Code signing for the Windows installer. `package.json` `build.win` has no certificate, so the
  update feed is unsigned.
- A per-switch A/B of the GPU switches on an integrated GPU has not been recorded.

Not claimed: "no Reload accelerators" and "devtools disabled". The shell only removes the menu and
never opens devtools.

## 5. Traps

- Only one process can bind the 41788 port. A second Electron launch quits at once; a probe
  that needs its own game uses an isolated-evidence launch with its own userData and port.
- A development server uses disposable files unless explicitly launched with player saves.
- GPU switches must be appended before Electron is ready; `decideSafeGraphics` runs at module
  load for that reason. Moving it into a ready handler silently drops the switches.
- A GPU fault makes the next launch safe for ten minutes (no zero-copy, no high-performance pin).
  A slow second launch after a crash is that, not a regression.
- `isPhoneLayout` needs `data-sf-mobile` set by the touch bridge; a narrow desktop window is not a
  phone, because enabling requires a coarse pointer.
- The portrait card and flight deck only show while `canFly` is true; screens and modals hide the
  deck, so a phone bug that "loses the controls" is often a screen left on the stack.
- Gamepad curves apply to derived intents only; the published axes stay the deadzoned raw values.
- Pad glyph family comes from the browser's pad id string; Nintendo and generic pads keep the
  stock letters.
- The sim worker and the main thread each sample the pad; connect and disconnect events come only
  from the sampler that emits connection events.

## 6. Where to change X

- A launcher flag or the build/rebuild rule: `scripts/launch.mjs`.
- What goes into the player bundle: `scripts/build-bundle.mjs` and `scripts/lib/retailRuntimeWorkers.mjs`.
- Window size, full screen, menu, hotkeys, crash recovery: `electron/main.cjs` (window creation,
  `before-input-event`, the recovery helper with `recoverFromGone`).
- Remembered window mode: `electron/windowState.cjs`.
- GPU switches: `decideSafeGraphics` and `applyGpuHintSwitches` in `electron/main.cjs`.
- Isolation headers: `staticHeaders` in `scripts/lib/gameServer.cjs`, and `vercel.json`.
- Installer, update feed, fuses: the `build` block of `package.json`, `electron/autoUpdate.cjs`.
- Phone controls, sizes, gestures: `src/systems/mobile/` (`model.js` numbers, `view.js` DOM,
  `mobileCssSource.js` styles); phone screen layouts in `src/ui/orrery/mobileScreenLayouts.js`.
- Phone picture numbers: the `phone` entry in `src/core/videoSettingsDefaults.js`.
- Pad bindings, glyphs, curves, rumble: `src/systems/gamepad.js`; prompt device order in
  `src/ui/input.js` and `src/ui/bindings.js`; defaults in `src/core/defaultSettings.js`.
