# fh2-feel-environment-switches-closeout: Totems stop being a switch

- **Player gets:** No visible change. The coil and brazier are simply part of the Foundry, with no hidden setting that could turn them off. (The floor-law switch is deleted by its own job, `fh2-feel-environment-floor-law-always-on`, so each fits one builder and one revert.)
- **Feel / skill / environment:** Feel: unchanged by design; this is the "done means on" close-out (owner, 12-08: "close the feature dev on that issue so we can move forwards"). Skill: n/a. Environment: bounded places have gravity and open space does not, as a rule of the place table, not a toggle.
- **Design call:**
  - This job starts only after `fh2-feel-environment-totems-on` has landed and been judged in the 08:00 play. It touches no floor-law file.
  - Totems: delete `HAZARD_TOTEMS_DEFAULT_ON`, `hazardTotemsEnabled`, the `state.settings.gameplay.hazardTotems` override and the `SF_HAZARD_TOTEMS` env read; the callers at `systems/hazardTotems.js:359` and `:643` and `survivalArena.js:154` lose the check.
  - Replays must not move (the earlier jobs already moved them). If `check:sim` or the lock moves, restore the one guard that moved it and stop; report which.
- **Build:**
  1. `git grep` every use of `HAZARD_TOTEMS_DEFAULT_ON`, `hazardTotemsEnabled`, the `hazardTotems` settings key and `SF_HAZARD_TOTEMS` (src, test, scripts) and list them in the report.
  2. Delete the switch, its settings key and env read, and the three call-site checks; update tests that forced the switch to run without it ("totems are always on" in the message of any rewritten test).
  3. Remove the `HAZARD_TOTEMS_DEFAULT_ON` entry from `test/fixtures/off-switch-baseline.json` if still there.
  4. Run `check:sim` and the lock; both must be exact.
- **Files:** `src/data/hazardTotems.js`, `src/systems/hazardTotems.js`, `src/systems/survivalArena.js`, `test/fixtures/off-switch-baseline.json`, `test/hazard-tow-1.test.mjs`, `test/hazard-totem-floor-law.test.mjs`. Read only: `src/data/arenaFloorLaw.js`, `test/no-new-off-switches.test.mjs`. **Lane:** sim
- **Deletes:** The totem switch with its settings key and env override, and the baseline entry.
- **Done means on:** There is no totem switch left to find: the totems are the ordinary game. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** node --test test/hazard-tow-1.test.mjs test/hazard-totem-hum.test.mjs test/no-new-off-switches.test.mjs; npm run -s check:sim; node scripts/engine/behaviour-lock.mjs check (17/17, all exact). Never a game boot.
- **Budget:** 35 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-totems-on, fh2-feel-environment-totem-floor-proof
- **Wave:** 1
