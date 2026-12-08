# fh2-engine-boot-save-input-05c-main-lane-tests-port-b: The second half of the remaining tests move onto the test host

- **Player gets:** Nothing visible.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: none.
- **Design call:**
- Same mechanical port for the other fifteen files. The list is computed at HEAD (12-08) and is exact; after this job no test imports a runner:
- test/native-focus-input-release.test.mjs, test/no-runtime-quality-adaptation.test.mjs, test/performance-lifecycle-manifests.test.mjs, test/power-hold-preview.test.mjs, test/pq-204-advanced-perf.test.mjs, test/presentation-journal-owners.test.mjs, test/runtime-failure-recovery.test.mjs, test/shell-focus-pause-release.test.mjs, test/sim-lane-dom-interruptions.test.mjs, test/snapshot-fence-review-fixes.test.mjs, test/soak-console-verdict.test.mjs, test/startup-loading-presentation.test.mjs, test/startup-route-cancellation.test.mjs, test/station-yard-frozen-dock.test.mjs, test/tk-pacing.test.mjs
- **Build:**
1. Port the fifteen files; run each.
2. Delete the work-list comment block at the top of `simTestHost.js` (written by 05).
- **Files:** src/testing/simTestHost.js, test/native-focus-input-release.test.mjs, test/no-runtime-quality-adaptation.test.mjs, test/performance-lifecycle-manifests.test.mjs, test/power-hold-preview.test.mjs, test/pq-204-advanced-perf.test.mjs, test/presentation-journal-owners.test.mjs, test/runtime-failure-recovery.test.mjs, test/shell-focus-pause-release.test.mjs, test/sim-lane-dom-interruptions.test.mjs, test/snapshot-fence-review-fixes.test.mjs, test/soak-console-verdict.test.mjs, test/startup-loading-presentation.test.mjs, test/startup-route-cancellation.test.mjs, test/station-yard-frozen-dock.test.mjs, test/tk-pacing.test.mjs. **Lane:** sim
- **Deletes:** The last test-side imports of the in-process runners and the work-list comment.
- **Done means on:** Tests only.
- **Check:** `node --test` on each ported file; `git grep -l "simulationRunner\|presentationRunner" -- test` prints nothing.
- **Budget:** 60 minutes. **Seat:** deepseek
- **Depends on:** fh2-engine-boot-save-input-05b-main-lane-tests-port-a
- **Wave:** 2
