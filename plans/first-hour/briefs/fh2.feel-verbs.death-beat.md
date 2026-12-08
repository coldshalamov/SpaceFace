# fh2-feel-verbs-death-beat: Your death is a vanquish, not a cut

- **Player gets:** When your hull goes, the world dips to slow time for under half a second, your ship breaks into chunks that tumble, the death sting plays, then Run Over drops in.
- **Feel / skill / environment:** Feel: a satisfying vanquish (owner 11-30), not a sudden stop. Skill: the fatal-blow line names what beat you, so each death teaches. Environment: your wreck stays in the room as ropeable mass for that moment.
- **Design call:** Catalog og.death-makes-a-job, vision.satisfying-vanquish. One more row in the `timeBeats.js` table (the presentation owner from `time-beats-presentation`): `death` = scale 0.3, hold 400 ms wall, ease out 100 ms, requested when the player's own `entity:killed` arrives (the same event `survivalResults.js:580` reads). Stacking rule: the lowest scale wins (the existing minimum composition), so death never stacks deeper than telekinesis. The Run Over plate stays on SIM seconds (`RESULTS_DEATH_DELAY_S`, owned by `again-instant`): sim code never reads wall time. The slow runs 0.5 s wall and advances the sim about 0.12 s, so the plate opens roughly 0.9 s of wall time after the hit, after the slow has ended. The chunk burst is the existing wreck breakup; fireball sized by hull class; death sting from `silent-verbs-wiring`; no second flash (6cc98d1955e stands). The camera's death hold (`DEATH_CAM_HOLD_S`) is unchanged; its old collision-hitstop interplay is deleted by `time-beats-presentation`, so this job touches no camera file.
- **Build:**
  1. Add the `death` row and its subscriber to `src/render/timeBeats.js`, gated by `beatEffectsAllowed`.
  2. Test `test/player-death-beat.test.mjs`: death requests the source once, it expires at 500 ms on a fake wall clock, it does not stack with telekinesis, reduced effects request nothing.
  3. `npm run -s check:sim` is a witness only (presentation change): it must not move.
- **Files:** src/render/timeBeats.js, test/player-death-beat.test.mjs (new). **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Die in Swarm or Adventure. Lands switched on, no flag.
- **Check:** node --test test/player-death-beat.test.mjs; npm run -s check:sim
- **Budget:** 45
- **Seat:** lane
- **Depends on:** fh2-feel-verbs-time-beats-presentation, fh2-feel-verbs-again-instant, fh2-feel-verbs-silent-verbs-wiring
- **Wave:** 5
