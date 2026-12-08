# fh2-feel-frame-17-delete-lead-pip-solver: The HUD lead-pip solver is deleted; the sim lead is the only lead

- **Player gets:** Nothing visible; the lead you see can never disagree with what the guns do.
- **Feel / skill / environment:** Feel: no phantom lead. Skill: trust the glyph. Environment: not applicable.
- **Design call:** After 16 nothing calls computeLeadPipOverlay. Delete it from src/ai/gunnery.js with any pip-only helpers and the tests that pin only it. primaryProjSpeed and hasBallisticWeapon stay if the weapon row reads them; delete any other leftover reader found by git grep.
- **Build:**
  1. git grep computeLeadPipOverlay and truthLeadSolution in src and test; delete callers and the function.
  2. Delete or rewrite pip-only tests with the rule in the message.
- **Files:** src/ai/gunnery.js, test/infer-lead-pip-ballistic-fit.test.mjs test/target-truth-presentation.test.mjs. **Lane:** sim.
- **Deletes:** computeLeadPipOverlay and the pip tests.
- **Done means on:** Always.
- **Check:** node --test on aim-point, aim-lead-readers and gunnery tests through own-tree; npm run -s check:sim exact.
- **Budget:** 45 minutes. **Seat:** deepseek.
- **Depends on:** fh2-feel-frame-16-delete-dom-reticle-and-pip
- **Wave:** 3
