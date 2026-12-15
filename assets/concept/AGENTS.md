# assets/concept/ — Reference Art (NOT Runtime)

**REFERENCE ONLY.** Nothing here is loaded by the game. Mood for Blender/portrait authoring only.

- Machine index: `assets/concept/index.json`.
- Pipeline: `design/world-identity/PIPELINE.md`.
- Graphics route: `docs/visual-assets/README.md`; imagegen handoffs in
  `docs/visual-assets/AGENT_PROMPTS.md` §§ E–F.

Adding `assets/concept/` paths to `src/` is flagged NOT BUNDLED by `check-asset-reachability`.
A concept JPG does not substitute for a missing GLB. `assets/concept/index.json` is the index for
new `place_*` or hull inspiration; the look is copied into `assets/ships/parts/` and
`assets/portraits/`. Generated references record prompt, hashes, tool/model, selected/rejected
traits and license.

Promotion path: concept → Blender export → `assets/ships/parts/` → finalize → release build →
`assets/ships/parts/parts_manifest.json` + `src/render/partsLibrary.js`. `assets/concept/index.json`
does not prove the target is built.
