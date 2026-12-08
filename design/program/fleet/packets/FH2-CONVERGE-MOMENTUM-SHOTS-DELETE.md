# PACKET FH2-CONVERGE-MOMENTUM-SHOTS-DELETE (fh2-converge-momentum-shots-delete)

Changes: src/runtime/runtimeProfiles.js, src/data/featureFlags.js, src/systems/weapons.js, src/systems/aiFireIntent.js, src/ai/gunnery.js, test/runtime-profiles.test.mjs
Number: npm run -s check:sim:quick hash exact (unchanged); node --test test/runtime-profiles.test.mjs passes; node scripts/engine/behaviour-lock.mjs check
Budget: 25 minutes

## Rules
- Shared checkout: several agents edit this folder at once. Edit only the files named in Changes.
- Commit by path only: git commit -m "<msg> [fh2:fh2-converge-momentum-shots-delete]" -- <paths>. Never git add -A or commit -a.
- Never push. Never git reset, restore, checkout --, stash, clean tree-wide. Never merge or rebase.
- Done means ON and wired on the ordinary route; no off-by-default switch, no second path.
- Never write the word demo anywhere.
- Test through: node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>. No game boots.
- Stop at the budget: commit, or revert your own hunks and give two lines why.

## Brief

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
- **Check:** node --test on the touched tests; npm run -s check:sim:quick (must be exact); node scripts/engine/behaviour-lock.mjs check.
- **Budget:** 25 minutes. **Seat:** deepseek
- **Depends on:** none
- **Wave:** 1



## Resume (lead, 12-08 13:25)

A previous run of this packet was cut off before it committed, when the shared OpenCode service restarted (12:35 and 13:06). Its edits are still uncommitted in the working tree.

1. Run `git diff -- <each file this packet names>` first. Hunks that do what this packet asks are that earlier run's work: review them, finish what is missing, run the checks, and commit them by exact path. Hunks that do not match this packet's intent belong to other agents: leave them.
2. If a job in this packet is already landed (`git log --oneline -5 -- <its files>` shows it), skip it.
3. If an earlier hunk is wrong and you cannot finish it in this run, remove only that hunk, so nothing half-done stays in the tree.
