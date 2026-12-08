# fh2-engine-boot-save-input-05b-main-lane-tests-port-a: The first half of the remaining tests move onto the test host

- **Player gets:** Nothing visible.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: none.
- **Design call:**
- Mechanical port in `simTestHost.js`, same pattern as the ten already ported by 05; each file keeps its assertions. A test that only exercised the main lane (or the runner itself) is deleted. The list is computed at HEAD (12-08) and is exact:
- test/al-pr-16-game-speed-assist-4242.test.mjs, test/committed-combat-picture-host.test.mjs, test/context-resource-lifecycle.test.mjs, test/crucible-lab-controls.test.mjs, test/crucible-lab-debug-seams.test.mjs, test/crucible-lab-speed.test.mjs, test/dead-state-ratchet.test.mjs, test/first-ux-focus-pause.test.mjs, test/haumea-fissure-cycle-survey.test.mjs, test/hitch-render-compile-drain.test.mjs, test/input-command-snapshot.test.mjs, test/input-gamepad-capture-boundary.test.mjs, test/local-combat-publication.test.mjs, test/massline-input-grammar.test.mjs, test/mission-board-worker-publication.test.mjs, test/mobile-camera-witness.test.mjs
- **Build:**
1. Port the sixteen files; run each.
2. Delete from this list nothing else; job 05c owns the rest.
- **Files:** test/al-pr-16-game-speed-assist-4242.test.mjs, test/committed-combat-picture-host.test.mjs, test/context-resource-lifecycle.test.mjs, test/crucible-lab-controls.test.mjs, test/crucible-lab-debug-seams.test.mjs, test/crucible-lab-speed.test.mjs, test/dead-state-ratchet.test.mjs, test/first-ux-focus-pause.test.mjs, test/haumea-fissure-cycle-survey.test.mjs, test/hitch-render-compile-drain.test.mjs, test/input-command-snapshot.test.mjs, test/input-gamepad-capture-boundary.test.mjs, test/local-combat-publication.test.mjs, test/massline-input-grammar.test.mjs, test/mission-board-worker-publication.test.mjs, test/mobile-camera-witness.test.mjs. **Lane:** sim
- **Deletes:** The test-side use of the in-process runners for those files.
- **Done means on:** Tests only.
- **Check:** `node --test` on each ported file.
- **Budget:** 60 minutes. **Seat:** deepseek
- **Depends on:** fh2-engine-boot-save-input-05-main-lane-test-host
- **Wave:** 2
