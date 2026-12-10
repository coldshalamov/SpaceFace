# fh2-engine-boot-save-input-44-save-first-autosave-opening: Your first autosave lands as soon as the opening is calm, and a calm Saved mark tells you

- **Player gets:** Right after the opening beat ends you see one quiet Progress saved line, so quitting early never costs the first minutes.
- **Feel / skill / environment:** Feel: trust to quit in the first hour. Skill: none. Environment: none.
- **Design call:**
- Today the first autosave waits for a dock, a jump, a job, a payment or the interval (`saveSystem.js` 576-601, 1058), so the first minutes of an Adventure can be lost. A receipt toast already exists (`progressSavedReceipt`, `src/ui/toasts.js` 42-64).
- Design call: one more autosave reason, `opening`, requested once when the opening beat ends and the calm gate is open (`_autosaveCalm`); it uses the existing writer and the existing receipt, which already says Progress saved. For Swarm, the pilot profile (points and unlocks) is written through the same writer on `run:waveCleared` only when the dirty journal has changes, so clearing round 1 banks what you earned. No new toast, no new slot.
- **Build:**
1. Add the `opening` reason and the once-per-run guard; subscribe to the opening-ended event and `run:waveCleared`.
2. Test: the reason fires once after the opening, not mid-fight; an empty dirty journal writes nothing.
- **Files:** src/save/saveSystem.js, test/save-first-autosave.test.mjs (new). **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** Every Adventure start: one opening autosave as the tutorial ends (latch also reset on restore so a second loaded campaign gets its own). Swarm pilot banking (points/nodes/banked, unlocks) persists via survivalRecords' existing crucible store (`writeSwarmResume` at draft-open after a wave clear, `saveCrucibleMeta` on the record path) — not via campaign autosave (PQ-133 suppression stands; dead Swarm subscriptions deleted in fix ec325dc6421).
- **Check:** `node --test test/save-first-autosave.test.mjs test/save-autosave-policy.test.mjs`.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-31-save-index-patch-on-write
- **Wave:** 2
