# fh2-engine-render-instance-picking — Pick the drawn occupant

Hover, lock and tow the same body through a cell crossing. A released slot must never redirect a click to its successor.

## Build in the live draw path

- `src/render/instanceLayer/instanceLayer.js` resolves the drawable record and its submitted matrix in `readAsteroidDraw`. The record points back to a submitted slot. Check its reverse mapping, including the retiring draw during growth. A visible direct leaf remains selectable while the batch links.
- `src/render/worldObjectPicking.js` reads these records in its existing pass. Reject by member bounds before resolving field-only actors. Rank accepted members alongside ordinary ships and structures using the existing depth, stable tie and tiny-target rules. Keep per-pick scratch reusable. No triangle walk of adopted rocks, hidden batches, stale generations or second roster scan.
- `src/render/objectHoverFeedback.js` places the outline on the same submitted pose. Presentation identity must survive translation, growth and swap removal. A missing draw clears the outline immediately.

## Check

Tier 3, render. Run `test/world-object-picking.test.mjs`, `test/world-object-picking-motion.test.mjs` and `test/object-hover-feedback.test.mjs` in the rock-picking batch. The 300-member case exercises live adoption, pending growth, a released slot, origin shift and a reused ID. Ordinary ships and stations still compete by nearest visible surface.
