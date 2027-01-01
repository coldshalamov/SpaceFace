# BUILD BRIEF: tk.telekinesis — right mouse is telekinesis (owner's main feature, 12-07)

Try one off-axis throw before tuning the gesture. Put a rock well to the side of the ship,
catch it and click through a gap. The predicted path and the shove should agree. Then try
a left drag parallel to the gap. Revisit the original implementation notes below when a
change makes either move easier to understand.

## What the player gets

Press right mouse: the world eases (about 0.2 s, never a snap) into deep slow time, colour drains
toward grey, sound goes low. Drag with right mouse: a lit box appears on the floor of the world;
every ship, rock and wreck it catches gets corner brackets in the box's colour. Drag up to four
boxes; each stays lit. A small box glows hot (all the force goes there), a big one glows faint.
Click a destination to aim from the centre of the catch. The bodies move in parallel,
preserving the width of the group. To set a bearing instead, drag with the left button
and release along the arrow. The world eases back to speed in about 0.12 s.
A tiny box on one drone or one rock is a bullet. A big box is a shove that light
things feel and heavy things shrug. Backspace clears the boxes; right-click with no boxes leaves.
The Line (rope) is now on F only (pad LT and the touch key unchanged).

Swarm: owned from round 1, taught at the door, upgraded by level-up cards. Adventure: a Powers
node in the Pilot Tree that becomes takeable at pilot level 3.

## Shared calculations in `src/data/telekinesis.js`

Box from two corners (`telekinesisBox`), the ONE contains-test (`telekinesisCatches`, collision
circle overlaps the box), eligibility (`telekinesisEligible`), budget density over the total box
area, launch speed `telekinesisDeltaV(level, boxes, body)` = min(cap, level speed x density) x
`couplingScale(body)` (the Pull/Shove mass law), `telekinesisDirection`, `telekinesisImpulse`,
`telekinesisOwned(state)` (Swarm always; Adventure needs node `conjurer_telekinesis`), the time
source and ease constants, aim window, recharge by level, max boxes. Test:
`test/telekinesis-rules.test.mjs`. Compare the preview and simulation against the same bodies.

## The contract between lanes

1. **Input edges (input lane writes, sim lane reads).** The sim-side input system
   (`src/systems/input.js`) already receives raw `mousedown`/`mouseup` with `button` and a world
   cursor (`cursorProjection` -> `host._laneCursorProjection`); reference tapes already record
   those types, so no new descriptor type and no tape change. The input system turns them into
   ordered edges on `state.input.telekinesisEdges`: `{ kind: 'right' | 'left' | 'cancel',
   pressed: boolean, x, z }` (x, z = the world cursor at that edge). It owns and resets the array
   each tick, before systems run; the telekinesis system reads it the same tick.
   - Right mouse in flight, when `telekinesisOwned(state)`: a `right` edge, never `tether`.
     When not owned: nothing.
   - Left mouse while `state.player.telekinesis.phase === 'aim'`: a `left` edge and NO `fire`
     edge (guns do not fire while aiming). Otherwise left mouse is fire, as today.
   - Backspace while aiming: a `cancel` edge, and the main-thread target-lock clear does not run.
2. **State (sim lane owns, everyone reads).** `state.player.telekinesis`, carried to the main
   thread by the same route as `state.player.tether` (verify the mirror carries it; if it copies
   a field list, add it):
   `{ phase: 'idle' | 'aim', boxes: [{x0,z0,x1,z1}], level, readyAt (simTime), aimUntil,
   vectorFrom: {x,z} | null, lastCast: { tick, boxes, dir: {x,z}, ids: [] } | null }`.
   Transient: not saved, reset on load and run start. Rubber-band drawing while a drag is in
   progress is main-thread only (render lane), from its own cursor; the sim learns the corners
   from the edges.
3. **Time: almost a freeze (owner, 12-07).** The sim requests `TELEKINESIS_TIME_SOURCE` at
   `TELEKINESIS_SCALE` (0.03) with `easeMs` `TELEKINESIS_EASE_IN_MS` (250) on enter and releases it
   with `TELEKINESIS_EASE_OUT_MS` (90) on fire or cancel. Always use the constants. Sim ticks stay
   fixed (SIM_DT); only pacing eases, in wall time, in the clock hosts. Emits `bulletTime:start` /
   `bulletTime:end` so the existing audio low-pass and camera push fire. Render reads the eased
   pacing scale for the grey-out.
   - **At 0.03x the sim steps under twice a wall second.** So, three rules:
     a. *Fire and cancel are instant.* When a telekinesis `left` release or `cancel` edge (or a
        right tap that leaves aim) reaches a clock host while the pacing scale is under 0.2, the
        host pulls the next owed tick forward (accumulator raised to one SIM_DT, never more), so
        the sim reads the edge this frame and the ease-out starts at once. Box edges do not pull
        ticks forward; the world keeps its slow crawl while the player draws.
     b. *Boxes show at once.* The render lane draws every box the player has released from its
        own main-thread record until the mirrored `state.player.telekinesis.boxes` holds it, and
        computes highlights with the rulebook on those boxes. The sim stays the authority at fire.
     c. *The world looks frozen, not stuttering.* Ship, rock and projectile poses interpolate
        across the whole tick interval (alpha from the scaled accumulator), and particles,
        thruster flames, muzzle and hit effects advance on world time (presentation dt x eased
        scale). The telekinesis UI, cursor and camera run on wall time. A pose that jumps at
        1.8 Hz is a bug.

