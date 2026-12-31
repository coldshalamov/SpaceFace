# Massline (the Rope)

The Rope is on F (pad LT, a touch key), slot 6 on the power rail. It latches a body and lets go of it:
tap to latch, tap again to let go, with a small capped push for the pilot as the line lets go. There is
no throw on F and no hold-F reel (owner 2026-12-13); reeling in or out lives on its own keys. The
internal name is "massline"; the player word is "Rope".
Right mouse is not the Rope: it is telekinesis once the pilot owns it (`telekinesisOwned` in
`src/data/pilotRecord.js`: Swarm from round 1, Adventure once the Powers node is taken).

## 1. What the player meets

The Rope is one button with one grammar: tap to latch what the aim means, tap again to let go (the pilot gets a small capped boost along its travel; the body keeps its own momentum). With Shift on the same beat it is the sling, and both leave far harder (flight.md). There is no hold and no scripted throw on the key (owner 2026-12-13). The aim tag on the target says what will happen: PAYLOAD
(it moves more than you), ANCHOR (you swing round it) or EVEN (both move). Latching is never refused for
mass. A heavy rock becomes a pivot; a light hull is dragged behind you. A swing that is released near the
tangent is graded `messy`, `good`, `clean` or `razor` and named on screen. A body let go at speed that
hits something deals damage and may tumble. The cable hums with load, and turns from blue to red as it hauls harder
on your hull (`ROPE_STRESS_PULL` in `src/data/ropeSpring.js`). An enemy's line is barbed. In Swarm the Rope is the main weapon
against the crowd. In both modes the dead ships you break stick to what you have roped (`src/systems/haul.js`).
In Adventure the same rope tows cargo, wrecks and rocks, and is upgraded by hauling
weight (Line Class, still its name on screen) and by rope heads bought or earned.

## 2. How it works

**Physics owner.** `src/core/sg02DynamicBodyOwner.js` calls `applyAttachmentSprings` in
`src/core/physics/attachmentSprings.js` before the native solve. The Rope uses a damped radial spring
(`spring: { K, zeta, captureS }` from the def). The spring never pushes, and ramps in over
`captureS` so a taut line swings the body instead of bouncing it. It writes the attachment's `phase`
(`slack`, `capture`, `loaded`, `overload`) and its `lastTension`, `lastImpulse`, `lastYank`.

**Attachment authority.** `createAttachmentService` in `src/combat/attachments.js` owns attach, reel, cut,
break decisions, `effectiveTetherPolicy`, `tetherReachScale`, and `automaticMasslineBreakAllowed`. It
calls `stepMassline` and `scaleMasslineDefForClass` from `src/core/constraints/masslineController.js`
(winch, overload; no second solver). It emits `tether:attached`, `tether:broken`,
`tether:nearBreak`, `tether:rebound`, `tether:reel`. Attachments are saved with the combat kernel
(`serializeAttachments` in `src/combat/persistence.js`).

