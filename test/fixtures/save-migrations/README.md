# Save migration fixtures

One fixture per supported save version (26..33), plus a pre-window fixture (v25) and synthetic
refusal fixtures (`retired-*`). All files are verbatim copies of committed captures under
`test/fixtures/saves/`, except v33 and the three `retired-*` files noted below.

## Provenance

| Fixture | Version | Source fixture | Notes |
|---|---:|---|---|
| `v25.json` | 25 | `test/fixtures/saves/continue-v25-free.json` | Pre-window fixture; used for refusal test. Verbatim copy. |
| `v26.json` | 26 | `test/fixtures/saves/continue-v26-free.json` | Verbatim copy. |
| `v27.json` | 27 | `test/fixtures/saves/continue-v27-free.json` | Verbatim copy. |
| `v28.json` | 28 | `test/fixtures/saves/ladder-v28.json` | Verbatim copy; ladder-derived (built by the save-chain fixture ladder, `build-ladder.mjs`). |
| `v29.json` | 29 | `test/fixtures/saves/adventure-rig-v29.json` | Verbatim copy; includes a saved pilot record. |
| `v30.json` | 30 | `test/fixtures/saves/ladder-v30.json` | Verbatim copy; ladder-derived (save-chain fixture ladder, `build-ladder.mjs`). |
| `v31.json` | 31 | `test/fixtures/saves/continue-v31-free.json` | Verbatim copy. |
| `v32.json` | 32 | `test/fixtures/saves/continue-v32-free.json` | Verbatim copy. |
| `v33.json` | 33 | Migrated `v32.json` | Run cursors and empty legacy radio state added by v32ToV33, checksum recomputed. |
| `retired-ship.json` | 32 | Synthetic variant of `continue-v32-free.json` | Slot `retired-ship`. Every `data.player.ownedShips[].defId` and `data.entities.player.data.defId` set to the retired hull id `ship_kestrel_runner` (no `summary.build` / top-level `summary` present in v32). Envelope `checksum` recomputed with `fnv1a(JSON.stringify(data))` from `src/save/checksum.js`. |
| `retired-sector.json` | 32 | Synthetic variant of `continue-v32-free.json` | Slot `retired-sector`. `data.world.currentSectorId` set to `sector_retired_nowhere`. Envelope `checksum` recomputed with `fnv1a(JSON.stringify(data))`. |
| `retired-node.json` | 32 | Synthetic variant of `continue-v32-free.json` | Slot `retired-node`. v32 has no saved `data.player.pilot`, so a minimal valid pilot object was added (`schema: 1`, `xp: 100`, `level: 2`, `points: { rigger: 5 }`, `nodes: ["rigger_retired_node"]`, `granted: []`, `banked: 0`, `respecs: 0`, `fitted: {}`). Envelope `checksum` recomputed with `fnv1a(JSON.stringify(data))`. |

## Notes

- Copied fixtures keep their original envelope (including original `slot` names such as
  `continue-v18` and `adventure-rig-v29`) and committed checksums.
- The `retired-*` fixtures keep version 32 (a supported version) so that refusal is exercised by
  invalid content rather than by version window.
