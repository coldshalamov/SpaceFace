# fh2-look-world-particle-route-shield-debris-smoke: Shield breaks, debris, spall and smoke come from the pool

- **Player gets:** No visible change: shield breaks, debris, spall and smoke look the same but are drawn by the one particle pool.
- **Feel / skill / environment:** Feel: smooth big fights. Skill: none. Environment: none.
- **Design call:**
  - Professional test: two particle engines is one too many. Before `quarksSystem.js` can go, its remaining callers need pool presets: `shieldBreak` (pool `shard` family, ring of 28 cyan shards, speed 140 to 260, life 0.5 s, plus one `puff` flash), `debris` (shard family, existing `fragmentFamilies.js` presets), `spall` (shard, 6 to 12 by impact energy) and `smoke` (puff). Add the missing preset rows in `fragmentFamilies.js`; the pool needs no new family.
  - Every remaining caller is moved: all of them are found with `git grep -n -E "quarks" -- src test scripts` (known files: `vfx.js`, `weapons/presenter.js`, `vfxBudget.js` (`quarksBurstScale`, `quarksAdditiveCaps`), `renderer.js` (comments and prewarm), `livingVfxCatalog.js`, `forceParticleFlow.js`, `fragmentFamilies.js`, `weaponImpactVfx.js`, `ui/gameGraphModules.js`). This job routes callers; the delete job removes the module.
- **Build:**
  1. Add the four presets to `fragmentFamilies.js`.
  2. Route each caller in `vfx.js`, `weapons/presenter.js`, `weaponImpactVfx.js`, `forceParticleFlow.js`, `livingVfxCatalog.js` to the pool presets.
  3. Update `test/debris-fragment-families.test.mjs` and `test/explosion-rupture.test.mjs` for the routing.
  4. Shoot one Foundry and one Adventure still; shield breaks and spall still read.
- **Files:** `src/render/vfx/fragmentFamilies.js`, `src/render/vfx.js` (the quarks call hunks only), `src/render/weapons/presenter.js`, `src/render/vfx/weaponImpactVfx.js`, `src/render/vfx/forceParticleFlow.js`, `src/render/vfx/livingVfxCatalog.js`, `test/debris-fragment-families.test.mjs`, `test/explosion-rupture.test.mjs`. **Lane:** render
- **Deletes:** Every call into `quarksSystem.js` from these files.
- **Done means on:** Every fight.
- **Check:** Own-tree `node --test` on the edited tests; two stills; `npm run -s check:sim` unchanged (sanity only).
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-look-world-particle-pool-callers-move
- **Wave:** 4

2026-12-11: Shield break is sliced into fh2-look-world-particle-shield-break-pool; this parent retains debris, spall, smoke and remaining callers.

2026-12-11: Shield break landed in fh2-look-world-particle-shield-break-pool. Remaining solid debris uses authored opaque fragment geometry; the existing GPU shard is an additive streak. Moving those without visual regression needs a lit instanced fragment family and shader work by a Sonnet builder; do not replace solids with additive streaks.
