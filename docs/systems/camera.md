# Camera

The one reference for the flight camera: framing, zoom, clearance over big structures, the death
and photo views, and the camera's answer to impacts. Read this before changing any of it.

## 1. What the player meets

The overhead camera looks down 74 degrees from horizontal with a 50 degree vertical field of view.
It holds a fixed heading so turns stay readable. In Adventure and Swarm, roll the wheel in
to the closest overhead stop, then one notch farther to glide behind the ship. Roll out once to
return to the last overhead distance. Reverse halfway and the camera retraces the same arc.
On touch, pinch on the stick side through the phone's close stop and spread to return. Backslash
or R3 still toggles the view. Only the camera moves. Speed and boost open the frame.
In a fight the camera widens to include attackers and keep a rope swing on screen.

Adventure opens at 144 world units. Swarm is seen from close up (`SWARM_ZOOM` in
`tabletopPolicy.js`), distances in world units:

| In Swarm | Camera |
|---|---|
| At rest | 160 |
| A living hostile ship or drone within 260 | at least 200, until none is within 300; a pack asks for no more |
| Something on the Rope, or a throw it sent | up to 240; a long Rope may leave its far end off the glass, never the pilot |
| A flying haul or a boss shot | up to 300 (the number is set; those shots are not built yet) |

A turned wheel keeps the pilot's own distance. Speed and boost still open the frame past these, and
a held lock, a flyby, the Gyre and telekinesis keep their own framing. Manual overhead zoom from 45
to 720 is instant and never lags the hand. Automatic changes (speed, boost, fight extent) are eased.
In Swarm the pack shot and the Rope shot hand the frame to each other over 0.35 s, never in one frame.

Lifting over a station or a big rock is automatic. The camera rises ahead of time so a roof never
buries the ship, then settles back. A small rock that lands between the camera and the ship ducks
below the play plane until the line of sight is clear.

Docking, jumps and the death moment use a scripted push zoom. Death holds the wreck for about a
second and eases out. Photo mode (from the pause screen) frees the camera, with exposure and three
filter looks. Auto selects third person for races and timed runs. The first Swarm round in the
Foundry opens on a wide establishing shot that the first flight input dismisses.

## 2. How it works

**Owner of the pose.** `createChaseCamera` in `src/render/camera.js` is the one writer of the
render camera. The renderer builds it once (`src/render/renderer.js`, `createChaseCamera(state,
...)`), calls its per-frame follow step, and calls `onResize`. The player-facing handle is
`state.camera` (`zoom`, `focus`, `displayedZoom`, `composedZoom`, `clearanceScale`, `options`). The
controller returns `addTrauma`, `impactKick`, `setZoom`, `applyZoomCommand`, `pushZoom`, `killCam`,
`hold`, `deathCam`/`endDeathCam`, `easeRecenter`, `snapToPlayer`, `snapToRestoredPlayer`.

**Events it listens to** (all wired in `src/render/renderer.js` through the bus):
- `camera:zoom` calls `applyZoomCommand` (a `level` sets the baseline; a `delta` is a pilot command).
- `camera:kill` calls `killCam`.
- `camera:shake` only records a refusal on the camera gate; it moves nothing.
- `tether:released`, `tether:broken` call `easeRecenter(0.4)`.
- `massline:throw` (the fling receipt when a swung body is let go at speed — there is no scripted
  throw on the Rope key) and `massline:selfSling` call `applyMasslineReleaseCameraCue`.
- `game:started`, `save:loaded`, `player:respawn` end the death cam and snap to the player.

**Composition, in layers.**
- `src/render/cameraFraming.js`: `createCameraFramingState` / `stepCameraFraming`, built on
  `createCriticalSpring` and `createCriticalSpring2D` (critically damped, frame-rate independent).
  It owns velocity lead, threat bias, fight-extent zoom and the "Line frames the swing" term.
  Its numbers come from `CAMERA_FRAMING_CONFIG` and `normalizeCameraFramingOptions` in
  `src/data/cameraFraming.js` (the options bag lives on `state.camera.options`).
