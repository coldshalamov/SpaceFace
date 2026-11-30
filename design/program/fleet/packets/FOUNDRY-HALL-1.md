# FOUNDRY-HALL-1 — Madame Kiln's Foundry is an enclosed machine hall, not a deck that falls off into space

Seat: taste/3D builder (Opus). Files: src/systems/survivalArena.js (room install, rim, return guide), src/systems/swarmArena.js
(debris field), src/data/foundryArenaPlan.js, src/data/swarmArenaLayout.js, the wave arrival placement for the Foundry
(src/systems/survivalWave.js / src/data/survivalWaves.js gate spawn distance — Foundry only), src/render/arenaSets/foundrySet.js,
src/render/arenaFinish.js, src/render/lawArenaDressing.js, src/render/precompile.js, the sky/backdrop layers' per-arena
switch (find who draws starfield / nebula / parallax planets; small Edit-tool hunks only in src/render/renderer.js and
src/render/vfx.js — other lanes edit them), the Foundry's visual reserve (src/runtime/foundryVisualReservePlan.js), plus
tests. NOT: src/ui/screens/crucible.js, styles/crucible.css, src/ui/swarmCabinet.js, src/ui/** generally.

## The owner's words (2026-11-30)
"The swarm level wherein there's like some factory floor ... ends at some point and you float off into space ... it would
be cooler and more diverse ... if it was entirely like that and not 'in space' ... a bounded level with walls and objects
that are a kind of obstacle course. If you bounded it with walls ... you wouldn't even have to render the background ...
it drops off quickly and then you're like 'oh' because you're back in the regular same game mode you always see."
Whatever a place is trying to produce experientially must be hill-climbed to that experience.

## The fantasy (commit to it fully)
Madame Kiln's Foundry is a brutal enclosed machine hall where the ROOM does the killing ("You made my room do the
killing."). Dark steel walls you can bank enemies off, a furnace that shoves, a crusher that eats, conveyors that carry
bodies, blast doors that grind open to let the next wave in, sodium floodlights and furnace glow, heat haze, no sky.
A stranger should read "I am inside a factory and everything in here is a weapon" in the first second, and never see
the edge of the world.

## What it is today (measured)
- The rim is 12 bank plates (`planFoundryRim`, radius 410 wu, 140 wu wide each) with open gaps between them, and it is
  re-anchored on the player's position each wave (`survivalArena.js` ~:1472, `playerAnchor(state)`), so the "room" moves.
- The deck is a 13 × 84 = 1092 wu square at y = −62 (`foundrySet.js`); past it is open space with the sector sky,
  nebula and parallax layers. Enemies arrive from 8 gate bearings ~700 wu out (outside the rim).
- The debris field (`swarmArena.js`) keeps ~20 sector ASTEROIDS in a band that follows the fight as it drifts; one of
  its material families is still a raw placeholder octahedron (the white "diamonds" in the gate frames).
- Arena props use `arenaMaterials()` (src/render/arenaFinish.js): untextured flat colours on chamfered unit boxes —
  they read as greybox; overexposed beige faces near the camera. A "Circle outside the rim" return guide exists because
  players drift out.

## Do
1. **One fixed hall per run.** Place the hall once at run start and keep it for every wave. Close it: a continuous wall
   at the hall's edge (sim solids, bankable plate — the walls stay a weapon; keep the inner bank plates if they still
   earn their place as cover/obstacles), with blast doors at the arrival bearings. The player cannot leave. Delete the
   return guide (one system, not two).
2. **Arrivals through the doors.** Each wave's enemies enter through doors that visibly grind open (a readable
   telegraph — the round's "incoming" moment) and close behind them. Spawn them inside/at the door mouths, never
   outside the hall and never on top of the player.
3. **Floor to the walls, structure past them, no sky.** The deck covers the whole hall to the wall base; above and
   beyond the wall the camera sees interior structure (wall tops, buttresses, catwalks, pipes, gantry rails, hazard
   lamps) fading into dark — never stars, nebula or planets. Switch off the space sky / starfield / nebula / parallax
   layers while the Foundry is the stage (that is also frame time saved).
4. **Obstacle course.** Fill the hall with fixed industrial obstacles a pilot weaves through and slams enemies into —
   pillars, machine blocks, presses, the existing furnace / crusher / conveyors / shutters — composed so there are lanes,
   pinch points and open killing floors, not a uniform scatter. Respect the existing round phases (furnace / shutter /
   crusher rounds) and the boss rounds.
5. **Mass that belongs here.** Replace the open-space asteroid band in the Foundry with foundry mass bodies — ore
   boulders, slag lumps, ingot stacks, crates (reuse authored models/materials where they exist; a rock mesh with a
   slag/ore material is fine) — same physics roles (throwable, latchable, bowling bodies), topped up inside the hall,
   never outside, never re-placed around a drifting player. No placeholder octahedron anywhere in the Foundry.
6. **Surface finish.** Give the shared arena finish real surface (world-space/triplanar detail: panel seams, normal
   detail, roughness/AO variation, edge darkening, grime) so every prop that uses `arenaMaterials()` lifts at once;
   tame the overexposed light faces. Reuse textures already in the repo (e.g. assets/background/foundry-worn-steel-v2.png,
   assets/incubator/everyday_space_kit/textures/power_skid/forge_panel_{albedo,normal,orm}.png).
7. **Performance is part of the look.** Fixed light count, every new material variant compiled before the veil lifts
   (precompile / run content manifest), shared geometry/materials, no per-frame allocation. The hall must cost no more
   frame time than today's deck + sky.

## Check (all required)
- Focused tests: the hall is placed once per run and does not move between waves; the player cannot leave it (a boost
  at every bearing ends inside); arrivals spawn at doors inside the hall; no debris spawns outside it; no octahedron
  placeholder in the Foundry roll. Rewrite tests that pinned the old open rim / return guide with the new rule.
- Existing Swarm tests stay green (at least: test/pq-133-04-foundry.test.mjs, test/swarm-arena-hazard-route.test.mjs,
  test/swarm-survive-easy.test.mjs, test/crucible-swarm.test.mjs, test/swarm-opening-first-three.test.mjs,
  test/swarm-course.test.mjs, test/swarm-arena-cycle-ownership.test.mjs) — or are rewritten for the new rule with
  the reason in the message.
- `npm run check:sim` (47-A Adventure golden; expected unchanged — if it moves, find out why).
- `node scripts/check-swarm-causality.mjs --waves=3 --seconds=30` passes.
- LOOK: `npm run check:backend` (takes the game lock itself — do not wrap it; round 6 in the Foundry) and a round-1
  capture `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --minutes=2 --out=<run>/probe`.
  OPEN at least 6 frames (round start, doors opening, a fight near a wall, a throw into an obstacle, the furnace or
  crusher, the hall edge at the widest camera) and judge them as a stranger: inside a factory? any sky? any edge of the
  world? anything greybox? Write what each frame shows in the receipt.
- Gate budgets: programsOnGlass 0, standIns 0, solidUndrawn600 no worse, cbP50 no worse than noise (22.2 ± 3.3).
- `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- Commit each step by exact paths (`git add -- <new files>`, `git commit -m "..." -- <paths>`), never `git add -A`.

## Owner, 2026-11-30 ~13:45 — scale
"Foundry also has to be a big level, I saw a test and it looked small. When I said it should be bounded I meant the
platform and all the objects and the size of the level in general should be like 5-10x bigger than that tiny platform."
The old deck was 1092 wu square (rim r410). The hall is a LEVEL ~6,000–8,000 wu across: a main foundry floor plus wings/
bays joined by openings or blast doors (doc 12 "Doors open another wing"), the freight lane crossing through wall
tunnels, machinery and obstacles at fight density everywhere (no empty field), arrivals through perimeter doors that
travel to the fight, mass bodies spread through the level. Performance at that size per R27: instanced/merged static
geometry, frustum culling, a fixed light budget owned by areas, everything warmed before the veil.
Refinement (owner, minutes later): "probably 5x the current size is fine, because it did get larger with the bounding
it looked like" — target = 5x the width of the bounded hall as first built in this packet.
