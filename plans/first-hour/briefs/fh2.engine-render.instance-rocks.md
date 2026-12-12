# fh2-engine-render-instance-rocks — One submission per rock

A field should show the same stone, ore, shadow and hit flash while a rock goes from scenery to ammunition. Keep its scale, silhouette and contact point intact across origin shifts and batch growth.

## Build in the live draw path

- `src/render/visualFactory.js` chooses the displaced geometry and finish. `src/render/rockSurfaceLibrary.js` owns the surface. The five common variants share their source resources. A distinct geometry or material uses a keyed bucket, including ore detail.
- `src/render/renderer.js` passes the presented pose and frame origin to `syncAsteroidInstancePool` in `src/render/instanceLayer/instanceLayer.js`. That module owns adoption, view and shadow culling, the draw list and retirement. Use the existing submission records for picking, flashes and inspection. Keep one world-matrix refresh per root and one upload range per dirty buffer.
- Link a replacement before taking its predecessor off screen. New members outside the outgoing draw stay on the source path. Translate both sets of active matrices on a frame-origin shift. Compaction moves transform, tint and identity together.
- The live source roots still support authored attachments, direct fallback and local motion. Removing them requires moving those duties into the draw owner first. Preserve the readable silhouette even if a replacement never links. Do not add a parallel field registry or a second visibility walk.

## Check

Tier 3, render. Run `test/asteroid-instance-structure.test.mjs`, `test/asteroid-pool-bridge-one-draw.test.mjs`, `test/picture-recycle.test.mjs` and `test/world-object-picking.test.mjs` in the rock-picking batch. Check the same populated encounter at integration for unchanged colour, shadows, motion and hit response. Compare traversal and frame cost on the same machine and seed. A unit check alone cannot establish frame rate.

- **Files:** src/render/instanceLayer/instanceLayer.js, src/render/instanceLayer/bodyArchetypes.js, src/render/visualFactory.js, src/render/rockSurfaceLibrary.js, src/render/renderer.js, test/asteroid-instance-structure.test.mjs **Lane:** render