- `src/render/tabletopPolicy.js`: the pure policy numbers and helpers (`resolveChaseComposition`,
  `resolveSpeedZoomFactor`, `stepBoostZoomFactor`, `resolveCombatCompositionZoomCap`,
  `resolveThreatZoomBias`, `clampFocusToPlayerSafeRect`). `camera.js` re-exports them.
- `src/render/cameraDirector.js`: `createCameraDirector` with `CameraDirectorMode` (FOLLOW,
  FOCUS_PAIR, TETHER_PAIR, TWO_BODY, GATE_APPROACH, INDUSTRIAL, RECOVER). It takes over framing for
  discrete moments: hostile massline pair (Adventure only: a Swarm Rope is framed by the chase
  camera alone), twin-bridle pair, gate approach, industrial workpoint,
  and the onboarding trainer pair. Ordinary mining or friendly tow never enters a pair mode. A flap
  governor (`CAMERA_DIRECTOR_FLAP_*`, `CAMERA_DIRECTOR_GOVERNOR_LOCK_S`) removes director authority
  if it re-takes too often. `adoptFlybyHandoffDirector` hands over from Flyby Focus
  (`flybyFocus` in `src/systems/flybyFocus.js`).
- `src/render/racingCameraBlend.js`: `stepRacingCameraBlend` blends the overhead pose into the stern
  rig. The view choice is `resolveSteeringView` and the rig numbers are `racingRigOf`, both in
  `src/systems/racingSteer.js`. Photo mode and death force the overhead view.
- `src/render/foundryOpeningCamera.js`: `createFoundryOpeningCamera`, the Swarm Foundry wave-1
  establishing shot (`FOUNDRY_OPENING_VIEW`). It weights toward the wide shot and ends on pilot
  input.

**Clearance.** Three presentation-only parts, none of which write simulation state:
- `src/render/cameraGlide.js` (`createCameraGlide`, `stepCameraGlide`, `GLIDE_TUNING`) looks ahead
  along the predicted path and scales the camera offset (`state.camera.clearanceScale`).
- `src/render/cameraClearanceGuard.js` answers "how high is the roof here" (`cameraRoofAt`,
  `cameraClearanceFloorAt`) from station, place, asteroid, wreck and ship bounds; wide roots use a
  geometry query. The renderer hands the glide a `clearanceAt.roofAt` callback.
- `src/render/cameraOccluders.js` (`updateCameraOccluders`, called by the renderer's
  `_updateCameraOccluders`) ducks small blocking bodies below the plane.

**The camera gate.** `createCameraGate` in `src/render/shakeAdmission.js` is attached at
`state.render.cameraGate`. Every camera request (trauma, kick, hitstop, kill beat) names a cause.
`CAMERA_CAUSE_CLASS` sorts causes into `hull`, `hero`, `own` and `room`. The camera currently
records the refusal and applies nothing (see section 3). `feel.js` feeds it from damage receipts
(`resolveHullBlowFeel`).

**Frame origin.** Camera focus and pose are frame-local (floating origin). Entity positions stay
global and are converted with `readFrameOrigin`, `globalToFrame` and `interpolateGlobalToFrame`.
The follow anchor is the presented (interpolated) mesh pose, so the camera cannot disagree with
the drawn hull.

**Photo mode.** `createPhotoModeState`, `applyPhotoPresentation`, `restorePhotoPresentation`,
`stepPhotoFreeCamera`, `composePhotoStoreFrame` in `camera.js`; state at `state.render.photoMode`.
While active the director is held (`photoModeHoldsDirector`).

**Saving.** The camera saves nothing of its own. Zoom is a normal setting on `state.camera.zoom`.
After a load, `snapToRestoredPlayer` re-centres on the restored hull. Video settings read:
`video.fov`, `video.chaseClose`, `video.motionReduce`, `video.screenShake`; also
`accessibility.motionPreference`.

