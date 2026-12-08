# fh2-content-first-hour-mastery-feats: Your first hard feats are remembered on your profile

- **Player gets:** Five hard feats (razor release, plough kill, throw-kill heavy, 25-chain, clean round) are detected, earned once and kept on your profile.
- **Feel / skill / environment:** Feel: "that was the hard version" is recorded. Skill: each feat is a skill gate. Environment: the physics events are the source.
- **Design call:** This is the data and persistence half; `fh2-feel-verbs-mastery-marks` is the stamp and presentation half, joined by one bus event `feat:earned { id, wave }`. Events read, confirmed in code: razor release (throw-release event in the throw path), plough kill (`ploughKill` in `ploughFlight.js`, called from `collisionConsequences.js:829`), throw-kill heavy (`throwKillHeavy`, the shake class in `shakeAdmission.js`), 25-chain (`swarmChain`), clean round (a round cleared with no hull damage: `survivalResults` wave stats). Three-hull tumble chain, boss killed by thrown mass and first Tab-lock throw are NOT in this job: they become a second job once their events exist. Storage: a keyed entry `feats` in the existing achievements store (`src/data/achievements.js` / `src/systems/achievements.js`), with a migration so old profiles load with `feats: {}`. Save key: this job adds its one new key as a row in `src/data/firstHourProfileKeys.js` (owned by `profile-keys-one-owner`) with its default, so every older save loads and gets the default; its test loads the previous shape.
- **Build:** 1. Feat table (id, name, event, threshold). 2. Subscribe, dedupe by id, emit `feat:earned`. 3. Store and migrate. 4. Test per feat with a synthetic event, plus an old-profile load test.
- **Files:** `src/data/achievements.js`, `src/systems/achievements.js`, `test/swarm-mastery-feats.test.mjs`, `src/data/firstHourProfileKeys.js`. **Lane:** sim
- **Deletes:** none. The Run Over feats row goes to the run-over job.
- **Done means on:** feats earn on the ordinary route in either door.
- **Check:** `node --test test/swarm-mastery-feats.test.mjs`; `npm run -s check:sim`.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-profile-keys-one-owner
- **Wave:** 2
