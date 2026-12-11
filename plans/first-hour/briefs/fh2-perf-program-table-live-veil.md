# fh2-perf-program-table-live-veil: Feed the opening veil from real producer subjects

- **Player gets:** Programs used by both opening routes are compiled behind the veil, avoiding first-fight shader compilation hitches.
- **Build:** Enumerate the real producer subjects for each preset and door, verify the opening census is covered by `programKeyTable`, and feed that table through the live post-route compile gate. Delete the superseded warm lists. Establish `design/program/engine/program-budget.json` from actual per-preset program counts and enforce a ceiling that can only fall. Do not use synthetic role specimens as proof of live coverage.
- **Files:** src/render/programCanon.js, src/render/pipelineReadiness.js, src/render/contentManifest.js, design/program/engine/program-budget.json, test/render-program-trace.test.mjs, test/program-budget.test.mjs; other live producer or veil files as needed.
- **Checks:** Focused tests through the actual producers and opening census; verify real counts against the committed ratchet. Follow the current machine-safety and game-boot rules.
- **Risk:** 3. **Budget:** 80 minutes.

## Changed approach (12-11 lead call, BINDING) — slice 1 only, built by a Sonnet subagent

Terra failed four runs on this chain, so the builder changes, not the budget. A Sonnet builder subagent writes the code itself and edits only the files named here. Slice 1, ONE deliverable: the loading veil compiles the programs `programKeyTable` lists, taken from the real producers (the producer-subject keys the opening census records, landed in e031af9c629), and the old warm path for those programs is deleted in the same change. No budget ratchet file in this slice (that is `-veil-compile` or a later job). Files: src/render/pipelineReadiness.js, src/render/contentManifest.js, src/render/programCanon.js, test/render-program-trace.test.mjs. Commit by exact path with the [fh2:fh2-perf-program-table-live-veil] tag.