## 3. Rules and numbers in force

- Opening zoom `DEFAULT_ZOOM` = 144 (`tabletopPolicy.js`). Close view factor 0.85
  (`CHASE_ZOOM_CLOSE`). Manual zoom `CAMERA_ZOOM_MIN` 45 to `CAMERA_ZOOM_MAX` 720. Combat
  composition ceiling `COMPOSITION_ZOOM_MAX` 720 (the larger of the manual ceiling and
  `CAMERA_DIRECTOR_COMBAT_MAX_ZOOM` 528; `resolveCombatCompositionZoomCap` still caps by hull
  legibility). Gyre fit may reach `GYRE_COMPOSITION_ZOOM_MAX` 640, bowl 840. Gate approach
  `CAMERA_DIRECTOR_GATE_MAX_ZOOM` 720. Director limits: min 58, max 180
  (`CAMERA_DIRECTOR_MIN_ZOOM`, `CAMERA_DIRECTOR_MAX_ZOOM`), engine max 720.
- Speed zoom `SPEED_ZOOM_MIN` 0.88 to `SPEED_ZOOM_MAX` 1.35; exceptional (earned) speed up to
  `PHYSICS_EARNED_SPEED_ZOOM_MAX` 2.5. Boost `BOOST_CAMERA_ZOOM_TARGET` 1.10, rises at 9.5 per
  second, falls at 1.2 per second. `ZOOM_LERP` 4.0 per second; outward zoom capped at 330 wu/s.
- Hard law (CX-019, R10): zero camera shake, zero applied impact offset, zero camera rotation, zero
  punch zoom on hits or kills. `addTrauma` sets trauma to 0, `impactKick` zeroes the offset,
  `killCam` logs a beat and applies nothing, the `camera:shake` handler only refuses.
- What does move the frame: speed and boost zoom; push zoom (`pushZoom`; dock fly-in, death cam
  `DEATH_CAM_PUSH_ZOOM` 0.22 over `DEATH_CAM_HOLD_S` 1.2); `applyMasslineReleaseCameraCue`
  (zoom `MASSLINE_RELEASE_ZOOM_MIN` 0.06 to `_MAX` 0.14 over 0.65 s, pull 3 wu); `easeRecenter`
  (0.4 s after a tether release or break; a quarter of that under reduced motion).
- Hold: `CAMERA_HOLD_S` 0.15; skipped under reduced motion. Gate hitstop 0.04 to 0.06 s, re-arm
  0.8 s (`HITSTOP_MIN_S`, `HITSTOP_MAX_S`, `HITSTOP_REARM_S`).
- Kill beat tiers (`KILL_BEAT_TUNING`: light, medium, heavy, capital) are resolved by victim mass
  (`resolveKillBeatTier`) and logged (`KILL_BEAT_LOG_CAP` 8) for probes. They apply no zoom or kick.
- Framing springs (`CAMERA_FRAMING_CONFIG.springs`): follow settle 0.35 s, lead 0.40, threat
  0.34, line 0.22, zoom-out 0.80, zoom-in 1.05, focus slew 1800 wu/s, zoom slew 330 wu/s.
  Velocity lead up to 18 percent of the screen; threat bias up to 10 percent; threats considered
  at most 24. Active-attacker look-ahead keeps 0.6 (`ACTIVE_ATTACKER_LOOKAHEAD_SCALE`). The
  sticky threat hold is 0.80 s and a challenger must be under 0.85 of the held distance.
  Context zoom is capped at `CONTEXT_ZOOM_MAX` 0.20.
- Director: safe NDC 0.8 (`CAMERA_DIRECTOR_SAFE_NDC`), ease 0.35 s, threat context range 280 wu,
  flap trip at 3 entries in 3.0 s, lock 4.0 s. Industrial enter 320 wu / exit 380 wu, with speed
  hysteresis 55 / 75.
