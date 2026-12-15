# src/nemesis/

Schema and inference for `state.nemesis`. `src/systems/nemesis.js` is the only writer. See
`docs/systems/factions.md` for the player-facing faction and nemesis behaviour.

- `src/nemesis/model.js` is the save boundary. An unknown `schemaVersion` throws. Do not widen the blob with executable fields.
- `src/nemesis/learning.js` does not draw RNG or read the renderer. Unknown kill causes stay unknown.
- `src/nemesis/encounterHost.js` returns specs. Spawning, damage, and faction reputation stay with their owners.
- Evidence budgets in `LIMITS` are hard caps. A save cannot mint extra counts.
