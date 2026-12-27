# ICE-ROCKS-1 — make ice readable on the first haul

Seat: DeepSeek

The original Gate to Ceres Belt capture showed six to ten station-sized, pale-blue
rocks with flat facets beside detailed brown and purple asteroids. In the ambush
scene, a player should recognize ice at flight distance on integrated graphics.

## Useful clues

The original frames were `047-first-wasp-visible.png` and `060-t0193.png` under
`.devshots/director/marathon/beat-11/before/frames/`. The capture's `raw.ndjson`
and `timeline.json` can help identify the entity. Earlier work found
`ice_monolith.glb`, `ice_boulder.glb` and `ice_pebble.glb`.

Consider the material and maps that actually reach the renderer. A residency
stand-in, a missing texture and a simplified material can all produce this look.
If the integrated tier drops surface detail, retaining normals or a shared,
prewarmed rim shader may be enough. The limit is one program, no extra lights
and no increase in frame cost.

## Checking the result

Compare the same rocks in a single capture with
`node scripts/fleet/game-lock.mjs run -- node scripts/probe-first-haul.mjs --max-min=8 --out=.devshots/director/marathon/ice-rocks-1/after`.
The lead can inspect the frame paths in the runner's receipt alongside the cause
and fix. `npm run check:src-syntax` covers syntax. This is a presentation change,
so `npm run check:sim` should retain the same replay hash.

The original session ended in December. Check current ownership before touching
any earlier edits. The integration queue handles pushes.
