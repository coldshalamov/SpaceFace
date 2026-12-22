# src/combat/

The shared mechanics library behind the registered `src/systems/combat.js`: weapons, attachments, damage, targeting, cues and contacts. System
pages: `docs/systems/combat.md`, `docs/systems/weapons.md`, `docs/systems/massline.md`.

- Combat emits economy, cargo, reputation and heat intents; it doesn't change that state itself.
- Damage, attribution, death, loot and cues are deterministic and safe to receive twice.
- Rope changes usually also touch `src/systems/tetherGameplay.js`, physics and camera focus.
- Sound and visual cue events are part of the mechanic; keep them when refactoring.
- `schemas/` holds the JSON shapes for combat documents. Widening a packet the kernel already hashes changes the replay hash.
