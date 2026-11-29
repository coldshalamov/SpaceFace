# RENDER-CORE-0 — scout for a unified, professional render core (read + measure, no game source edits)

Seat: Neon. Read AGENTS.md and design/overhaul/21_ONE_OWNER_PLAN.md first. Do NOT edit src/** (another
builder is the only writer in src/render/renderer.js and vfx.js; a sim builder owns src/systems etc).
You may add measurement/bench files under scripts/bench/ or .devshots/. Stage only your files by exact
path; never `git add -A`, reset, restore, stash, checkout -- . or clean; never `git log -S/-G --all`.
Write RECEIPT.md. Never end your turn before the receipt is written.

## Why
Owner: the game must be so far ahead of acceptable performance that we can add content without fear;
today agents tune at the margin, balancing pop-in against hitches, and lose on both. Measured
(FRAME-COST, owner's laptop: Core Ultra 7 155U, Intel iGPU via ANGLE D3D11; Swarm round 6, 24 ships,
~157 draws): main-thread frame callback ~23.5 ms + ~7 ms browser-native time, against a 33 ms budget at the
fixed 30 cap. No hot spot: draw submission ~5.3 ms (program/uniform setup 14%), per-frame "prepare"
bookkeeping ~7.2 ms (entity view sync, residency service, instance-pool sync, representative actors, mesh
rebind, camera), VFX update ~2.9 ms, HUD/DOM ~2.8 ms, sim reply apply ~1.3 ms. GPU 18.3 ms at full
resolution (fits 30; post chain ~4.3 ms). Evidence: .devshots/director/polish/frame-cost-1/.

The target structure (what engines do): a data-oriented render world. Each frame, read the interpolated
pose table once (WorldFrame clock, src/render/worldFrame.js), write per-kind instance buffers directly,
one draw per kind × material; no per-entity Object3D sync, rebind or residency check for actors; every
kind's batch created behind the loading veil so pop-in is impossible by construction; VFX in shared GPU
particle buffers; one merged post pass; DOM HUD writes only on change.

## Deliver (receipt)
1. **Past trials:** this repo tried rigid batching and retained draw commands and they "lost pace"
   (design/overhaul/19_PERFORMANCE_EXECUTION_GUIDE.md §3; design/overhaul/10_ENGINE.md receipts;
   src/render/compiledWorldDrawCommands.js, src/render/rigidOpaqueBatch.js, arenaSets/foundrySet.js). Find
   each trial's receipt (`git log --oneline -- <path>` is fine; not -S --all). Exactly why did it lose?
   Was it a flaw of the idea or of the implementation, e.g. batching on top of the per-entity path instead
   of replacing it? What must a new core do differently?
2. **Package survey, with fit to THIS codebase (three r184 vendored in vendor/, npm three 0.186.1):**
   - @three.ez/instanced-mesh (InstancedMesh2: per-instance culling/LOD/sorting/dynamic capacity) vs
     three's BatchedMesh vs plain InstancedMesh for ships by kind;
   - three.quarks (already in package.json — is it used? its BatchedRenderer) vs the current vfx.js for particles;
   - pmndrs `postprocessing` (merged effect pass) vs the current bloom/post chain (src/render/bloom.js, src/render/post/);
   - an ECS/data store (bitECS, miniplex) only if it removes real bookkeeping;
   - @gltf-transform (already installed) for material/texture consolidation.
   For each: license, maintenance, three-version compatibility, what in our code it replaces, and the risk
   (custom onBeforeCompile hooks on ship materials, our canonical material/program cache, KTX2, Nocturne lighting).
3. **The worker-picture route:** run one round-6 capture with `?pictureHost=` (find the flag in
   scripts/probe-owner-baseline.mjs or src/main.js) through
   `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --start-round=6 --max-min=3 --out=.devshots/director/polish/picturehost-1 <flag>`.
   Does it boot? Main-thread callback vs the window route? (The lock is shared: wait, don't loop.)
4. **Recommendation:** the render-core design in one page: per category (enemy ships, Brood bodies,
   bolts/projectiles, particles/VFX, arena set, backdrop, post, HUD), which package or technique, which
   current code it deletes, the expected main-thread ms at round-6 density, and the order of a spike
   (enemy ships first) with a pass bar.
