# Prepare only reachable bodies on New Adventure and Continue

`fh2-engine-render-adventure-opening-load` · Risk 3 · 75 minutes

On Helios the pilot needs a finished ship, the marked loose rock, the working dock and approaching traffic. A saved tug towing a custom hull in Ceres needs a different set. The four manifest tiers describe the whole destination. Blocking flight on all four would add the cost of remote scenery to both doors.

## Build

Feed the active sector bank from the selected destination and the first reachable set from fh2-departure-partition. Join the existing load session and release only after the required roots have geometry, maps, target programs, sockets and collision-consistent poses. Bind the receipt to save, sector, renderer context and live actor generation. A replaced context retries once. A missing required package names the asset and exposes Retry and Back. A canceled decode cannot publish into a new launch. Use the current renderer, including when a body has no instance representation.

Make each later tier ready before the camera or a fast throw can reach it. Retire the unconditional destination sweep. Preserve shared Swarm preparation. Reuse readiness when the context and binding survive Continue.

**Files:** `src/core/loadSession.js`, `src/render/renderer.js`, `src/render/sectorArchetypeBank.js`, `src/render/contentManifest.js`, `test/boot-stage-ledger.test.mjs`, `test/content-manifest-tiers.test.mjs`, `test/content-manifest-closed.test.mjs`, `test/opening-loading-admission.test.mjs` **Lane:** render

## Done in play

The first controllable picture contains the live player, berth, tow target and every immediate obstacle. Fly past the berth under thrust and reverse. No invisible impact or shape replacement. Check delayed and failed decodes, save-specific occupants, title return and a subsequent Swarm launch. Compare launch time and the first ten seconds of flight together.

Run `node --test test/boot-stage-ledger.test.mjs test/content-manifest-tiers.test.mjs test/content-manifest-closed.test.mjs test/opening-loading-admission.test.mjs`.
