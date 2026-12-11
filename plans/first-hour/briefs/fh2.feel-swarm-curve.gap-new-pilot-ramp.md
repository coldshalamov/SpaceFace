# fh2-gap-new-pilot-ramp: Your first run is gentler: shields and damage forgive in rounds 1-2 and fade by round 4

- **Player gets:** A pilot with no finished run takes 35% less damage and regens shield sooner in rounds 1-2, fading to normal by round 5; the lock cone is wider. It never applies to a returning pilot and is never announced.
- **Feel / skill / environment:** Feel: the first minutes are about discovery, not dying. Skill: the ramp fades as the player is expected to have learned, so mastery is when it is gone. Environment: none.
- **Design call:** Data only in `swarmFeelProfile.js`: `newPilot = { damageTaken: [0.65,0.65,0.8,0.9,1.0], shieldRegenDelay: [0.7,0.7,0.85,0.95,1.0], lockConeDeg: [8,8,5,2,0] }` indexed by round minus 1. Active only while `profile.runsFinished === 0`. The returning-pilot job sets runsFinished; this job reads it. No UI.
- **Build:** 1. Add the table and the reader in `swarmFeelProfile.js`. 2. Apply multipliers in the existing damage and lock-cone callers (read, not new paths). 3. Test: round 1 damage 0.65x with zero finished runs, 1.0x after one.
- **Files:** `src/data/swarmFeelProfile.js`, `src/systems/difficultyDirector.js`, `test/gap-new-pilot-ramp.test.mjs`. **Lane:** sim
- **Deletes:** none
- **Done means on:** First run of a fresh profile on the default route.
- **Check:** `node --test test/gap-new-pilot-ramp.test.mjs`; `npm run -s check:sim` (the golden uses a finished-run profile, so it must not move)
- **Budget:** 25 minutes. **Seat:** zcode
- **Depends on:** fh2-content-first-hour-swarm-returning-pilot
- **Wave:** 2

- 12-11 sim manager: live damage, shield and lock consumers require additional files; weapons.js is being edited by another agent, and the brief’s runsFinished field is absent (the settled count is records.lifetime.runs). Rebrief when those owners are clear.
