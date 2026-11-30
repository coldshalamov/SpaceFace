# MEMORY-2 — the game holds less memory in a fight (doc 23 T7, continued)

Seat: Devin SWE-2.1 Max. Files: src/render/packageCpuDetach.js, src/render/bloom.js (only the CPU-detach /
presented-draw helpers), src/render/partsLibrary.js and src/render/renderer.js (small Edit-tool hunks only —
another worker edits other regions of both), vendor/three.module.js (only SpaceFace-indexed patches, see its header),
scripts/probe-memory-census.mjs, and tests for what you change.

## Why
Owner (2026-11-29): the game should not need 5 GB. When another app (his Cursor IDE) spikes, the laptop pages and
he sees 1–4 s frames. Target (doc 23 T7): under 2 GB total in a Swarm round-6 fight. Rule: fix with architecture,
never by making the game uglier or emptier; nothing adapts to machine load at runtime.

## Already landed today (read these commits first)
- 8439c93a8f — the two full-screen glass-refraction (transmission) targets three.js made for warm-up draws are given
  back after 10 s unused (~200 MB VRAM).
- daa3d8c5fb — the sim worker's source is served ASCII-only without comments (~47 MB).
- 0719282cb3 — a shared deduplicated texture whose bytes are back is drawn instead of refused (lane beacons, rocks,
  wreck parts no longer blink out).
- An unfinished edit in the working tree, src/render/packageCpuDetach.js `textureCpuPayloadMissing`: compressed
  ARRAY textures now count as missing when their mip chain is gone. Finish it (test it) or drop it with a reason.

## Measured before (2026-11-29, `.devshots/director/polish/memory-census-1/report.json`)
~4.7–5.8 GB private across the game's processes. GPU process ~2.1–2.3 GB (memory-infra: malloc 1,377 MB, gpu 219,
skia 75, shared_images 132, transfer 84). Renderer ~2.1–3.1 GB with the JS heap only ~0.5 GB used. three.js: 334
programs, 2,383 geometries, 204 textures, 1,235 meshes (374 visible), 520 instanced meshes, 15,586 BufferAttributes
of which 3,275 still hold CPU arrays after upload, ~56 MB of texture CPU copies (15 HTMLImageElement flipbooks,
e.g. sf-flipbook:fire 1024² = 4 MB each).

## Do (in order; stop an item if the evidence says it is not worth it)
1. Re-measure: `node scripts/fleet/game-lock.mjs run -- node scripts/probe-memory-census.mjs` (read its header for
   flags/out dir). The census now also reports `cpuVertexCopies` by release owner and texture re-version sources.
2. Attribute the GPU process's ~1.4 GB malloc (ANGLE/D3D11 CPU shadows of buffers and textures; compiled shader
   blobs for 334 programs — count distinct material families vs variants from renderer.info.programs cacheKeys).
3. Fix the largest safe items, each with a focused test:
   - release CPU arrays of static BufferAttributes after upload through the existing release owner
     (packageCpuDetach) — check every reader first (raycast/picking, bounds, collision proxies, geometry merges,
     context-loss re-decode);
   - flipbook/sprite sheets uploaded once and their source released (or KTX2);
   - duplicate shader programs that differ only by an accidental define/flag, collapsed at the material owner;
   - anything retained per dead entity (caches keyed by entity id, pools that never shrink after a round).
4. Re-measure with the census and report before/after per process.

## Check (all required)
- `npm run check:backend` (it takes the game lock itself — do NOT wrap it in game-lock; ~9 min; exit 0 pass,
  1 regression, 2 machine busy → rerun). Its `memory peakTotalMb` line must drop; every other line must pass.
  Open 3 PNGs from the capture dir's frames/ and look: nothing missing or wrong-looking.
- `npm run check:sim` prints 4dac41d0fdfa01057c5226c239f0e7b268065daaa05a3fe259431ab9333838cc.
- Focused tests: `node --test --test-reporter=dot <files>`.
Receipt: the attribution, each change with its MB saved, check:backend summary lines before/after.

## Restart after the host crash (2026-11-29 ~20:00)
A first attempt was killed by a host crash before it committed or wrote a receipt. Its unfinished edits are saved
as `.devshots/fleet/crash-2026-11-29/MEMORY-2.partial.patch` (apply with `git apply <patch>`; it applies cleanly to the tree at
the time of writing). Read it first: keep what is right, finish it, verify it, or drop it with a reason in your
receipt. Do not assume it was tested — it was not.
