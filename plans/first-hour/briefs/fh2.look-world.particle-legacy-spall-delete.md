# fh2-look-world-particle-legacy-spall-delete: The second particle engine is deleted

- **Player gets:** No visible change except fewer hitches in big fights: the second particle engine and its 1,060-line system are gone.
- **Feel / skill / environment:** Feel: smooth fights. Skill: none. Environment: none.
- **Design call:**
  - After `fh2-look-world-particle-route-shield-debris-smoke` no caller needs it. Delete in one change: `src/render/vfx/quarksSystem.js`; the `quarksBurstScale` and `quarksAdditiveCaps` fields and their consumers in `vfxBudget.js`; the quarks prewarm and program-cache code and comments in `renderer.js` (the prewarm tuned for the quarks batch goes with it; the pool's own prewarm stays); the `ui/gameGraphModules.js` entry; `test/quarks-vfx-system.test.mjs`; and every test that imports the module (fixtures `test/fixtures/iron-kraken.html` and `test/trail-streak-instancing-webgl.html` updated).
  - The real check is a test that no file under `src` imports `quarksSystem` and no `quarks` symbol remains in the files above. No invented line numbers: find everything with `git grep -n quarks -- src test scripts`.
- **Build:**
  1. Delete the module and the budget, prewarm and graph entries.
  2. Delete or rewrite the importing tests (new rule in the message).
  3. Add `test/no-quarks.test.mjs`: scans `src` for `quarksSystem` and `quarks`; fails on any.
  4. Run `npm run -s check:sim` and `node scripts/engine/behaviour-lock.mjs check` as sanity.
- **Files:** `src/render/vfx/quarksSystem.js` (delete), `src/render/vfx/vfxBudget.js`, `src/render/renderer.js` (quarks prewarm and comment hunks only), `src/ui/gameGraphModules.js`, `src/data/credits.js` (only if it names the module), `test/quarks-vfx-system.test.mjs` (delete), `test/vfx-budget.test.mjs`, `test/action-vfx.test.mjs`, `test/iron-kraken-debris.test.mjs`, `test/vfx-mach-tracers.test.mjs`, `test/vfx-save-restore-destroy.test.mjs`, `test/weapon-presenter-composite-quiet-latch.test.mjs`, `test/opening-environment-admission.test.mjs`, `test/first-use-keys-1d-shared-roles.test.mjs`, `test/fixtures/iron-kraken.html`, `test/trail-streak-instancing-webgl.html`, `test/no-quarks.test.mjs` (new). **Lane:** render
- **Deletes:** `quarksSystem.js`, its budget fields, prewarm and graph entry.
- **Done means on:** Every fight.
- **Check:** Own-tree `node --test` on the edited tests; `node --test test/no-quarks.test.mjs`; sanity `npm run -s check:sim`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-look-world-particle-route-shield-debris-smoke, fh2-look-screens-hud-delete-gyre-cloak-slots
- **Wave:** 5
