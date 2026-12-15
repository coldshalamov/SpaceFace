# src/contracts/

Not the mission board. Pure validators and codecs: combat-lab setup and build codes, sim and scenario documents, evidence and observatory records, render packages, motion banks, asset-release checks, content-factory lint. System pages: `docs/systems/architecture-guard.md` and `docs/systems/missions.md`.

- No bus, registry, DOM, credits, cargo, or combat-kernel writes.
- A schema-valid setup must still be reproducible. Seed 0 is not coerced to 1 (`combatLabSetupSchema`). A stale combat-lab content digest is a mismatch, not a code to repair.
- Motion banks move declared pivots only. Scale, camera, collider, and simulation-owned channels are rejected at validate time.
- Player contract pay lives in `src/systems/missions.js` and `src/economy/economyMissionTerms.js`.
