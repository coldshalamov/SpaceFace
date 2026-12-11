# fh2-content-first-hour-47a-towed-sample: The 47-A sample is a towed rock whose mass reads wrong on the rope

- **Player gets:** The sample is a rock you tow, and the rope gauge reads it heavier than the manifest says. "The contract says one weight. Your scale says another."
- **Feel / skill / environment:** Feel: wrongness you feel in the hand. Skill: reading the gauge. Environment: the rope is the instrument.
- **Design call:**
  - Dossier 04 decision 2, option A. Today the sample is one cargo unit from mining (`missionObjectiveOps.js:175`). R12: mass decides who moves.
  - Sample manifest mass M (as in the contract text); body mass 1.8 x M. The gauge is the rope tension readout from `feel-verbs.rope-tension-read`: it shows 1.8 x M. Tracker text restored from the 11-11 hook: "The contract says one weight. Your scale says another." The 47-A golden re-records; saves migrate by treating a mined-sample state as complete.
- **Build:**
  1. Spawn the sample as a ropeable body with the mass delta.
  2. Objective: tow to the dock; restore the 11-11 hook text on the tracker.
  3. Add the `V1_BEAT_KEYS` migration in `onboarding.js` and the old-save test: a mined-sample state loads as complete (required check).
  4. Re-record the 47-A golden in this change.
- **Files:** `src/systems/missionObjectiveOps.js`, `src/systems/missionStoryOps.js`, `src/systems/onboarding.js`, `test/47a-towed-sample.test.mjs`. **Lane:** sim
- **Deletes:** the mined-cargo form of the sample (single owner; the Hitch ticket does not touch it).
- **Done means on:** new Adventure save. No flag.
- **Check:** `node --test test/47a-towed-sample.test.mjs`; `npm run -s check:sim`; an old-save load test.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-feel-verbs-rope-tension-read, fh2-content-first-hour-adventure-five-beats, fh2-feel-verbs-rope-live-spring
- **Wave:** 3

## Changed approach

The first terra run (12-11, 2 min) stopped with no change: the live 47-A source binding, navigation and cargo-at-dock settlement are in `src/systems/missions.js`, outside the packet's files, and the rope-tension dependency has no numeric gauge. Edit `src/systems/missions.js` and `src/systems/missionStoryOps.js` as needed (they are now in the file list). For the gauge, show the rope's existing tension fraction from the landed rope-tension read as a plain percentage; do not build a new mass system. Build the sample body, its dock delivery, the Skim-story reconcile and the old-save migration in one pass; re-record nothing (the lead re-records goldens).

## Changed approach (second)

Three terra runs ended with no change: the job is too wide for one pass. It is split into three jobs that each land wired on their own: `fh2-content-47a-sample-body` (the sample is a towable body and dock delivery settles it, with the save migration), `fh2-content-47a-skim-reconcile` (the Skim story fires after the tow and says the sample was recovered), `fh2-content-47a-tension-readout` (the rope HUD, `src/ui/masslineHud.js`, shows the existing tension fraction as a percentage). This job is closed by them.
