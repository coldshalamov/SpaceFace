# fh2-engine-render-adventure-opening-load: Adventure opens and Continue resumes behind the same loading step as Swarm

- **Player gets:** New Game and Continue in Adventure show the veil once, then fly with the Hitch, Helios and the first rope target already drawn, not appearing a few seconds into flight.
- **Feel / skill / environment:** Feel: you are handed a finished place. Skill: none. Environment: the first thing a skilled player does (rope the nearest rock) never meets a rock that is not there yet.
- **Design call:**
- Implements the open row `render-frame.adventure-opening-load`: Adventure opening and Continue go onto `load()` (the LoadSession Swarm already uses, `render-frame.swarm-load` landed), and the opening plan and admission queue in the renderer are deleted.
- Advisor call 4 section 1 order: pop-in first. The opening set is the closed Adventure opening manifest (`contentManifest.js` `levelStackFor`), all four tiers, resident before the veil drops. R27: smooth play over a faster load.
- The veil waits for the step; no timer fails it open. A load that cannot finish raises the existing "The opening did not finish loading. Try Launch again." Retry pane, never a drawn-late fallback.
- Scope: this render job takes build steps 3 and 4 plus the opening manifest tiers; it no longer depends on the readiness dead-line delete (moved to wave 4; it must not touch these files before this lands).
- **Build:**
1. (Built by `fh2-engine-render-load-step-hooks`, sim lane, not here.) In `src/core/loadSession.js` add the `adventure-opening` step list beside the Swarm one: manifest tiers 0-3 for the Adventure opening stack and the Continue stack (the save's sector).
2. (Built by `fh2-engine-render-load-step-hooks`.) Route `newGameBoot.js` and the Continue path through `load()`; delete the opening plan code they used (`openingAdmissionPlanning.js` callers in the Adventure route only).
3. Delete the renderer's Adventure opening admission queue hunks in `renderer.js` (named by `git grep -n "openingAdmission\|openingSubmissionPlan" -- src/render/renderer.js`).
4. Rewrite the tests that pinned the old plan, with the new rule in the message: the veil drops only after the load step reports complete.
- **Files:** src/render/renderer.js, src/render/openingAdmission.js, src/render/runtime/openingAdmissionPlanning.js, src/render/contentManifest.js, src/render/residencyManager.js, test/content-manifest.test.mjs. **Lane:** render
- **Deletes:** the Adventure opening plan and admission queue.
- **Done means on:** Both Adventure doors (New Game, Continue) take it; there is no other route.
- **Check:** `node --test test/content-manifest.test.mjs` plus the load-session and opening-plan tests named by `git grep -l loadSession -- test`; `node scripts/engine/world-stills.mjs` Adventure opening still.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-load-step-hooks
- **Wave:** 1