## SIM lane (one writer): `src/systems/telekinesis.js` (new), `src/core/timeEffects.js`,
## `src/core/clock.js`, `src/core/wholeSimBrowserWorker.js` (clock part), `src/core/registry.js`,
## `src/systems/bulletTime.js` (delete), `src/systems/combatPace.js` (delete), `src/core/gameState.js`,
## `src/data/pilotTree.js`, `src/data/pilotLive.js`, `src/runtime/runtimeProfiles.js`, the mirror file

Wave 1 (core, playable by about 14:00):
- `timeEffects` requests accept optional `easeMs`; the worker local clock and the main-lane
  FixedStepClock caller ramp pacing from the old to the new scale over that many wall ms. A ramp
  keeps owed steps (refreshLocalClockScale already closes the interval at the old rate). Expose
  the eased pacing scale for presentation.
- The telekinesis system: enter on a `right` press (owned, charge ready, flight mode, not docked
  or dead): phase aim, `aimUntil = simTime + TELEKINESIS_AIM_WINDOW_S` (0.24 sim s, about 8 wall s), request slow time. A
  `right` press then release that makes a box (`telekinesisBox`) adds it (cap
  `TELEKINESIS_MAX_BOXES`). A right tap with no boxes leaves. `cancel` clears boxes; with none, it
  leaves. A left press stores `vectorFrom`. A drag uses `telekinesisDirection`.
  A click uses `telekinesisPointDirection` with the actual catch centre. The pilot supplies
  the fallback for an orbit-only cast or a click at that centre.
  Query each box (`telekinesisBoxQuery` + `queryPhysicalBodies`),
  keep `telekinesisEligible` and `telekinesisCatches`, de-duplicate across boxes, deliver
  `telekinesisImpulse` through `deliverPhysicalImpulse` with player provenance (kill credit) and
  `scaleEnvironment: false`. Charge spent: `readyAt = simTime + telekinesisRechargeS(level)`.
  Aim window expiry cancels (no charge spent). Leaving flight, death, dock or pause cancels.
  Deterministic: `state.simTime` and `state.rng` only.
- Absorb bullet time: delete `src/systems/bulletTime.js` and its `massline2Flag('bulletTime')`;
  keep its time source and bus events (now emitted by telekinesis).
- Delete adaptive combat pace: `combatPace.js`, the `COMBAT_PACE_*` exports,
  `ADAPTIVE_PACE_DEFAULT`, its registry entry and tests (rewrite tests that pin it). The
  settings row is the screens lane's. A stale saved setting is ignored; no migration.
- Level: 1 + owned telekinesis level nodes (wave 2). Swarm level-up offers weight telekinesis
  cards high in the first levels.
- Tests: a focused `node --test` file driving edges through the system (enter, box, tap,
  cancel, fire, recharge, window expiry, provenance), plus `npm run -s check:sim`.
- Replays move (registry change, deleted systems). Record privately per AGENTS.md; the lead
  re-records once after wave 1. Say which replays moved and why.

Wave 2 (after the lead plays core): Powers-branch nodes in `pilotTree.js` with readers in
`pilotLive.js`, both doors: `Telekinesis` (Adventure grant, takeable from pilot level 3; add a
`minLevel` the tree honours if it has none), `Strong Mind` (+1 level), `Wide Mind` (+2 boxes),
`Cold Grip` (cast bodies freeze for 2 s: AI and thrust stop), `Shatter` (a frozen body whose
impact damage reaches health minus 40 x level bursts into crystals; small units smash, big ones
survive), `Kindling` (thrown bodies burn: `status_burning`, plus a floor scorch per box),
capstone `Gravity Storm` (+2 levels, recharge halved). Then delete Gyre Snare (`gyreSnare.js`,
its data, HUD pill, rail slot, pad chord) as its own commit, only if done before 22:00.

## INPUT lane (one writer): `src/systems/input.js`, `src/core/inputCapture.js`,
## `src/data/inputBindingLabels.js`, `src/data/swarmControls.js`, `src/data/inputContexts.js`,
## `src/systems/worldObjectInteraction.js`, `src/ui/contextWheel.js`, `src/ui/input.js`, `src/systems/gamepad.js`

