# FH1-FIGHT-READ-1 — the rope and the bolts read at a glance in a Swarm fight

Seat: DeepSeek (OpenCode, owner's Go account). Build it, test it, commit by exact paths. Do not push.
You may split this into two parallel subagents (part A and part B touch different files), then integrate.

Changes: a real-camera review of Swarm round 1 (`.devshots/codex/deep-review/sweep-0107/rows/look-real.json`,
frames under `.devshots/play-route/lead-pace-hw2/`) found two B-class readability faults in the core fight:
(A) the Line (F rope) from the player ship to a towed body is a ~1 px cyan hairline, so nothing says a body is
roped, and slack and taut look the same; (B) two bolt styles share the frame (fat bright-blue teardrops with
trails, thin white streaks) and nothing says which side fired which, so the player cannot read incoming fire.
Design call (lead): (A) the rope has a minimum on-screen width of 2.5 px at any zoom (screen-space width, not
world width), a faint cyan emissive core so it holds against the bright Foundry floor, and taut reads brighter
and straighter than slack (slack keeps its sag). (B) enemy fire is warm (orange-red, matching the orange
hostile hulls and the red selection circle); player fire stays cool blue-white. One faction→bolt-hue rule in
one place that every projectile presenter reads, never per-weapon colours scattered through presenters.

Number:
- Rope on-screen width at the Swarm default zoom: ~1 px → ≥2.5 px, and the same at max camera widen.
- Places that decide a bolt's colour: count them today (git grep) → 1 rule read by every presenter.

Budget: 120 minutes.

## Build
A. Find the Line/tether renderer (`git grep -n "tether\|Line" -- src/render | grep -i "line\|rope\|tether"`; the
   massline / tetherGameplay presentation). Make its width screen-space with a 2.5 px floor (a line material
   with a resolution uniform, or a camera-facing ribbon; reuse what the codebase already has for beams before
   adding anything) and add the emissive core and the taut/slack brightness. One draw for the rope, as now.
B. Find where projectile colour is chosen (`src/render/weapons/presenter.js` and friends, the bolt materials).
   Add one exported rule (e.g. `boltHueFor(ownerFaction)` in the existing weapons presentation data module)
   that every presenter reads; enemy → warm orange-red, player and allies → cool blue-white. Keep each
   weapon's shape and trail; only the hue family is owned by the rule. No new shader programs: change uniforms
   or instance colours on the existing materials, so no compile cost is added to the load.
C. A focused `node --test` file for the rule (enemy/player/ally hues; every presenter imports it) and for the
   rope width floor (the computed screen width never drops under 2.5 px for the zoom range).

## Check
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <your tests> <tests for files you touched>` (≤8 test files per call).
- Render-only: no check:sim. If you touched any file outside src/render, compare the 47-A hash once at base and once with your edits:
  `node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<your files> -- node scripts/sf-sim.mjs run 47a --seed 47 --ticks 720 --inputs test/47a.inputs.json --hash --repeat 2`.
- `node scripts/fleet/head-link-check.mjs` after you commit.
- No game boots. If a still bench exists for a fight frame (`node scripts/ui-bench.mjs --shot=<id>` or `scripts/engine/world-stills.mjs`), shoot before/after and name the PNGs in the receipt.

## Do not touch
`src/render/selectionSigil.js`, `src/render/targetContour.js`, `src/render/targetReticle.js`, `src/render/telekinesisVfx.js`,
`src/render/camera*.js`, `src/render/materialClone.js`, `src/render/vfx.js`, `src/render/renderer.js`,
`src/render/worldFrame.js`, `src/render/renderUpdatePhase.js`, `src/render/bloom.js`, `src/render/frameStats.js`, `src/core/simLaneMain.js`, `src/render/canvasTextures.js`, `src/render/precompile.js`,
`src/systems/**`, `src/core/**`, `src/ui/**` (other builders are in them now). If the fix needs one, stop at the edge and
write the exact change needed in the receipt.
