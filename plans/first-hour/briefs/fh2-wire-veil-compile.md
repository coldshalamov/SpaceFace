# fh2-wire-veil-compile: the opening veil compiles the real producer programs

Why this exists: commit a39d3ee87fe carried the `[fh2:fh2-perf-program-table-veil-compile]` tag but only added that job's brief, so the job counts as landed with no code. Do the job's work here and do not reuse that tag.

- **Player gets:** both opening doors (Swarm and Adventure), on every preset, compile their opening programs behind the loading veil, so the first fight has no shader hitch.
- **Design call:** the live post-route compile gate in `pipelineReadiness.js` takes its list from `programKeyTable` (the producer-subject keys the opening census records, landed in e031af9c629), never from synthetic role specimens. Delete the superseded warm lists in the same change; no second warm path.
- **Files:** `src/render/pipelineReadiness.js`, `src/render/contentManifest.js`, `src/render/programCanon.js`, `test/render-program-trace.test.mjs`.
- **Check:** a focused test through the real producer and live gate: for both doors every census program is compiled before the veil lifts. Run through own-tree. No boot.
- **Risk:** 3. **Budget:** 60 minutes. Depends on `fh2-perf-program-table-live-veil`.