- The edges in contract 1. RMB stops being the Line everywhere: the Line is F (keyboard), LT
  (pad), the touch key. Remove the RMB world-object select in `worldObjectInteraction.js` and
  the `tetherAttachment` / `tetherPreview` RMB payloads; keep the right-click context menu
  suppressed in flight.
- Labels: the Line reads `F` (or the rebound key), telekinesis reads `RMB`. Every hard-coded
  "RMB / F" site the power-menu map named moves to the binding table: `powerRail.js:242` reads
  the table, `swarmControls.js` help rows, `inputBindingLabels.js:240-247`. (Screen copy is the
  screens lane's; give them the label function.)
- Swarm admits `telekinesis`; remove `bulletTime` from the context wheel and its binding row.
- Backspace while aiming is consumed (contract 1).
- Wave 2: pad and touch get a single-box cast: pad, a free button the binding table names enters
  aim, the box is the reference 160 WU square at the aim reticle, RT throws along the aim;
  touch, a telekinesis key does the same. If it slips, say so plainly.
- Tests: the edges from raw descriptors (right owned/not owned, left while aiming suppresses
  fire, backspace while aiming), a reference tape with RMB/LMB still replays, labels.

## RENDER lane (one writer): `src/render/telekinesisVfx.js` (new), `src/render/vfx.js`
## (wiring only), `src/render/bloom.js`, `src/render/selectionSigil.js` and
## `src/render/targetContour.js` (delete)

- Boxes: a lit floor panel at the play plane with bright edge strips, never a ring. Panel
  brightness follows `telekinesisDensity` (log-scaled: tiny box hot white-amber, big box a faint
  wash). While aiming each panel breathes slowly; reduced motion holds it still.
- Rubber band: while right mouse is held in aim, a dimmer panel from the press point to the
  cursor, main thread only.
- Caught bodies: corner brackets (four short L strokes around the body's footprint) in the
  panel colour, chosen with `telekinesisCatches` on the main-thread poses, the same function the
  sim uses. No rings (owner ruling). During the left drag: each body's predicted path (straight
  ghost line, length from `telekinesisDeltaV` x 0.5 s) ending in an arrowhead; heavies that
  barely move read muted.
- The vector: a stick with an arrowhead from the left-press point to the cursor.
- Slow time: one desaturation uniform on the bloom composite (it has a vignette input only today),
  driven by the eased pacing scale, about 65% grey at full slow time, plus the vignette.
- Release: each panel flashes and collapses along the vector in about 150 ms; each thrown body
  gets a short streak. Shatter crystals and burn are wave 2, with the sim's wave 2.
- Build every pool once; nothing allocates per frame.
- Then: Swarm's two late shader links (the batched Foundry-recoloured hull and the instanced
  rock-triplanar material). Warm them under the veil by running the round's real batch builder,
  not a twin.
- Check: `node scripts/ui-bench.mjs` and world stills where they can see it; the lead plays it.

## SCREENS lane (one writer): `src/ui/orrery/cruciblePreparation.js`, `src/ui/screens/crucible.js`
## (front copy only), `src/ui/screens/crucibleDraft.js`, `src/ui/pilotCards.js`,
## `src/ui/pilotCardArt.js`, `src/ui/loadingFlightCard.js`, `src/ui/screens/help.js`,
## `src/ui/screens/settings.js`, `src/ui/powerRail.js`, `src/ui/ship/shipStats.js`, `src/ui/swarmTeaching.js`,
## `src/ui/orrery/settingsPreview.js`

- The Swarm door shows the powers: a strip with key caps and one sentence each — RMB
  Telekinesis, F Line, 1 Pull, 2 Shove, 3 Pin, 4 Bomb, 5 Plow — using the binding-table labels.
- Level-up card faces show the key and icon of the power the card bends.
- Loading card, Help (both doors), the settings preview, the round-1 lesson: RMB = Telekinesis,
  the Line = F. Remove the bullet-time Help rows and the adaptive-pace settings row.
- The ship stat "Power" (seconds of sustained fire) is renamed `Endurance` everywhere so it stops
  colliding with powers.
- First-use telekinesis teaching in Swarm round 1, after the rope lesson retires: one card,
  "Right-drag a box. Click where to throw it." Retire the hint on the first cast.
- Shoot every changed screen with ui-bench, open the PNGs, `--walk` the door.

## Freezes and landing

- Core played and approved by the lead by about 14:00. Anything not played and approved by
  22:00 is deleted from the route, not switched off. 22:00 to 10:00 is fixes from playtests only.
- No off-by-default switch, no second path. Each lane commits by path, its own files only, and
  reports what a player now gets, what it checked, and what is still wrong.
