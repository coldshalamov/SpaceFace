# FLOOR-GRAVITY-1 — things fall to the Foundry floor with REAL rigid-body physics (a reusable per-arena law)

Seat: the FOUNDRY-HALL-1 builder (continue with its context) or Devin. Runs AFTER FOUNDRY-HALL-1 lands. Files: the
physics owner (src/core/sg02DynamicBodyOwner.js — world, body build `enabledTranslations(true, false, true)` ~:3435,
colliders), src/core/physicsAuthority.js, the pose transport worker → main for loose bodies (src/core/simPoseTable.js and
its reader; find the one owner of presented pose; small Edit-tool hunks in src/render/renderer.js only — other lanes edit
it), the arena law declaration (src/data/), the wreck spawn on a ship kill, a floor contact-shadow layer (instanced, one
draw), the landing effect + sound cue, plus tests.

## The owner's words (2026-11-30)
"It would even be cool ... if the foundry level wasn't as much zero g. Obviously the ships are zero G but it wouldn't
look out of place if you blasted things and they fell back down to the floor, especially when there's machines and
conveyor belts ... we could reuse those systems if we have levels where we go down to a planet ... Foundry can be a good
introduction to that." Then: **"It can't be janky physics though, this game is entirely based on physics and using
physics to one's advantage in combat, so we can't do janky physics that isn't satisfying in that context."**

## Design (lead): real physics, no fake height layer
The sim already runs Rapier **3D** (`@dimforge/rapier3d-compat`) with world gravity 0 and every body's Y translation
locked. A fake visual height on a planar body would show a crate flying over a ship while still colliding with it —
exactly the jank the owner forbids. So: **what you see is what collides.**
- **One law per arena:** `floor: { gravity, floorTopY, hoverY, restitution, friction, ... }` on the arena/sector physics
  data. Foundry on; every space arena off and **bit-identical to today** (Y locked, gravity 0). Planet surfaces reuse it.
- **Floor:** a static floor collider at `floorTopY` (FOUNDRY-HALL-1 exports the constant), plus the hall walls as
  colliders tall enough that nothing escapes over them.
- **Loose non-flying bodies** (crates, ore, slag, rocks, wrecks/hulks, cargo): Y translation and full rotation enabled,
  gravity applied (world gravity with gravityScale 0 on ships, or per-body gravityScale), collider shapes that SETTLE
  (convex hulls / cuboids — a pure ball rolls forever on a plane), tuned friction/restitution, angular damping, sleep
  thresholds, CCD on fast bodies so a full-power blast or throw never tunnels the floor or a wall.
- **Ships hover:** Y locked at `hoverY`, no gravity, colliders whose vertical extent reaches the floor-level bodies, so
  a crate resting on the floor still smashes into a ship and a thrown slab still hits. Something flying above a ship's
  top genuinely passes over it. A killed ship's wreck becomes a loose dynamic body at hover height and CRASHES onto the
  floor (sparks, clang, dust) — the payoff moment.
- **Gameplay systems that read x/z only** (tether latch, fields, AI sensors, damage reach, room kills) keep working on
  the projected position; check each for a case where height matters (e.g. latching a body flying overhead is fine; a
  room-kill slam must still count when the body hits a wall in mid-air).
- **Presentation:** loose bodies need y + full quaternion in the pose transport (zero-allocation, same interpolation and
  world clock as x/z — no second timer). A soft contact shadow under every body sized by height (one instanced draw).
- **Deterministic:** fixed step, state.rng only. The 47-A golden (Adventure, zero-g) must not move.

## The "not janky" bar (all must hold, measured, before the law is ON for players)
- Bodies at rest are AT REST: no visible jitter, no sinking into the floor; they sleep within ~2 s of settling.
- Nothing rolls or spins forever; nothing slides like ice — a skid reads as heavy steel on a steel floor.
- No tunnelling: a max-power weapon blast, a max-speed throw and a boost slam never push a body through the floor or a
  wall (test it at the extremes).
- Throws still work as weapons: a thrown body still reaches and damages a target at the old throw distance (±10 %);
  room kills (wall slams) still count and still pay 2.5×.
