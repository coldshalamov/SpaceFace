# fh2-gap-voice-budget-table: God-tier sound stays clear: voices are capped by kind and priority, and audio resumes after the tab loses focus

- **Player gets:** Hundreds of bolts no longer turn the mix to noise; rope, throw and hero cues always cut through; sound returns when you tab back.
- **Feel / skill / environment:** Feel: loud means big, not messy. Skill: your own verbs are always audible. Environment: rocks and machines sit in a lower tier.
- **Design call:** `voiceBudget.js` table: total 48; hero 8 reserved, player verbs 10, hits 16, ambience 8, other 6. Steal order: lowest priority, then oldest. On `visibilitychange` to visible, resume the context and re-prime the beds.
- **Build:** 1. Fill the table and steal logic. 2. Tag the cue families. 3. Resume handler. 4. Test with 500 bolt cues.
- **Files:** `src/audio/voiceBudget.js`, `src/audio/cuePriorityBus.js`, `src/audio/audioSystem.js`, `test/gap-voice-budget-table.test.mjs`. **Lane:** sim
- **Deletes:** Per-module voice limits.
- **Done means on:** Always on.
- **Check:** `node --test test/gap-voice-budget-table.test.mjs`
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-gap-music-director
- **Wave:** 3
