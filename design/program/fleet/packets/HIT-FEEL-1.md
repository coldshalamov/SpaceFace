# HIT-FEEL-1 — shots land with weight; no striped surfaces, no bodies pushing out of each other

Seat: Devin SWE-2.1 Max (devin3). Files: src/render/vfx.js and src/render/vfx/** (impact effects, bodyHitRead.js),
src/render/hullHitFlash.js, impact sound cues (src/audio/**), src/render/arenaFinish.js (trim bands/plates),
whatever owns the striped-surface and interpenetration causes you find, plus tests. Small Edit-tool hunks only in
src/render/renderer.js and src/render/vfx.js (other lanes edit them; commit only your hunks — `git diff -- <file>` first).
NOT src/systems/swarmArena.js / src/render/arenaSets/** (FOUNDRY-HALL-1 owns them — coordinate through its receipt).

## The owner's words (2026-11-30, playing the Foundry)
"When things get hit with shots they flash — that's a good idea but it looks janky: it flashes bright whitish yellow,
basically white, and completely eliminates the object's texture and turns it monochrome white. Also something about the
surfacing of these objects gives it weird ribs or stripes sometimes that look like something inside it is coming out —
maybe it's smooshing up against something and going inside it partially and the surface violently repelling it,
like those things do in janky old games. The way the flash looks when something hits just looks off and it's not
satisfying; when shots land in general on things it hasn't quite gotten the visceral, satisfying, good-looking feeling
yet — it still feels uncalibrated and sloppy." His screenshot: a heavy hull lit flat white beside the Foundry conveyor.
The rulings: physics must never look janky (R26); the plan's D4: hit flash, sound and effect land on one frame; a kill
reads differently from a hit; the impact is on the thing hit (no screen shake).

## Already done (lead, 225c94f212)
The whole-body flash was the cause of the white: emissive pushed to +2.4 → bloom → flat white. Now +0.7, and it fades
with body size past ~40 WU radius. That only stops the damage; it does not make hits feel good.

## Do
1. **The impact lives at the impact point.** A shot that lands shows where: a hot spark burst along the surface normal,
   a brief glow/heat bloom at the contact point that cools, a scorch/dent decal that stays a few seconds on hulls and
   plates, material-aware (metal hull: bright sparks + clang; rock/ore: dust + chips + crunch; shield: its own ripple).
   Scale with damage and weapon class (a pulse laser ticks; a heavy autocannon thumps). Effect, sound and the body's
   physical kick on the SAME frame. One pooled system, zero per-hit allocation, all variants warmed before the veil
   (R27).
2. **A kill reads differently from a hit**: the killing blow gets its own beat (a bigger burst, a short hit-stop on the
   struck body only if it reads well — never a screen shake), then the death/wreck.
3. **The stripes/ribs.** Find the cause on real frames. Suspects: coplanar trim bands/plates "proud by 0.01"
   (src/render/arenaFinish.js addHazardBand / addPanelPlate) z-fighting at chase-camera depth; overlapping meshes
   inside one prop; shadow acne; a dynamic body interpenetrating a static one and being depenetrated hard (look at the
   contact/solver settings and the arena slam bounce impulse in src/systems/survivalArena.js `_applyPlayerSlam`).
   Fix the cause (depth-safe offsets / polygonOffset / merged geometry; solver contact tuning or a softer
   depenetration — never a visual hack over a physics problem).
4. Calibrate on frames: shoot a Wasp, a Bruiser/Bastion, a rock, an arena plate; look at 6+ frames per target type and
   say in the receipt what each shows. Ask of every frame: does this hit feel like it landed?

## Check (all required)
- Capture through the lock (`node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --minutes=2 --out=<run>/probe`)
  or `npm run check:backend` (takes the lock itself; do not wrap); open frames of hits on each target type and of the
  surfaces that striped; before/after per item in the receipt.
- Focused tests: pooled impact path allocation-free; material routing; z-offset/merge fix; kill beat distinct.
- `npm run check:sim` unchanged unless a solver fix is intended (then re-record the golden and say why).
  `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- Commit each item by exact paths.

## Added (owner, 2026-11-30): the vanquish
"When they blow up they should have a satisfying vanquish animation with flames or whatever — I think we sort of have
that but idk how close to optimal it is." Item 2's kill beat includes the death itself: a satisfying destruction —
fire and flame bursts, the hull breaking into pieces that keep their momentum (a killed ship keeps flying and tumbling
as wreckage), smoke trails, a final flash that does NOT white-out the screen. Find what exists (dyingHull.js,
aftermathWrecks.js, causalStructuralBurst, arcadeStructuralFx) and calibrate it on frames before adding anything.
