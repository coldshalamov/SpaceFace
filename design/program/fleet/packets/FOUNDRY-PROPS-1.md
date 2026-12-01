# FOUNDRY-PROPS-1 — the Foundry's machines look like the game on the show laptop, and the pilot never starts inside one

Seat: DeepSeek. Every Swarm beat tonight happens in this hall. Commit each part separately, by exact paths.

## Evidence
SWARM-15-LOOK-1 run 1 (report finding 3). Frames under `.devshots/director/marathon/swarm-15-look/run1-rounds1-5/frames/`:
`080-seq-boss-enter-2.png`, `011-round-1-start.png`, `013-t0047.png`, `015-seq-doors-open-2.png`.
- Bay racks, gantries and conveyor trusses draw as flat untextured blocks (ochre stacks, grey slabs).
- Small flat red, yellow and blue cubes and peach squares sit on the floor and read as debug markers.
- At the round-1 start the pilot is under or inside a grey gantry; only its bullets show above the roof.

## What the lead already found
- The four prop models `assets/ships/parts/places/place_container_rack.glb`, `place_maintenance_gantry.glb`,
  `place_conveyor_truss.glb` and `place_cargo_pod_standard.glb` carry base + ORM + normal + AO textures on every
  non-emissive material.
- On the integrated and software tiers (this laptop is integrated), `demoteStaticMaterialForIntegrated` in
  `src/render/arenaSets/foundrySet.js` swaps each authored MeshStandardMaterial for a MeshLambertMaterial that keeps only
  `map` and `emissiveMap`. The normal, ORM and AO detail is dropped.
- The red, yellow and blue cubes are NOT in `foundryLevelArchitecture.js`'s palette. Their source is unknown.

## Part A — now, lock-free
1. **Name the cubes.** Find which code spawns and draws the small red, yellow and blue cubes and peach squares. Give
   file:line.
   - If they are debug or fallback geometry: give them their real authored model, or remove them.
   - If they are real objects with code-assigned primary colours: give them the Foundry palette (weathered industrial
     tones from the set's own finishes) and their authored texture.
2. **Layout test (no GPU).**
   - The pilot's round-1 spawn is clear of every machine footprint (racks, gantries, trusses, pillars) by the pilot
     hull's radius plus 40 WU.
   - The boss's lane from the gate to the arena centre is clear by the boss's radius.

   Fix any failure by moving the spawn (preferred) or the machine. That is a layout-data change.

## Part B — only after LOAD-3 has finished
Start only once `.devshots/fleet/active/LOAD-3.neon1.json` is gone, or after 11:00. New programs would move LOAD-3's
launch measurements.

3. **Keep the authored surface detail cheaply on the integrated tier.**
   - The demoted material keeps `normalMap` and `aoMap`. Three's MeshLambertMaterial supports normal maps since r151;
     check the version in package.json.
   - If needed, fold roughness into a cheap specular response.
   - Render the same frame on the full tier, using the tier override the code already has. The integrated frame must
     read like the full one: the same materials, slightly simpler light.
4. **Warm the new programs on the existing warm path.** Nothing compiles after the veil: `programsAfterVeilLive` stays
   unchanged.
5. **Measure** a matched before/after with one lock turn each:
   `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --rounds=2 --max-min=4
   --out=.devshots/director/marathon/foundry-props-1/<before|after>`.
   - p50 frame time rises by no more than 0.5 ms.
   - Report p50 and p95.
   - Put before/after frames of the same moments side by side in the receipt. The lead looks at them; you cannot.

## Checks
- `npm run check:sim` (sha256 unchanged), `npm run check:src-syntax`, `npm run check:src-imports`, your tests.
- Receipt: `.devshots/director/marathon/FOUNDRY-PROPS-1.RECEIPT.md`.

## Rules
- Shared checkout. Never stash, reset, amend or rebase.
- Do not touch the boss AI (BOSS-UNSTICK-1), the reserve (BOSS-RESERVE-1), the floor law or `src/render/renderer.js`.
- The lead runs playable and pushes.
- Never write the word "demo".

## Continue #2 (lead, 2026-12-01 10:45)
The previous run timed out after 300 min with nothing committed and no receipt. Its measure runs failed: the game queue
was stalled 29 min by a dead ticket (fixed), and host pressure killed captures (the reserves are fixed). Start from what
is in the tree: `git status`, plus `.devshots/director/marathon/foundry-props-1/`. Then work in small slices, and
**commit each slice as soon as its focused test passes. Do not wait for a capture to commit a tested fix.**
1. Part A, first and only:
   - name the cubes (file:line);
   - fix or remove them;
   - the layout clearance test (`test/foundry-layout-clearance.test.mjs`) passes, committed;
   - ONE capture (`--capture=swarm --rounds=2`), with the frame paths listed in the receipt.
2. Part B (normal and AO maps on the integrated tier) only after A is committed, and only if LOAD-3 has landed. If it
   has not, write the plan for B into the receipt and stop.

Write the receipt as you go: `.devshots/director/marathon/FOUNDRY-PROPS-1.RECEIPT.md`.
