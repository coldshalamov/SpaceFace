# Flight

How a ship moves, how the player's hands reach it, and which assists sit between them. Swarm and
Adventure share all of it: same flight model, same key set (Swarm admits a smaller list of verbs).

## 1. What the player meets

The player flies a top-down ship with momentum. By default the Pilot scheme flies the ship: the mouse
aims the guns and the Rope and never steers the hull, while A and D (and the arrow keys) turn the nose,
W thrusts, S reverses or brakes, and X is a full stop. The left mouse button fires. Shift is a kick in
the direction the keys point, and held on it is a boost that drains the same tank. With F at the end of a swing it is a sling. F latches the Rope; F again lets go. Right mouse is telekinesis once the pilot owns it (Swarm from round 1,
Adventure from the Powers node of the Pilot Tree): right-drag a box, left-drag to aim, let go to throw;
until then it is locked. 1 to 5 are the powers. Q opens the context wheel for everything else. E interacts.

The ship carries speed it has earned. A sling, a shove, a well fling or a bounce is not braked away
by the assists; the player spends it with the brake. Heavy hulls turn and stop slower than light
ones, and each hull has its own feel row. Your ship leans into whatever pushes
it sideways: a corner, a boost, the Rope.

Settings offer one other scheme (classic: the old 1.x layout, where A/D still turn the nose), a flight
mode (assisted, drift, newtonian), and strengths for the orbit assist and the target assist. A pad
and a touch stick fly the same ship through the same input owner.

## 2. How it works

**Input owner.** `src/systems/input.js` (`input`, `projectPilotFlightControls`, `resolveMovementOwner`)
samples keyboard, mouse, pad (`src/systems/gamepad.js`, `GAMEPAD_DEFAULT_BINDINGS`) and touch
(`src/systems/touch.js`, `src/systems/dynamicFlightStick.js`) and writes `state.input` every tick:
`moveX`, `moveZ`, `turnIntent`, `boost`, `brake`, and edge-triggered `actions.*` flags. Consumer
systems read the flags; input never calls them. While any movement key is held the keyboard keeps
the helm; a pad or touch takes it only on a deliberate press (`resolveMovementOwner`). Discrete
presses go through `createFlightActionLedger` (`src/runtime/flightActionLedger.js`) so a press is
consumed only when the authored step commits.

**Bindings.** `src/data/inputBindingLabels.js` holds `VERB_BINDINGS`, `DEFAULT_BINDINGS` (classic),
`PILOT_BINDINGS`, `SCHEME_BINDINGS` and the resolver `binding(state, action)`.
Order: the player's saved rebinds in `settings.controls.bindings`, then the context's stock set
(`src/data/inputContexts.js`), then the active scheme, then classic. `activeScheme` falls back to
`pilot` (the retired `helm-assist` scheme resolves there too, so no save can resurrect pointer
steering). The shared core keys are `FLIGHT_CORE_KEYS` in `src/data/swarmControls.js`
(`tether` F, `boost` Shift).

**Swarm key set.** `isSwarmControls(state)` is true during a live Swarm run.
`swarmFlightActionAllowed` admits only `SWARM_FLIGHT_ACTIONS`; any other verb resolves to no
binding. `SWARM_RAIL_SLOTS` is the six-icon power bar. `SWARM_HELP_ROWS` is the Swarm help card.

**Flight system.** `flightV3` in `src/systems/flightV3.js` (declared in `src/sim/schedule.js` as system id `flightSlot` with registry name `flight`, alias `flightV3`) turns the player's
`state.input` or an NPC's `e.data.intent` into force and torque commands. It never writes position,
velocity or rotation. It sends `writePhysicsControl` and `queuePhysicsImpulse`
(`src/core/physicsAuthority.js`) and the physics step integrates. The legacy flight backend is
deleted; restored saves carrying `gameplay.flightBackend` have the field stripped by
`src/save/saveSystem.js` and are ignored. `src/runtime/nodeSystemFactoryTable.js` and
`src/runtime/presentationRegistry.js` carry generated bindings from `src/sim/schedule.js`
(`scripts/generate-system-bindings.mjs`). Flight V3's `_diag` report is read through the
`simDiagnostics` worker RPC (`src/runtime/laneSimulationService.js`, gated by the `simDiagnostics` host flag in
the worker init payload), not a page global.

