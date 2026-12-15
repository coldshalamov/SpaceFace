# src/combat/ agent notes

The registered `src/systems/combat.js` system delegates shared mechanics to this library. Weapons,
attachments/tether, damage, targeting, cues, and physics contacts cross several update-order seams.
See `docs/systems/combat.md`, `docs/systems/weapons.md`, and `docs/systems/massline.md` for how these
systems work.

- Single-writer ownership holds: combat emits economy, cargo, reputation, and heat intents rather than
  mutating their state directly.
- Damage, attribution, death, loot, and cue emission stay deterministic and idempotent.
- Tether/attachment changes coordinate with `src/systems/tetherGameplay.js`, weapons, physics,
  camera/focus, and the focused tether checks.
- Combat difficulty changes carry an explained reason: intended enemy doctrine, player feedback,
  TTK/fairness, and first-session survivability are validated, not changed through unexplained global
  constants.
- Audio/visual cue events are preserved when refactoring; player feedback is part of the mechanic.