- Stacks/piles don't explode or creep; conveyors carry bodies resting on them smoothly.
- Frame cost: physics step in swarm6 no worse than +10 % (`node scripts/bench-sim-fight.mjs --scene=swarm6 --profile`).
If any item fails before tomorrow 15:00 ET, leave the law OFF for the Foundry (the hall ships zero-g) and report what
failed. Never ship a janky version.

## Check (all required)
- Focused tests for each bar item + law-off ⇒ identical hash for a short Swarm run in a space arena.
- `npm run check:sim` unchanged. `node scripts/check-swarm-causality.mjs --waves=3 --seconds=30` passes.
- LOOK: Foundry capture through the lock (`node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --minutes=2 --out=<run>/probe`)
  and `npm run check:backend` (takes the lock itself): open frames of a blast popping debris, a wreck crashing down,
  bodies at rest, a throw hitting a ship, shadows. Describe each in the receipt.
- Gate budgets no worse (cbP50 22.2 ± 3.3, programsOnGlass 0, standIns 0). Playable 18/18.
- Commit by exact paths.

## Added 2026-11-30 15:20 — the hall collapses into one static body here
FOUNDRY-HALL-1 left the hall's ~195 static pieces (82 walls, 107 machines, 6 tunnel pieces) as `_noMesh` entities held
at activity S1, drawn by the set as ~5 instanced draws, because projectile hits/bank shots, AI avoidance, impact
consequences (room kills, the player wall law), radar and tether anchors all key off entities. This packet owns the
physics world anyway (floor + wall colliders), so it does the clean version: ONE fixed compound body for floor + walls +
machines, plus a hall geometry query (static spatial index) that AI avoidance, projectile hits/bank shots, slam/room-kill
detection, radar and tether anchoring read — then the hall entities are removed. Measure: entities, AI sensor batch
share (8.7 % of the step with the hall pieces as contacts), step p50, and every hall interaction still working.

## Facts from FOUNDRY-HALL-1 (landed; receipt .devshots/director/marathon/FOUNDRY-HALL-1.RECEIPT.md)
- Floor collider top: `FOUNDRY_FLOOR_TOP_Y = -24`. Wall tops (world y): far wall 52, sides/partitions 44, near wall 14,
  gatehouse 52.
- Every hall piece is a `_noMesh` S1 station carrying `data.foundryHallBox` (footprint {x,z,hx,hz}); AI box avoidance
  already reads it via tacticalAI's `levelBox`, packBrain hazards and the capital nav grid (`machineBoxes` in
  foundryGate.js) — one static hall query can replace all of those reads.
- Start with a law-off harness proving a short Swarm run in a SPACE arena gives an identical hash before any per-arena
  law code goes in. Ships only if the no-jank bar holds by 2026-12-01 15:00 ET; otherwise the Foundry stays zero-g.

## Continue #2 (2026-11-30 19:40) — from the first builder's receipt to a ship decision
Read `.devshots/director/marathon/FLOOR-GRAVITY-1.RECEIPT.md` first (commits d9759fc9f0, fa2a5b8f3b, 5f2f135a1f; switch
`floorGravity` in src/core/simCoreFlags.js, OFF). The law-off state is clean: the lead's quiet-machine check:backend on
38485c40f8 (which includes all three commits) passed every line, so the law-off picture changes cost nothing measurable.
Do the receipt's "Still to do before ON" in this order — headless first, the lock only for frames:
1. **The ON physics p95 tail (~2x, came in with step 2).** Bisect headless in the receipt's order (keel column, hull
   filter change, carry, floor placement). Then do the hall compound-body collapse (packet "Added"): ~260 static
   `_noMesh` pieces as one compound static body is the standard answer to broadphase/contact cost and may be the tail.
2. **Sleep in a real fight (10 % asleep).** Separate "awake but still" (fine if cheap) from "creeping" (jank). Bodies
   brushed by keels / plow fields / contact receipts should not wake for sub-threshold touches; resting bodies must
   not creep. Report the per-second count of creeping bodies before/after.
3. **Frames that prove the law (through the lock, short turns):** shoot on `physics:floorLanding`, a blast pop, a wreck
   crashing, bodies at rest with floor shadows, a throw hitting a ship. Judge the keel-column deviation from the
   60° camera: if a throw visibly passing over a hull reads as a phantom hit, narrow the column's top.
