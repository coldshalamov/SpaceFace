# CX-fh2-engine-sim-55c-F — fix round: far-cloak shared-superset test
**Changes:** keeps the far-cloak behaviour test honest after the sensor batch moved to the shared step grid.
**Number:** test/cloak-interplay.test.mjs fully green through own-tree.
**Budget:** 30 minutes.

Manager note: implement now, in this run. Commit your exact paths with git commit -m "<msg> [fh2:fh2-engine-sim-55c]" -- <paths>.

Commit b0358982d37 (55c) moved dense AI sensor batches to the shared step-grid query. test/cloak-interplay.test.mjs (around line 570-613, "Dense broad phases may share a conservative superset, including far cloaked hulls") fails: its mock spatial hash returns every entity, but the live step-grid query now returns candidates by cell footprint. Decide by reading the code which is right: (a) the live behaviour is right (a far cloak outside the sensor footprint is not a candidate, so never gets a ghost) and the test fixture must be updated to put the far cloaked hulls inside the batch's sensor footprint and drive the real step-grid, or (b) a cloaked hull that was established inside range must keep its fading ghost even when it leaves the footprint (then fix aiPorts.js). The 55c brief says established far cloaks keep their original ghost; prefer (b) if the live path really drops it, otherwise (a). Test through the live producer, own-tree with --own=src/systems/aiPorts.js,test/cloak-interplay.test.mjs. Do not run check:sim. Files: src/systems/aiPorts.js, test/cloak-interplay.test.mjs, test/ai-sensor-cloak-edge.test.mjs.
