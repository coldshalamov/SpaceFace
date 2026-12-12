# Teach the throw in the space of a thumb

`fh2-firstread-card` · Risk 2 · 60 minutes · Player value 5/5

Use the actual control and text shown at default 1280 by 720. Avoid adding another prompt, legend or full-screen layer.

## Build

Replace the Telekinesis paragraph competing with the ship with two lines showing the current device's grab and release gestures. Move orbit and peek details into the existing expanded explanation. Let the pilot reach it by pad and touch. Preserve rebound controls.

**Files:** `src/ui/orrery/cruciblePreparation.js`, `src/ui/orrery/cruciblePreparationLayouts.js`, `test/firstread-card.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

On the smallest default layout the ship, launch verb, grab and throw are visible at once. Switching input changes the prompts without losing focus.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