4. Throw damage and room-kill pay law ON vs OFF (no regression), law-on hash twice (determinism), Swarm Again with the law on.
5. **Ship decision by 2026-12-01 12:00 ET:** if 1–4 hold (no tail, no creep, frames read as weight, playable 18/18
   with the law ON, check:backend passes with the law ON), say so in the receipt and give the one-line flip; the lead
   flips it. Otherwise it stays OFF for the show and the receipt lists exactly what is left.
Lock: other lanes share it (HAZARD-TOW-1, HITCH-HUNT-2, ADV-SMOOTH-1, PLAYER-BUILD-1, LOAD-1) — ≤ ~10 min turns; wait.
HAZARD-TOW-1's Arc Coil is a loose body under your law (it must rest on the floor and ride the line) — if its builder
asks, answer; do not edit its files. Commit by exact paths; receipt: append "Continue #2" to the same receipt.

## Continue #3 (2026-11-30 22:50) — the proof, then the ship decision (seat: DeepSeek)
Read the receipt's "Continue #2" first (verdict, the 10 commits 750decd770 … ba0fd2d9a2). The second builder fixed the
measurement (no physics tail: p95 16.6 ms law ON vs 26.3 OFF), creep (78–89 % asleep), launches, and out-of-world
bodies. Playable is 18/18 with the law ON. check:sim passes on the tree (lead, 22:45).
**Lead decision on throws:** take option B. `THROW_LOFT_FULL` 150 → 90, so slow live releases (49–148 WU/s) reach
their zero-g distance. Throwing is the core verb; a throw that falls short reads as weak, not weighty. Verify it in
frames (below) and keep it unless a frame shows the higher arc reading as a phantom hit over hulls.
Do, in order (the switch stays OFF in every commit; capture with a wrapper that flips and restores it):
1. **A staged proving capture** through the lock (≤ ~10 min turns): a quiet Foundry corner with a few loose rocks and
   crates, a blast that pops debris, a wreck falling, bodies at rest with floor shadows, and a throw that hits a ship.
   Add a probe pilot / scene seam if needed; the hazard builder's capture pilot is a model. OPEN the frames and describe
   them. Judge the keel-column phantom-hit question from the 60° camera.
2. **Find what still kicks small debris into the 120 WU/s rise cap** in rounds 1–4. The cap contains it; name the source
   and fix it if it is a real kick, not containment.
3. **`npm run check:backend` with the law ON**, on a QUIET machine (it refuses when other load > 25 %, exit 2 — retry
   later in the night when fewer lanes run).
4. **Receipt "Continue #3"**: frames, the gate result, and a one-line verdict ON/OFF with the flip line. The lead
   decides by 2026-12-01 12:00 ET.
Keep out of: hazard files, SHIP-TRIAD/TRAITS-UI files, `src/render/renderer.js` beyond tiny hunks. Commit by exact paths.

## Continue #4 (2026-12-01 02:30) — film the proof, then the verdict (seat: DeepSeek)
Pass #3 (`3bd335d748`, `9056cd1f22`) fixed the phantom hit (an aimed throw lands at hull height; the keel column tops
out at the craft's own roof) and named the rise-cap source (a solver pop on tiny flat wrecks at rest; a contact-only
rise is now held to 80 WU/s). It built the staged scene `src/runtime/floorProofScene.js`. Its last edits to that file
are UNCOMMITTED in the tree: read `git diff -- src/runtime/floorProofScene.js`, finish them, and commit.
The capture was blocked by the shared Swarm launch break. SWARM-LAUNCH-1 (Neon) fixed it before this pass started;
read its receipt.
1. **Run the staged proving capture** with the law ON (the wrapper that flips and restores the switch): a blast popping
   debris, a wreck falling, bodies at rest with floor shadows, an aimed throw hitting a hull, a shove skid. OPEN the
   frames and describe each.
2. **`npm run check:backend` with the law ON** (needs a quiet machine; exit 2 = busy, retry later).
3. **Fill the receipt's empty sections** ("What the player now sees", "What I could not verify", "What is left"), and give
   the one-line ON/OFF verdict. The lead decides by 12:00 ET today.
Commit each step as it works.
