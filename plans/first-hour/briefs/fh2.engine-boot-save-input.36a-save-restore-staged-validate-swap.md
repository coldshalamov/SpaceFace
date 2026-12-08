# fh2-engine-boot-save-input-36a-save-restore-staged-validate-swap: A bad or corrupt save never half-replaces your world, and Continue falls back to the previous good save

- **Player gets:** If your newest autosave is damaged, Continue loads the one before it and says so in plain words; your running world is never left half-loaded.
- **Feel / skill / environment:** Feel: trust that Continue always works. Skill: none. Environment: none.
- **Design call:**
- Split out of 36 (critic: staged swap and sliced restore were two jobs). `overhaul-engine.save-restore-staged-validate-swap`: restore validates and migrates the whole envelope into a detached object first, and swaps authority into the live state last, in one step. Nothing in the live world is touched until validation has passed.
- If the newest autosave fails validation, try the previous generation that already exists (`sf.recovery.auto`, then `sf.recovery.index`, `saveSystem.js` near 177) and show one line: Your newest save was damaged. Loaded the one before it. If none validates, say so and leave the live world alone.
- Export and Import (`sys.exportSave`, `sys.importSave`, screens/saveLoad.js) and the previous-generation copies already exist; this job reuses them and adds no new slot.
- **Build:**
1. Split `load()` into `validateEnvelope()` (pure, detached) and `adoptValidated()` (the only writer to live state).
2. Add the previous-generation fallback and its one message through the existing toast bus event.
3. Test: a corrupt newest autosave loads the previous one and emits the message; a corrupt only-save leaves a fixture live world byte-identical.
- **Files:** src/save/saveSystem.js, test/save-staged-validate-swap.test.mjs. **Lane:** sim
- **Deletes:** The in-place partial-restore path inside `load()`.
- **Done means on:** Every Continue and Load.
- **Check:** `node --test test/save-staged-validate-swap.test.mjs test/save-envelope-fuzz.test.mjs`; `npm run -s check:sim`.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-31-save-index-patch-on-write
- **Wave:** 2
