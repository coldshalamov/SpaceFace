# src/render/combat/

The contact picture, not the damage kernel. Read `src/render/AGENTS.md` and
`src/presentation/causalVfxGrammar.js`. `src/combat/damage.js` applies the hit. System page:
`docs/systems/combat.md`.

- `impactRead`: an unsigned axis stays 0, 0; no invented normal.
- `collisionImpactScale` uses `feelDeltaV` (pre-solve), not the solver cap.
- No `Math.random`. Phased explosions use the integer mixer.
- Arcade structural pools are fixed: blades 128, arcs 48, shards 64, plates 32.
- Impact geometry is not `THREE.Points` or `THREE.Sprite`.
