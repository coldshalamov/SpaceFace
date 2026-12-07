# sel.targeting — one pointer, one target, three hands (owner 12-07 08:20–08:40; advisor manual 08:30)

The owner's words: Tab selects enemies, Shift-Tab selects objects; "a red and cool 3d cyberpunk
transmutation/summoning circle marker underneath the enemy", "a gray smaller one underneath an asteroid or
something else"; "the marker is kind of like the mouse pointer, it focuses smoothly over to the enemy";
"that's what the ship shoots at ... the gun tracks where the enemy will be"; powers aimed at the pointer land
on the selection; "the mouse button is the fire gun button as well so the threshold has to be somewhat high
for the pointer to unfocus off of the unit, dissipate into a regular pointer ... move off in the direction the
user moved it"; the pointer becomes "a dynamic energy particle pointer thingy that's not too hard on
performance but sweeps over to the units on tab and turns red or gray or maybe sometimes blue" (blue = the
game's own focus, e.g. a lesson or objective flying the pointer to a unit); "the camera has to expand to
encompass the pointer wherever it selects things"; and wipe draw-to-fly ("never really worked").

Thesis (advisor): Tab picks who, F ropes it, RMB stops time and throws the room at it, the guns just follow.
Selection is the UNIFICATION of the six target pickers / lead solvers, never a seventh: one resolver owns the
aim point and guns, powers 1-5, the Line latch, the telekinesis default throw and the pointer all read it.
The circle under a selected unit is an owner exception to the no-rings ruling (00_RULINGS.md).

## Contracts (every lane builds to these)

S1. **Select edges (INPUT owns).** `state.input.selectEdges`: ordered `{ kind: 'tab' | 'shiftTab' | 'break' | 'clear', x, z }`
    (x, z = the pointer's world point), reset each tick before systems run, like `telekinesisEdges`.
    - Tab / Shift-Tab keydown in flight: edge + `preventDefault` (Tab must never move DOM focus in flight).
    - `clear`: Backspace when not aiming telekinesis (today's lock-clear route moves onto this edge).
    - `break` — an ELASTIC LEASH, never a hair trigger (owner: "i accidentally moved the pointer a tiny bit
      trying to just press the trackpad ... it has to drag a bit in the direction of the movement but not break
      loose and change color unless it's moved off its base a lot"). Main thread, while a lock is shown:
      pointer motion accumulates into a leash offset from the lock point; the offset springs back toward zero
      (half-life ~0.35 s) whenever the pointer is still, so clicks, taps and trackpad jitter settle back. The
      pointer visibly leans and stretches along the offset (S4) but stays locked and stays red/gray. Only an
      offset beyond **max(170 px, 16% of the short screen side)** sends `break` with the offset's direction;
      the pointer then leaves from where it was dragged, in that direction. Firing never breaks. Never during
      telekinesis aim. The leash numbers live in one exported table so a played tuning call is one edit.
    - Pad: the binding table's free pair (input lane picks; LB+X is telekinesis). Touch: tap a body = select it.
S2. **Selection (TARGETING owns).** `state.player.targetId` stays the one selection, plus
    `state.player.targetKind: 'hostile' | 'object' | null` and transient `state.player.selectCycle`
    `{ kind, ids, index, until }` (sim time; not saved).
    - First Tab: the hostile nearest the pointer (in view range). More Tabs within 2 s walk a list frozen at the
      first press, sorted by distance from the ship then id, wrapping. Shift-Tab: the same over objects
      (throwable rocks, wrecks, pickups, cargo; never landmarks, stations, gates, planets).
    - A locked hostile that dies auto-advances to the next nearest hostile; objects do not auto-advance.
    - `break` and `clear` drop the lock. Deterministic: sim time and ids only.
    - The pure chooser `selectNext(state, kind, pointer, cycle)` lives in `src/combat/targetSelect.js` and is
      exported so the main thread can predict the same answer (S4).
S3. **One aim point (TARGETING owns).** `resolveAimPoint(state, out)` in `src/combat/aimPoint.js` returns
    `{ x, z, targetId, kind, lead }`: a locked hostile = its lead point (`solveLeadAngle`, current gun's
    projectile speed, full assist); a locked object = its position; else the pointer. Consumers move onto it and
    their private pickers are deleted: guns (`resolvePlayerGunTarget`), powers 1-5 aim, the Line latch (a locked
    body in reach beats the nearest-throwable fallback from 1d267235b78), the telekinesis LMB-tap throw (box
    centroid toward the locked hostile's lead point; the sim lane calls it), aim assist, the reticle.
S4. **The pointer (RENDER owns).** One world-space object, replacing the DOM/OS cursor in flight:
    - Free: a small energy-particle reticle at the pointer (GPU particles in one draw, nothing per-frame
      allocated, a few hundred particles at most), neutral white-cyan.
    - Lock: it sweeps to the target over ~150 ms (ease-out), assembles outward under the hull into the
      selection sigil — hostile: red, counter-rotating glyph layers at two heights for parallax, short light
      posts at the vertices; object: gray, ~0.8x, one graduated ring, slow; game focus (a lesson or objective
      pointing something out): blue.
    - Leash: while locked, the particle core leans off the sigil's centre along the leash offset with a
      stretched particle tail back to the centre (spring tension visible), colour unchanged.
    - Break: the sigil collapses back into the particle reticle, turns neutral and leaves in the break direction.
    - During telekinesis near-freeze the main thread predicts the Tab target with `selectNext` and draws it at
      once; the sim confirms on its next tick. Tab never pulls ticks.
    - Base: restore `src/render/selectionSigil.js` and `src/render/targetContour.js` from `23d06949485^` and the
      lab HTML from `869532e3c6f^` (by file, never git revert). The DOM bracket (`src/ui/targetBracket.js`)
      becomes an off-screen arrow only: one marker system.
S5. **Camera (RENDER owns).** While a lock is held the framing widens to keep the ship and the target in view
    (clamped zoom range, eased ~300 ms, no shake); it returns when the lock drops.
S6. **Draw-to-fly is deleted (INPUT owns).** Commit A: bindings, settings, HUD, help, onboarding (check
    `missingThree` and `racingDraft` first). Commit B: the kernel and flight files (`drawFlightControl.js`,
    `drawFlightPath.js`, `drawFlightInput.js`, `propulsionKernel` reads, `flightV3`). Normal flight stays.

## Lanes
| Lane | Builds, in order |
|---|---|
| TARGETING | S2, S3 and every consumer move; delete the private pickers |
| INPUT | telekinesis pad/touch commit, then S1, then S6 commit A, then S6 commit B |
| RENDER | S4 + lab + S5, then the Swarm rock warm, then the lean-path flip |
| SCREENS | Tab / Shift-Tab teaching and Help; remove every draw-to-fly row and hint |
| SIM (telekinesis) | the cast; then the LMB-tap throw reads `resolveAimPoint` |

Checks: focused `node --test` via own-tree; check:sim; replays recorded privately (the lead re-records once
after the batch). The lead plays telekinesis + Tab + F together at ~14:00.
