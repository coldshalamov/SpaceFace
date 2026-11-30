# FLOOR-GRAVITY-1 — things fall to the floor in the Foundry (a reusable per-arena gravity law)

Seat: the FOUNDRY-HALL-1 builder (continue with its context) or Devin. Runs AFTER FOUNDRY-HALL-1 lands. Files: a new
sim module for the law and the height channel (src/systems/ or src/sim/), the arena law declaration (src/data/ —
Foundry on, every space arena off), the impulse/throw/explosion/slam seams that pop a body (src/combat/impulseKernel.js,
src/systems/survivalArena.js), the wreck spawn on a ship kill, the presented pose for loose bodies (snapshot/pose table:
find the one owner; small Edit-tool hunks in src/render/renderer.js only — other lanes edit it), a floor contact-shadow
layer (instanced, one draw), the landing effect + sound cue, plus tests.

## The owner's words (2026-11-30)
"It would even be cool ... if the foundry level wasn't as much zero g. Obviously the ships are zero G but it wouldn't look
out of place if you blasted things and they fell back down to the floor, especially when there's machines and conveyor
belts already which don't make sense in zero G ... flying things are hovering ... if there was a way to make that level
or perhaps other levels in which we want it to be downward gravity, we could reuse those systems if we have levels where
we go down to a planet ... Foundry can be a good introduction to that."

## Design (lead) — keep the physics core, add height
- **One law, per arena:** `floor: { gravity, floorTopY, restitution, slideFriction, popPerImpulse, hoverHeight }` on the
  arena/sector physical-law data. Foundry has it; space arenas do not (zero-g stays exactly as today there). Planet
  surfaces will reuse the same law later — no Foundry-specific code paths in the law itself.
- **Collisions stay planar.** The Rapier world keeps colliding on the play plane, so throws, slams, banks and "the room
  is a weapon" behave as today. Height is an extra channel, not a 3D physics world.
- **Loose non-flying bodies** (crates, ore, slag, rocks, wrecks/hulks, cargo) carry height `h` and vertical speed `vh`
  in a compact table (typed arrays keyed by entity slot; zero allocation per step). A big impulse (weapon hit, slam,
  explosion, throw release) pops `vh` up in proportion to the impulse; gravity pulls it down; landing bounces with
  restitution, emits one `floor:landed` fact (position, speed, mass) and takes planar speed loss. Grounded bodies get
  floor friction so they slide to a stop instead of drifting forever; airborne bodies have none (a thrown crate still
  flies its full throw, then lands and skids).
- **Ships hover** on antigrav (no change to flight). A killed ship's wreck spawns at hover height and falls: a crash
  landing (sparks, clang, dust) — the payoff moment.
- **Presentation:** each loose body drawn at floorTopY + its own half-height + h; ships at the hover height; a soft
  contact shadow on the floor under every body, sized/softened by height (the depth cue that sells it — one instanced
  draw, no shadow maps needed); landing dust + clang scaled by mass and speed. All on the one world clock (presented
  with the same interpolation as planar position — no separate timer).
- **Deterministic:** state.simTime / fixed step only; the 47-A golden (Adventure, zero-g) must not move.

## Check (all required)
- Focused tests: law off ⇒ bit-identical behaviour to today (hash a short Swarm run in a space arena before/after);
  law on ⇒ a popped crate rises, lands, bounces less each time, skids to rest; a thrown body still travels its throw
  distance (±10 %); a killed ship's wreck lands; zero allocation per step in the height table.
- `npm run check:sim` unchanged. `node scripts/check-swarm-causality.mjs --waves=3 --seconds=30` passes.
- LOOK: a Foundry capture through the lock (`node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --minutes=2 --out=<run>/probe`)
  and `npm run check:backend` (takes the lock itself): open frames of a blast popping debris, a wreck crashing down,
  shadows under hovering ships, bodies at rest on the floor. Describe each in the receipt.
- Gate budgets no worse (cbP50 22.2 ± 3.3, programsOnGlass 0, standIns 0). Playable 18/18.
- Commit by exact paths.