- Glide (`GLIDE_TUNING`): 24 look-ahead slots, horizon 3.0 s or 1100 wu, rise 1.6 scale per second,
  return 0.55 per second, hold 0.45 s, aesthetic max scale 16. Guard margin
  `CAMERA_CLEARANCE_MARGIN_WU` 16; wide roots from `CAMERA_CLEARANCE_GRID_MIN_SPAN_WU` 240.
- Occluders: only bodies with radius 12 to 160 (`OCCLUDER_MIN_RADIUS`, `OCCLUDER_MAX_RADIUS`)
  duck; bigger bodies are handled by the roof lift. Duck speed 220 wu/s down, 90 up.
- Reduced motion (`isMotionReduced`): no hold, no death-cam push, shorter recenter, smaller
  look-ahead and threat bias scales, no Foundry opening shot.
- The default third-person camera sits 45 units back and 18 up, looking 21 ahead. At top speed
  it pulls back 30% and lifts 22%. Heading lag is 0.13 seconds.
- Photo: exposure 0.35 to 2.2 (default 1), pan 90 wu/s, looks `chrome`, `warm`, `mono`.

## 4. Decided, not yet built

- One camera owner with a request queue that has priorities and a return path; a kill, a boss
  entrance or a dock asks for a look and never moves the camera itself (R23). Job
  `gameplay.camera-leases` replaces director, glide and clearance guard with a lease stack.
- Priority among the player's view, ordinary flight, tether context, race sections, photo/death and
  modal UI is explicit, and leaving a context restores the saved preference rather than a stale
  intermediate state (EC-G02). Same job family.
- A camera rig record with one spring bank and one framing for both doors, and one camera
  projection module (EC-G02; jobs `gameplay.camera-rig`, `gameplay.camera-projection`,
  `render-frame.camera-tabletop-model`).
- The Screen Shake slider drives a small, admitted camera feel layer for the player's own ship and
  hero beats only (R10; job `gameplay.camera-feel-layer`). One KillBeat owner (job
  `gameplay.camera-killbeat`). Delete the dead shake husk and the refused `camera:shake` emitters
  (jobs `gameplay.del-camera-husk`, `render-frame.camera-shake-emitters`).
- Real enclosure: use authored passage and opening data for interiors instead of one enclosing
  radius, with selective cutaway that never changes collision (EC-G02).
- Oversized targets get a usable approach point, not a marker at an inaccessible centre; the
  objective direction, physical target, approach prompt and camera share one coordinate
  conversion and stable ids across sector changes (EC-G02).
- Cruise camera response: the camera ignores cruise events today. The decision is a charging zoom
  ease of about 8 percent and a snap-back over about 400 ms when mass-lock drops cruise (the charge
  effects live in `src/render/vfx.js`, the prograde tick in `src/ui/hud.js`).
- The camera reads the one frame record per presented frame. Today it follows the presented
  (interpolated) mesh pose through `interpolatedGlobalToFrame`. target: the camera reads the frame
  record, TIME-13.

Not planned (contradicted by R10 and the hard law): kill-cam kiss zoom, trauma on shield break,
hull hit, kill and tether snap, and hit-stop on kills. Impacts are felt on the body that was hit.

## 5. Traps

- Entities hold global positions; the camera is frame-local. Probes that call the roof query must
  convert to render-local first (`render._frameMembrane.toLocal`), or they report "no roof".
- The glide scales the camera distance. Anything that sizes the visible glass, the submit cull box
  or residency must use zoom times `clearanceScale`, not the composition zoom, or edge bodies pop.
- Ordinary tow or mining lines must not enter a pair director mode. A body on a spring crosses the
  taut threshold constantly and the mode flaps; only the twin bridle and hostile massline do.
- Leave the zoom clamp alone on the Rope exception end; `stepCameraFraming` already owns
  the band and a second clamp makes a release-edge jump.
- Any new code that adds shake, an applied kick or a rotation breaks the CX-019 hard law. Add
  cues to the body that was hit, not the camera.
