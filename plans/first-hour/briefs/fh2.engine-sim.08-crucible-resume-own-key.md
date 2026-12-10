# fh2-engine-sim-08: Moving to the next round stops rewriting your whole Crucible profile

- **Player gets:** Every round break (about 30 a run) stops stalling to stringify ghost tapes and history; closing the window mid-run still resumes.
- **Feel / skill / environment:** Feel: round changes are instant. Skill: ghost tapes and best runs are untouched. Environment: the between-rounds breath.
- **Design call:**
  - Waste X3: on every `draft` transition `_writeSwarmResume(run)` (survivalRun.js:269-319, call :418) loads the whole profile, sets `profile.resume` and calls `saveCrucibleMeta` (survivalRecords.js:872-878, 1152-1176), a JSON.stringify of the entire bag (40 history rows, up to 20 ghost tapes of 3,600 frames) plus a lane storage op. This is a hitch inside the first hour at every round change.
  - Give the resume slot its own small key, `sf.save.crucible_resume`, written alone and eagerly (a closed window emits nothing, so deferring to pagehide is not allowed). Budget: under 16 KB. The profile bag is written at settlement only. Reading: resume reads the small key first and falls back to `profile.resume` for old saves (migration: on first read of an old profile, copy it to the new key and clear the old field).
  - `savedAt` is `new Date().toISOString()` inside a sim module (wall clock). Pass the timestamp in from the save/presentation side (the storage op carries it) or use simTime; resume needs ordering only.
  - Saves keep loading: old profiles with `resume` inside the bag migrate on read, and a profile written by the new code loads on old readers because the field is simply absent (resume then starts fresh, acceptable).
  - Mirroring (audio-save.save-keys-one landed one table of storage keys shared by core, the shared store and Electron): add `sf.save.crucible_resume` to src/save/storageKeys.json so the shared store and the Electron player store carry it; the packaging allowlist already ships that JSON.
  - Save plumbing (critic): the new key is added to src/save/storageKeys.json following the single key table of the save-keys job (check it landed with `git log -- src/save/storageKeys.json`); the builder also runs the nearest storageKeys or Electron packaging test and names it in the report.
- **Build:**
1. survivalRecords.js: `writeSwarmResume` writes only the small key; `readSwarmResume` with the migration.
2. survivalRun.js: remove the wall-clock read; the draft transition touches only the small key.
3. Test with a storage spy: a draft transition touches one key under 16 KB; resume round-trips; an old profile with `resume` in the bag migrates.
- **Files:** src/systems/survivalRun.js, src/systems/survivalRecords.js, test/crucible-resume-own-key.test.mjs (new), src/save/storageKeys.json, scripts/lib/playerSaveStore.cjs. **Lane:** sim
- **Deletes:** The per-round whole-profile rewrite and the wall-clock read in survivalRun.
- **Done means on:** On: every Swarm round change writes the small key on the ordinary route. No flag, no default-off switch.
- **Check:** node --test test/crucible-resume-own-key.test.mjs and the existing crucible resume tests; npm run -s check:sim through own-tree (replay-exact; wall-clock value is not in the digest). Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1

## Bench slot (2026-12-09)

Performance slot 6c in PERFORMANCE-PLAN.md. Bench: `npm run -s check:sim-budget; the number is the counter row this job names, committed with --lower.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
