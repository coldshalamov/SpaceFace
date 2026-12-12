# Show the chosen wager at the point of launch

`fh2-firstread-launch` · Risk 2 · 60 minutes · Player value 5/5

Use the actual control and text shown at default 1280 by 720. Avoid adding another prompt, legend or full-screen layer.

## Build

Surface the current Easy reward tradeoff or active wager next to the launch verb, using the same quote as the difficulty row. Remove the redundant summary from the row. Hide zero-cost text on Normal. Preserve the accessible name of the launch action.

**Files:** `src/ui/orrery/cruciblePreparation.js`, `src/ui/orrery/cruciblePreparationLayouts.js`, `test/firstread-launch.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

Switch difficulty twice and launch. The debit or reward shown applies once. A short purse keeps a route back to a free choice.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
