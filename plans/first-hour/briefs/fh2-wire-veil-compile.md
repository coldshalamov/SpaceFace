# fh2-wire-veil-compile: the opening veil compiles the real producer programs

Why this exists: commit a39d3ee87fe carried the `[fh2:fh2-perf-program-table-veil-compile]` tag but only added that job's brief, so the job counts as landed with no code. Do the job's work here and do not reuse that tag.

- **Player gets:** both opening doors (Swarm and Adventure), on every preset, compile their opening programs behind the loading veil, so the first fight has no shader hitch.
- **Design call:** the live post-route compile gate in `pipelineReadiness.js` takes its list from `programKeyTable` (the producer-subject keys the opening census records, landed in e031af9c629), never from synthetic role specimens. Delete the superseded warm lists in the same change; no second warm path.
- **Files:** `src/render/pipelineReadiness.js`, `src/render/contentManifest.js`, `src/render/programCanon.js`, `test/render-program-trace.test.mjs`.
- **Check:** a focused test through the real producer and live gate: for both doors every census program is compiled before the veil lifts. Run through own-tree. No boot.
- **Risk:** 3. **Budget:** 60 minutes. Depends on `fh2-perf-program-table-live-veil`.

## State at 12-11 R3 (BINDING)
The compile half landed in c6ff137dc9d (tagged live-veil): `compileOpeningProgramTable` in pipelineReadiness.js runs on both doors before GPU residency, and the role-specimen path in programCanon.js is deleted. What is left for THIS job, one deliverable: delete the superseded warm lanes the table step now covers (the post-opening and title warm lists in `src/render/renderer.js`, `src/render/precompile.js`, `src/render/titlePipelineWarm.js`, `contentManifest.js` warm lists), moving every caller; keep any warm that covers something the table does NOT (the shadow depth pass is not in the table: keep its warm, or add it to the table step). Built by a Sonnet subagent, edit only the files named, commit by exact path with this job's tag. Files now also: src/render/renderer.js, src/render/precompile.js, src/render/titlePipelineWarm.js and their tests.

## Closed by decision (12-11 R3)
The Sonnet builder proved the remaining warm lanes are not duplicates of the table step: the title lanes (titlePipelineWarm.js, main.js) compile the global set (weapon, beam, VFX families) while the player sits on the title menu and keep them alive, and precompile.js warms canonical material specimens; the post-opening lane (preparePostOpeningPipelines) owns late colour, shadow depth and batch specimens. Deleting them would push cost into the veil and lose the keep-alive. Decision: they stay as the title-dwell warm; the table step is the veil's guarantee for opening producer subjects. One compile owner per program is held by the table key; no second path for the same programs. Nothing further to build.
