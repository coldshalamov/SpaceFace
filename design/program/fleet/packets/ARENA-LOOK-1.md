# ARENA-LOOK-1 — the eight new Swarm arena stages look finished and enter without a hitch

Seat: Gemini Neon (taste + implementation). Commit each arena when it looks right in a real frame
(stage exact paths / only your own hunks, never `git add -A`; merge never rebase). RECEIPT.md lists
the frames you opened.

## Why
Commit 80d0e292b1 ("lit 3D stages for all eight non-Foundry Swarm arenas and distinct arena boss
identities") built all eight stages in one 373-line file, src/render/arenaSets/arenaStageSet.js,
and nobody has looked at them on screen. A performance read also found that the stage adds one or two
THREE.PointLights when the arena is entered (~:321-326, renderer.js ~33518 `_syncArenaStageSet`).
Changing the number of lights in a three.js scene gives every lit material a new shader program, so
arena entry likely recompiles the whole lit set mid-run: a hitch exactly when the player arrives.

## Build
1. Light signature: make arena lighting never change the scene's light COUNT at runtime. Either the
   arena lights live in fixed slots that exist from load (intensity 0 when unused) and are only
   re-aimed/re-coloured per arena, or the stage uses lighting that needs no new light objects
   (emissive surfaces + the existing light rig). Also make sure every material the stages use is in a
   precompile group that runs behind the loading veil.
2. Look: in each of the eight arenas, judge the stage and its boss against design/overhaul/07_LOOK_AND_LIGHT.md
   and 01_THE_GAME.md section 6 (industrial machinery, light from a source landing on surfaces, deep
   blue-black space, each arena recognisable in a screenshot; no rings, no flat halos, no blur
   blobs, no paper-cutout props). Fix what looks cheap or placeholder; keep the arena readable for a
   fight (the player's ship findable in under a second).

## Verify
Find or add a dev switch to start a Swarm run in a given arena (grep src/main.js, the probes, and
`?swarmArena`/`arena` query handling). Capture each arena at entry and mid-fight at 1920x1080 through
`node scripts/fleet/game-lock.mjs run -- <command>` (one game instance on this machine). Count shader
program links at arena entry before and after your light change (scripts/probe-live-compile.mjs or the
renderer's compile counters) and put both numbers in the receipt. Open every frame yourself. Run the
tests touching your files and `npm run check:sim`.

## Files you own
src/render/arenaSets/*, the `_syncArenaStageSet` hook in src/render/renderer.js (keep the edit small),
arena boss presentation files reached from src/systems/survivalWave.js `arenaBossIdentityFor` (render
side only). Not src/render/vfx/kit/powerFx.js (another Neon is rebuilding the powers).


## Continuation (2026-11-29T04:56:04.996Z)
A previous attempt on this seat was cut by a usage limit before it wrote its receipt. Read `git log --oneline -15` and `git diff` for its committed and uncommitted work, keep what is correct, and finish the packet.
