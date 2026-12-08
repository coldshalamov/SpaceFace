# fh2-converge-momentum-shots-delete: One aim rule for shots: lead aim, no inherited ship speed

- **Player gets:** Nothing changes: shots already fly aim-true. The second, never-on rule that would add the shooter's speed to a bullet is gone, so lead aim and the lead marker agree by construction.
- **Feel / skill / environment:** Feel: a shot goes where the marker says. Skill: lead aim stays the skill. Environment: unchanged.
- **Design call:** Advisor call 3: "Momentum-inherited shots (#30): DELETE. They fight lead aim." `combat.momentumInherit` is false in every profile; delete the flag and both arms.
- **Build:**
  1. `Grep` `momentumInherit|INHERIT_SHOOTER_VELOCITY` in `src`, `test`, `scripts`.
  2. Remove the flag from `src/runtime/runtimeProfiles.js` (`:14`, `:77`) and `src/data/featureFlags.js:55`; delete the arm in `weapons.js` (`:2373` comment block and `:3366` branch), the ternary at `systems/aiFireIntent.js:709`, and the helper at `ai/gunnery.js:93-99`; keep the aim-true result everywhere.
  3. Delete `INHERIT_SHOOTER_VELOCITY` if nothing else imports it; rewrite any test that forced the flag.
- **Files:** `src/runtime/runtimeProfiles.js`, `src/data/featureFlags.js`, `src/systems/weapons.js`, `src/systems/aiFireIntent.js`, `src/ai/gunnery.js`, `test/runtime-profiles.test.mjs`. **Lane:** sim
- **Deletes:** The `momentumInherit` flag, its helper and both arms (~20 lines).
- **Done means on:** Shots fly aim-true on the ordinary route, as before; no flag remains.
- **Check:** node --test on the touched tests; npm run -s check:sim (must be exact); node scripts/engine/behaviour-lock.mjs check.
- **Budget:** 25 minutes. **Seat:** deepseek
- **Depends on:** none
- **Wave:** 1