- Parallax debris wrap cells are sized for `CAMERA_ZOOM_MAX` and never change at runtime. Do not
  tie them to the current zoom.
- A new `camera:shake` emitter must name a `cause` listed in `CAMERA_CAUSE_CLASS`, or the gate
  logs it as `untagged`.
- `screenShake` (0 to 100) is read by `screenShakeScale` in `src/render/feel.js`; `camera.js` imports
  it but does not use it, so the slider moves nothing today.

## 6. Where to change X

- Opening zoom, speed zoom, boost zoom, zoom limits: `src/render/tabletopPolicy.js`
  (`DEFAULT_ZOOM`, `SPEED_ZOOM_*`, `BOOST_CAMERA_*`, `CAMERA_ZOOM_*`).
- Lead, threat bias, spring times, fight-extent zoom: `src/data/cameraFraming.js`
  (`CAMERA_FRAMING_CONFIG`), solver in `src/render/cameraFraming.js`.
- A new scripted view (dock, boss, gate): a mode in `src/render/cameraDirector.js`, or `pushZoom`
  from the renderer for a simple one.
- Lifting over structures: `src/render/cameraGlide.js` (`GLIDE_TUNING`) and the roof query in
  `src/render/cameraClearanceGuard.js`; small blockers in `src/render/cameraOccluders.js`.
- Which causes the camera may answer: `CAMERA_CAUSE_CLASS` and the gate in
  `src/render/shakeAdmission.js`.
- Racing and stern view: `src/render/racingCameraBlend.js` (`RACING_CAMERA`) and
  `src/systems/racingSteer.js`.
- Photo mode: the photo block of `src/render/camera.js` (`PHOTO_*`, `createPhotoModeState`).
- Foundry opening shot: `src/render/foundryOpeningCamera.js`.

## 7. Reference-game comparison (2026-12-17)

Source session: owner + Codex analysis of a 20 s reference clip (owner's Downloads
`Fz0BTgzowZzXJgVv.mp4`, frame-extracted and read directly), with a comparable SpaceFace
Foundry capture. The first camera pass already landed as commit `4492465bb9` (overhead
60°→74°, stern rig 80/42→60/24, eased arc that tracks the hull's screen position through
the switch, `\`/R3 switch fixed in Swarm). The remaining proposals are grouped under their existing owners in the [build map](../../build_map.md#flight-and-combat-decisions).

Measured from the reference clip (estimates from frames):
- Chase: pitch ≈15° down, ship ≈25–30% of frame width, camera follows heading and rolls
  partially with the ship. SpaceFace keeps its zero-roll law (CX-019) — deliberate non-copy.
- Overhead: pitch ≈72–80°, NOT 90° — near wall faces and slight foreshortening stay visible.
  Ship ≈5% of frame width. SpaceFace overhead is 74° (already in that band).
- Overhead→chase transition ≈0.7 s, ease-in-out (slow–fast–slow), road/avenue stays aligned
  under the ship; horizon and planet are revealed as it settles. Altitude readout RISES
  during the switch (≈117→135 m) — the "drop" is camera, not ship, in the reference.
- View switches are manual (SPACE VIEW cycles chase → cockpit → overhead). No altitude or
  proximity auto-trigger was observed. SpaceFace offers wheel, pinch, Backslash and R3
  alongside automatic race views.

The switch takes 0.60 s plus up to 0.32 s for a half turn. Aim, steering, grabs and markers follow the displayed pose throughout the glide, including a reversal. Wheel and pinch select a view for this flight and leave the saved view and custom rig alone.

[Current decisions](../../build_map.md#flight-and-combat-decisions) distinguish the [camera contract](../../plans/first-hour/briefs/fh2.refvid.05-chase-closer-transition.md) from [later deliberate vertical flight](../../plans/first-hour/briefs/fh2.refvid.08-vertical-flight-core.md). Roof clearance may move the eye. Only flight input moves the ship.

Historical session record and design cross-references
`plans/first-hour/briefs/fh2.refvid.00-session-digest.md`.
