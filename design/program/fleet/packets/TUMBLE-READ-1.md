# TUMBLE-READ-1 — knock an enemy off its line and it tumbles end over end: a bowling ball until it recovers

Seat: Devin SWE-2.1 Max (devin3). The owner named Neon (agy / Gemini) for 3D animation iteration, but both agy accounts were out of credits on 2026-11-30 14:40; iterate on frames as Neon would. Files: the presented
pose of a tumbling ship (src/render/shipPitchPresentation.js, src/render/shipMicroMotion.js — small hunks, they are
shared — and whatever reads `status_tumbling` in src/render), the tumble status owner src/systems/tumbleStates.js and
src/combat/tumbleStatus.js (thresholds only, with tests), tumble VFX/sound cues, plus tests. Small Edit-tool hunks only
in src/render/renderer.js and src/render/vfx.js (other lanes edit them; commit only your hunks).

## The owner's words (2026-11-30)
"If enemies are going to be vanquished with physics there needs to be a set of verbs the player is trying to do. An
enemy is thrusting in a direction; when I push them with some power they knock back a little — we have that — but if
they're knocked back far enough off their path or position with a visible or invisible force, they should TUMBLE:
an animation where the ship actually tumbles end over end and goes in whatever direction its inertia takes it. That
means enemies can be bowling balls, and they have to slow down before they're not stunned anymore and can fly again.
Coming into and out of the tumble is a tricky animation; weaker agents would need to iterate."

## What exists (read it first)
The sim already has a tumble: `status_tumbling` (src/combat/tumbleStatus.js) with kinds massline / collision /
weapon / well / rcs-disrupt, applied and cleared in src/systems/tumbleStates.js, a post-tumble recovery window
(`entity.data.recoveringUntil`, `isRecovering`), weapons blocked while tumbling, tumbling hulls treated as projectiles
(stunt/room-kill evidence). The owner has never SEEN it — so either it rarely triggers or it does not read.

## Do
1. **Trigger it when it should happen.** Measure how often a tumble starts in a Swarm fight today (log it headlessly:
   `node scripts/bench-sim-fight.mjs --scene=swarm6 ...` or a focused sim test). The rule the owner describes: a ship
   knocked far enough off its intended path/heading (by a shove, a throw, a slam, a heavy hit, a well) tumbles; a light
   push only knocks back. Tune the thresholds so a committed Shove, a thrown body or a heavy autocannon burst reliably
   tumbles a Wasp, a Bruiser needs more, a boss rarely. Thresholds only — keep the sim's existing laws.
2. **Make it read: the tumble is a 3D end-over-end spin of the whole ship** around a horizontal axis matching its
   inertia (roll/pitch, not just yaw), spin rate from the hit's energy, decaying as it slows; engines cut (plume dies,
   sputter), sparks/venting, a short "stunned" read. Entry: a hard visible snap from controlled flight into the spin
   (one frame of impact, then the spin). Exit: as speed bleeds off the ship fights back — thrusters fire in bursts,
   the spin damps, it rights itself to level and turns back toward its target. All on the one world clock (presented
   time), deterministic from sim state (the spin phase derives from sim time + the tumble's start, never wall time).
3. **Bowling balls.** A tumbling ship hitting another body reads as a collision (sparks, knock) and its victims can
   tumble in turn (chains are the joy). Check the existing reciprocal-damage / tumble-contact rules still fire.
4. Iterate on frames until it feels physical, not scripted: 10+ frames across entry, mid-spin, a bowling hit, exit.

## Check (all required)
- Focused tests: tumble trigger thresholds per class; spin derived from sim time (deterministic, no wall clock); exit
  only after the recovery window; zero per-frame allocation in the pose path.
- `npm run check:sim` — if thresholds move the 47-A Adventure hash for an intended reason, re-record the golden in the
  same commit and say so; otherwise a moved hash is a bug.
- LOOK: capture through the lock (`node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --minutes=2 --out=<run>/probe`)
  or `npm run check:backend` (takes the lock itself; do not wrap). Open the frames and describe each in the receipt.
- `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- Commit by exact paths.
