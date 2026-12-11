# fh2-content-47a-sample-body: the 47-A sample is a body you tow to the dock

- **Player gets:** in 47-A the sample is a physical body in the wreck field. You rope it and tow it to the station; docking with it in tow settles the objective. Mining it for cargo is gone.
- **Design call:** replace the mined-cargo objective, do not add a second path. Read `fh2.content-first-hour.47a-towed-sample.md` for the full intent. Old saves that already hold the sample as cargo settle as before (one migration line: cargo counts as delivered). Do not touch the Skim story or the HUD (other jobs).
- **Files:** `src/systems/missions.js`, `src/systems/missionObjectiveOps.js`, `src/systems/onboarding.js`, `test/47a-towed-sample.test.mjs`. **Lane:** sim
- **Check:** one test driving the live objective through the real mission system; `check:sim:quick` twice, same hash (the 47-A replay will move; the lead re-records).
- **Budget:** 80 minutes.
