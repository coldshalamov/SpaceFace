# Core

`gameState.js` sets defaults shared with [save normalization](../save/AGENTS.md).
`simLaneMain.js` sends input and clocks to `wholeSimBrowserWorker.js`.
`presentationRunner.js` presents committed poses from `renderTable.js` and events from the shared ring.

## Timing

For pacing, try `window.__SF_WITNESS__` or `test/frame-clock-traces.test.mjs`.
Calendar systems use elapsed `updateDt`, including catch-up. Table, near and glass use fixed steps.
New Game and restore reset calendar baselines. `periodicClock.js` limits work per call
while carrying backlog forward. Clamping elapsed time can lose valid progress.

## Physics

`physicsAuthority.js` and Rapier rebuild a changed body when `physicsBody.revision` advances.
Contact recovery compares solver changes with pre-solve motion.
`test/sg02-contact-sanity-recovery.test.mjs` covers retaining queued impulses and momentum.
