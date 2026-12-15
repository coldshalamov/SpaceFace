# src/data/ agent notes

This directory owns data-driven definitions and stable content IDs. Runtime systems consume it; avoid
hiding gameplay control flow inside data files. See `docs/systems/world.md`, `docs/systems/ships.md`,
and `docs/systems/combat.md` for the systems these definitions feed.

- Preserve stable IDs used by saves, missions, manifests, telemetry, and tests.
- Add migrations/normalization when serialized meaning changes; do not silently reuse an ID for a
  different concept.
- Keep definitions deterministic and free of runtime side effects or ambient randomness.
- Reuse shared schema/validation helpers instead of adding parallel formats.
- Values in old plans are targets or historical baselines unless the current data/checks make them
  authoritative. Tune from gameplay evidence, not copied tables.
- Compatibility-sensitive edits are covered by the focused system test and save/schema checks.
