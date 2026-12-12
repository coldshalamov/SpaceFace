# fh2-engine-render-instance-ui-adapters — Keep the tag on the selected body

A pilot should be able to press on a visible rock, hold a line and recognize the same rock after the field shifts. The tag, threat halo and outline all belong to that occupant.

## Build in the live HUD

- `src/ui/worldObjectInteraction.js` uses `createWorldObjectPicker` for cursor picks. Retain the identity and occupant generation in the hover latch and selection. Drop a dead or reused life even while the cursor stays still. Preserve the release solver's target and ordinary controller and touch selection.
- `src/render/objectHoverFeedback.js` binds the current entity to its presented silhouette. Its `readPresentedWorldPosition` returns the drawn position in world units, with the ordinary entity position as fallback. Convert the frame origin once.
- `src/ui/threatHalo.js` and the anchored object tag project that same position. Neither HUD consumer should inspect a mesh, retain an instance slot or walk the field.

## Check

Tier 3, HUD and render. Run `test/world-object-gesture.test.mjs`, `test/world-object-picking.test.mjs`, `test/object-hover-feedback.test.mjs` and `test/threat-halo-identity.test.mjs` with the grouped check. At integration, look at a moving target and a rock near a cell crossing. The outline and tag should travel together.
