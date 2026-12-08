# fh2-feel-environment-delete-law-only-rooms-sets: The four law-only rooms leave the stage sets

- **Player gets:** No visible change; load carries less.
- **Feel / skill / environment:** Feel: unchanged. Skill: n/a. Environment: only the three real stage sets are built.
- **Design call:**
  - Remove the stage entries and precompile nodes in `arenaStageSet.js` for the four deleted rooms once the sim job lands. Keep every Foundry, Lagrange and Cryo entry untouched; the Cryo and Lagrange render jobs also edit sibling files, so this job waits for them.
- **Build:**
  1. `git grep` the four ids in src/render; delete their set entries, geometry builders and precompile groups; `node --check`; run the arena set tests.
- **Files:** `src/render/arenaSets/arenaStageSet.js`. Read only: `src/render/arenaSets/cryoSet.js`, `src/render/arenaSets/lagrangeSet.js`. **Lane:** render
- **Deletes:** The four rooms' stage set entries.
- **Done means on:** The render path builds three arena sets on the ordinary route. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** node --test on arena set tests (git grep -l arenaStageSet -- test). Never a game boot.
- **Budget:** 40 minutes. **Seat:** deepseek
- **Depends on:** fh2-feel-environment-delete-law-only-rooms-systems, fh2-feel-environment-cryo-warmth-read
- **Wave:** 5
