# TUMBLE-ANIM-1 — the tumble: in, over, and out (enemies as bowling balls)

Seat: Gemini Neon (agy, neon2). The owner chose Neon for this by name: "coming into and out of the tumble is a tricky
animation ... gemini neon is maybe the best for that".

## The owner's words (2026-11-30)
"If enemies are going to be vanquished with physics there needs to kind of be a set of verbs ... if they're knocked
back far enough off their path or position ... they should 'tumble' ... the ship actually tumbles end over end ...
enemies actually can be bowling balls ... coming into and out of the tumble is a tricky animation."

## What exists
TUMBLE-READ-1 (Devin, `2ef45e5bbf`) made control-loss tumbles read as an end-over-end flip with a burst trigger and a
recovery. Files: `src/systems/tumbleStates.js` (sim), `src/render/shipPitchPresentation.js`,
`src/render/masslinePresentation.js`, `src/render/shipMicroMotion.js`, `test/tumble-read-1.test.mjs`. Its frames are in
`.devshots/fleet/runs/TUMBLE-READ-1.devin3.2026-11-30T18-07-05/`. Nobody has judged the motion in time; only crops were
seen.

## Do — make the three phases feel physical and readable from the 60° top-down camera
1. **In.** A hit hard enough to knock a ship off its line spins it up from the actual impulse: direction and lever arm
   about its centre of mass, so a glancing hit spins it and a centred hit shoves it. No canned flip.
   - Ramp up over the first ~100–200 ms with a visible jolt: hit spark, hull flash from HIT-FEEL-1, a puff from failing
     thrusters.
   - Weaker hits wobble and do not tumble.
2. **Over.** End over end around the ship's lateral axis, angular momentum carried by the body, so it slows naturally.
   - A tumbling ship is a bowling ball. It keeps its momentum, and when it strikes another enemy, a rock or a wall the
     collision transfers momentum and damage through the existing physics/damage routes. The pins scatter, and can
     start tumbling themselves.
   - A faint motion trail is fine; no cartoon spin lines.
3. **Out.** Recovery is the tricky part; make it look like a pilot fighting back. Visible RCS thruster bursts oppose
   the spin, the spin damps in two or three pulses, the nose snaps back toward its heading with a small overshoot and
   settle, and the AI resumes. Recovery time scales with the spin it had to kill, so heavies recover slower.
4. **Sim and presentation.** The sim owns the state and timing (deterministic: `state.simTime`/ticks, no rng);
   presentation draws it.
   - Swarm-facing, but the rules are general.
   - If `npm run check:sim` (Adventure 47-A) moves only because tumble physics changed on purpose, re-record the whole
     envelope (hash and pinned trace counts) and confirm exit 0 before committing.

## Look at it in time, not just stills
Capture short frame sequences of a tumble (in → over → out) through the lock. Use
`--capture=swarm --rounds=2 --max-min=6 --shot-period=<small>` or a staged seam: a Bruiser rammed by the Mule
(SHIP-TRIAD-1's Juggernaut) or hit by a heavy autocannon, into a pack.
- Open the sequence frames and describe the motion.
- Tune until a knocked ship reads as a bowling ball that knocks others over and then visibly fights its way upright.

**If Swarm launches fail with "Startup could not finish":** that is a known shared break that SWARM-LAUNCH-1 (neon1) is
fixing right now. Do headless work first (sim rules, tests); capture once a Swarm launch works.

## Rules
- Shared checkout. Commit by exact paths, one per step; never stash, reset, amend or rebase.
- Tiny hunks in `src/render/renderer.js` only.
- Lock turns ≤ ~10 min; wait when queued.
- Do not edit the arc-coil, floor-gravity physics owner, SHIP-TRIAD data or TEXTURE-LATE files; read their commits.
- Write `.devshots/director/marathon/TUMBLE-ANIM-1.RECEIPT.md` as you go: what a player sees, numbers (spin-up, decay,
  recovery times by class), the frames you watched, and what is still wrong.
- Never write the word "demo".

## Continue #2 (2026-12-01 04:20) — four tests went red with the tumble work; settle them before the freeze
Your pass landed (6dd4f942d9, c4e93c35ca, c9d8063d29, 7eb35bee88), and the lead read your receipt: the in/over/out is
exactly what the owner asked for. But four tests that passed at 23:00 (the lead re-ran the whole known-red list,
270/270) now fail:
- `test/hitstun-curve.test.mjs` — "B11 met clauses hold with the contract sentence as the message" (1);
- `test/tumble-fling-attribution.test.mjs` — "X-08 review fix: the thrown impactor never occludes its own kill; an
  unrelated body still does" (1);
- `test/tumble-fling-bounce.test.mjs` — "spinning authored hulls rebound at 0.6x closing speed along the actual contact
  normal without gaining energy", and "disabling tumbleFling restores an existing native body contact profile" (2).

They are not pre-existing: your collision-normal / lever-arm changes in `collisionConsequences` are the likely cause.
For each one:
- If it is a real regression (energy gained, wrong normal, an occlusion rule broken, the off switch not restoring the
  profile), fix the code.
- If it pins a rule your change deliberately replaced, rewrite the test with the new rule in its message and name your
  commit. Never weaken a test to pass.

Then: `npm run check:sim` (if 47-A moved on purpose, re-record the whole envelope and exit 0), the tumble/hitstun test
files all green, playable 23/23. Also say in the receipt whether the close-range wingtip clipping you saw needs a
follow-up or reads acceptably at game speed. Commit by exact paths; append "Continue #2" to the receipt.