**Pure cores** in `src/core/flight/`:
- `src/core/flight/propulsionKernel.js`: `stepPropulsion`, `createPropulsionRuntime`, `previewBrakeStop`,
  `previewCounterThrust`, `resolveTravelCeiling`. The governor, counter-thrust, lateral kill and
  velocity vectoring live here. Assist modes are `FLIGHT_ASSIST_MODES`.
- `src/core/flight/propulsionCatalog.js`: `PROPULSION_PROFILES` (per drive family: `combatSpeed`, `travelCeiling`,
  `assist.*`), `resolvePropulsionProfile`, `applyPlayerYawAuthority`, `applyTranslationResponsiveness`.
- `src/core/flight/driveAuthority.js`: `composePlayerDriveAuthority`, a damaged drive is weak, never a stun.
- `src/core/flight/orbitAssist.js`: `stepAnchorRelativeOrbitAssist`,
  `orbitSwingThrottleScale`. Owns yaw only during a swing. `orbitDriveHeadroom` holds the top swing speed,
  which drops by `SWING_WEIGHT_TAPER` 0.3 times the load's share of the pair's weight: a Hitch goes round a
  5 t load in 1.5 s and a 400 t one in 2.0 s.
- `src/core/flight/swingCommand.js`: `stepSwingCommand` starts and stops a swing (`SWING_COMMAND`), `swingOf`
  reads the angle swept. Slack Rope is ordinary flight.
- `src/core/flight/flightTelemetry.js`: `computeFlightTelemetry`, `computeSweptHullAdvisory`.
- `src/core/flight/saucerControl.js`: the saucer's velocity command.

`src/core/flightDynamics.js` (`resolveFlightProfile`, `createFlightProfileReader`) is the older
authored profile model. `src/systems/aiPorts.js`, `src/systems/tumbleStates.js` and some AI and test
code still read its profiles; it does not run the live player flight step.

**Feel per hull.** `src/data/flightFeelEnvelopes.js`: `PLAYER_FEEL_ENVELOPES` (one row per hull id
such as `ship_kestrel`, `ship_wasp`, `ship_drifter`, `ship_atlas`, `ship_hawser`, `ship_saucer`),
`applyFeelEnvelope`, `resolveFeelEnvelope`. `deriveEnemyMotionScale` derives enemy maneuver scales
from the same rows (one table, no second one). Envelopes are player-only and never change top speed.

**Aim and target help.** `src/combat/aimAssist.js` (`AIM_ASSIST_PROFILES` per device,
`coneAimAssistTarget`), `src/systems/autoTargetAssist.js`, `src/combat/autoTargetMode.js`.

**State and who writes it.**
- `state.input`: written by `input` only.
- Ship velocity, position, rotation: written by the physics step only; flight sends commands.
- `state.flight` (`mode` is `manual`, `cruise` or `lane`, plus `previousMode`, `modeReason`):
  written by `flightV3._setFlightMode`.