**Combat actions.** `action_attach`, `action_reel`, `action_sling` in `src/data/combatDefs.js`; attachment
defs `tether_standard` (the player's line), `attachment_massline`, `attachment_twin_bridle`,
`attachment_transverse_snare`.

**Input.** `src/systems/input.js` turns F, pad LT and the touch key into one plain toggle: a press
latches, a press on a live line lets go that same tick, and holding the key does nothing more.
`takeOldestTetherEdge` carries the press edges; `actions.throwArm` stays false and `reelDelta` comes
from the dedicated reel keys or the context wheel, never from holding F. `flightMouseDownDescriptor`
in `src/core/inputCapture.js` captures the line picture at the press. Keys: `tether: ['KeyF']` in
`src/data/swarmControls.js`; the control row "F · Rope: tap to latch, tap again to let go" is in `src/data/swarmControls.js` and the verb
"Rope: tap to latch, tap again to let go" is in `src/data/inputContexts.js`. Mouse 2 never drives the Rope: `domMouseDownEvent`
sends it to telekinesis (`pushTelekinesisEdge`) only while `telekinesisOwned`, and otherwise it does nothing.

**Gameplay owner.** `tetherGameplay` in `src/systems/tetherGameplay.js` is the one writer of
`state.player.tether` (active, targetId, phase, strain, `load`, restLength, ride) and
`state.masslineAcquisition` (the pre-latch receipt the HUD, rail and renderer read). It latches, reels,
cuts, rates releases (`rateRelease`), runs hitchhiking, bridle, whip, coupler and monofilament heads, NPC
line cuts, drill approach and snag detection. Emits `tether:latched`, `tether:released`, `tether:broke`,
`tether:cut`, `tether:cutDenied`, `tether:latchDenied`, `tether:lineControlDenied`, `tether:strain`,
`tether:snagged`, `tether:snagCleared`, `tether:releaseRated`, `tether:couplerLock`,
`tether:tractorCapture`, `tether:whipSnap`, and `massline:` bridle, ride, cadence and counterplay events.

**Targeting.** One pure ranking in `src/combat/masslineTargetScoring.js`: `createAimField`,
`rankMasslineIntent`, `stabilizeMasslineSelection` (Schmitt hold so the preview does not flicker),
`gateMasslineTarget`, `scoreMasslineTarget`. Aim cone, dead-centre cursor, fly-by and wing passes are
all in it. `isAttachable` in `tetherGameplay` adds the physical gates.

**Release receipts.** `masslineThrow` in `src/systems/masslineThrow.js` writes only `state.massline2.throw`,
and there is no scripted throw behind it: no release window, no aim solver, no assist and no launch, on
any device (owner 2026-12-13). It listens to the pilot's own let-go (`tether:cut`) and only says what
the release means: `massline:throw` when the body leaves at fling speed or more (the fling receipt the
kill credit, tumble and haptics read), `massline:selfSling` when the pilot leaves a taut swing at
speed, and `massline:releaseValidated` the tick after, naming each body that left the line. It never
writes a velocity or queues an impulse; physics decides where the body goes. Grading:
`rateCadenceTechnique` in `src/systems/masslineControlLaw.js`.

**Observers (read the tether, write their own subtree).**
- `masslineTelemetry` (`src/systems/masslineTelemetry.js`) writes `state.player.masslineTelemetry`; emits
  `tether:snapCatch`, `tether:reelPump`, `tether:massWeighed`.
- `masslineThreats` (`src/systems/masslineThreats.js`) writes `state.player.masslineThreats`; emits
  `massline:threat` (kinds `line-near-break`, `hostile-on-arc`, `collision-course`, `hostile-sweep`,
  `hostile-sweep-commit`).
- `masslineImpacts` (`src/systems/masslineImpacts.js`) writes `state.player.masslineImpacts`; emits
  `tether:whipImpact`, `massline:sweepImpact`. It never writes health.
- `masslineImpactDamage` (`src/systems/masslineImpactDamage.js`) turns those events into damage through
  the combat kernel (thrown-ship recoil, tumble contact, monofilament).
- `tumbleStates` (`src/systems/tumbleStates.js`, `src/combat/tumbleStatus.js`) owns the tumble status and
  emits `massline:tumbled`, `massline:tumbleEnd`, `massline:recovering`, `massline:recovered`.
- `masslineSnares` (`src/systems/masslineSnares.js`) owns deployed snares (saved as `snares`).

**Line Class and heads.** `src/data/lineProgression.js` holds `LINE_CLASSES`, `LINE_CLASS_BUDGET_MULT`,
`LINE_CLASS_NAMES`, `LINE_HEADS`, `LINE_META_UNLOCKS`, `normalizeLineProgression`.
`lineProgression` (`src/systems/lineProgression.js`) owns `state.lineProgression` and adds the held
body's mass to `tonnageLoggedT` when a line ends (`tether:released` or `tether:broke`); emits
`line:classChanged` and `line:recordStamped`. It is saved as the `lineProgression` section. The level-up
plate is `src/ui/lineClassMoment.js`. `lineHeads` (`src/systems/lineHeads.js`) runs the head
behaviours from one table. The Coupler's hand-off is in `tetherGameplay`, the Index in
`faction_archive`.

**Presentation (reads only).** `src/render/masslinePresentation.js` (tumble body language, cable profile,
neon scale, `resolveMasslineFeelPunch` consumed by `src/render/feel.js`), `masslineCableSurface.js`,
`powerPreview.js`, `masslineSwingTrace.js`, `lineHardware.js`, `lineVisualProfile.js`,
`src/audio/masslineInstrument.js`, HUD `src/ui/masslineHud.js`,
rail tile `src/ui/powerRail.js` (slot 6, power `line`).

The luminous arc records the swing so far. The faint white dashes in front of the load show
one possible flight if the pilot cuts now. `planHeldThrow` in `src/data/powerPreview.js` starts
with the current velocity. Closing contact shortens the path. A box still brushing the load
as the two separate leaves the next contact visible. A gravity field can bring the same two
bodies back together. Compare the [forecast](../../test/gyre-launch-preview.test.mjs) and
[rendered dashes](../../test/throw-aim-read.test.mjs). The cursor still aims the guns.

**Flags.** The `massline2Flag` branches and the legacy 47-A profile are gone (2026-12-13): the shipped
line behaviours read the fitted Line head and the live tether state directly, in the one production
profile (`src/runtime/runtimeProfiles.js`).

## 3. Rules and numbers in force

- Line Class: 8 classes. `unlockTonnageT`: 0, 2,000, 15,000, 80,000, 400,000, 1,500,000, 6,000,000,
  10,000,000. `fullControlMassT`: 20, 100, 400, 2,000, 10,000, 40,000, 100,000, 1,000,000.
  `LINE_CLASS_BUDGET_MULT`: 1, 1.35, 1.8, 2.4, 3.2, 4.3, 5.8, 8. Names: Thread, Cord, Cable, Hawser,
  Chain, Girder, Span, the Line.
- Class scales tension, yank, impulse, reel speeds by the multiplier and `maxLength` by
  `1 + 0.12 * (class - 1)` (`scaleMasslineDefForClass`). Class I is the unscaled def.
- Tonnage counts the held body's mass once per line end, not mass times distance. The two tutorial bodies
  (`lineLessonBody`) count zero. `head_multi_latch` fits the twin bridle, whose law is the two-line
  latch.
- Mass never refuses or snaps the line: `lineProgression.update` forces `overClass` false.
- `tether_standard`: `maxLength` 390, `minLength` 18, `reelRate` 69, spring `K 140, zeta 0.95,
  captureS 0.35, maxStretchRatio 1.44`, `automaticBreakPolicy: 'extreme_load_only'` (ordinary play
  cannot auto-break it; a pilot cut and subsystem or destruction cuts remain).
- In Swarm a dynamic load of up to twice the pilot's mass winds in **or out** to `HAUL.swingLength`
  (90 WU). The player's reel ends automatic travel for that catch. At the end of the pull,
  `_settleCatch` can pay back up to the impulse the winch applied, equally on ship and load.
- A [Crucible](../../src/data/redBarrel.js) keeps the length of the catch. Its cable shows
  [actual horizontal separation](../../src/render/vfx/linePresentation.js). Inside 132 WU the stripes
  reach the winch. At or beyond that distance the pilot still gets the shove from an in-range blast
  but takes no damage from their own or a held pot. Catch position, paid-out line and current separation
  can all differ. [Try both gaps](../../test/crucible-rupture.test.mjs).
- A moving, loose Rope prop under the anchor mass can earn the same release cues as a wreck.
  The [throw reader](../../src/systems/masslineThrow.js) reports actual velocity. Machinery still
  on its crane stays out. On a Crucible throw the [fire](../../src/systems/hazardTotems.js)
  travels with it for up to 90 ticks or until it slows below throw speed. A cut at rest leaves
  only the trail already in place. Each patch cools over its own 90 ticks.
- In ordinary round one the Crucible by the crate starts banked. A real catch, a crack,
  displacement by one casing radius or reaching the next round wakes it. Taking the crate
  or tapping a movement key leaves the choice open.
- [Compare nine approaches](../../test/helpers/swarmCrucible.mjs) with
  `node scripts/ci/look.mjs crucible`. A burn hit on a full ship and a credited fire kill on a
  light row are distinct results. The [screen check](../../test/first-crucible-flight.test.mjs)
  also fires at the visible melt and catches at the same pixel. F uses the submitted picture
  even if the gun is following a [different target](../../test/massline-target-scoring-contract.test.mjs).
- `attachment_massline`: break `maxTension 10250, maxImpulse 206.25, maxYank 525`, spring `K 170,
  zeta 0.90, captureS 0.30`. `DEFAULT_MASSLINE_DEF`: length 8..220 (default 70), reel in 28, out 42.
- `action_attach`: range 140, capacitor 5, heat 1, cooldown 6 ticks.
- Release grade from `releaseScore = tangency * speedReadiness * grip`: razor >= 0.85, clean >= 0.65,
  good >= 0.35, else messy. `speedReadiness` is a smoothstep of tangential speed from 15 to 95
  (`MASSLINE_CADENCE.razorSpeed`). Apex release: score >= 0.65, omega >= 0.45, within 12% of the crest.
- Presentation load: `LOAD_BASE_BY_PHASE` slack 0, capture 0.35, loaded 0.55, overload 0.9;
  `LOAD_STRAIN_GAIN` 2.5. `tether.load` is display only; `tether.strain` stays the physical ratio.
  Danger glow threshold 0.75 (`STRAIN_GLOW_DANGER_THRESHOLD`).
- Targeting: `AIM_CONE_MAX_RAD` 38 deg; fly-by from `FLYBY_SPEED_MIN` 75 to `FLYBY_SPEED_FULL` 155,
  `FLYBY_CLOSE_RANGE` 125, extra cone 34 deg; wing pass to 100 deg within 187.5 wu;
  `MASSIVE_ANCHOR_MIN_MASS` 1800; selection hold 0.2 s by default. Latch grace
  `CURSOR_LATCH_GRACE` 64 (max 128), `AIM_RAY_GRACE` 22 (max 64). `rigger_quick_latch` drops the hold
  inside `QUICK_LATCH_RANGE_WU` 120.
- Let-go receipts: a body leaving the line at `FLING_MIN_SPEED` 25 wu/s or more counts as flung
  (`massline:throw`); a pilot leaving a taut swing at `SLING_MIN_EXIT_SPEED` 25 wu/s or more counts as
  a self-sling (`massline:selfSling`). Slower than that was set down, not flung. The pilot's own
  release gains no free speed beyond the small capped let-go push: `lineLaunchDv` times `launchShare`, a
  quarter for a line he never swung on and all of it from half a lap, landing in 2 steps. The sling (Shift with F,
  `src/core/flight/kick.js`) is the one thing that adds more, to him and to the load; the throw receipt's speed counts it.
- Catch (`_contactKick`): 12% of the speed across the line, at most 30, along the swing over 2 steps from
  when the line comes tight. None from a load under half the ship's weight, all of it from twice its weight.
  For `CATCH_GIVE_S` .7 s after it comes tight the pilot's line gives back a tenth of the rebound, fading back to all of it over the last `CATCH_GIVE_FADE_S` .35 s.
- `RELATCH_COOLDOWN_S` 0.25 after a cut or break. `TWIN_BRIDLE_SETUP_S` 2. `MASS_ANCHOR_RATIO` 3 (HUD
  PAYLOAD/ANCHOR split). `RIDE_ENTER_S` 0.5 and `RIDE_SPEED_MARGIN_WU_S` 6 make a hitchhike.
- Whip: `WHIP_IMPACT_MIN_SPEED` 25, `WHIP_IMPACT_SOLID` 55, crushing 95 wu/s; a released mass is the
  player's whip for `WHIP_SLING_WINDOW_S` 6. Damage: `MOMENTUM_DAMAGE_SCALE` 1/100,
  `WHIP_RECOIL_FRACTION` 0.65, `RECOIL_DAMAGE_MAX` 300, `TUMBLE_DAMAGE_SCALE` 1/40. The player never
  takes contact damage from these.
- Hostile cut: `NPC_LINE_CUT_TAUT_RATIO` 0.92 (a blade only severs a taut line);
  `SWEEP_COMMIT_WINDOW_S` 1.2; control contest `TETHER_CONTROL_CONTEST_TICKS` 90,
  `TETHER_CONTROL_DISPLACE_WU` 180, `TETHER_CONTROL_OUTMASS_RATIO` 1.25.
- Elastic whip head: `ELASTIC_WHIP_SPRING_K` 260, zeta 0.28, max stretch 1.44.

## 4. Decided, not yet built

- Aim tag words are ANCHOR, TOW, TUG; today the HUD says PAYLOAD, ANCHOR, EVEN
  (`resolveMassInterpretation`). (00_RULINGS R12)
- Overload makes the line pay out and slip; today the controller still cuts on a violent yank
  (`stepMassline` overload and `catastrophicRatio`). (00_RULINGS R12)
- The class and its progress show as a thin line on the Rope's HUD element; today only the 4 s
  level-up plate exists. (CX-046-line-class; the 10-class doubling curve and its technique table were
  voided by LEAD-ANSWERS and are dropped.)

Dropped: CX-046's 1-10 class ladder with a doubling curve and its technique-per-class table
(contradicted by LEAD-ANSWERS; the code ladder wins), and mass x distance as the tonnage unit.

## 5. Traps

- Dead overclass code remains: `isOverLineClass` / `entityOverLineClass` in
  `src/data/lineProgression.js`. They do not gate anything; keep them unwired (R12).
- Changing the tonnage unit or thresholds needs a save migration: `normalizeLineProgression` only clamps
  and recomputes the class.
- `tether.load` is display. Never feed it back into physics or break decisions; use `tether.strain`
  and the attachment telemetry.
- There is no release solver to read: a let-go body keeps its own momentum, and HUD and renderer read
  `rateRelease` and the `masslineThrow` receipts; they must not recompute a scripted launch.
- A release must not add speed beyond the small capped let-go push, except the sling. Slingshot gain comes from real
  momentum only.
- Observer systems write only their own subtree and run after `tetherGameplay` in the update order
  (`src/runtime/authoritativeSystemManifest.js`); moving them earlier makes them read last tick's tether.
- `state.massline2.throw` is outside the save schema. Anything that must survive a load goes in the
  attachment or `lineProgression`.
- Save restore remaps the tether mirror's target id (`src/save/saveSystem.js`); a stale mirror with no live
  attachment is cleared to `active = false`. Continue restores a towed rock as its own shards, with the
  line on the same shard at its saved length, and a broken boulder stays broken: its shards still stand
  for it, so the boulder does not grow back whole beside them.

## 6. Where to change X

- Latch choice, aim feel: `src/combat/masslineTargetScoring.js` (constants at the top), then the
  grace constants and `isAttachable` in `tetherGameplay.js`.
- Rope stiffness, break budget, reach: the `spring` and `break` blocks in `src/data/combatDefs.js`;
  class scaling in `scaleMasslineDefForClass`.
- Release grade: `rateCadenceTechnique` (`masslineControlLaw.js`). Let-go receipt floors:
  `FLING_MIN_SPEED` and `SLING_MIN_EXIT_SPEED` (`masslineThrow.js`).
- Whip, tumble and thrown-body damage: `masslineImpactDamage.js` constants; contact detection in
  `masslineImpacts.js`; tumble status in `tumbleStates.js`.
- Line Class ladder or heads: `src/data/lineProgression.js`; counting in `systems/lineProgression.js`;
  plate copy in `src/ui/lineClassMoment.js`.
- Buttons and labels: `src/systems/input.js`, `src/data/swarmControls.js`, `src/data/inputContexts.js`.
- Cable look, glow, tumble body language, feel punches: `src/render/masslinePresentation.js`.
- Aim tag words and HUD verdicts: `src/ui/masslineHud.js`; rail tile: `src/ui/powerRail.js`.
