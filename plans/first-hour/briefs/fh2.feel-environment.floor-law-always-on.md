# fh2-feel-environment-floor-law-always-on: The Foundry floor law stops being a switch

- **Player gets:** No visible change. Bounded arenas always have their floor; open space never does, by the place table, not a toggle.
- **Feel / skill / environment:** Feel: unchanged by design; the "done means on" close-out (owner, 12-08: "close the feature dev on that issue so we can move forwards"). Skill: n/a. Environment: gravity belongs to the place.
- **Design call:**
  - Precondition, already met: the lead's flip is committed (`a229b798832`, `floorGravity: true` at `simCoreFlags.js:153` at HEAD). Verify with `git show HEAD:src/core/simCoreFlags.js` before starting; do not write a competing flip.
  - Delete the `floorGravity` key from `simCoreFlags.js`, the `simCoreFlag('floorGravity')` early return and the zero-g arm for bounded arenas in `physics.js` (about 4232-4246), the matching guards in `sg02DynamicBodyOwner.js`, and the gate at `contactShadowReceivers.js:12`. A bounded arena always has its law (`arenaFloorLawFor`); open space has none. Level records keep their `floorGravity: false` field (place data audited by `spaceLevelAudit.js`; do not touch it).
  - A silent hash move in `physics.js` is the likely failure. Do the physics edit last, run `check:sim` and the lock after each file; if either moves, restore the one guard that moved it and stop, reporting which.
- **Build:**
  1. `git grep` every use of `floorGravity` (src, test, scripts) and list them in the report.
  2. Delete the key, then the `sg02` guards, then the contact-shadow gate, then the physics arm, checking after each.
  3. Update tests that forced the flag to run without it, with "floor law is always on in bounded arenas" in the message of any rewritten test; remove the `floorGravity` entry from `test/fixtures/off-switch-baseline.json` if present.
- **Files:** `src/core/simCoreFlags.js`, `src/core/physics.js`, `src/core/sg02DynamicBodyOwner.js`, `src/render/contactShadowReceivers.js`, `test/fixtures/off-switch-baseline.json`, `test/floor-gravity-1.test.mjs`, `test/hazard-totem-floor-law.test.mjs`. Read only: `src/data/arenaFloorLaw.js`, `test/no-new-off-switches.test.mjs`. **Lane:** sim
- **Deletes:** The `floorGravity` flag, its zero-g arm for bounded arenas, the contact-shadow gate and the baseline entry.
- **Done means on:** No floor-law switch exists; the Foundry floor is the ordinary game. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** node --test test/floor-gravity-1.test.mjs test/floor-gravity-1-presentation.test.mjs test/hazard-totem-floor-law.test.mjs test/no-new-off-switches.test.mjs; npm run -s check:sim; node scripts/engine/behaviour-lock.mjs check (all exact). Never a game boot.
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-totems-on, fh2-feel-environment-totem-floor-proof
- **Wave:** 1