- The player's boost block (`energy`, `max`, `drainRate`, `regenRate`, `dashImpulse`, and the
  afterburner fields `burnDurS`, `burnCdS`, `topSpeedPct`): written by `flightV3`, built from the ship and its
  fittings in `src/data/ships.js`. A kick costs a share of the tank (`kicks` on the hull's card); a low tank kicks
  weaker and nothing makes the pilot wait. Saves from before that carry `dashCost`, `dashCd` and `dashCdT`, which
  `src/save/sanitize.js` drops.
- The earned-momentum window (`state.player.earnedMomentumUntil`, a second after a launch off the Rope) is written by
  `flightV3` and saved with the pilot, so a Continue mid-flight keeps the speed the Rope gave.
- The boost kick (`src/core/flight/kick.js`), the Rope's catch and let-go (`src/core/flight/shapedPush.js`) and the
  speed boost has lent (`src/core/flight/lentSpeed.js`) are temporary records keyed by the ship and written by `flightV3` only.
  Only the size of the loan is saved (`boost._lent`, left out when nothing is owed), or a save and load would forgive it.
  An older save made mid-boost has its loan worked out from its speed.
  A hit that takes speed and gives it back a step later (the plow's, a bounce off a wall) says so with
  `holdLentSpeed`, or the loan would count what comes back as earned.
- How a hull feels to its pilot (cruise, turn, stop, boost) is one card per hull in `src/data/hullFeel.js`.
  Every card is light, middle or heavy, which sets how the engine builds up and how many steps a kick takes. The saucer has none.
- The travel-burn latch (`TRAVEL_SPOOL_S`, `TRAVEL_COOLDOWN_S`) lives with the input owner; the
  kernel only shapes the cap.

**Events.** Emits `ship:boostStart`, `ship:boostStop`, `ship:boostPreKick`, `ship:dash`,
`ship:swingDash`, `massline:sling` (Shift after F; `tetherGameplay` sends it for F after Shift), `ship:thrust`, `flight:modeChanged`, `flight:sweptHull`, `nav:autopilot` and
warning `toast` events (a dead drive, a travel burn that ran dry; boost itself says nothing). Listens to `flight:racePrecision`, `save:loaded`,
`game:started`, `dock:docked`, `well:fling`, `charge:detonated`, `physics:impact`, `player:death`,
`player:respawn`, `ship:controlChanging`, `tether:latched`, `massline:selfSling`.

**Save.** `settings.gameplay.controlScheme`, `controlSchemeV2`, `orbitAssistStrength`,
`targetAssistStrength` and `settings.controls.flightMode` and `bindings` are saved with the profile
(`src/save/profileSettings.js`) and validated on load in `src/save/saveSystem.js`. `state.flight` and
the boost block are saved. A boost burn saved mid-window continues on load; a key still held across
a load is not a new press.

## 3. Rules and numbers in force

Speed and stop (`src/core/flight/`):
- `PLAYER_TRANSLATION_RESPONSIVENESS` 1.15; `PLAYER_YAW_AUTHORITY` 2 (yaw accel and brake double,
  the yaw-rate ceiling stays authored).
- `COAST_HELM_YAW_MULT` 1.2: yaw rate, accel and brake rise while main thrust and boost are idle.
- `OVERCAP_ASSIST_BLEND_WU_S` 15: above the governed cap, hands-off counter-thrust, lateral kill and
  damping blend to zero over 15 wu/s, so earned speed is kept.
- `drive_reaction_m` (the baseline drive, used by the starter hull and several others): `combatSpeed` 195, `travelCeiling` 438.75,
  `stopHorizonS` 4.0, `settleFloorAccel` 1.5. `drive_reaction_s`: 210, `stopHorizonS` 2.20, `settleFloorAccel` 2.0.
- `VELOCITY_VECTORING_DEFAULTS`: `restYawFrac` 0.60, `cruiseYawFrac` 0.57, `boostYawFrac` 0.55,
  fade between PI/2 and PI. It rotates velocity toward the command and never changes speed.
  `VECTORING_SLIP_LEAD_RAD` 0.12 bounds how far the nose leads the path.
- Travel ceiling: `TRAVEL_CEILING_FAMILY_MULT` (torch 3.5, pulse plate 2.75, reaction 2.25, sail
  2.0, gravimetric 1.5) times the drive's combat speed, hard cap `TRAVEL_CEILING_ABSOLUTE_WU_S` 1200.
  `TRAVEL_DRIVE_STATES`: off, spooling, engaged, cooldown. `TRAVEL_SPOOL_S` 1.6, `TRAVEL_COOLDOWN_S` 3.
- `DAMAGED_DRIVE_AUTHORITY_FLOOR` 0.22.
- Legacy `FLIGHT_TUNING` (`src/data/flightTuning.js`, feeds only the older model): `boostThrustMult`
  2.2, `boostMaxSpeedMult` 2.0; v3 speed caps come from `PROPULSION_PROFILES`.

Boost and dash (`flightV3`):
- The press is a kick (`src/core/flight/kick.js`): a slap in the direction the keys point, off the nose. W+D is 45
  degrees right, D square right, S straight back, no keys straight on; a pad stick or a phone
  thumb that points where to fly is taken exactly, as a world heading in `input.flyHeading`. Degrees the nose has already turned since the key went down come off. It turns the speed the ship has
  (`grip` on the hull's card) and adds `boostPush`, all inside 2 steps light, 3 middle, 5 heavy. Do not
  spread it out to look smooth. The course then holds for .25 s while the nose turns freely.
- A kick costs the tank divided by `kicks`, half as much again going back. It has no cooldown: a part-full tank
  gives a part kick, an empty one bends the path and adds no speed. A press within .2 s of the last kick waits
  and keeps its keys, and a key up to .13 s after Shift still counts (W up to .06 s,
  since it is mostly held already). A tap shorter than a step still kicks, every tap of the phone's Boost key
  kicks, and Shift under a boosting autopilot takes the helm and kicks. X with Shift only brakes.
- What a kick adds is lent, worked out from what was the pilot's own when it began, so no rhythm leaks speed.
  A blast, a well or a hit that lands during those steps is his to keep. What a wall takes and hands back is not.
  After S+Shift everything above ordinary reverse speed goes back even with S held.
- Round a tight rope the same kick goes round the load, measured from the load, up to the speed the swing can
  hold, and he pays for the share it had room for. A swing already at its top speed gives the ship nothing more, but
  the press still counts for the sling. S, or the key against the swing, kicks the way it points
  instead. The load's own speed gives the ship none: only the shove does. With `SWING_DRIVE_GAIN` 1.35 a fitted Swing Drive hits that much harder, on any tight rope.
- The sling is Shift and F together at the end of a swing, either finger first. Ship and load shove off each other,
  each along the way it was going, sharing `sling` on the hull's card (300 light, 340 middle, 380 heavy, more with an upgraded
  kick or a Swing Drive) by weight: 10 t behind a Hitch takes most of it, 150 t gives most of it to the ship. All of it within
  .034 s, a quarter at .3 s, then nothing (`SLING` in `kick.js`). It needs a real swing: none under .7 radians one way
  round, all from half a lap at 2 rad/s, so a tow or a wiggle gives none. It costs one kick, less what the kick round the
  rope already took, and a Shift after F never throws the ship less than an ordinary kick. A turn key or stick moved after F, and S
  or the key against the swing at any time, is an order and beats it. What a let-go leaves for good stops at `keep` times
  cruise (2.5, Hornet 3), or at what he had when he last flew free if that was more, and the sloppier the timing the more
  of it is only lent. It is judged as he lets go, whatever the load was doing: ten slings off one flying load leave no more than one.
  A tug as the line comes tight is his and can add up to a tenth on top.
  Receipt: `massline:sling` { shipId, targetId, grade, shipDv, loadDv, heading, loadHeading, late }.
- Pinball Rush's release is a kick along the nose. The pulse a plate drive (Ironback) fires as Shift comes up is
  one the way the keys point then: S within .13 s of letting go, before or after, throws it back.
- The Shiv's burn follows its kick's line in free flight and the swing on a rope. Between burns Shift is an
  ordinary boost.
- A kick ahead or to the side carries the starter bow for .65 s along the way it throws the ship, tap or hold,
  and what the bow breaks is the pilot's. A fitted blade is on the nose and only a kick ahead arms it.
- The Atlas is a runway (`runway` on its card, `src/core/flight/runway.js`): its boost ceiling climbs from 1.2 to 3.4
  times cruise over 4.5 s of holding Shift, and its helm goes stiff as it does (a second of D bends it 29 degrees at the
  start, 8 three seconds in). Let go and a full climb runs back in 1.2 s. The pilot's Run-Up is the same climb on any other
  hull, 5 s to twice its boost with the helm left alone. The flight computer never uses a runway.
- Its bow is a plow: a ship it meets at `burstSpeed` (355 for its own weight, down to 254 for a light one) breaks there and
  then and pays a twentieth of the tank back. A slower one is shoved. Either costs 30% of its speed per own weight.
- From 30% up the climb, anything fixed or over 1.5 times its weight ends the run: thrown back along the hit at 40% of the
  closing speed, engines out for a second, tank empty (`CRASH`). The throw is topped up after contact, not added twice.
- `_flightFrame.buildUp` is how far up it is, 0 to 1, or minus the seconds the engines are still out. The flame, the
  pitch and the view read it, in the page too.
- The picture of all this, first frame and no camera shake, and nothing in it is a drawn mark. Owner: fans of bars,
  arrowheads, white balls and confetti are out; it is fire, light and metal from the ship itself.
  - Kick: `shipManeuverVfx.js` slams the jets that do the work, and the group that pushed hardest (flank, main drive, or
    the bow jets for S+Shift) blows one short thick burst from its drawn mouths, straight away from the push. It stays in
    space where it was fired and is cold in a third of a second. All of it scales with the kick's `power`: a dry tank coughs.
  - Sling: two burns of the main drive's own wake, one behind the ship and one behind the load, with light and torn
    matter where the line parted only when dead on time. Kick and sling are both `slingWake.js`.
  - Armed bow (`hull:trick` `bow` and `plate`): the plating that leads is hot while it is armed and cools when it is not
    (`presentPlate`, painted through `hullHitFlash.js`). It replaced a chevron and a toothed line drawn ahead of the nose.
  - Ram (`presentRam`): the struck hull folds (`rammed` in `bodyImpactCompression.js`), its plates go on ahead of the bow,
    sized in screen pixels at the real camera but never bigger than what they came off, one light falls on both hulls and
    the bow that hit glows. `ramPicture.js` turns what was hit into one weight for that and the hold (`timeBeats.js`, 20 to 75 ms).
  - Dead engines cough twice and catch (`engineCoughs`). `test/boost-picture.test.mjs` holds these.
- The ceiling is cruise or the speed already earned, whichever is higher, plus the hull's allowance
  (`boostTop` on its card). Letting go of Shift fades only the lent part (`boostFadeS`). A real
  swing makes lent speed the pilot's: none under .7 radians, all of it from half a lap, never past 2.5 times cruise. X refuses boost.
- Earned momentum: `MASSLINE_SLING_TAG_S` 1.0,
  `MASSLINE_SLING_DECAY_TAU_S` 6.0, `MASSLINE_EARNED_ASSIST_SCALE` 0.24. A tag cannot make speed;
  it only changes how an existing overspeed is spent. Holding boost never brakes the ship.

Your lean overhead (`lean` in `src/data/hullFeel.js`, `src/core/flight/hullLean.js`): the hull's
maximum x tanh(sideways acceleration / its `pull`), plus up to 6 degrees from the turn key where
nothing pushes yet (10 on the Ranger and Ironback, whose engines pull nothing sideways), on one
spring. The launch on letting go of the Rope is left out of it, so the hull levels instead of rolling the
other way. Hitch 28 degrees and 420, Mule 22 and 225, Shiv 28 and 725. It is `entity.bank`, drawn as
it is, and never passes 32 degrees. Third person has its own wings, and the saucer stays level.

Banking for every other ship (`FLIGHT_BANK_TUNING`): `BANK_RESPONSE` 5.2, `BANK_RETURN` 10.5, `DEFAULT_BANK_MAX` 0.42,
`BANK_SPEED_REF` 100, `BANK_STANDSTILL` 0.06. Bank follows the real turn state; it is visual only.

NPC flight: `NPC_INPUT_SLEW` 2.6 per second on throttle and strafe (about 0.4 s for a full flip).
Yaw is not slewed. NPC flight is inertial: no velocity vectoring.

Input:
- `S_BRAKE_MIN_FORWARD_SPEED` 25 wu/s: S above it brakes, below it reverses. `BRAKE_SOFT_SPEED` 24.
- `HELM_SOFT_ANGLE` 0.55 rad (turn intent saturates), `HELM_DEADBAND` 0.012 rad.
- `AIM_ASSIST_CONE` 0.16, `AIM_ASSIST_RANGE` 700; the mouse gets no gun-aim help unless a target
  is locked.
- The Rope key is a plain toggle (tap to latch, tap again to let go); holding F does nothing more and
  never reels.
- Orbit assist: `ORBIT_ASSIST_STRENGTH` full 1, standard 1, light 0.5, off 0.

Default keys (pilot): W/Up forward, S/Down reverse, A/D and Left/Right arrows turn the nose, ,/. strafe,
X brake, Space roll, Shift boost, F Rope (tap to latch, tap again to let go), Q context wheel, 1 Pull, 2 Shove, 3 Pin, 4 Bomb, 5 Plow (the `rig` verb), C scanner,
G mining beam, V cloak. Pad: LT is the Rope, RB rolls, every left-stick click is a boost press and it stays lit until the stick centres, D-pad right is full stop.

Flight HUD right column above the minimap is one seat: a prompt-deck decision card owns it, and
while one is shown the contacts roster yields (hides) and returns when the card closes. The
minimap stays and keeps showing every contact.

The flight HUD has one measured-geometry owner (`src/ui/hudGeometry.js`): its ResizeObserver cache
holds the placers' plates and the selector-driven avoid plate set (`AVOID_SELECTORS` in
`src/ui/hudAvoidRects.js`, resolved on mount and on resize / HUD layout / show-hide invalidations),
plus the cached viewport that publishes the camera frame insets. World labels, receipts and
callouts read those cached rects through `hudAvoidRects.js` and never measure the DOM per frame.

## 4. Decided, not yet built

- One speed model with an honest stop: boost about 2.1 times combat cruise, finite stop horizons
  with a real brake bite (today `stopHorizonS` 4.0 on `drive_reaction_m` makes the stop long), zero
  angular damping on controlled hulls, no cruise multiplier writing speed, no throttle crush while
  tethered. Job `gameplay.flight-tune` (plans/first-hour/fh2-jobs.json).
- Per-class feel targets in sim seconds: light, medium and heavy reach 90 percent speed in 0.9, 1.3
  and 2.0 s; turn 180 degrees in 0.45, 0.65 and 1.0 s; stop from top speed in 0.8, 1.2 and 1.9 s;
  velocity re-aligns after a hard turn in 0.35, 0.5 and 0.8 s; boost top speed times 1.6, 1.5 and
  1.4 with a 0.25, 0.3 and 0.4 s ramp (CX-153-flight-feel-decided). These values are not read from
  the code; the per-hull envelopes above are the live shaping. Covered in part by
  `gameplay.flight-tune`.
- Assist rules stay as built: the assist steers the player's own thrust and never clamps a given
  impulse; assist off is pure Newtonian with the same thrust numbers (CX-153-flight-feel-decided).
  The code already does this through `OVERCAP_ASSIST_BLEND_WU_S` and `flightMode`.

Dropped from the candidates: boost on Space (the shipped set is Shift and F); a camera beat on every
light kill (R10 limits camera moves to your own ship and hero beats); a boost ring (replaced by an
aft ignition flare in `src/render/vfx/shipManeuverVfx.js`); an assist-free Rope orbit axis (the
orbit assist is a visible, switchable setting, `orbitAssistStrength`, as the assist ruling asks).

## 5. Traps

- One flight owner: `flightV3` in `src/systems/flightV3.js`, declared in `src/sim/schedule.js` as
  `flightSlot` with registry name `flight` (alias `flightV3`). The legacy flight backend is deleted;
  restored saves may carry `gameplay.flightBackend`, which `src/save/saveSystem.js` strips and
  ignores; `aiBackend` normalizes to the tactical default.
- Flight must not write velocity, position or rotation. Use `writePhysicsControl` or
  `queuePhysicsImpulse`. A direct write fights the physics owner.
- `applyMasslineFlightModifiers` is for the player only. Giving NPCs the Rope's travel drive makes
  enemies fly apart. `_stepCraft` takes an `isPlayer` flag; keep player-only feel, vectoring and
  draw-flight behind it.
- A held boost must not reduce speed. The governor has a separate overspeed branch for boost; do
  not route a boosted ship through the unboosted brake.
- A speed-spending assist that does not blend out above the cap eats slings and shoves. Assists
  that only rotate velocity (vectoring) are the exception; releasing them above the cap caused the
  boost hard-switch.
- A new Swarm verb needs an entry in `SWARM_FLIGHT_ACTIONS`; without it the key resolves to nothing
  in Swarm. Adventure verbs are gated per context in `src/data/inputContexts.js`, but help labels
  use the full binding so they stay honest.
- Saved rebinds win over stock. `binding()` drops a restored default boost or Rope key if the
  player already bound that key to another action.
- Coast-yaw (`COAST_HELM_YAW_MULT`) is read by `src/render/rcsJets.js` and the telemetry. Changing it moves
  the jets and the turn cap together.

## 6. Where to change X

- A key or the default scheme: `src/data/inputBindingLabels.js`, `FLIGHT_CORE_KEYS`,
  `DEFAULT_CONTROL_SCHEME` in `src/save/saveSystem.js`.
- What Swarm admits: `SWARM_FLIGHT_ACTIONS`, `SWARM_RAIL_SLOTS`, `SWARM_HELP_ROWS`.
- How one hull handles: its row in `PLAYER_FEEL_ENVELOPES`, its drive row in `PROPULSION_PROFILES`.
- Speed caps, stop distance, braking: `PROPULSION_PROFILES.*.assist`, `stepPropulsion`.
- Boost and dash behavior and cost: `flightV3` boost methods, boost block from `src/data/ships.js`.
- Orbit and swing around a Rope anchor: `src/core/flight/orbitAssist.js`; when one starts and ends: `src/core/flight/swingCommand.js`.
